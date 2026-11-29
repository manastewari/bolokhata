// Customer-facing pages (no login): digital receipt, payment page, gateway webhook.
import express from 'express';
import { getBillByToken, getBill, AppError } from '../services/ledger.js';
import { getLinkByToken, handleWebhook, simulatedPaidEvent, signPayload, paymentProvider } from '../services/payments.js';
import { rupees, maskPhone } from '../services/billing.js';
import { fmtDate } from '../lib/time.js';
import { getDb } from '../db.js';

const r = express.Router();
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const STATUS = { PAID: ['PAID', '#15803d', '#dcfce7'], PARTIALLY_PAID: ['PARTIALLY PAID', '#b45309', '#fef3c7'], UNPAID: ['UNPAID', '#b91c1c', '#fee2e2'] };

const page = (title, body) => `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title><style>
body{font-family:system-ui,-apple-system,"Segoe UI",Roboto,"Noto Sans",sans-serif;background:#f6f5f2;margin:0;color:#1c1917}
.card{max-width:440px;margin:24px auto;background:#fff;border-radius:16px;padding:22px;box-shadow:0 1px 3px rgba(0,0,0,.08)}
h1{font-size:20px;margin:0}.muted{color:#78716c;font-size:13px}table{width:100%;border-collapse:collapse;margin:14px 0;font-size:14px}
td{padding:7px 0;border-bottom:1px solid #f0eeea}td.r{text-align:right;font-variant-numeric:tabular-nums}
.tot td{font-weight:700;font-size:16px;border:none}.badge{display:inline-block;padding:4px 10px;border-radius:999px;font-weight:700;font-size:12px;letter-spacing:.04em}
.btn{display:block;width:100%;box-sizing:border-box;text-align:center;background:#0f766e;color:#fff;border:0;border-radius:12px;padding:15px;font-size:17px;font-weight:700;text-decoration:none;margin-top:12px;cursor:pointer}
.sim{background:#fff7ed;border:1px dashed #f59e0b;color:#92400e;border-radius:10px;padding:10px;font-size:12px;margin-top:12px}
.brand{color:#0f766e;font-weight:800;font-size:13px;letter-spacing:.06em}
</style></head><body><div class="card">${body}<p class="muted" style="margin-top:18px;text-align:center"><span class="brand">BOLOKHATA</span> · digital khata</p></div></body></html>`;

function billHtml(bill, shop, extra = '') {
  const [label, fg, bg] = STATUS[bill.status];
  const rows = bill.items.map((i) => `<tr><td>${esc(i.name)}<div class="muted">${i.quantity}${i.unit ? ' ' + esc(i.unit) : ''} × ${rupees(i.unit_price_paise)}</div></td><td class="r">${rupees(i.line_total_paise)}</td></tr>`).join('');
  return `<h1>${esc(shop.shop_name)}</h1><div class="muted">${esc(shop.address || '')}</div>
  <div style="display:flex;justify-content:space-between;align-items:center;margin-top:14px">
    <div><b>Bill ${esc(bill.bill_no)}</b><div class="muted">${fmtDate(bill.created_at)} · ${esc(bill.customer_name || bill.walkin_name || 'Walk-in customer')} ${bill.customer_phone || bill.walkin_phone ? '· ' + maskPhone(bill.customer_phone || bill.walkin_phone) : ''}</div></div>
    <span class="badge" style="color:${fg};background:${bg}">${label}</span></div>
  <table>${rows}
  ${bill.discount_paise ? `<tr><td>Discount</td><td class="r">−${rupees(bill.discount_paise)}</td></tr>` : ''}
  <tr class="tot"><td>Total</td><td class="r">${rupees(bill.total_paise)}</td></tr>
  <tr><td>Paid</td><td class="r">${rupees(bill.paid_paise)}</td></tr>
  ${bill.balance_paise > 0 ? `<tr><td><b>Balance due</b>${bill.due_date ? `<div class="muted">by ${fmtDate(bill.due_date)}</div>` : ''}</td><td class="r"><b>${rupees(bill.balance_paise)}</b></td></tr>` : ''}
  </table>${extra}`;
}

r.get('/r/:token', (req, res, next) => {
  try {
    const bill = getBillByToken(req.params.token);
    const shop = getDb().prepare('SELECT * FROM shops WHERE id=?').get(bill.shop_id);
    const link = bill.balance_paise > 0 && getDb().prepare("SELECT token FROM payment_links WHERE bill_id=? AND status='created' ORDER BY id DESC").get(bill.id);
    res.type('html').send(page(`Bill ${bill.bill_no}`, billHtml(bill, shop, link ? `<a class="btn" href="/pay/${link.token}">Pay ${rupees(bill.balance_paise)}</a>` : '')));
  } catch (e) { next(e); }
});

r.get('/pay/:token', (req, res, next) => {
  try {
    const link = getLinkByToken(req.params.token);
    const db = getDb();
    const shop = db.prepare('SELECT * FROM shops WHERE id=?').get(link.shop_id);
    if (link.status !== 'created') {
      return res.type('html').send(page('Payment', `<h1>${esc(shop.shop_name)}</h1><p style="font-size:18px">${link.status === 'paid' ? '✅ This payment is complete. Thank you!' : 'This payment link is no longer active. Please ask the shop for a new one.'}</p>`));
    }
    let inner;
    if (link.bill_id) inner = billHtml(getBill(link.shop_id, link.bill_id), shop);
    else {
      const c = db.prepare('SELECT * FROM customers WHERE id=?').get(link.customer_id);
      inner = `<h1>${esc(shop.shop_name)}</h1><p>Pending dues for <b>${esc(c?.name)}</b></p><p style="font-size:28px;font-weight:800">${rupees(link.amount_paise)}</p>`;
    }
    const pay = link.provider === 'razorpay'
      ? `<a class="btn" href="${esc(link.short_url)}">Pay ${rupees(link.amount_paise)} with UPI / Card</a>`
      : `<form method="post" action="/pay/${esc(link.token)}/simulate"><button class="btn" name="method" value="upi">Pay ${rupees(link.amount_paise)} via UPI</button></form>
         <div class="sim"><b>SIMULATED PAYMENT GATEWAY</b> — prototype mode. No real money moves. Tapping the button sends a signed
         gateway callback to BoloKhata, which verifies it and updates the khata. Configure Razorpay keys for real payments.</div>`;
    res.type('html').send(page('Pay ' + shop.shop_name, inner + pay));
  } catch (e) { next(e); }
});

// Simulator: craft a Razorpay-shaped event, sign it, and push it through the real webhook handler
r.post('/pay/:token/simulate', express.urlencoded({ extended: false }), async (req, res, next) => {
  try {
    if (paymentProvider() !== 'simulated') throw new AppError(404, 'Not available');
    const link = getLinkByToken(req.params.token);
    if (link.status !== 'created') return res.redirect(`/pay/${link.token}`);
    const raw = Buffer.from(JSON.stringify(simulatedPaidEvent(link, req.body?.method === 'card' ? 'card' : 'upi')));
    const out = await handleWebhook(raw, signPayload(raw), 'simulated');
    if (!out.ok) throw new AppError(out.status, out.message);
    res.redirect(`/pay/${link.token}/done`);
  } catch (e) { next(e); }
});

r.get('/pay/:token/done', (req, res, next) => {
  try {
    const link = getLinkByToken(req.params.token);
    const shop = getDb().prepare('SELECT * FROM shops WHERE id=?').get(link.shop_id);
    const bill = link.bill_id ? getBill(link.shop_id, link.bill_id) : null;
    const msg = link.status === 'paid' ? '✅ Payment received. Your khata is updated and a receipt has been sent.' : '⏳ We are confirming your payment with the bank. This page will show PAID once verified.';
    res.type('html').send(page('Payment status', bill ? billHtml(bill, shop, `<p>${msg}</p>`) : `<h1>${esc(shop.shop_name)}</h1><p>${msg}</p>`));
  } catch (e) { next(e); }
});

// Real gateway webhook — raw body required for signature verification
r.post('/webhooks/razorpay', express.raw({ type: '*/*', limit: '1mb' }), async (req, res, next) => {
  try {
    const out = await handleWebhook(req.body, req.get('X-Razorpay-Signature'), 'razorpay');
    res.status(out.status).json({ ok: out.ok, message: out.message });
  } catch (e) { next(e); }
});

export default r;
