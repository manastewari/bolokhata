// Opt-in real OpenAI evaluation. Uses an in-memory ledger; never changes shop data.
// Run: npm run test:voice-live (uses API credits, requires OPENAI_API_KEY).
import assert from 'node:assert/strict';
import { config } from '../src/config.js';
import { initDb, closeDb, getDb } from '../src/db.js';
import { handleUtterance } from '../src/services/voice.js';
if (!config.openai.apiKey) throw new Error('Set OPENAI_API_KEY first');
config.ai.provider = 'openai';
config.payments.provider = 'simulated';
config.messaging.provider = 'simulated';
initDb(':memory:');
const shopId = Number(getDb().prepare('INSERT INTO shops (owner_name,shop_name,phone,password_hash) VALUES (?,?,?,?)').run('Test', 'Test Shop', '9000000042', 'not-used').lastInsertRowid);
let checks = 0;
async function turn(text, session = {}) {
  const out = await handleUtterance(shopId, { transcript: text, session });
  assert.equal(out.interpretation.source, 'openai');
  return out;
}
function check(label, result, total, count) {
  assert.equal(result.bill.total_paise, total * 100, label);
  assert.equal(result.bill.items.length, count, label);
  assert.equal(result.stage, 'confirm', label);
  checks++;
  console.log(JSON.stringify({ check: label, total, items: count, pass: true }));
}
try {
  let hindi;
  for (const [label, text] of [
    ['Hindi exact report', 'एक किलो राइस पचास रुपए और एक मैगी पैकेट चालीस रुपए।'],
    ['English', 'One kilo rice fifty rupees and one Maggi packet forty rupees.'],
    ['Hinglish', 'Ek kilo rice pachaas rupaye aur ek Maggi packet chaalis rupaye.'],
  ]) {
    const out = await turn(text);
    check(label, out, 90, 2);
    assert.equal(out.session.draft.items[0].quantity, 1);
    assert.equal(out.session.draft.items[1].unit, 'packet');
    if (label.startsWith('Hindi')) hindi = out;
  }
  const changed = await turn('राइस दो किलो कर दो', hindi.session);
  check('Hindi quantity correction', changed, 140, 2);
  const removed = await turn('हाँ, लेकिन मैगी हटा दो', changed.session);
  check('Hindi remove, not save', removed, 100, 1);
  const switched = await turn('rice ka rate sixty rupees per kilo kar do', removed.session);
  check('Switch language mid-bill', switched, 120, 1);
  const missing = await turn('दो किलो चावल');
  assert.equal(missing.stage, 'clarify');
  assert.ok(missing.session.pending.some((p) => p.code === 'missing_price'));
  const filled = await turn('पचास रुपये प्रति किलो', missing.session);
  check('Hindi missing-price answer', filled, 100, 1);
  const ambiguous = await turn('दो किलो चावल सौ रुपए');
  assert.equal(ambiguous.stage, 'clarify');
  assert.ok(ambiguous.session.pending.some((p) => p.code === 'ambiguous_price'));
  const total = await turn('सौ रुपये कुल है, प्रति किलो नहीं', ambiguous.session);
  check('Total versus unit price clarification', total, 100, 1);
  const fraction = await turn('आधा किलो चीनी चालीस रुपए किलो और दो मैगी बीस रुपए प्रत्येक');
  check('Fractional quantity and each price', fraction, 60, 2);
  const converted = await turn('पांच सौ ग्राम चावल साठ रुपये प्रति किलो');
  check('Grams with per-kilo rate', converted, 30, 1);
  assert.equal(getDb().prepare('SELECT COUNT(*) n FROM bills').get().n, 0);
  console.log(JSON.stringify({ passed: checks, savedBills: 0 }));
} finally { closeDb(); }
