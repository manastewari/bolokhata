import express from 'express';
import bcrypt from 'bcryptjs';
import multer from 'multer';
import rateLimit from 'express-rate-limit';
import { getDb } from '../db.js';
import { config, isTest } from '../config.js';
import { requireAuth, signToken, publicShop } from '../lib/auth.js';
import * as ledger from '../services/ledger.js';
import { AppError, normalizePhone } from '../services/ledger.js';
import { computeBill, toPaise } from '../services/billing.js';
import { handleUtterance, confirmBill, applyBillUpdate, upiQr } from '../services/voice.js';
import { transcribe, voiceStatus } from '../services/transcription.js';
import { understandingProvider } from '../services/aiExtractor.js';
import { createPaymentLink, paymentProvider } from '../services/payments.js';
import { sendReceipt, sendPaymentReceived, sendReminder, notify } from '../services/messaging.js';
import { runReminders } from '../services/scheduler.js';
import { SUPPORTED_LANGS } from '../lib/i18n.js';

const r = express.Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 25 * 1024 * 1024 } });
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: isTest ? 1000 : 30, standardHeaders: true, legacyHeaders: false });

// ---------- Health / capabilities
r.get('/health', (req, res) => res.json({
  ok: true,
  integrations: {
    voice: voiceStatus(),
    ai: understandingProvider() === 'rules' ? 'rules_only' : understandingProvider(),
    payments: paymentProvider(),
    messaging: config.messaging.provider,
  },
}));

// ---------- Auth
r.post('/auth/demo', authLimiter, (req, res) => {
  if (!config.demoMode) return res.status(404).json({ error: 'Demo login is disabled' });
  const shop = getDb().prepare('SELECT * FROM shops WHERE phone=?').get('9999999999');
  if (!shop) return res.status(503).json({ error: 'Demo shop is not ready' });
  res.json({ token: signToken(shop), shop: publicShop(shop) });
});

r.post('/auth/register', authLimiter, wrap(async (req, res) => {
  const { owner_name, shop_name, phone, password, email, address, upi_id, ui_language } = req.body || {};
  const p = normalizePhone(phone);
  if (!owner_name || !shop_name) throw new AppError(400, 'Owner name and shop name are required');
  if (!p) throw new AppError(400, 'Enter a valid 10-digit mobile number');
  if (!password || String(password).length < 6) throw new AppError(400, 'Password must be at least 6 characters');
  const db = getDb();
  if (db.prepare('SELECT 1 FROM shops WHERE phone=?').get(p)) throw new AppError(409, 'This mobile number is already registered');
  const hash = await bcrypt.hash(String(password), 10);
  const info = db.prepare('INSERT INTO shops (owner_name, shop_name, phone, email, address, upi_id, password_hash, ui_language) VALUES (?,?,?,?,?,?,?,?)')
    .run(owner_name.trim(), shop_name.trim(), p, email || null, address || null, upi_id || null, hash, SUPPORTED_LANGS.includes(ui_language) ? ui_language : 'en');
  const shop = db.prepare('SELECT * FROM shops WHERE id=?').get(info.lastInsertRowid);
  res.status(201).json({ token: signToken(shop), shop: publicShop(shop) });
}));

r.post('/auth/login', authLimiter, wrap(async (req, res) => {
  const p = normalizePhone(req.body?.phone);
  const shop = p && getDb().prepare('SELECT * FROM shops WHERE phone=?').get(p);
  if (!shop || !(await bcrypt.compare(String(req.body?.password || ''), shop.password_hash))) throw new AppError(401, 'Wrong mobile number or password');
  res.json({ token: signToken(shop), shop: publicShop(shop) });
}));

r.use(requireAuth);

r.get('/me', (req, res) => res.json({ shop: publicShop(req.shop) }));
r.patch('/me', wrap(async (req, res) => {
  const allowed = ['owner_name', 'shop_name', 'email', 'address', 'upi_id', 'ui_language', 'receipt_channel', 'notify_shopkeeper', 'languages'];
  const db = getDb();
  for (const k of allowed) {
    if (req.body[k] === undefined) continue;
    let v = req.body[k];
    if (k === 'languages') v = JSON.stringify((Array.isArray(v) ? v : []).filter((x) => /^[a-z]{2}$/.test(x)).slice(0, 5));
    if (k === 'notify_shopkeeper') v = v ? 1 : 0;
    if (k === 'receipt_channel' && !['whatsapp', 'sms'].includes(v)) continue;
    if (k === 'ui_language' && !SUPPORTED_LANGS.includes(v)) continue;
    db.prepare(`UPDATE shops SET ${k} = ? WHERE id = ?`).run(v, req.shopId);
  }
  if (req.body.new_password) {
    if (!(await bcrypt.compare(String(req.body.current_password || ''), req.shop.password_hash))) throw new AppError(401, 'Current password is wrong');
    if (String(req.body.new_password).length < 6) throw new AppError(400, 'Password must be at least 6 characters');
    db.prepare('UPDATE shops SET password_hash=? WHERE id=?').run(await bcrypt.hash(String(req.body.new_password), 10), req.shopId);
  }
  res.json({ shop: publicShop(db.prepare('SELECT * FROM shops WHERE id=?').get(req.shopId)) });
}));

// ---------- Voice
function transcriptionContext(req) {
  const db = getDb();
  const names = db.prepare('SELECT name FROM customers WHERE shop_id=?').all(req.shopId).map((x) => x.name);
  const items = db.prepare('SELECT i.name, COUNT(*) n FROM bill_items i JOIN bills b ON b.id=i.bill_id WHERE b.shop_id=? GROUP BY lower(i.name) ORDER BY n DESC LIMIT 150').all(req.shopId).map((x) => x.name);
  return {
    filename: req.file.originalname,
    languages: req.body.languages ? String(req.body.languages).split(',').map((s) => s.trim()).filter(Boolean) : JSON.parse(req.shop.languages || '[]'),
    dictionary: [...names, ...items, 'udhaar', 'khata', 'UPI'],
    shopkeeperName: req.shop.owner_name,
    userId: `shop-${req.shopId}`,
  };
}
r.post('/voice/transcribe', upload.single('audio'), wrap(async (req, res) => {
  if (!req.file) throw new AppError(400, 'No audio uploaded (field "audio")');
  const out = await transcribe(req.file.buffer, transcriptionContext(req));
  res.json(out);
}));

/** One conversational turn. Body: { transcript, session, lang? } */
r.post('/voice/turn', wrap(async (req, res) => {
  res.json(await handleUtterance(req.shopId, { transcript: req.body?.transcript, session: req.body?.session, lang: req.body?.lang, walkin_consent: req.body?.walkin_consent }));
}));

/** Audio in → transcript → turn, in one request */
r.post('/voice/turn-audio', upload.single('audio'), wrap(async (req, res) => {
  if (!req.file) throw new AppError(400, 'No audio uploaded');
  const session = req.body.session ? JSON.parse(req.body.session) : {};
  const tr = await transcribe(req.file.buffer, transcriptionContext(req));
  res.json({ ...(await handleUtterance(req.shopId, { transcript: tr.text, session, lang: req.body.lang })), transcript: tr.text, detected_language: tr.detected_language });
}));

// ---------- Bills (manual edit/save path used by the confirmation card)
r.post('/bills/preview', wrap(async (req, res) => {
  const draft = applyBillUpdate(req.shopId, req.body.draft || {}, {});
  res.json(computeBill(draft, req.body.lang || req.shop.ui_language));
}));
r.post('/bills', wrap(async (req, res) => {
  const out = await confirmBill(req.shopId, req.body.draft, req.body.lang || req.shop.ui_language, { transcript: req.body.transcript }, !!req.body.walkin_consent);
  res.status(out.stage === 'saved' ? 201 : 422).json(out);
}));
r.post('/bills/upi-qr', wrap(async (req, res) => res.json(await upiQr(req.shopId, Math.round(Number(req.body.amount_paise) || 0)))));
r.get('/bills', (req, res) => res.json({ bills: ledger.listBills(req.shopId, req.query) }));
r.get('/bills/:id', (req, res) => res.json({ bill: ledger.getBill(req.shopId, Number(req.params.id)) }));
r.post('/bills/:id/payments', wrap(async (req, res) => {
  const amountPaise = toPaise(req.body.amount);
  const result = ledger.recordPayment(req.shopId, { billId: Number(req.params.id), amountPaise, method: req.body.method || 'cash', reference: 'manual' });
  for (const p of result.payments) await sendPaymentReceived(req.shopId, ledger.getBill(req.shopId, p.bill_id), p.amount_paise, req.body.method || 'cash');
  res.json(result);
}));
r.post('/bills/:id/resend', wrap(async (req, res) => {
  const bill = ledger.getBill(req.shopId, Number(req.params.id));
  let payUrl = null;
  if (bill.balance_paise > 0) payUrl = (await createPaymentLink(req.shopId, { billId: bill.id })).short_url;
  res.json(await sendReceipt(req.shopId, bill, { payUrl, walkinConsent: true }));
}));
r.post('/bills/:id/remind', wrap(async (req, res) => {
  const bill = ledger.getBill(req.shopId, Number(req.params.id));
  if (bill.kind !== 'credit' || bill.balance_paise <= 0) throw new AppError(400, 'Nothing pending on this bill');
  const link = await createPaymentLink(req.shopId, { billId: bill.id });
  const out = await sendReminder(req.shopId, bill, link.short_url);
  getDb().prepare("UPDATE bills SET last_reminder_at=datetime('now'), reminder_count=reminder_count+1 WHERE id=?").run(bill.id);
  res.json(out);
}));
r.post('/bills/:id/payment-link', wrap(async (req, res) => res.json({ link: await createPaymentLink(req.shopId, { billId: Number(req.params.id) }) })));

// ---------- Customers
r.get('/customers', (req, res) => res.json({ customers: ledger.listCustomers(req.shopId, req.query) }));
r.post('/customers', (req, res) => res.status(201).json({ customer: ledger.createCustomer(req.shopId, req.body || {}) }));
r.get('/customers/:id', (req, res) => res.json(ledger.customerDetail(req.shopId, Number(req.params.id))));
r.patch('/customers/:id', (req, res) => res.json({ customer: ledger.updateCustomer(req.shopId, Number(req.params.id), req.body || {}) }));
r.post('/customers/:id/payments', wrap(async (req, res) => {
  const result = ledger.recordPayment(req.shopId, { customerId: Number(req.params.id), amountPaise: toPaise(req.body.amount), method: req.body.method || 'cash', reference: 'manual' });
  for (const p of result.payments) await sendPaymentReceived(req.shopId, ledger.getBill(req.shopId, p.bill_id), p.amount_paise, req.body.method || 'cash');
  res.json(result);
}));
r.post('/customers/:id/payment-link', wrap(async (req, res) => res.json({ link: await createPaymentLink(req.shopId, { customerId: Number(req.params.id) }) })));

// ---------- Expenses
r.get('/expenses', (req, res) => res.json(ledger.listExpenses(req.shopId, req.query)));
r.post('/expenses', (req, res) => res.status(201).json({ expense: ledger.addExpense(req.shopId, { ...req.body, amountPaise: toPaise(req.body.amount) }) }));
r.delete('/expenses/:id', (req, res) => { ledger.deleteExpense(req.shopId, Number(req.params.id)); res.json({ ok: true }); });

// ---------- Reports
r.get('/dashboard', (req, res) => res.json(ledger.dashboard(req.shopId)));
r.get('/stats', (req, res) => res.json(ledger.periodStats(req.shopId, req.query.period || 'today')));
r.get('/transactions', (req, res) => res.json({ transactions: ledger.transactions(req.shopId, req.query) }));
r.get('/pending', (req, res) => res.json({ summary: ledger.outstandingSummary(req.shopId), bills: ledger.listBills(req.shopId, { status: 'open', kind: 'credit' }) }));

// ---------- Notifications
r.get('/notifications', (req, res) => {
  const rows = getDb().prepare('SELECT * FROM notifications WHERE shop_id=? ORDER BY created_at DESC, id DESC LIMIT 200').all(req.shopId);
  res.json({ notifications: rows, providers: { messaging: config.messaging.provider, payments: paymentProvider() } });
});
r.post('/notifications/read', (req, res) => {
  getDb().prepare("UPDATE notifications SET is_read=1 WHERE shop_id=? AND audience='shopkeeper'").run(req.shopId);
  res.json({ ok: true });
});
/** Manually trigger the reminder job (handy for demos) */
r.post('/reminders/run', wrap(async (req, res) => res.json(await runReminders(req.body?.now ? new Date(req.body.now) : new Date()))));

export default r;
export { notify };
