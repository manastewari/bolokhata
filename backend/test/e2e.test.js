process.env.NODE_ENV = 'test';
process.env.ANTHROPIC_API_KEY = '';
process.env.WISPR_API_KEY = '';
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { initDb, getDb, sqlTime } from '../src/db.js';
import { createApp } from '../src/app.js';
import { runReminders } from '../src/services/scheduler.js';
import { computeBill } from '../src/services/billing.js';
import { signPayload } from '../src/services/payments.js';
import { config } from '../src/config.js';

let app, auth;
const S = { session: {} };
const turn = async (transcript) => {
  const res = await request(app).post('/api/voice/turn').set(auth).send({ transcript, session: S.session });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  S.session = res.body.session || {};
  return res.body;
};

before(async () => {
  config.ai.provider = 'rules';
  initDb(':memory:');
  app = createApp();
  const res = await request(app).post('/api/auth/register').send({ owner_name: 'Ankit Sharma', shop_name: 'Sharma Kirana', phone: '98450 12345', password: 'secret123', upi_id: 'sharma@upi' });
  assert.equal(res.status, 201);
  auth = { Authorization: 'Bearer ' + res.body.token };
});

test('billing engine never invents prices and asks about ambiguity', () => {
  const c = computeBill({ kind: 'walkin', items: [
    { name: 'rice', quantity: 2, unit: 'kg', unit_price: 60, price_basis: 'per_unit' },
    { name: 'dal', quantity: 2, unit: 'kg', unit_price: 200, price_basis: 'unknown' },
    { name: 'eggs', quantity: 6, unit: null, unit_price: null, line_total: null },
    { name: 'milk', quantity: null, unit_price: 56, price_basis: 'per_unit' },
  ] });
  assert.equal(c.complete, false);
  assert.deepEqual(c.problems.map((p) => p.code).sort(), ['ambiguous_price', 'missing_price', 'missing_quantity']);
  assert.equal(c.items[0].line_total_paise, 12000);
  assert.equal(c.total_paise, 12000); // only the fully known line is counted
});

test('login works and rejects bad password', async () => {
  assert.equal((await request(app).post('/api/auth/login').send({ phone: '9845012345', password: 'nope' })).status, 401);
  assert.equal((await request(app).post('/api/auth/login').send({ phone: '+91 9845012345', password: 'secret123' })).status, 200);
  assert.equal((await request(app).get('/api/dashboard')).status, 401);
});

test('walk-in voice bill: clarify ambiguous price → confirm → saved PAID, receipt queued', async () => {
  let r = await turn('2 kg rice 60 per kg and 2 kg dal 200 rupees, UPI');
  assert.equal(r.stage, 'clarify');
  assert.match(r.reply, /dal/i);
  r = await turn('total');
  assert.equal(r.stage, 'confirm');
  assert.equal(r.bill.total_paise, 12000 + 20000);
  r = await turn('maggi 3 packet 14 each');
  assert.equal(r.bill.total_paise, 32000 + 4200);
  r = await turn('remove maggi');
  assert.equal(r.bill.total_paise, 32000);
  const res = await request(app).post('/api/voice/turn').set(auth).send({ transcript: 'confirm', session: S.session, walkin_consent: true });
  assert.equal(res.body.stage, 'saved', JSON.stringify(res.body));
  assert.equal(res.body.saved_bill.status, 'PAID');
  assert.equal(res.body.saved_bill.kind, 'walkin');
  assert.match(res.body.upi_intent, /^upi:\/\/pay\?pa=sharma%40upi.*am=320\.00/);
  S.session = {};
});

test('credit bill for new customer asks for phone, sets 7-day due date', async () => {
  let r = await turn('Ramesh ke liye do kilo chawal 50 rupaye kilo aur 1 litre tel 180 rupees, udhaar mein likho');
  assert.equal(r.stage, 'clarify');
  assert.match(r.reply, /Ramesh/);
  r = await turn('9876543210');
  assert.equal(r.stage, 'confirm', JSON.stringify(r));
  assert.equal(r.bill.total_paise, 28000);
  r = await turn('haan');
  assert.equal(r.stage, 'saved', JSON.stringify(r));
  const b = r.saved_bill;
  assert.equal(b.status, 'UNPAID');
  assert.equal(b.kind, 'credit');
  assert.ok(r.pay_url.includes('/pay/'));
  const days = (new Date(b.due_date + 'Z') - new Date(b.created_at + 'Z')) / 86400000;
  assert.equal(Math.round(days), 7);
  // Customer was created; ask balance by voice
  r = await turn('How much does Ramesh owe me?');
  assert.match(r.reply, /₹280/);
});

test('partial cash payment by voice, then online payment via signed webhook settles & stops reminders', async () => {
  let r = await turn('Ramesh ne 100 rupaye diye');
  assert.equal(r.stage, 'confirm_action');
  r = await turn('confirm');
  assert.equal(r.stage, 'done', JSON.stringify(r));
  let cust = (await request(app).get('/api/customers').set(auth)).body.customers.find((c) => c.name === 'Ramesh');
  assert.equal(cust.balance_paise, 18000);
  const bill = (await request(app).get(`/api/bills?customer_id=${cust.id}`).set(auth)).body.bills[0];
  assert.equal(bill.status, 'PARTIALLY_PAID');

  // Overpay by voice is refused
  r = await turn('Ramesh ne 5000 diye');
  assert.equal(r.stage, 'clarify');
  S.session = {};

  // Move bill to its 7th day and run reminders at 11:00 IST
  getDb().prepare('UPDATE bills SET due_date = ? WHERE id = ?').run(sqlTime(new Date(Date.now() - 3600000)), bill.id);
  const at11 = new Date(); at11.setUTCHours(5, 30, 0, 0);
  const rem = await runReminders(at11);
  assert.equal(rem.sent, 1);
  const notes = (await request(app).get('/api/notifications').set(auth)).body.notifications;
  const custRem = notes.find((n) => n.type === 'reminder' && n.audience === 'customer');
  const shopRem = notes.find((n) => n.type === 'reminder' && n.audience === 'shopkeeper');
  assert.ok(custRem && shopRem);
  assert.equal(custRem.status, 'simulated');
  assert.match(custRem.body, /₹180/);
  const tok = custRem.body.match(/\/pay\/([\w-]+)/)[1];

  // Forged webhook rejected
  const link = getDb().prepare('SELECT * FROM payment_links WHERE token=?').get(tok);
  const evt = { id: 'evt_test1', event: 'payment_link.paid', payload: { payment_link: { entity: { id: 'plink_x', reference_id: tok, amount_paid: link.amount_paise } }, payment: { entity: { id: 'pay_test1', amount: link.amount_paise, method: 'upi' } } } };
  const raw = JSON.stringify(evt);
  let w = await request(app).post('/webhooks/razorpay').set('Content-Type', 'application/json').set('X-Razorpay-Signature', 'bad').send(raw);
  assert.equal(w.status, 401);
  const custId = cust.id;
  cust = (await request(app).get(`/api/customers/${custId}`).set(auth)).body;
  assert.equal(cust.balance_paise, 18000);

  // Valid signature settles
  const evt2 = { ...evt, id: 'evt_test2' };
  const raw2 = JSON.stringify(evt2);
  w = await request(app).post('/webhooks/razorpay').set('Content-Type', 'application/json').set('X-Razorpay-Signature', signPayload(raw2)).send(raw2);
  assert.equal(w.status, 200, JSON.stringify(w.body));
  // Retry with same payment id is idempotent
  const evt3 = { ...evt, id: 'evt_test3' };
  const raw3 = JSON.stringify(evt3);
  w = await request(app).post('/webhooks/razorpay').set('Content-Type', 'application/json').set('X-Razorpay-Signature', signPayload(raw3)).send(raw3);
  assert.equal(w.status, 200);
  cust = (await request(app).get(`/api/customers/${custId}`).set(auth)).body;
  assert.equal(cust.balance_paise, 0);
  assert.equal(cust.bills[0].status, 'PAID');

  // No more reminders for a settled bill
  getDb().prepare('UPDATE bills SET last_reminder_at = NULL').run();
  assert.equal((await runReminders(at11)).sent, 0);

  const paidNotes = (await request(app).get('/api/notifications').set(auth)).body.notifications.filter((n) => n.type === 'payment_received');
  assert.ok(paidNotes.some((n) => n.audience === 'customer') && paidNotes.some((n) => n.audience === 'shopkeeper'));
});

test('simulated payment page flow works end to end', async () => {
  let r = await turn('Suresh ke liye 5 packet biscuit 10 each udhaar');
  r = await turn('9123456780');
  r = await turn('confirm');
  assert.equal(r.stage, 'saved');
  const tok = r.pay_url.split('/pay/')[1];
  const page = await request(app).get('/pay/' + tok);
  assert.match(page.text, /SIMULATED PAYMENT GATEWAY/);
  const sim = await request(app).post(`/pay/${tok}/simulate`).type('form').send({ method: 'upi' });
  assert.equal(sim.status, 302);
  const bill = (await request(app).get('/api/bills/' + r.saved_bill.id).set(auth)).body.bill;
  assert.equal(bill.status, 'PAID');
  const receipt = await request(app).get('/r/' + bill.public_token);
  assert.match(receipt.text, /PAID/);
});

test('dashboard does not double count credit collections as sales', async () => {
  const d = (await request(app).get('/api/dashboard').set(auth)).body;
  // Sales: walk-in 320 + Ramesh 280 + Suresh 50 = 650
  assert.equal(d.today.sales_paise, 65000);
  // Collections: 320 (walk-in) + 100 cash + 180 online + 50 online = 650
  assert.equal(d.today.collections_paise, 65000);
  assert.equal(d.outstanding.outstanding_paise, 0);
  const q = await turn('What were my total sales today?');
  assert.match(q.reply, /₹650/);
});

test('expense by voice is categorised and reported', async () => {
  let r = await turn('bijli bill 1200 rupaye diya');
  assert.equal(r.stage, 'confirm_action');
  assert.equal(r.action.category, 'electricity');
  r = await turn('haan');
  assert.equal(r.stage, 'done');
  r = await turn('chai ka kharcha');
  assert.equal(r.stage, 'clarify');
  r = await turn('40');
  assert.equal(r.stage, 'confirm_action');
  r = await turn('ok');
  assert.equal(r.expense.category, 'food_tea');
  const e = (await request(app).get('/api/expenses?period=today').set(auth)).body;
  assert.equal(e.total_paise, 124000);
  r = await turn('aaj kitna kharcha hua');
  assert.match(r.reply, /₹1,240/);
});

test('hindi replies', async () => {
  const res = await request(app).post('/api/voice/turn').set(auth).send({ transcript: '3 kg aloo', session: {}, lang: 'hi' });
  assert.match(res.body.reply, /दाम/);
});

test('checklist: unticked items are not billed; new item line is not mistaken for an answer', async () => {
  S.session = {};
  let r = await turn('5 eggs');
  assert.equal(r.stage, 'clarify');
  r = await turn('2 kg sugar 45 per kg');
  const eggs = r.bill.items.find((i) => i.name === 'eggs');
  assert.equal(eggs.unit_price_paise, null); // 45 was NOT assigned to eggs
  assert.equal(r.bill.items.length, 2);
  assert.equal(r.bill.items_complete, false);
  // untick eggs → bill is complete with only sugar
  const draft = { ...S.session.draft, items: S.session.draft.items.map((i) => (i.name === 'eggs' ? { ...i, excluded: true } : i)) };
  const prev = await request(app).post('/api/bills/preview').set(auth).send({ draft });
  assert.equal(prev.body.total_paise, 9000);
  assert.equal(prev.body.items_complete, true);
  // add to an existing customer's account
  const cust = (await request(app).get('/api/customers').set(auth)).body.customers[0];
  const saved = await request(app).post('/api/bills').set(auth).send({ draft: { ...draft, kind: 'credit', customer: { id: cust.id, name: cust.name } } });
  assert.equal(saved.status, 201, JSON.stringify(saved.body));
  assert.equal(saved.body.saved_bill.items.length, 1);
  assert.equal(saved.body.saved_bill.total_paise, 9000);
  assert.equal(saved.body.saved_bill.customer_id, cust.id);
  const qr = await request(app).post('/api/bills/upi-qr').set(auth).send({ amount_paise: 9000 });
  assert.match(qr.body.svg, /<svg/);
  S.session = {};
});
