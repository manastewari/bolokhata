/**
 * Speech-to-action orchestrator. Stateless on the server: the app sends back the session
 * { draft, pending, action } each turn. Flow per utterance:
 *   transcript → AI/rule interpretation → deterministic merge into draft/action → billing engine
 *   → clarification questions OR confirmation prompt → (on "confirm") persist + notify.
 */
import { interpret } from './aiExtractor.js';
import { computeBill, emptyDraft, rupees, toPaise } from './billing.js';
import { readNumber, tokenize, categorizeExpense } from './ruleParser.js';
import * as ledger from './ledger.js';
import { t } from '../lib/i18n.js';
import { fmtDate } from '../lib/time.js';
import { getDb } from '../db.js';
import { createPaymentLink } from './payments.js';
import { sendReceipt, sendPaymentReceived } from './messaging.js';
import { config } from '../config.js';
import QRCode from 'qrcode';

const sameName = (a, b) => {
  const x = String(a || '').toLowerCase().trim(), y = String(b || '').toLowerCase().trim();
  return x && y && (x === y || x.includes(y) || y.includes(x) || x.replace(/s$/, '') === y.replace(/s$/, ''));
};

function resolveCustomer(shopId, draft, name, phone) {
  const matches = ledger.matchCustomers(shopId, name);
  if (phone) {
    const p = ledger.normalizePhone(phone);
    const byPhone = getDb().prepare('SELECT id, name, phone, notify_consent FROM customers WHERE shop_id=? AND phone=?').get(shopId, p);
    if (byPhone) return { id: byPhone.id, name: byPhone.name, phone: byPhone.phone };
  }
  if (matches.length === 1) return { id: matches[0].id, name: matches[0].name, phone: matches[0].phone };
  if (matches.length > 1) return { name, phone: ledger.normalizePhone(phone), ambiguous: matches.map((m) => ({ id: m.id, name: m.name, phone: m.phone })) };
  return { name: name.replace(/\b\w/g, (c) => c.toUpperCase()), phone: ledger.normalizePhone(phone) };
}

export function applyBillUpdate(shopId, draft, upd = {}) {
  const d = structuredClone(draft || emptyDraft());
  d.items = d.items || [];
  if (upd.replace_all_items) d.items = [];
  for (const it of upd.add_items || []) {
    if (!it?.name) continue;
    d.items.push({ name: it.name, quantity: it.quantity ?? null, unit: it.unit ?? null, unit_price: it.unit_price ?? null, line_total: it.line_total ?? null, price_basis: it.price_basis || 'unknown' });
  }
  for (const u of upd.update_items || []) {
    const target = d.items.find((i) => sameName(i.name, u.name)) || (d.items.length === 1 ? d.items[0] : null);
    if (!target) { if (u.quantity != null || u.unit_price != null || u.line_total != null) d.items.push({ price_basis: 'unknown', unit: null, quantity: null, unit_price: null, line_total: null, ...u }); continue; }
    for (const k of ['quantity', 'unit', 'unit_price', 'line_total', 'price_basis']) if (u[k] !== undefined && u[k] !== null) target[k] = u[k];
    // A newly spoken price replaces the other representation
    if (u.unit_price != null && u.line_total == null) { target.line_total = null; if (!u.price_basis) target.price_basis = 'per_unit'; }
    if (u.line_total != null && u.unit_price == null) { target.unit_price = null; if (!u.price_basis) target.price_basis = 'total'; }
    if (u.new_name) target.name = u.new_name;
  }
  for (const r of upd.remove_items || []) d.items = d.items.filter((i) => !sameName(i.name, r));

  if (upd.kind) d.kind = upd.kind;
  if (upd.payment_method) { d.payment_method = upd.payment_method; if (!upd.kind && !d.kind) d.kind = 'walkin'; }
  if (upd.paid_now != null) d.paid_now = upd.paid_now;
  if (upd.discount != null) d.discount = upd.discount;

  if (upd.customer_id) {
    const c = getDb().prepare('SELECT id, name, phone FROM customers WHERE id=? AND shop_id=?').get(upd.customer_id, shopId);
    if (c) d.customer = { id: c.id, name: c.name, phone: c.phone };
  } else if (upd.customer_name && !(d.customer?.id && sameName(d.customer.name, upd.customer_name))) {
    d.customer = resolveCustomer(shopId, d, upd.customer_name, upd.customer_phone);
  }
  if (upd.customer_phone) {
    const p = ledger.normalizePhone(upd.customer_phone);
    if (d.customer && !d.customer.id) {
      d.customer.phone = p;
      // the phone may identify an existing customer
      const ex = getDb().prepare('SELECT id, name, phone FROM customers WHERE shop_id=? AND phone=?').get(shopId, p);
      if (ex) d.customer = { id: ex.id, name: ex.name, phone: ex.phone };
    } else if (!d.customer) d.walkin_phone = p;
  }
  if (d.customer?.ambiguous && d.customer.id) delete d.customer.ambiguous;
  return d;
}

function billView(computed) {
  return {
    items: computed.items.map((i) => ({ name: i.name, quantity: i.quantity, unit: i.unit, unit_price_paise: i.unit_price_paise, line_total_paise: i.line_total_paise, price_basis: i.price_basis, excluded: !!i.excluded })),
    subtotal_paise: computed.subtotal_paise, discount_paise: computed.discount_paise, total_paise: computed.total_paise, complete: computed.complete, items_complete: computed.items_complete,
  };
}

function evaluateDraft(draft, lang) {
  // No customer named → walk-in; walk-in defaults to cash (shown on the confirmation card, changeable by voice)
  const d = structuredClone(draft);
  if (!d.kind && !d.customer?.name) d.kind = 'walkin';
  if (d.kind === 'walkin' && !d.payment_method) d.payment_method = 'cash';
  const computed = computeBill(d, lang);
  return { draft: d, computed };
}

function shopCtx(shopId) {
  const db = getDb();
  const shop = db.prepare('SELECT * FROM shops WHERE id=?').get(shopId);
  const customers = db.prepare('SELECT id, name, phone FROM customers WHERE shop_id=?').all(shopId);
  const items = db.prepare('SELECT i.name, COUNT(*) n FROM bill_items i JOIN bills b ON b.id=i.bill_id WHERE b.shop_id=? GROUP BY lower(i.name) ORDER BY n DESC LIMIT 150').all(shopId).map((x) => x.name);
  return { shop, customers, items };
}

function amountIn(text) {
  const toks = tokenize(text);
  for (let i = 0; i < toks.length; i++) { const n = readNumber(toks, i); if (n) return n.value; }
  return null;
}

/**
 * @param {number} shopId
 * @param {{ transcript: string, session?: { draft?, pending?, action? }, lang?: string, walkin_consent?: boolean }} input
 */
export async function handleUtterance(shopId, input) {
  const { shop, customers, items } = shopCtx(shopId);
  const lang = input.lang || shop.ui_language || 'en';
  const session = input.session || {};
  const draft = session.draft || null;
  const pending = session.pending || [];
  const action = session.action || null;
  const transcript = String(input.transcript || '').trim();
  if (!transcript) return { intent: 'unknown', reply: t(lang, 'r_not_understood'), session };

  const it = await interpret(transcript, { draft, pending, action, customers, items });
  const base = { interpretation: { intent: it.intent, source: it.source, ...(it.ai_error ? { ai_error: it.ai_error } : {}) }, transcript };

  // ----- A pending non-bill action (payment / expense / add customer) being completed or confirmed
  if (action && !draft) {
    if (it.intent === 'cancel') return { ...base, intent: 'cancel', reply: t(lang, 'r_cancelled'), session: {} };
    const merged = structuredClone(action);
    if (it.intent === 'confirm' || (it.source === 'rules' && /^(yes|haan|ha|ok|okay|confirm|save|theek|sahi|ಹೌದು|சரி|हाँ|हां)[.!।\s]*$/i.test(transcript))) {
      return executeAction(shopId, merged, lang, base);
    }
    // fill missing fields from this utterance
    if (merged.type === 'record_payment') {
      if (it.payment?.customer_name) merged.customer_name = it.payment.customer_name;
      const amt = it.payment?.amount ?? amountIn(transcript);
      if (amt != null) merged.amount = amt;
      if (it.payment?.method) merged.method = it.payment.method;
    } else if (merged.type === 'add_expense') {
      const amt = it.expense?.amount ?? amountIn(transcript);
      if (amt != null) merged.amount = amt;
      if (it.expense?.description) merged.description = it.expense.description;
      else if (!merged.description) merged.description = transcript;
      if (!merged.category || merged.category === 'other') merged.category = it.expense?.category || categorizeExpense(merged.description);
    } else if (merged.type === 'add_customer') {
      const digits = transcript.replace(/\D/g, '');
      if (digits.length >= 10) merged.phone = digits.slice(-10);
      else if (!merged.name) merged.name = transcript;
    }
    return prepareAction(shopId, merged, lang, base);
  }

  switch (it.intent) {
    case 'query': return { ...base, intent: 'query', ...answerQuery(shopId, it.query || {}, lang), session: draft ? session : {} };
    case 'find_customer': {
      const m = ledger.matchCustomers(shopId, it.customer?.name);
      if (!m.length) return { ...base, intent: 'find_customer', reply: t(lang, 'r_customer_not_found', { name: it.customer?.name || '' }), session };
      const det = ledger.customerDetail(shopId, m[0].id);
      return { ...base, intent: 'find_customer', customer_id: m[0].id, matches: m, reply: t(lang, 'r_customer_found', { name: m[0].name, balance: rupees(det.balance_paise), count: det.bills.length }), session };
    }
    case 'record_payment':
      return prepareAction(shopId, { type: 'record_payment', customer_name: it.payment?.customer_name, amount: it.payment?.amount, method: it.payment?.method || 'cash' }, lang, base);
    case 'add_expense':
      return prepareAction(shopId, { type: 'add_expense', description: it.expense?.description, amount: it.expense?.amount, category: it.expense?.category || categorizeExpense(it.expense?.description || transcript), method: it.expense?.method || 'cash', transcript }, lang, base);
    case 'add_customer':
      return prepareAction(shopId, { type: 'add_customer', name: it.customer?.name, phone: it.customer?.phone }, lang, base);
    case 'cancel':
      return { ...base, intent: 'cancel', reply: t(lang, 'r_cancelled'), session: {} };
    case 'confirm': {
      if (!draft) return { ...base, intent: 'unknown', reply: t(lang, 'r_not_understood'), session };
      return confirmBill(shopId, draft, lang, { ...base, transcript: session.transcript }, input.walkin_consent);
    }
    case 'create_bill':
    case 'update_bill': {
      const startDraft = it.intent === 'create_bill' && !draft ? emptyDraft() : (draft || emptyDraft());
      const updated = applyBillUpdate(shopId, startDraft, it.bill_update || {});
      const { draft: ev, computed } = evaluateDraft(updated, lang);
      const reply = computed.complete
        ? t(lang, 'r_bill_ready', { total: rupees(computed.total_paise), count: computed.items.length })
        : computed.questions[0];
      return {
        ...base, intent: it.intent, stage: computed.complete ? 'confirm' : 'clarify',
        bill: billView(computed), questions: computed.questions, reply,
        session: { draft: updated, view_draft: ev, pending: computed.problems, transcript: [session.transcript, transcript].filter(Boolean).join(' | ') },
      };
    }
    default:
      return { ...base, intent: 'unknown', reply: t(lang, 'r_not_understood'), session };
  }
}

function prepareAction(shopId, a, lang, base) {
  let question = null;
  if (a.type === 'record_payment') {
    if (!a.customer_name) question = t(lang, 'r_payment_needs_customer');
    else {
      const m = ledger.matchCustomers(shopId, a.customer_name);
      if (!m.length) return { ...base, intent: 'record_payment', reply: t(lang, 'r_customer_not_found', { name: a.customer_name }), session: {} };
      if (m.length > 1 && !a.customer_id) question = t(lang, 'q_which_customer', { options: m.map((x) => `${x.name} (••••${String(x.phone).slice(-4)})`).join(', ') });
      else {
        a.customer_id = a.customer_id || m[0].id; a.customer_name = m[0].name;
        const det = ledger.customerDetail(shopId, a.customer_id);
        a.balance_paise = det.balance_paise;
        if (det.balance_paise <= 0) return { ...base, intent: 'record_payment', reply: t(lang, 'r_payment_nothing_due', { name: a.customer_name }), session: {} };
        if (a.amount == null) question = t(lang, 'r_payment_needs_amount', { name: a.customer_name });
        else if (toPaise(a.amount) > det.balance_paise) { question = t(lang, 'r_payment_overpay', { name: a.customer_name, balance: rupees(det.balance_paise) }); a.amount = null; }
      }
    }
  } else if (a.type === 'add_expense') {
    if (!a.description) question = t(lang, 'r_expense_needs_desc');
    else if (a.amount == null) question = t(lang, 'r_expense_needs_amount', { desc: a.description });
  } else if (a.type === 'add_customer') {
    if (!a.name) question = t(lang, 'r_payment_needs_customer');
    else if (!ledger.normalizePhone(a.phone)) question = t(lang, 'q_new_customer_phone', { name: a.name });
  }
  const summary = actionSummary(a, lang);
  return {
    ...base, intent: a.type, stage: question ? 'clarify' : 'confirm_action', action: a,
    reply: question || `${summary}. ${lang === 'hi' ? 'सेव करने के लिए "कन्फर्म" बोलिए।' : 'Say "confirm" to save.'}`,
    questions: question ? [question] : [], session: { action: a },
  };
}

function actionSummary(a, lang) {
  if (a.type === 'record_payment') return `${a.customer_name}: ${rupees(toPaise(a.amount))} ${String(a.method || 'cash').toUpperCase()}`;
  if (a.type === 'add_expense') return `${a.description}: ${rupees(toPaise(a.amount))} (${String(a.category).replace('_', ' ')})`;
  if (a.type === 'add_customer') return `${a.name} – ${a.phone}`;
  return '';
}

async function executeAction(shopId, a, lang, base) {
  const prepared = prepareAction(shopId, a, lang, base);
  if (prepared.stage !== 'confirm_action') return prepared;
  a = prepared.action;
  if (a.type === 'record_payment') {
    const res = ledger.recordPayment(shopId, { customerId: a.customer_id, amountPaise: toPaise(a.amount), method: a.method === 'upi' ? 'upi' : 'cash', reference: 'voice' });
    for (const p of res.payments) await sendPaymentReceived(shopId, ledger.getBill(shopId, p.bill_id), p.amount_paise, a.method || 'cash');
    return { ...base, intent: 'record_payment', stage: 'done', result: res, reply: t(lang, 'r_payment_saved', { name: a.customer_name, amount: rupees(toPaise(a.amount)), balance: rupees(res.customer_balance_paise) }), session: {} };
  }
  if (a.type === 'add_expense') {
    const e = ledger.addExpense(shopId, { description: a.description, category: a.category, amountPaise: toPaise(a.amount), method: a.method, transcript: a.transcript });
    return { ...base, intent: 'add_expense', stage: 'done', expense: e, reply: t(lang, 'r_expense_saved', { amount: rupees(e.amount_paise), desc: e.description, category: e.category.replace('_', ' ') }), session: {} };
  }
  if (a.type === 'add_customer') {
    const c = ledger.createCustomer(shopId, { name: a.name, phone: a.phone, notify_consent: !!a.notify_consent });
    return { ...base, intent: 'add_customer', stage: 'done', customer_id: c.id, reply: t(lang, 'r_customer_added', { name: c.name }), session: {} };
  }
  return prepared;
}

/** Save a confirmed bill draft (also used by the manual "Save" button). */
export async function confirmBill(shopId, draft, lang, base = {}, walkinConsent = false) {
  const { draft: ev, computed } = evaluateDraft(draft, lang);
  if (!computed.complete) {
    return { ...base, intent: 'confirm', stage: 'clarify', bill: billView(computed), questions: computed.questions, reply: computed.questions[0], session: { draft, pending: computed.problems } };
  }
  const bill = ledger.saveBill(shopId, ev, computed, { transcript: base.transcript });
  let payUrl = null;
  if (bill.kind === 'credit' && bill.balance_paise > 0) payUrl = (await createPaymentLink(shopId, { billId: bill.id })).short_url;
  const receipt = await sendReceipt(shopId, bill, { payUrl, walkinConsent: walkinConsent || ev.walkin_consent });
  const shop = getDb().prepare('SELECT * FROM shops WHERE id=?').get(shopId);
  const upi = bill.kind === 'walkin' && ev.payment_method === 'upi' && shop.upi_id
    ? `upi://pay?pa=${encodeURIComponent(shop.upi_id)}&pn=${encodeURIComponent(shop.shop_name)}&am=${(bill.total_paise / 100).toFixed(2)}&cu=INR&tn=${encodeURIComponent('Bill ' + bill.bill_no)}`
    : null;
  const upiQr = upi ? await QRCode.toString(upi, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' }) : null;
  const reply = bill.kind === 'credit'
    ? t(lang, 'r_saved_credit', { no: bill.bill_no, name: bill.customer_name, due: rupees(bill.balance_paise), date: fmtDate(bill.due_date) })
    : t(lang, 'r_saved_walkin', { no: bill.bill_no, total: rupees(bill.total_paise), method: (ev.payment_method || 'cash').toUpperCase() });
  return { ...base, intent: 'confirm', stage: 'saved', saved_bill: bill, receipt, pay_url: payUrl, upi_intent: upi, upi_qr_svg: upiQr, reply, session: {} };
}

export function answerQuery(shopId, q, lang) {
  const period = q.period || 'today';
  const P = t(lang, 'p_' + (period === 'week' ? 'week' : period === 'month' ? 'month' : period === 'yesterday' ? 'yesterday' : period === 'all' ? 'all' : 'today'));
  switch (q.type) {
    case 'customer_balance': {
      const m = ledger.matchCustomers(shopId, q.customer_name);
      if (!m.length) return { reply: t(lang, 'r_customer_not_found', { name: q.customer_name || '' }) };
      if (m.length > 1) return { reply: m.map((c) => { const d = ledger.customerDetail(shopId, c.id); return `${c.name} (••••${String(c.phone).slice(-4)}): ${rupees(d.balance_paise)}`; }).join('; '), matches: m };
      const d = ledger.customerDetail(shopId, m[0].id);
      const reply = d.balance_paise <= 0 ? t(lang, 'r_customer_clear', { name: m[0].name })
        : d.overdue_paise > 0 ? t(lang, 'r_customer_overdue', { name: m[0].name, amount: rupees(d.balance_paise), overdue: rupees(d.overdue_paise) })
        : t(lang, 'r_customer_balance', { name: m[0].name, amount: rupees(d.balance_paise) });
      return { reply, customer_id: m[0].id, data: { balance_paise: d.balance_paise, overdue_paise: d.overdue_paise } };
    }
    case 'sales': { const s = ledger.periodStats(shopId, period); return { reply: t(lang, 'r_sales', { period: P, amount: rupees(s.sales_paise), count: s.bill_count }), data: s }; }
    case 'collections': { const s = ledger.periodStats(shopId, period); return { reply: t(lang, 'r_collections', { period: P, amount: rupees(s.collections_paise) }), data: s }; }
    case 'expenses': { const s = ledger.periodStats(shopId, period); return { reply: t(lang, 'r_expenses', { period: P, amount: rupees(s.expenses_paise) }), data: s }; }
    case 'profit': { const s = ledger.periodStats(shopId, period); return { reply: t(lang, 'r_profit', { period: P, sales: rupees(s.sales_paise), expenses: rupees(s.expenses_paise), net: rupees(s.net_paise) }), data: s }; }
    case 'overdue': { const o = ledger.outstandingSummary(shopId); return { reply: t(lang, 'r_overdue', { count: o.overdue_bills, amount: rupees(o.overdue_paise) }), data: o, navigate: 'Pending' }; }
    case 'outstanding':
    default: { const o = ledger.outstandingSummary(shopId); return { reply: t(lang, 'r_outstanding', { amount: rupees(o.outstanding_paise), count: o.customers }), data: o, navigate: 'Pending' }; }
  }
}

export { config as _config };

/** UPI collect QR for the shop (shown BEFORE saving a walk-in UPI bill, so the customer pays first) */
export async function upiQr(shopId, amountPaise, note = 'BoloKhata bill') {
  const shop = getDb().prepare('SELECT * FROM shops WHERE id=?').get(shopId);
  if (!shop.upi_id) return { upi_intent: null, svg: null, error: 'Add your UPI ID in Settings to show a QR code.' };
  const upi = `upi://pay?pa=${encodeURIComponent(shop.upi_id)}&pn=${encodeURIComponent(shop.shop_name)}&am=${(amountPaise / 100).toFixed(2)}&cu=INR&tn=${encodeURIComponent(note)}`;
  return { upi_intent: upi, upi_id: shop.upi_id, svg: await QRCode.toString(upi, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' }) };
}
