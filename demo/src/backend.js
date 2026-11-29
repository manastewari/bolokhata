/**
 * BoloKhata web demo: runs the REAL backend services (billing engine, rule parser, ledger,
 * reminders, payments, messaging) inside the browser on an in-memory SQLite (sql.js).
 * window.fetch calls to the demo API origin are routed here instead of the network.
 */
import initSqlJs from 'sql.js/dist/sql-asm.js';
import { sha256 } from 'js-sha256';
import { setSqlJs, setInitialBytes } from 'better-sqlite3';
import { initDb, getDb, sqlTime } from '../../backend/src/db.js';
import * as ledger from '../../backend/src/services/ledger.js';
import { AppError, normalizePhone } from '../../backend/src/services/ledger.js';
import { computeBill, toPaise } from '../../backend/src/services/billing.js';
import { handleUtterance, confirmBill, applyBillUpdate, upiQr } from '../../backend/src/services/voice.js';
import { createPaymentLink, handleWebhook, simulatedPaidEvent, signPayload } from '../../backend/src/services/payments.js';
import { sendReceipt, sendPaymentReceived, sendReminder } from '../../backend/src/services/messaging.js';
import { runReminders } from '../../backend/src/services/scheduler.js';
import { SUPPORTED_LANGS } from '../../backend/src/lib/i18n.js';
export { setInterpreter } from '../../backend/src/services/aiExtractor.js';

let aiMode = 'rules_only';
export const setAiMode = (m) => { aiMode = m; };
export const API_ORIGIN = 'https://demo.bolokhata.app';
const KEY = 'bolokhata-demo-db-v1';
const hash = (p) => sha256('bk-demo:' + p);

const publicShop = (s) => { const { password_hash, ...r } = s; return { ...r, languages: JSON.parse(r.languages || '[]'), notify_shopkeeper: !!r.notify_shopkeeper }; };

function persist() {
  try {
    const db = getDb();
    const bytes = db.export();
    let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    localStorage.setItem(KEY, btoa(s));
  } catch { /* storage unavailable – demo stays in memory */ }
}

export function seed() {
  const db = getDb();
  const shopId = db.prepare('INSERT INTO shops (owner_name, shop_name, phone, address, upi_id, password_hash, languages, ui_language) VALUES (?,?,?,?,?,?,?,?)')
    .run('Mahesh Gupta', 'Gupta General Store', '9999999999', 'MG Road, Bengaluru', 'guptastore@okaxis', hash('demo123'), '["hi","en"]', 'en').lastInsertRowid;
  const c = {
    suresh: ledger.createCustomer(shopId, { name: 'Suresh Kumar', phone: '9876543210', notify_consent: true }),
    lakshmi: ledger.createCustomer(shopId, { name: 'Lakshmi', phone: '9845001122', notify_consent: true }),
    anwar: ledger.createCustomer(shopId, { name: 'Anwar Bhai', phone: '9900112233', notify_consent: true }),
    priya: ledger.createCustomer(shopId, { name: 'Priya Sharma', phone: '9811223344', notify_consent: false }),
  };
  const CAT = [['rice', 'kg', 60], ['toor dal', 'kg', 140], ['sugar', 'kg', 45], ['sunflower oil', 'litre', 180], ['atta', 'kg', 42], ['Maggi', 'packet', 14], ['Parle-G', 'packet', 10], ['milk', 'litre', 56], ['eggs', 'pc', 7], ['soap', 'pc', 35], ['tea powder', 'packet', 120]];
  let s = 7; const rnd = (n) => { s = (s * 9301 + 49297) % 233280; return Math.floor((s / 233280) * n); };
  const items = () => Array.from({ length: 1 + rnd(4) }, () => { const [name, unit, p] = CAT[rnd(CAT.length)]; return { name, unit, quantity: 1 + rnd(3), unit_price: p, price_basis: 'per_unit' }; });
  const at = (daysAgo, hour = 11) => { const d = new Date(Date.now() - daysAgo * 86400000); d.setUTCHours(hour - 6, 30, 0, 0); return d.getTime() > Date.now() ? new Date(Date.now() - 3600000) : d; };
  const back = (id, d, credit) => {
    db.prepare('UPDATE bills SET created_at=?, due_date=? WHERE id=?').run(sqlTime(d), credit ? sqlTime(new Date(d.getTime() + 7 * 86400000)) : null, id);
    db.prepare('UPDATE payments SET created_at=? WHERE bill_id=?').run(sqlTime(d), id);
  };
  for (let day = 13; day >= 1; day--) for (let i = 0; i < 3 + rnd(4); i++) {
    const dr = { kind: 'walkin', payment_method: rnd(2) ? 'upi' : 'cash', items: items() };
    back(ledger.saveBill(shopId, dr, computeBill(dr)).id, at(day, 9 + rnd(11)), false);
  }
  for (let i = 1; i <= 4; i++) {
    const dr = { kind: 'walkin', payment_method: i % 2 ? 'upi' : 'cash', items: items() };
    back(ledger.saveBill(shopId, dr, computeBill(dr)).id, new Date(Date.now() - i * 35 * 60000), false);
  }
  const credit = (cu, days, its) => { const dr = { kind: 'credit', customer: { id: cu.id, name: cu.name }, items: its }; const b = ledger.saveBill(shopId, dr, computeBill(dr)); back(b.id, at(days), true); return b; };
  const it = (name, unit, quantity, unit_price) => ({ name, unit, quantity, unit_price, price_basis: 'per_unit' });
  credit(c.suresh, 9, [it('rice', 'kg', 5, 60), it('sunflower oil', 'litre', 2, 180)]);
  const lb = credit(c.lakshmi, 6, [it('atta', 'kg', 10, 42), it('sugar', 'kg', 2, 45)]);
  ledger.recordPayment(shopId, { billId: lb.id, amountPaise: 20000, method: 'cash', reference: 'manual' });
  credit(c.anwar, 2, [it('tea powder', 'packet', 3, 120), it('Parle-G', 'packet', 12, 10)]);
  const pb = credit(c.priya, 12, [it('toor dal', 'kg', 2, 140)]);
  ledger.recordPayment(shopId, { billId: pb.id, amountPaise: 28000, method: 'upi', reference: 'manual' });
  db.prepare("UPDATE payments SET created_at=datetime('now','-3 days') WHERE bill_id=? AND reference='manual'").run(pb.id);
  for (const [d, desc, cat, amt] of [[10, 'Shop rent', 'rent', 12000], [8, 'Bijli bill', 'electricity', 1450], [5, 'Wholesale stock – rice & dal', 'stock_purchase', 8600], [3, 'Helper salary', 'salary', 4000], [1, 'Chai for staff', 'food_tea', 60]]) {
    const e = ledger.addExpense(shopId, { description: desc, category: cat, amountPaise: amt * 100 });
    db.prepare('UPDATE expenses SET spent_on=? WHERE id=?').run(sqlTime(at(d, 10)), e.id);
  }
}

let ready;
export function boot() {
  ready = ready || (async () => {
    setSqlJs(await initSqlJs());
    let stored = null;
    try { stored = localStorage.getItem(KEY); } catch { /* ignore */ }
    if (stored) {
      const bin = atob(stored); const u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
      setInitialBytes(u8);
      initDb(':memory:');
    } else {
      initDb(':memory:');
      seed();
      persist();
    }
  })();
  return ready;
}

export async function resetDemo() {
  try { localStorage.removeItem(KEY); } catch { /* ignore */ }
  initDb(':memory:'); seed(); persist();
}

// ---------------------------------------------------------------- router
const routes = [];
const on = (method, pattern, handler, auth = true) => {
  const keys = [];
  const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '$');
  routes.push({ method, re, keys, handler, auth });
};

on('GET', '/health', () => ({ ok: true, integrations: { voice: 'browser_demo', ai: aiMode, payments: 'simulated', messaging: 'simulated' } }), false);
on('POST', '/auth/register', ({ body }) => {
  const p = normalizePhone(body.phone);
  if (!body.owner_name || !body.shop_name) throw new AppError(400, 'Owner name and shop name are required');
  if (!p) throw new AppError(400, 'Enter a valid 10-digit mobile number');
  if (!body.password || String(body.password).length < 6) throw new AppError(400, 'Password must be at least 6 characters');
  const db = getDb();
  if (db.prepare('SELECT 1 FROM shops WHERE phone=?').get(p)) throw new AppError(409, 'This mobile number is already registered');
  const id = db.prepare('INSERT INTO shops (owner_name, shop_name, phone, address, upi_id, password_hash, ui_language) VALUES (?,?,?,?,?,?,?)')
    .run(body.owner_name, body.shop_name, p, body.address || null, body.upi_id || null, hash(body.password), SUPPORTED_LANGS.includes(body.ui_language) ? body.ui_language : 'en').lastInsertRowid;
  return [201, { token: 'demo-' + id, shop: publicShop(db.prepare('SELECT * FROM shops WHERE id=?').get(id)) }];
}, false);
on('POST', '/auth/login', ({ body }) => {
  const shop = getDb().prepare('SELECT * FROM shops WHERE phone=?').get(normalizePhone(body.phone));
  if (!shop || shop.password_hash !== hash(String(body.password || ''))) throw new AppError(401, 'Wrong mobile number or password');
  return { token: 'demo-' + shop.id, shop: publicShop(shop) };
}, false);

on('GET', '/me', ({ shop }) => ({ shop: publicShop(shop) }));
on('PATCH', '/me', ({ shop, body }) => {
  const db = getDb();
  for (const k of ['owner_name', 'shop_name', 'email', 'address', 'upi_id', 'ui_language', 'receipt_channel', 'notify_shopkeeper', 'languages']) {
    if (body[k] === undefined) continue;
    let v = body[k];
    if (k === 'languages') v = JSON.stringify(v);
    if (k === 'notify_shopkeeper') v = v ? 1 : 0;
    db.prepare(`UPDATE shops SET ${k}=? WHERE id=?`).run(v, shop.id);
  }
  return { shop: publicShop(db.prepare('SELECT * FROM shops WHERE id=?').get(shop.id)) };
});
on('POST', '/voice/transcribe', () => { throw new AppError(503, 'The microphone is not available in the web demo. Use “Type instead” – the real app sends your voice to Wispr Flow.'); });
on('POST', '/voice/turn', ({ shop, body }) => handleUtterance(shop.id, { transcript: body.transcript, session: body.session, lang: body.lang, walkin_consent: body.walkin_consent }));
on('POST', '/bills/preview', ({ shop, body }) => computeBill(applyBillUpdate(shop.id, body.draft || {}, {}), body.lang || shop.ui_language));
on('POST', '/bills', async ({ shop, body }) => { const out = await confirmBill(shop.id, body.draft, body.lang || shop.ui_language, { transcript: body.transcript }, !!body.walkin_consent); return [out.stage === 'saved' ? 201 : 422, out]; });
on('POST', '/bills/upi-qr', ({ shop, body }) => upiQr(shop.id, Math.round(Number(body.amount_paise) || 0)));
on('GET', '/bills', ({ shop, query }) => ({ bills: ledger.listBills(shop.id, query) }));
on('GET', '/bills/:id', ({ shop, params }) => ({ bill: ledger.getBill(shop.id, Number(params.id)) }));
on('POST', '/bills/:id/payments', async ({ shop, params, body }) => {
  const r = ledger.recordPayment(shop.id, { billId: Number(params.id), amountPaise: toPaise(body.amount), method: body.method || 'cash', reference: 'manual' });
  for (const p of r.payments) await sendPaymentReceived(shop.id, ledger.getBill(shop.id, p.bill_id), p.amount_paise, body.method || 'cash');
  return r;
});
on('POST', '/bills/:id/resend', async ({ shop, params }) => {
  const b = ledger.getBill(shop.id, Number(params.id));
  const payUrl = b.balance_paise > 0 ? (await createPaymentLink(shop.id, { billId: b.id })).short_url : null;
  return sendReceipt(shop.id, b, { payUrl, walkinConsent: true });
});
on('POST', '/bills/:id/remind', async ({ shop, params }) => {
  const b = ledger.getBill(shop.id, Number(params.id));
  if (b.kind !== 'credit' || b.balance_paise <= 0) throw new AppError(400, 'Nothing pending on this bill');
  const link = await createPaymentLink(shop.id, { billId: b.id });
  const out = await sendReminder(shop.id, b, link.short_url);
  getDb().prepare("UPDATE bills SET last_reminder_at=datetime('now'), reminder_count=reminder_count+1 WHERE id=?").run(b.id);
  return out;
});
on('POST', '/bills/:id/payment-link', async ({ shop, params }) => ({ link: await createPaymentLink(shop.id, { billId: Number(params.id) }) }));
on('GET', '/customers', ({ shop, query }) => ({ customers: ledger.listCustomers(shop.id, query) }));
on('POST', '/customers', ({ shop, body }) => [201, { customer: ledger.createCustomer(shop.id, body) }]);
on('GET', '/customers/:id', ({ shop, params }) => ledger.customerDetail(shop.id, Number(params.id)));
on('PATCH', '/customers/:id', ({ shop, params, body }) => ({ customer: ledger.updateCustomer(shop.id, Number(params.id), body) }));
on('POST', '/customers/:id/payments', async ({ shop, params, body }) => {
  const r = ledger.recordPayment(shop.id, { customerId: Number(params.id), amountPaise: toPaise(body.amount), method: body.method || 'cash', reference: 'manual' });
  for (const p of r.payments) await sendPaymentReceived(shop.id, ledger.getBill(shop.id, p.bill_id), p.amount_paise, body.method || 'cash');
  return r;
});
on('POST', '/customers/:id/payment-link', async ({ shop, params }) => ({ link: await createPaymentLink(shop.id, { customerId: Number(params.id) }) }));
on('GET', '/expenses', ({ shop, query }) => ledger.listExpenses(shop.id, query));
on('POST', '/expenses', ({ shop, body }) => [201, { expense: ledger.addExpense(shop.id, { ...body, amountPaise: toPaise(body.amount) }) }]);
on('DELETE', '/expenses/:id', ({ shop, params }) => { ledger.deleteExpense(shop.id, Number(params.id)); return { ok: true }; });
on('GET', '/dashboard', ({ shop }) => ledger.dashboard(shop.id));
on('GET', '/stats', ({ shop, query }) => ledger.periodStats(shop.id, query.period || 'today'));
on('GET', '/transactions', ({ shop, query }) => ({ transactions: ledger.transactions(shop.id, query) }));
on('GET', '/pending', ({ shop }) => ({ summary: ledger.outstandingSummary(shop.id), bills: ledger.listBills(shop.id, { status: 'open', kind: 'credit' }) }));
on('GET', '/notifications', ({ shop }) => ({ notifications: getDb().prepare('SELECT * FROM notifications WHERE shop_id=? ORDER BY created_at DESC, id DESC LIMIT 200').all(shop.id), providers: { messaging: 'simulated', payments: 'simulated' } }));
on('POST', '/notifications/read', ({ shop }) => { getDb().prepare("UPDATE notifications SET is_read=1 WHERE shop_id=? AND audience='shopkeeper'").run(shop.id); return { ok: true }; });
on('POST', '/reminders/run', () => runReminders(demoNow()));

/** Reminders only go out 10 AM–8 PM IST; the demo always runs them "at 11 AM today" */
function demoNow() { const d = new Date(); d.setUTCHours(5, 30, 0, 0); return d; }

export async function handle(method, url, bodyText, headers) {
  await boot();
  const u = new URL(url);
  const path = u.pathname.replace(/^\/api/, '');
  const query = Object.fromEntries(u.searchParams);
  let body = {};
  if (typeof bodyText === 'string' && bodyText) { try { body = JSON.parse(bodyText); } catch { body = {}; } }
  if (method === 'OPTIONS') return [204, null];
  for (const r of routes) {
    if (r.method !== method) continue;
    const m = path.match(r.re);
    if (!m) continue;
    const params = Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])]));
    try {
      let shop = null;
      if (r.auth) {
        const tok = (headers.authorization || headers.Authorization || '').replace('Bearer ', '');
        const id = Number(tok.replace('demo-', ''));
        shop = id && getDb().prepare('SELECT * FROM shops WHERE id=?').get(id);
        if (!shop) return [401, { error: 'Login required' }];
      }
      const out = await r.handler({ shop, body, params, query });
      if (method !== 'GET') persist();
      return Array.isArray(out) ? out : [200, out];
    } catch (e) {
      const status = e.status || 500;
      const res = { error: e.message || 'Error' };
      for (const k of ['questions', 'balance_paise', 'customer_id']) if (e[k] !== undefined) res[k] = e[k];
      if (status >= 500) console.error(e);
      return [status, res];
    }
  }
  return [404, { error: 'Not found: ' + method + ' ' + path }];
}

// ------------------------------------------------------------- demo tools
export async function demoTools(action) {
  await boot();
  const db = getDb();
  const shopId = db.prepare('SELECT id FROM shops ORDER BY id LIMIT 1').get()?.id;
  if (action === 'reset') { await resetDemo(); return 'Demo data reset.'; }
  if (action === 'fastforward') {
    // Pretend 7 days have passed for every unpaid credit bill, then run the day-7 reminder job
    db.prepare("UPDATE bills SET due_date = datetime('now','-1 hour'), last_reminder_at = NULL WHERE kind='credit' AND status!='PAID' AND due_date > datetime('now')").run();
    const r = await runReminders(demoNow());
    persist();
    return `Fast-forwarded to day 7: ${r.sent} reminder(s) sent to customers + shopkeeper. See More → Notifications.`;
  }
  if (action === 'customerpays') {
    let link = db.prepare("SELECT * FROM payment_links WHERE status='created' ORDER BY id DESC LIMIT 1").get();
    if (!link) {
      const b = db.prepare("SELECT id, shop_id FROM bills WHERE kind='credit' AND status!='PAID' ORDER BY due_date LIMIT 1").get();
      if (!b) return 'No pending credit bills.';
      link = await createPaymentLink(b.shop_id, { billId: b.id });
    }
    const raw = new TextEncoder().encode(JSON.stringify(simulatedPaidEvent(link, 'upi')));
    const out = await handleWebhook(Buffer.from(raw), signPayload(new TextDecoder().decode(raw)), 'simulated');
    persist();
    const bill = link.bill_id ? ledger.getBill(link.shop_id, link.bill_id) : null;
    return out.ok ? `Customer paid ₹${link.amount_paise / 100} via UPI (signed gateway callback verified)${bill ? ` – bill ${bill.bill_no} is now ${bill.status.replace('_', ' ')}` : ''}.` : out.message;
  }
  return '';
}

export { shopIdOf };
function shopIdOf() { return getDb().prepare('SELECT id FROM shops ORDER BY id LIMIT 1').get()?.id; }
