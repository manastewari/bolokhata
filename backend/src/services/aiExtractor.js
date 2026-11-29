/**
 * AI intent + entity extraction. Uses Claude (Anthropic Messages API, forced tool call → strict JSON).
 * The model ONLY structures what was said. It must leave unknown values null; the deterministic
 * billing engine computes totals and asks clarification questions. Falls back to the rule parser
 * when no key is configured or the call fails.
 */
import { config } from '../config.js';
import { ruleInterpret } from './ruleParser.js';

const ITEM_SCHEMA = {
  type: 'object',
  properties: {
    name: { type: 'string', description: 'Item name as spoken, short (e.g. "rice", "Maggi", "toor dal"). Keep the shopkeeper\'s word; Latin script preferred.' },
    quantity: { type: ['number', 'null'], description: 'Spoken quantity. null if not said. Convert number words (do=2, dedh=1.5, aadha=0.5, dhai=2.5, paav=0.25).' },
    unit: { type: ['string', 'null'], description: 'kg, g, litre, ml, packet, pc, dozen, bottle, box, bag… or null' },
    unit_price: { type: ['number', 'null'], description: 'Price per one unit in rupees, ONLY if spoken.' },
    line_total: { type: ['number', 'null'], description: 'Total price for this line in rupees, ONLY if spoken.' },
    price_basis: { type: 'string', enum: ['per_unit', 'total', 'unknown'], description: 'per_unit if the price is clearly per unit (each/per/har/kilo ka/rate/bhav/wala), total if clearly for the whole line (total/kul/for all/sab mila ke), unknown if a single price was spoken for quantity>1 without saying which. If quantity is 1 use per_unit.' },
  },
  required: ['name', 'quantity', 'unit', 'unit_price', 'line_total', 'price_basis'],
};

const TOOL = {
  name: 'record_interpretation',
  description: 'Record the structured interpretation of what the shopkeeper said.',
  input_schema: {
    type: 'object',
    properties: {
      intent: {
        type: 'string',
        enum: ['create_bill', 'update_bill', 'confirm', 'cancel', 'record_payment', 'add_expense', 'query', 'find_customer', 'add_customer', 'unknown'],
      },
      detected_language: { type: 'string', description: 'ISO 639-1 code of the main spoken language (hi, en, kn, ta, te, mr, bn, gu, ml, pa…)' },
      bill_update: {
        type: 'object',
        description: 'For create_bill / update_bill: a PATCH to the current draft. Only include fields the shopkeeper actually said in THIS utterance.',
        properties: {
          kind: { type: ['string', 'null'], enum: ['walkin', 'credit', null], description: 'credit if udhaar/credit/baad mein/khate mein/likh do; walkin if paid now (cash/UPI/paid).' },
          customer_name: { type: ['string', 'null'], description: 'Customer name in Latin script. Prefer an exact match from KNOWN_CUSTOMERS.' },
          customer_phone: { type: ['string', 'null'], description: '10-digit Indian mobile number if spoken' },
          customer_id: { type: ['integer', 'null'], description: 'If the shopkeeper picked one of several matching customers, its id' },
          payment_method: { type: ['string', 'null'], enum: ['cash', 'upi', null] },
          paid_now: { type: ['number', 'null'], description: 'Rupees paid now towards a credit bill (partial), only if spoken' },
          discount: { type: ['number', 'null'], description: 'Discount in rupees, only if spoken' },
          add_items: { type: 'array', items: ITEM_SCHEMA },
          update_items: { type: 'array', description: 'Corrections to existing draft items (match by name). Include only the changed fields plus name.', items: { type: 'object', properties: { ...ITEM_SCHEMA.properties, new_name: { type: ['string', 'null'] } }, required: ['name'] } },
          remove_items: { type: 'array', items: { type: 'string' } },
          replace_all_items: { type: 'boolean', description: 'true only if the shopkeeper restated the entire bill from scratch' },
        },
      },
      payment: {
        type: 'object',
        description: 'For record_payment (customer paid off credit).',
        properties: { customer_name: { type: ['string', 'null'] }, amount: { type: ['number', 'null'] }, method: { type: 'string', enum: ['cash', 'upi'] } },
      },
      expense: {
        type: 'object',
        properties: {
          description: { type: ['string', 'null'] },
          amount: { type: ['number', 'null'] },
          category: { type: 'string', enum: ['stock_purchase', 'rent', 'electricity', 'salary', 'transport', 'food_tea', 'maintenance', 'utilities', 'taxes_fees', 'other'] },
          method: { type: 'string', enum: ['cash', 'upi'] },
        },
      },
      query: {
        type: 'object',
        properties: {
          type: { type: 'string', enum: ['customer_balance', 'sales', 'collections', 'expenses', 'profit', 'outstanding', 'overdue'] },
          customer_name: { type: ['string', 'null'] },
          period: { type: 'string', enum: ['today', 'yesterday', 'week', 'month', 'all'] },
        },
      },
      customer: { type: 'object', properties: { name: { type: ['string', 'null'] }, phone: { type: ['string', 'null'] } } },
    },
    required: ['intent'],
  },
};

const SYSTEM = `You are the speech-understanding layer of BoloKhata, a voice bookkeeping app for small Indian shopkeepers.
Input is a transcript (English, Hindi, Hinglish, Kannada, Tamil, Telugu, Marathi, etc., often mixed) of the SHOPKEEPER speaking.
Return exactly one call to record_interpretation.

HARD RULES
- Never invent, estimate or "remember" prices or quantities. If a value was not spoken, use null. The billing engine will ask.
- Never do arithmetic for totals. Only transcribe numbers that were spoken (convert number words to digits).
- If one price is spoken for a quantity > 1 and it is not clear whether it is per unit or the line total, set price_basis "unknown".
- When there is an open DRAFT, interpret the utterance relative to it: answers to PENDING_QUESTIONS, corrections ("rice 3 kilo karo", "maggi hatao", "price 55 tha") → update_bill. "haan/confirm/save/ok/theek hai/sahi hai" with no changes → confirm. "cancel/radd karo" → cancel.
- Without a draft, an utterance listing goods → create_bill.
- "X ne 500 diye / X paid 500 / received 500 from X" → record_payment (settling credit), NOT a bill.
- Business spending (rent, bijli, salary, maal/stock purchase, transport, chai) → add_expense with a category.
- Questions about money ("Ramesh kitna dena hai", "aaj ki bikri", "is mahine ka kharcha", "kaun late hai") → query.
- "Ramesh ka khata dikhao" → find_customer. "naya customer Mahesh 98…" → add_customer.
- Customer names: output in Latin script, matching KNOWN_CUSTOMERS spelling when it is the same person.

SPEECH-RECOGNITION ERRORS
- The transcript comes from automatic speech recognition and may be in Devanagari/other scripts, or contain mis-heard words
  (e.g. "do kilo travel" for "do kilo chawal", "maggie" for "Maggi", "suresh ko" written as "सुरेश को").
- Repair obvious mis-hearings of item and customer names using KNOWN_ITEMS and KNOWN_CUSTOMERS and common Indian kirana goods.
  Output item names in simple Latin-script words the shopkeeper would use (chawal, dal, atta, tel, Maggi, Parle-G…).
- Number words in any language are numbers (दो=2, साठ=60, ಎರಡು=2, இரண்டு=2, "sixty"=60). But NEVER invent a number that was not spoken.`;

/**
 * @returns {Promise<object>} interpretation
 */
let override = null;
/** Plug in another model call (used by the web demo, which asks Claude through the page). fn(system, user, tool) → tool input */
export function setInterpreter(fn) { override = fn; }

function buildUser(transcript, ctx) {
  return [
    `KNOWN_CUSTOMERS: ${JSON.stringify((ctx.customers || []).slice(0, 200).map((c) => ({ id: c.id, name: c.name })))}`,
    `KNOWN_ITEMS: ${JSON.stringify((ctx.items || []).slice(0, 150))}`,
    `DRAFT: ${ctx.draft ? JSON.stringify(ctx.draft) : 'none'}`,
    `PENDING_QUESTIONS: ${JSON.stringify((ctx.pending || []).map((p) => p.code + (p.item ? ':' + p.item : '') + (p.options ? ':' + JSON.stringify(p.options) : '')))}`,
    `TRANSCRIPT: """${String(transcript).slice(0, 4000)}"""`,
  ].join('\n');
}

export async function interpret(transcript, ctx = {}) {
  if (override) {
    try { const out = await override(SYSTEM, buildUser(transcript, ctx), TOOL); if (out?.intent) return { ...out, source: 'ai' }; throw new Error('no intent'); }
    catch (err) { console.warn('[ai] override failed, using rules:', err.message); return { ...ruleInterpret(transcript, ctx), ai_error: err.message }; }
  }
  if (!config.ai.anthropicKey) return ruleInterpret(transcript, ctx);
  try {
    const user = buildUser(transcript, ctx);
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': config.ai.anthropicKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: config.ai.model,
        max_tokens: 1500,
        temperature: 0,
        system: SYSTEM,
        tools: [TOOL],
        tool_choice: { type: 'tool', name: TOOL.name },
        messages: [{ role: 'user', content: user }],
      }),
      signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) throw new Error(`Anthropic ${res.status}: ${(await res.text()).slice(0, 300)}`);
    const data = await res.json();
    const block = (data.content || []).find((b) => b.type === 'tool_use');
    if (!block) throw new Error('No tool_use block');
    return { ...block.input, source: 'ai' };
  } catch (err) {
    console.warn('[ai] falling back to rules:', err.message);
    return { ...ruleInterpret(transcript, ctx), ai_error: err.message };
  }
}
