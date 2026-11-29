/**
 * Outbound SMS / WhatsApp. Real delivery via Twilio when TWILIO_* env vars are set; otherwise a
 * clearly labelled SIMULATED provider that only writes to the notifications outbox (visible in the
 * app's Notifications screen). Customer messages require consent.
 */
import { getDb } from '../db.js';
import { config } from '../config.js';
import { t } from '../lib/i18n.js';
import { rupees } from './billing.js';
import { fmtDate } from '../lib/time.js';

async function twilioSend(channel, to, body) {
  const from = channel === 'whatsapp' ? `whatsapp:${config.messaging.whatsappFrom}` : config.messaging.smsFrom;
  const dest = channel === 'whatsapp' ? `whatsapp:+91${to}` : `+91${to}`;
  const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${config.messaging.twilioSid}/Messages.json`, {
    method: 'POST',
    headers: {
      Authorization: 'Basic ' + Buffer.from(`${config.messaging.twilioSid}:${config.messaging.twilioToken}`).toString('base64'),
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({ To: dest, From: from, Body: body }),
    signal: AbortSignal.timeout(15000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || `Twilio ${res.status}`);
  return data.sid;
}

/**
 * @param {object} n { shopId, audience, channel?, to?, type, body, billId?, customerId?, consent? }
 */
export async function notify(n) {
  const db = getDb();
  const shop = db.prepare('SELECT receipt_channel FROM shops WHERE id = ?').get(n.shopId);
  const channel = n.audience === 'shopkeeper' && !n.to ? 'in_app' : (n.channel || shop?.receipt_channel || 'whatsapp');
  let status, ref = null, error = null;

  if (n.audience === 'customer' && !n.consent) status = 'skipped_no_consent';
  else if (n.audience === 'customer' && !n.to) { status = 'failed'; error = 'No mobile number'; }
  else if (channel === 'in_app') status = 'sent';
  else if (config.messaging.provider === 'twilio') {
    try { ref = await twilioSend(channel, n.to, n.body); status = 'sent'; } catch (e) { status = 'failed'; error = e.message; }
  } else status = 'simulated';

  const info = db.prepare(`INSERT INTO notifications (shop_id, audience, channel, to_phone, type, bill_id, customer_id, body, status, provider_ref, error)
    VALUES (?,?,?,?,?,?,?,?,?,?,?)`).run(n.shopId, n.audience, channel, n.to || null, n.type, n.billId || null, n.customerId || null, n.body, status, ref, error);
  return { id: info.lastInsertRowid, status, channel };
}

const itemLines = (bill) => bill.items.map((i) => `• ${i.name} ${fmtQty(i.quantity)}${i.unit ? ' ' + i.unit : ''} × ${rupees(i.unit_price_paise)} = ${rupees(i.line_total_paise)}`).join('\n');
const fmtQty = (q) => (Number.isInteger(q) ? q : Number(q).toFixed(2).replace(/\.?0+$/, ''));

export function receiptUrl(bill) { return `${config.publicBaseUrl}/r/${bill.public_token}`; }

function shopOf(shopId) { return getDb().prepare('SELECT * FROM shops WHERE id = ?').get(shopId); }

export function receiptText(shop, bill, payUrl, lang = shop.ui_language) {
  const due = bill.kind === 'credit' && bill.balance_paise > 0
    ? t(lang, 'm_receipt_due', { balance: rupees(bill.balance_paise), date: fmtDate(bill.due_date), pay: payUrl || '' }).replace(/ (Pay|भुगतान): $/, '')
    : '';
  return t(lang, 'm_receipt', {
    shop: shop.shop_name, no: bill.bill_no, date: fmtDate(bill.created_at), lines: itemLines(bill),
    total: rupees(bill.total_paise), paid: rupees(bill.paid_paise), status: t(lang, 'status_' + bill.status), due, link: receiptUrl(bill),
  });
}

/** Send the digital receipt for a bill to the customer (registered or walk-in number). */
export async function sendReceipt(shopId, bill, { payUrl, walkinConsent } = {}) {
  const shop = shopOf(shopId);
  const to = bill.customer_phone || bill.walkin_phone;
  const consent = bill.customer_id ? !!bill.notify_consent : !!walkinConsent;
  if (!to) return null;
  return notify({ shopId, audience: 'customer', to, type: 'receipt', billId: bill.id, customerId: bill.customer_id, consent, body: receiptText(shop, bill, payUrl) });
}

export async function sendReminder(shopId, bill, payUrl) {
  const shop = shopOf(shopId);
  const lang = shop.ui_language;
  const consent = !!bill.notify_consent;
  const c = await notify({
    shopId, audience: 'customer', to: bill.customer_phone, type: 'reminder', billId: bill.id, customerId: bill.customer_id, consent,
    body: t(lang, 'm_reminder_customer', { name: bill.customer_name, amount: rupees(bill.balance_paise), no: bill.bill_no, shop: shop.shop_name, date: fmtDate(bill.due_date), lines: itemLines(bill), pay: payUrl }),
  });
  const s = await notify({
    shopId, audience: 'shopkeeper', type: 'reminder', billId: bill.id, customerId: bill.customer_id, consent: true,
    body: t(lang, 'm_reminder_shop', { name: bill.customer_name, amount: rupees(bill.balance_paise), no: bill.bill_no, date: fmtDate(bill.due_date), consent: consent ? '' : t(lang, 'm_reminder_shop_noconsent') }),
  });
  return { customer: c, shopkeeper: s };
}

/** After a payment: tell both parties, and send the updated receipt to the customer. */
export async function sendPaymentReceived(shopId, bill, amountPaise, method) {
  const shop = shopOf(shopId);
  const lang = shop.ui_language;
  const name = bill.customer_name || bill.walkin_name || 'Customer';
  const out = [];
  out.push(await notify({
    shopId, audience: 'customer', to: bill.customer_phone || bill.walkin_phone, type: 'payment_received', billId: bill.id, customerId: bill.customer_id, consent: !!bill.notify_consent,
    body: t(lang, 'm_paid_customer', { name, amount: rupees(amountPaise), shop: shop.shop_name, no: bill.bill_no, status: t(lang, 'status_' + bill.status), link: receiptUrl(bill) }),
  }));
  if (bill.customer_phone || bill.walkin_phone) {
    let payUrl = null;
    if (bill.balance_paise > 0) {
      const { createPaymentLink } = await import('./payments.js'); // lazy: avoids a circular import
      payUrl = (await createPaymentLink(shopId, { billId: bill.id })).short_url;
    }
    out.push(await sendReceipt(shopId, bill, { payUrl }));
  }
  if (shop.notify_shopkeeper) out.push(await notify({
    shopId, audience: 'shopkeeper', type: 'payment_received', billId: bill.id, customerId: bill.customer_id, consent: true,
    body: t(lang, 'm_paid_shop', { name, amount: rupees(amountPaise), method: String(method).toUpperCase(), no: bill.bill_no, status: t(lang, 'status_' + bill.status) }),
  }));
  return out;
}
