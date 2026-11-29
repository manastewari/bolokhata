/**
 * Payment gateway integration.
 *  - Real: Razorpay Payment Links (UPI/cards/netbanking) + signed webhooks (X-Razorpay-Signature).
 *  - Simulated (default for the prototype): a hosted /pay/:token page with a "Simulate UPI payment"
 *    button. The simulator produces a Razorpay-shaped `payment_link.paid` event, signs it with the
 *    webhook secret and feeds it through the SAME signature-verification + settlement code path.
 * Balances only change after a verified callback.
 */
import crypto from 'node:crypto';
import { getDb } from '../db.js';
import { config } from '../config.js';
import { token, recordPayment, getBill, AppError } from './ledger.js';
import { sendPaymentReceived, notify } from './messaging.js';
import { rupees } from './billing.js';

export const paymentProvider = () => config.payments.provider;

export function signPayload(rawBody) {
  return crypto.createHmac('sha256', config.payments.webhookSecret).update(rawBody).digest('hex');
}

export function verifySignature(rawBody, signature) {
  if (!signature) return false;
  const expected = Buffer.from(signPayload(rawBody));
  const given = Buffer.from(String(signature));
  return expected.length === given.length && crypto.timingSafeEqual(expected, given);
}

/** Create (or reuse an open) payment link for a bill's balance or a customer's total balance. */
export async function createPaymentLink(shopId, { billId, customerId }) {
  const db = getDb();
  let amount, bill = null, customer;
  if (billId) {
    bill = getBill(shopId, billId);
    if (bill.balance_paise <= 0) throw new AppError(400, 'Bill is already paid');
    amount = bill.balance_paise;
    customerId = bill.customer_id;
  } else if (customerId) {
    amount = db.prepare("SELECT COALESCE(SUM(total_paise-paid_paise),0) AS v FROM bills WHERE shop_id=? AND customer_id=? AND status!='PAID'").get(shopId, customerId).v;
    if (amount <= 0) throw new AppError(400, 'Customer has nothing pending');
  } else throw new AppError(400, 'billId or customerId required');
  customer = customerId ? db.prepare('SELECT * FROM customers WHERE id=? AND shop_id=?').get(customerId, shopId) : null;

  const existing = db.prepare(`SELECT * FROM payment_links WHERE shop_id=? AND status='created' AND amount_paise=? AND ${billId ? 'bill_id=?' : 'bill_id IS NULL AND customer_id=?'}`).get(shopId, amount, billId || customerId);
  if (existing) return existing;
  // Amount changed (e.g. partial cash payment) → retire older open links
  db.prepare(`UPDATE payment_links SET status='expired' WHERE shop_id=? AND status='created' AND ${billId ? 'bill_id=?' : 'bill_id IS NULL AND customer_id=?'}`).run(shopId, billId || customerId);

  const tok = token(12);
  let providerLinkId = null;
  let shortUrl = `${config.publicBaseUrl}/pay/${tok}`;
  const shop = db.prepare('SELECT * FROM shops WHERE id=?').get(shopId);

  if (config.payments.provider === 'razorpay') {
    const res = await fetch('https://api.razorpay.com/v1/payment_links', {
      method: 'POST',
      headers: {
        Authorization: 'Basic ' + Buffer.from(`${config.payments.razorpayKeyId}:${config.payments.razorpayKeySecret}`).toString('base64'),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        amount, currency: 'INR', accept_partial: false,
        description: bill ? `${shop.shop_name} – Bill ${bill.bill_no}` : `${shop.shop_name} – Pending dues`,
        reference_id: tok,
        customer: customer ? { name: customer.name, contact: '+91' + customer.phone } : undefined,
        notify: { sms: false, email: false }, // BoloKhata sends its own consented messages
        reminder_enable: false,
        notes: { shop_id: String(shopId), bill_id: bill ? String(bill.id) : '', customer_id: customerId ? String(customerId) : '', link_token: tok },
        callback_url: `${config.publicBaseUrl}/pay/${tok}/done`, callback_method: 'get',
      }),
      signal: AbortSignal.timeout(15000),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new AppError(502, 'Razorpay: ' + (data.error?.description || res.status));
    providerLinkId = data.id; shortUrl = data.short_url;
  }

  const info = db.prepare('INSERT INTO payment_links (shop_id, customer_id, bill_id, amount_paise, provider, provider_link_id, token, short_url) VALUES (?,?,?,?,?,?,?,?)')
    .run(shopId, customerId || null, billId || null, amount, config.payments.provider, providerLinkId, tok, shortUrl);
  return db.prepare('SELECT * FROM payment_links WHERE id=?').get(info.lastInsertRowid);
}

export function getLinkByToken(tok) {
  const l = getDb().prepare('SELECT * FROM payment_links WHERE token=?').get(tok);
  if (!l) throw new AppError(404, 'Payment link not found');
  return l;
}

/** Build a Razorpay-shaped paid event for the simulator */
export function simulatedPaidEvent(link, method = 'upi') {
  const payId = 'pay_SIM' + crypto.randomBytes(7).toString('hex');
  return {
    entity: 'event', event: 'payment_link.paid', id: 'evt_SIM' + crypto.randomBytes(6).toString('hex'), created_at: Math.floor(Date.now() / 1000),
    payload: {
      payment_link: { entity: { id: link.provider_link_id || 'plink_SIM' + link.id, reference_id: link.token, amount: link.amount_paise, amount_paid: link.amount_paise, status: 'paid', notes: { link_token: link.token } } },
      payment: { entity: { id: payId, amount: link.amount_paise, currency: 'INR', status: 'captured', method, vpa: method === 'upi' ? 'customer@upi' : undefined } },
    },
  };
}

/**
 * Handle a gateway webhook. rawBody must be the exact bytes received.
 * @returns {{ ok: boolean, status: number, message: string }}
 */
export async function handleWebhook(rawBody, signature, provider = 'razorpay') {
  const db = getDb();
  const ok = verifySignature(rawBody, signature);
  let evt;
  try { evt = JSON.parse(rawBody.toString('utf8')); } catch { return { ok: false, status: 400, message: 'Invalid JSON' }; }
  try {
    db.prepare('INSERT INTO webhook_events (provider, event_id, payload, verified) VALUES (?,?,?,?)').run(provider, evt.id || null, rawBody.toString('utf8').slice(0, 20000), ok ? 1 : 0);
  } catch (e) {
    if (String(e.message).includes('UNIQUE')) return { ok: true, status: 200, message: 'Duplicate event ignored' };
    throw e;
  }
  if (!ok) return { ok: false, status: 401, message: 'Invalid signature' };
  if (evt.event !== 'payment_link.paid') return { ok: true, status: 200, message: 'Ignored event ' + evt.event };

  const pl = evt.payload?.payment_link?.entity || {};
  const pay = evt.payload?.payment?.entity || {};
  const tok = pl.reference_id || pl.notes?.link_token;
  const link = db.prepare('SELECT * FROM payment_links WHERE token=?').get(tok);
  if (!link) return { ok: false, status: 404, message: 'Unknown payment link' };
  const amount = Number(pay.amount || pl.amount_paid);
  if (!(amount > 0)) return { ok: false, status: 400, message: 'No amount' };

  const result = recordPayment(link.shop_id, {
    customerId: link.customer_id, billId: link.bill_id, amountPaise: amount,
    method: pay.method === 'upi' ? 'upi' : 'online', reference: `${link.provider}:${pl.id || ''}`, gatewayPaymentId: pay.id,
  });
  if (result.duplicate) return { ok: true, status: 200, message: 'Payment already recorded' };
  db.prepare("UPDATE payment_links SET status='paid' WHERE id=?").run(link.id);

  for (const p of result.payments) {
    const bill = getBill(link.shop_id, p.bill_id);
    await sendPaymentReceived(link.shop_id, bill, p.amount_paise, pay.method || 'upi');
  }
  if (result.unallocated_paise > 0) {
    await notify({ shopId: link.shop_id, audience: 'shopkeeper', type: 'info', customerId: link.customer_id, consent: true,
      body: `Extra ${rupees(result.unallocated_paise)} received online with nothing pending against it (payment ${pay.id}). Please refund or keep as advance.` });
  }
  return { ok: true, status: 200, message: 'Payment recorded' };
}
