/**
 * Ledger: bills, customers, payments, expenses, and financial queries.
 * Accounting rule that prevents double counting:
 *   SALES       = sum of bill totals, counted once on the bill date (walk-in and credit alike)
 *   COLLECTIONS = money received (payments), counted on the payment date
 *   OUTSTANDING = sum(total - paid) over credit bills
 * Collecting an old credit bill increases COLLECTIONS but never SALES.
 */
import crypto from 'node:crypto';
import { getDb, sqlTime } from '../db.js';
import { config } from '../config.js';
import { allocatePayment, statusFor, rupees } from './billing.js';
import { periodRange, addDays, localYmd, localDayStart } from '../lib/time.js';

export class AppError extends Error {
  constructor(status, message, extra = {}) { super(message); this.status = status; Object.assign(this, extra); }
}

export const token = (n = 16) => crypto.randomBytes(n).toString('base64url');

export function normalizePhone(p) {
  if (!p) return null;
  const d = String(p).replace(/\D/g, '');
  if (d.length < 10) return null;
  return d.slice(-10);
}

// ---------------- Customers

export function listCustomers(shopId, { q } = {}) {
  const db = getDb();
  const rows = db.prepare(`
    SELECT c.*,
      COALESCE((SELECT SUM(total_paise - paid_paise) FROM bills b WHERE b.customer_id = c.id AND b.kind='credit'), 0) AS balance_paise,
      COALESCE((SELECT SUM(total_paise - paid_paise) FROM bills b WHERE b.customer_id = c.id AND b.kind='credit' AND b.due_date < datetime('now') AND b.status != 'PAID'), 0) AS overdue_paise,
      (SELECT MIN(due_date) FROM bills b WHERE b.customer_id = c.id AND b.status != 'PAID' AND b.kind='credit') AS next_due,
      (SELECT COUNT(*) FROM bills b WHERE b.customer_id = c.id) AS bill_count
    FROM customers c WHERE c.shop_id = ?
    ORDER BY balance_paise DESC, c.name COLLATE NOCASE`).all(shopId);
  if (!q) return rows;
  const s = q.toLowerCase();
  return rows.filter((r) => r.name.toLowerCase().includes(s) || (r.phone || '').includes(s));
}

function lev(a, b) {
  const m = a.length, n = b.length;
  const d = Array.from({ length: m + 1 }, (_, i) => [i, ...Array(n).fill(0)]);
  for (let j = 1; j <= n; j++) d[0][j] = j;
  for (let i = 1; i <= m; i++) for (let j = 1; j <= n; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[m][n];
}

/** Fuzzy find customers by spoken name. Returns best matches (exact > prefix > first-name > edit distance). */
export function matchCustomers(shopId, name) {
  if (!name) return [];
  const all = getDb().prepare('SELECT id, name, phone, notify_consent FROM customers WHERE shop_id = ?').all(shopId);
  const n = name.toLowerCase().trim();
  const exact = all.filter((c) => c.name.toLowerCase() === n);
  if (exact.length) return exact;
  const first = all.filter((c) => c.name.toLowerCase().split(/\s+/)[0] === n.split(/\s+/)[0]);
  if (first.length) return first;
  const prefix = all.filter((c) => c.name.toLowerCase().startsWith(n) || n.startsWith(c.name.toLowerCase()));
  if (prefix.length) return prefix;
  const tol = n.length <= 4 ? 1 : 2;
  return all.filter((c) => lev(c.name.toLowerCase().split(/\s+/)[0], n.split(/\s+/)[0]) <= tol);
}

export function createCustomer(shopId, { name, phone, notify_consent = false, notes }) {
  name = String(name || '').trim();
  const p = normalizePhone(phone);
  if (!name) throw new AppError(400, 'Customer name is required');
  if (!p) throw new AppError(400, 'A valid 10-digit mobile number is required');
  const db = getDb();
  const dup = db.prepare('SELECT id FROM customers WHERE shop_id = ? AND phone = ?').get(shopId, p);
  if (dup) throw new AppError(409, 'A customer with this mobile number already exists', { customer_id: dup.id });
  const info = db.prepare('INSERT INTO customers (shop_id, name, phone, notify_consent, consent_at, notes) VALUES (?,?,?,?,?,?)')
    .run(shopId, name, p, notify_consent ? 1 : 0, notify_consent ? sqlTime() : null, notes || null);
  return getCustomer(shopId, info.lastInsertRowid);
}

export function updateCustomer(shopId, id, patch) {
  const c = getCustomer(shopId, id);
  const db = getDb();
  const name = patch.name !== undefined ? String(patch.name).trim() : c.name;
  const phone = patch.phone !== undefined ? normalizePhone(patch.phone) : c.phone;
  if (!name || !phone) throw new AppError(400, 'Name and valid phone required');
  const consent = patch.notify_consent !== undefined ? (patch.notify_consent ? 1 : 0) : c.notify_consent;
  db.prepare('UPDATE customers SET name=?, phone=?, notify_consent=?, consent_at=CASE WHEN ?=1 AND notify_consent=0 THEN datetime(\'now\') WHEN ?=0 THEN NULL ELSE consent_at END, notes=? WHERE id=? AND shop_id=?')
    .run(name, phone, consent, consent, consent, patch.notes ?? c.notes, id, shopId);
  return getCustomer(shopId, id);
}

export function getCustomer(shopId, id) {
  const c = getDb().prepare('SELECT * FROM customers WHERE id = ? AND shop_id = ?').get(id, shopId);
  if (!c) throw new AppError(404, 'Customer not found');
  return c;
}

export function customerDetail(shopId, id) {
  const db = getDb();
  const c = getCustomer(shopId, id);
  const bills = db.prepare('SELECT * FROM bills WHERE customer_id = ? AND shop_id = ? ORDER BY created_at DESC').all(id, shopId);
  const payments = db.prepare('SELECT p.*, b.bill_no FROM payments p JOIN bills b ON b.id = p.bill_id WHERE p.customer_id = ? AND p.shop_id = ? ORDER BY p.created_at DESC').all(id, shopId);
  const now = sqlTime();
  const credit = bills.filter((b) => b.kind === 'credit');
  const balance = credit.reduce((s, b) => s + b.total_paise - b.paid_paise, 0);
  const overdue = credit.filter((b) => b.status !== 'PAID' && b.due_date < now).reduce((s, b) => s + b.total_paise - b.paid_paise, 0);
  const totalPurchases = bills.reduce((s, b) => s + b.total_paise, 0);
  return { customer: c, balance_paise: balance, overdue_paise: overdue, total_purchases_paise: totalPurchases, bills, payments };
}

// ---------------- Bills

function nextBillNo(shopId) {
  const row = getDb().prepare('SELECT COUNT(*) AS n FROM bills WHERE shop_id = ?').get(shopId);
  return 'BK-' + String(row.n + 1).padStart(5, '0');
}

/**
 * Persist a fully computed bill. `computed` comes from billing.computeBill (must be complete).
 * @param {object} draft   resolved draft (kind decided, customer resolved/created)
 */
export function saveBill(shopId, draft, computed, { transcript } = {}) {
  if (!computed.complete) throw new AppError(422, 'Bill is incomplete', { questions: computed.questions });
  const db = getDb();
  const kind = draft.kind === 'credit' ? 'credit' : 'walkin';
  const now = new Date();

  return db.transaction(() => {
    let customerId = null;
    if (draft.customer?.id) customerId = getCustomer(shopId, draft.customer.id).id;
    else if (kind === 'credit' || (draft.customer?.name && draft.customer?.phone && draft.register_customer)) {
      const existing = draft.customer?.phone && db.prepare('SELECT id FROM customers WHERE shop_id=? AND phone=?').get(shopId, normalizePhone(draft.customer.phone));
      customerId = existing ? existing.id : createCustomer(shopId, { name: draft.customer.name, phone: draft.customer.phone, notify_consent: draft.customer.notify_consent ?? true }).id;
    }

    const total = computed.total_paise;
    let paidNow = 0, method = draft.payment_method === 'upi' ? 'upi' : 'cash';
    if (kind === 'walkin') paidNow = total;
    else if (draft.paid_now) paidNow = Math.min(total, Math.round(Number(draft.paid_now) * 100));

    const billNo = nextBillNo(shopId);
    const info = db.prepare(`INSERT INTO bills (shop_id, bill_no, kind, customer_id, walkin_name, walkin_phone, subtotal_paise, discount_paise, total_paise, paid_paise, status, due_date, transcript, public_token, created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
      shopId, billNo, kind, customerId,
      kind === 'walkin' && !customerId ? (draft.customer?.name || null) : null,
      kind === 'walkin' && !customerId ? normalizePhone(draft.walkin_phone || draft.customer?.phone) : null,
      computed.subtotal_paise, computed.discount_paise, total, paidNow, statusFor(total, paidNow),
      kind === 'credit' ? sqlTime(addDays(now, config.creditDays)) : null,
      transcript || null, token(), sqlTime(now));
    const billId = info.lastInsertRowid;

    const ins = db.prepare('INSERT INTO bill_items (bill_id, name, quantity, unit, unit_price_paise, line_total_paise) VALUES (?,?,?,?,?,?)');
    for (const it of computed.items.filter((i) => !i.excluded)) ins.run(billId, it.name, it.quantity, it.unit, it.unit_price_paise, it.line_total_paise);

    if (paidNow > 0) {
      db.prepare('INSERT INTO payments (shop_id, bill_id, customer_id, amount_paise, method, reference, created_at) VALUES (?,?,?,?,?,?,?)')
        .run(shopId, billId, customerId, paidNow, method, kind === 'walkin' ? 'at_sale' : 'advance_at_sale', sqlTime(now));
    }
    return getBill(shopId, billId);
  })();
}

export function getBill(shopId, id) {
  const db = getDb();
  const b = db.prepare(`SELECT b.*, c.name AS customer_name, c.phone AS customer_phone, c.notify_consent
    FROM bills b LEFT JOIN customers c ON c.id = b.customer_id WHERE b.id = ? AND b.shop_id = ?`).get(id, shopId);
  if (!b) throw new AppError(404, 'Bill not found');
  b.items = db.prepare('SELECT * FROM bill_items WHERE bill_id = ?').all(id);
  b.payments = db.prepare('SELECT * FROM payments WHERE bill_id = ? ORDER BY created_at').all(id);
  b.balance_paise = b.total_paise - b.paid_paise;
  b.overdue = b.kind === 'credit' && b.status !== 'PAID' && b.due_date < sqlTime();
  return b;
}

export function getBillByToken(tok) {
  const b = getDb().prepare('SELECT id, shop_id FROM bills WHERE public_token = ?').get(tok);
  if (!b) throw new AppError(404, 'Receipt not found');
  return getBill(b.shop_id, b.id);
}

export function listBills(shopId, { status, kind, customer_id, from, to, limit = 200 } = {}) {
  const where = ['b.shop_id = ?'];
  const args = [shopId];
  if (status === 'open') where.push("b.status != 'PAID'");
  else if (status === 'overdue') { where.push("b.status != 'PAID' AND b.kind='credit' AND b.due_date < datetime('now')"); }
  else if (status) { where.push('b.status = ?'); args.push(status); }
  if (kind) { where.push('b.kind = ?'); args.push(kind); }
  if (customer_id) { where.push('b.customer_id = ?'); args.push(customer_id); }
  if (from) { where.push('b.created_at >= ?'); args.push(from); }
  if (to) { where.push('b.created_at < ?'); args.push(to); }
  return getDb().prepare(`SELECT b.*, c.name AS customer_name, c.phone AS customer_phone, (b.total_paise - b.paid_paise) AS balance_paise,
      (SELECT COUNT(*) FROM bill_items i WHERE i.bill_id = b.id) AS item_count
    FROM bills b LEFT JOIN customers c ON c.id = b.customer_id
    WHERE ${where.join(' AND ')} ORDER BY ${status === 'open' || status === 'overdue' ? 'b.due_date ASC' : 'b.created_at DESC'} LIMIT ?`).all(...args, Math.min(Number(limit) || 200, 1000));
}

// ---------------- Payments

/**
 * Record money received against credit. If billId is given, it is applied to that bill first; any
 * remainder (or a customer-level payment) is allocated FIFO across the customer's open bills.
 * Idempotent on gatewayPaymentId.
 * @returns {{ payments: object[], affected_bills: object[], unallocated_paise: number, customer_balance_paise: number, duplicate?: boolean }}
 */
export function recordPayment(shopId, { customerId, billId, amountPaise, method = 'cash', reference, gatewayPaymentId }) {
  const db = getDb();
  amountPaise = Math.round(Number(amountPaise));
  if (!(amountPaise > 0)) throw new AppError(400, 'Payment amount must be positive');
  if (!['cash', 'upi', 'online'].includes(method)) throw new AppError(400, 'Invalid payment method');

  return db.transaction(() => {
    if (gatewayPaymentId && db.prepare('SELECT 1 FROM payments WHERE gateway_payment_id = ?').get(gatewayPaymentId)) {
      return { duplicate: true, payments: [], affected_bills: [], unallocated_paise: 0 };
    }
    let target = [];
    if (billId) {
      const b = db.prepare('SELECT * FROM bills WHERE id = ? AND shop_id = ?').get(billId, shopId);
      if (!b) throw new AppError(404, 'Bill not found');
      customerId = customerId || b.customer_id;
      target.push(b);
    }
    if (customerId) {
      getCustomer(shopId, customerId);
      const open = db.prepare(`SELECT * FROM bills WHERE shop_id = ? AND customer_id = ? AND status != 'PAID' ${billId ? 'AND id != ?' : ''} ORDER BY due_date ASC, created_at ASC`)
        .all(...[shopId, customerId, ...(billId ? [billId] : [])]);
      target = target.concat(open);
    }
    if (!target.length) throw new AppError(400, 'Nothing pending to apply this payment to');
    const outstanding = target.reduce((s, b) => s + Math.max(0, b.total_paise - b.paid_paise), 0);
    if (!gatewayPaymentId && amountPaise > outstanding) {
      throw new AppError(422, `Amount is more than the pending balance (${rupees(outstanding)})`, { balance_paise: outstanding });
    }

    const { allocations, unallocated_paise } = allocatePayment(target, amountPaise);
    const ins = db.prepare('INSERT INTO payments (shop_id, bill_id, customer_id, amount_paise, method, reference, gateway_payment_id) VALUES (?,?,?,?,?,?,?)');
    const upd = db.prepare('UPDATE bills SET paid_paise = paid_paise + ?, status = ? WHERE id = ?');
    const payments = [];
    allocations.forEach((a, idx) => {
      const b = target.find((x) => x.id === a.bill_id);
      const newPaid = b.paid_paise + a.amount_paise;
      upd.run(a.amount_paise, statusFor(b.total_paise, newPaid), b.id);
      // gateway id is unique: attach it to the first allocation only, suffix the rest
      const gid = gatewayPaymentId ? (idx === 0 ? gatewayPaymentId : `${gatewayPaymentId}#${idx}`) : null;
      const info = ins.run(shopId, b.id, customerId || null, a.amount_paise, method, reference || null, gid);
      payments.push({ id: info.lastInsertRowid, bill_id: b.id, amount_paise: a.amount_paise });
      if (newPaid >= b.total_paise) db.prepare("UPDATE payment_links SET status='expired' WHERE bill_id = ? AND status='created'").run(b.id);
    });
    const affected = allocations.map((a) => getBill(shopId, a.bill_id));
    const bal = customerId ? db.prepare("SELECT COALESCE(SUM(total_paise - paid_paise),0) AS v FROM bills WHERE customer_id = ? AND kind='credit'").get(customerId).v : 0;
    return { payments, affected_bills: affected, unallocated_paise, customer_balance_paise: bal };
  })();
}

// ---------------- Expenses

export const EXPENSE_CATEGORIES = ['stock_purchase', 'rent', 'electricity', 'salary', 'transport', 'food_tea', 'maintenance', 'utilities', 'taxes_fees', 'other'];

export function addExpense(shopId, { description, category, amountPaise, method = 'cash', transcript, spent_on }) {
  if (!description) throw new AppError(400, 'Expense description required');
  if (!(amountPaise > 0)) throw new AppError(400, 'Expense amount must be positive');
  if (!EXPENSE_CATEGORIES.includes(category)) category = 'other';
  const db = getDb();
  const info = db.prepare('INSERT INTO expenses (shop_id, description, category, amount_paise, method, transcript, spent_on) VALUES (?,?,?,?,?,?,?)')
    .run(shopId, description, category, Math.round(amountPaise), method === 'upi' ? 'upi' : 'cash', transcript || null, spent_on || sqlTime());
  return db.prepare('SELECT * FROM expenses WHERE id = ?').get(info.lastInsertRowid);
}

export function listExpenses(shopId, { period = 'month' } = {}) {
  const { from, to } = periodRange(period);
  const db = getDb();
  const rows = db.prepare('SELECT * FROM expenses WHERE shop_id = ? AND spent_on >= ? AND spent_on < ? ORDER BY spent_on DESC').all(shopId, from, to);
  const byCategory = db.prepare('SELECT category, SUM(amount_paise) AS total_paise, COUNT(*) AS count FROM expenses WHERE shop_id = ? AND spent_on >= ? AND spent_on < ? GROUP BY category ORDER BY total_paise DESC').all(shopId, from, to);
  return { expenses: rows, by_category: byCategory, total_paise: rows.reduce((s, e) => s + e.amount_paise, 0) };
}

export function deleteExpense(shopId, id) {
  const r = getDb().prepare('DELETE FROM expenses WHERE id = ? AND shop_id = ?').run(id, shopId);
  if (!r.changes) throw new AppError(404, 'Expense not found');
}

// ---------------- Reports

export function periodStats(shopId, period) {
  const { from, to } = periodRange(period);
  const db = getDb();
  const sales = db.prepare('SELECT COALESCE(SUM(total_paise),0) AS v, COUNT(*) AS n, COALESCE(SUM(CASE WHEN kind=\'credit\' THEN total_paise END),0) AS credit FROM bills WHERE shop_id=? AND created_at>=? AND created_at<?').get(shopId, from, to);
  const coll = db.prepare('SELECT COALESCE(SUM(amount_paise),0) AS v, COALESCE(SUM(CASE WHEN method=\'cash\' THEN amount_paise END),0) AS cash, COALESCE(SUM(CASE WHEN method!=\'cash\' THEN amount_paise END),0) AS digital FROM payments WHERE shop_id=? AND created_at>=? AND created_at<?').get(shopId, from, to);
  // Credit recovered = collections in this period for bills created BEFORE this period
  const recovered = db.prepare('SELECT COALESCE(SUM(p.amount_paise),0) AS v FROM payments p JOIN bills b ON b.id=p.bill_id WHERE p.shop_id=? AND p.created_at>=? AND p.created_at<? AND b.created_at < ?').get(shopId, from, to, from);
  const exp = db.prepare('SELECT COALESCE(SUM(amount_paise),0) AS v FROM expenses WHERE shop_id=? AND spent_on>=? AND spent_on<?').get(shopId, from, to);
  return {
    period, from, to,
    sales_paise: sales.v, bill_count: sales.n, credit_sales_paise: sales.credit, cash_sales_paise: sales.v - sales.credit,
    collections_paise: coll.v, collections_cash_paise: coll.cash, collections_digital_paise: coll.digital,
    credit_recovered_paise: recovered.v,
    expenses_paise: exp.v,
    net_paise: sales.v - exp.v,
    cash_in_hand_change_paise: coll.cash - db.prepare("SELECT COALESCE(SUM(amount_paise),0) AS v FROM expenses WHERE shop_id=? AND spent_on>=? AND spent_on<? AND method='cash'").get(shopId, from, to).v,
  };
}

export function outstandingSummary(shopId) {
  const db = getDb();
  const o = db.prepare("SELECT COALESCE(SUM(total_paise-paid_paise),0) AS v, COUNT(DISTINCT customer_id) AS customers, COUNT(*) AS bills FROM bills WHERE shop_id=? AND kind='credit' AND status!='PAID'").get(shopId);
  const od = db.prepare("SELECT COALESCE(SUM(total_paise-paid_paise),0) AS v, COUNT(*) AS bills FROM bills WHERE shop_id=? AND kind='credit' AND status!='PAID' AND due_date < datetime('now')").get(shopId);
  const soon = db.prepare("SELECT COALESCE(SUM(total_paise-paid_paise),0) AS v, COUNT(*) AS bills FROM bills WHERE shop_id=? AND kind='credit' AND status!='PAID' AND due_date >= datetime('now') AND due_date < datetime('now','+2 days')").get(shopId);
  return { outstanding_paise: o.v, customers: o.customers, open_bills: o.bills, overdue_paise: od.v, overdue_bills: od.bills, due_soon_paise: soon.v, due_soon_bills: soon.bills };
}

export function dashboard(shopId) {
  const db = getDb();
  const today = periodStats(shopId, 'today');
  const week = periodStats(shopId, 'week');
  const month = periodStats(shopId, 'month');
  // 14-day series, shop-local days
  const start = sqlTime(new Date(localDayStart().getTime() - 13 * 86400000));
  const series = {};
  for (let i = 0; i < 14; i++) {
    const d = localYmd(sqlTime(new Date(localDayStart().getTime() - (13 - i) * 86400000 + 3600000)));
    series[d] = { date: d, sales_paise: 0, collections_paise: 0, expenses_paise: 0 };
  }
  for (const r of db.prepare('SELECT created_at, total_paise FROM bills WHERE shop_id=? AND created_at>=?').all(shopId, start)) { const k = localYmd(r.created_at); if (series[k]) series[k].sales_paise += r.total_paise; }
  for (const r of db.prepare('SELECT created_at, amount_paise FROM payments WHERE shop_id=? AND created_at>=?').all(shopId, start)) { const k = localYmd(r.created_at); if (series[k]) series[k].collections_paise += r.amount_paise; }
  for (const r of db.prepare('SELECT spent_on, amount_paise FROM expenses WHERE shop_id=? AND spent_on>=?').all(shopId, start)) { const k = localYmd(r.spent_on); if (series[k]) series[k].expenses_paise += r.amount_paise; }

  const topDebtors = listCustomers(shopId).filter((c) => c.balance_paise > 0).slice(0, 5);
  const recent = listBills(shopId, { limit: 8 });
  const unread = db.prepare("SELECT COUNT(*) AS n FROM notifications WHERE shop_id=? AND audience='shopkeeper' AND is_read=0").get(shopId).n;
  return { today, week, month, outstanding: outstandingSummary(shopId), series: Object.values(series), top_debtors: topDebtors, recent_bills: recent, unread_notifications: unread };
}

/** Unified transaction feed (sales, payments received, expenses) */
export function transactions(shopId, { period = 'month', type } = {}) {
  const { from, to } = periodRange(period);
  const db = getDb();
  const out = [];
  if (!type || type === 'sale') for (const b of db.prepare('SELECT b.id, b.bill_no, b.kind, b.status, b.total_paise, b.paid_paise, b.created_at, COALESCE(c.name, b.walkin_name) AS party FROM bills b LEFT JOIN customers c ON c.id=b.customer_id WHERE b.shop_id=? AND b.created_at>=? AND b.created_at<?').all(shopId, from, to))
    out.push({ type: 'sale', id: `b${b.id}`, bill_id: b.id, title: b.party || 'Walk-in', subtitle: `${b.bill_no} · ${b.kind === 'credit' ? 'Credit' : 'Walk-in'}`, amount_paise: b.total_paise, status: b.status, at: b.created_at });
  if (!type || type === 'payment') for (const p of db.prepare("SELECT p.*, b.bill_no, COALESCE(c.name, b.walkin_name) AS party FROM payments p JOIN bills b ON b.id=p.bill_id LEFT JOIN customers c ON c.id=p.customer_id WHERE p.shop_id=? AND p.created_at>=? AND p.created_at<? AND (p.reference IS NULL OR p.reference != 'at_sale')").all(shopId, from, to))
    out.push({ type: 'payment', id: `p${p.id}`, bill_id: p.bill_id, title: p.party || 'Customer', subtitle: `Received · ${p.bill_no} · ${p.method.toUpperCase()}`, amount_paise: p.amount_paise, at: p.created_at });
  if (!type || type === 'expense') for (const e of db.prepare('SELECT * FROM expenses WHERE shop_id=? AND spent_on>=? AND spent_on<?').all(shopId, from, to))
    out.push({ type: 'expense', id: `e${e.id}`, title: e.description, subtitle: e.category.replace('_', ' '), amount_paise: e.amount_paise, at: e.spent_on });
  return out.sort((a, b) => (a.at < b.at ? 1 : -1));
}
