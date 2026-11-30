import { test, before, beforeEach, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { config } from '../src/config.js';
import { initDb, closeDb, getDb } from '../src/db.js';
import { handleUtterance } from '../src/services/voice.js';
import { interpret } from '../src/services/aiExtractor.js';

const originalFetch = globalThis.fetch;
let responses, sent, shopId;
const rice = { name: 'rice', quantity: 1, unit: 'kg', unit_price: 50, line_total: null, price_basis: 'per_unit' };
const maggi = { name: 'Maggi', quantity: 1, unit: 'packet', unit_price: 40, line_total: null, price_basis: 'per_unit' };
const create = { intent: 'create_bill', detected_language: 'hi', bill_update: { add_items: [rice, maggi] } };

// Fill nullable keys as the strict API contract requires, without inventing values.
function complete(schema, value) {
  if (value == null) return null;
  if (schema.properties) return Object.fromEntries(Object.entries(schema.properties).map(([k, s]) => [k, complete(s, value[k])]));
  if (schema.items) return value.map((item) => complete(schema.items, item));
  return value;
}
before(() => {
  config.ai.provider = 'openai';
  config.openai.apiKey = 'mock-key';
  config.payments.provider = 'simulated';
  config.messaging.provider = 'simulated';
  initDb(':memory:');
  shopId = Number(getDb().prepare('INSERT INTO shops (owner_name,shop_name,phone,password_hash) VALUES (?,?,?,?)')
    .run('Test', 'Test Shop', '9000000042', 'not-used').lastInsertRowid);
});
beforeEach(() => {
  responses = []; sent = [];
  globalThis.fetch = async (url, options) => {
    const body = JSON.parse(options.body);
    sent.push(body);
    assert.equal(url, config.ai.openaiUrl);
    assert.equal(options.headers.Authorization, 'Bearer mock-key');
    const next = responses.shift();
    if (next instanceof Error) throw next;
    if (next?.raw) return { ok: next.ok ?? true, status: next.status ?? 200, json: async () => next.raw };
    const payload = complete(body.tools[0].parameters, next);
    return { ok: true, status: 200, json: async () => ({ status: 'completed', output: [{ type: 'function_call', name: 'record_interpretation', arguments: JSON.stringify(payload) }] }) };
  };
});
afterEach(() => { globalThis.fetch = originalFetch; });
after(closeDb);

test('strict interpretation produces two bill lines and 90 rupees; edits preserve existing prices', async () => {
  responses.push(create);
  const first = await handleUtterance(shopId, { transcript: 'एक किलो राइस पचास रुपए और एक मैगी पैकेट चालीस रुपए।' });
  assert.equal(first.interpretation.source, 'openai');
  assert.equal(first.bill.items.length, 2);
  assert.equal(first.bill.total_paise, 9000);
  assert.equal(first.stage, 'confirm');
  assert.equal(getDb().prepare('SELECT COUNT(*) n FROM bills').get().n, 0);
  assert.equal(sent[0].store, false);
  assert.equal(sent[0].tools[0].strict, true);
  responses.push({ intent: 'update_bill', bill_update: { update_items: [{ name: 'rice', quantity: 2 }] } });
  const updated = await handleUtterance(shopId, { transcript: 'राइस दो किलो कर दो', session: first.session });
  assert.equal(updated.bill.items.length, 2);
  assert.equal(updated.bill.total_paise, 14000);
  assert.equal(updated.session.draft.items[0].unit_price, 50);
  responses.push({ intent: 'update_bill', bill_update: { remove_items: ['Maggi'] } });
  const removed = await handleUtterance(shopId, { transcript: 'हाँ, लेकिन मैगी हटा दो', session: updated.session });
  assert.equal(removed.bill.items.length, 1);
  assert.equal(removed.bill.total_paise, 10000);
  assert.equal(removed.stage, 'confirm');
  assert.equal(getDb().prepare('SELECT COUNT(*) n FROM bills').get().n, 0);
});

test('missing and ambiguous prices require clarification and use pending question context', async () => {
  responses.push({ intent: 'create_bill', bill_update: { add_items: [{ ...rice, quantity: 2, unit_price: null, price_basis: 'unknown' }] } });
  const missing = await handleUtterance(shopId, { transcript: 'दो किलो चावल' });
  assert.equal(missing.stage, 'clarify');
  responses.push({ intent: 'update_bill', bill_update: { update_items: [{ name: 'rice', unit_price: 50, price_basis: 'per_unit' }] } });
  const priced = await handleUtterance(shopId, { transcript: 'पचास रुपये प्रति किलो', session: missing.session });
  assert.equal(priced.bill.total_paise, 10000);
  assert.match(sent[1].input[1].content, /missing_price/);
  responses.push({ intent: 'create_bill', bill_update: { add_items: [{ ...rice, quantity: 2, price_basis: 'unknown' }] } });
  const ambiguous = await handleUtterance(shopId, { transcript: 'दो किलो चावल पचास रुपये' });
  assert.equal(ambiguous.stage, 'clarify');
  assert.equal(ambiguous.session.pending[0].code, 'ambiguous_price');
});

test('pending action context is included, and yes-with-a-correction never saves an expense', async () => {
  responses.push({ intent: 'add_expense', expense: { description: 'bijli', amount: 1200, category: 'electricity', method: 'cash' } });
  const proposed = await handleUtterance(shopId, { transcript: 'बिजली का बिल बारह सौ दिया' });
  responses.push({ intent: 'add_expense', expense: { amount: 1500 } });
  const corrected = await handleUtterance(shopId, { transcript: 'हाँ लेकिन पंद्रह सौ करो', session: proposed.session });
  assert.equal(corrected.stage, 'confirm_action');
  assert.equal(corrected.action.amount, 1500);
  assert.match(sent[1].input[1].content, /PENDING_ACTION: .*add_expense/);
  assert.equal(getDb().prepare('SELECT COUNT(*) n FROM expenses').get().n, 0);
});

test('provider failure, refusal, truncated and malformed output cannot silently fall back to rules', async () => {
  for (const bad of [
    { ok: false, status: 401, raw: { error: { message: 'mock-key secret upstream error' } } },
    { raw: { status: 'incomplete', output: [] } },
    { raw: { status: 'completed', output: [{ type: 'message', content: [{ type: 'refusal' }] }] } },
    { raw: { status: 'completed', output: [{ type: 'function_call', name: 'record_interpretation', arguments: '{"intent":"create_bill"}' }] } },
    new DOMException('timeout', 'TimeoutError'),
  ]) {
    responses.push(bad);
    await assert.rejects(interpret('one rice 50 cash'), (err) => {
      assert.equal(err.code, 'AI_UNDERSTANDING_FAILED');
      assert.ok(!err.message.includes('mock-key'));
      return true;
    });
  }
});
