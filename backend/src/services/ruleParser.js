/**
 * Offline rule-based interpreter (used when no AI key is configured, or the AI call fails).
 * Handles common English / Hinglish shop phrases. Produces the same "interpretation" shape as the
 * AI extractor. It only reports numbers that were actually spoken — it never guesses prices.
 */

const NUM_WORDS = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18,
  nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
  hundred: 100, thousand: 1000, half: 0.5, quarter: 0.25, dozen: 12,
  ek: 1, do: 2, teen: 3, char: 4, chaar: 4, paanch: 5, panch: 5, chhe: 6, chhah: 6, che: 6, saat: 7, aath: 8, nau: 9,
  das: 10, gyarah: 11, barah: 12, baarah: 12, terah: 13, chaudah: 14, pandrah: 15, solah: 16, satrah: 17, atharah: 18,
  unnis: 19, bees: 20, bis: 20, pachchis: 25, pachis: 25, tees: 30, chalis: 40, chaalis: 40, pachas: 50, pachaas: 50,
  saath: 60, sattar: 70, assi: 80, nabbe: 90, sau: 100, so: 100, hazaar: 1000, hazar: 1000,
  aadha: 0.5, adha: 0.5, dedh: 1.5, dhai: 2.5, dhaai: 2.5, sava: 1.25, paav: 0.25, pav: 0.25,
  // Devanagari
  'एक': 1, 'दो': 2, 'तीन': 3, 'चार': 4, 'पांच': 5, 'पाँच': 5, 'छह': 6, 'सात': 7, 'आठ': 8, 'नौ': 9, 'दस': 10,
  'बीस': 20, 'पचास': 50, 'सौ': 100, 'आधा': 0.5, 'डेढ़': 1.5, 'ढाई': 2.5,
};
const MULTIPLIERS = new Set(['hundred', 'sau', 'so', 'thousand', 'hazaar', 'hazar', 'सौ']);

const UNITS = {
  kg: 'kg', kgs: 'kg', kilo: 'kg', kilos: 'kg', kilogram: 'kg', kilograms: 'kg', 'किलो': 'kg',
  g: 'g', gm: 'g', gms: 'g', gram: 'g', grams: 'g', 'ग्राम': 'g',
  l: 'litre', ltr: 'litre', litre: 'litre', liter: 'litre', litres: 'litre', liters: 'litre', 'लीटर': 'litre',
  ml: 'ml',
  packet: 'packet', packets: 'packet', pack: 'packet', packs: 'packet', pkt: 'packet', 'पैकेट': 'packet',
  pc: 'pc', pcs: 'pc', piece: 'pc', pieces: 'pc', nos: 'pc',
  dozen: 'dozen', darjan: 'dozen', bottle: 'bottle', bottles: 'bottle', box: 'box', boxes: 'box',
  bag: 'bag', bags: 'bag', bori: 'bag', plate: 'plate', plates: 'plate', cup: 'cup', cups: 'cup',
};
const CURRENCY = /^(rs\.?|rupees?|rupaye|rupaiye|rupay|rupiya|rupaya|₹|inr|bucks|रुपये|रुपए|रूपये)$/;
const PER_UNIT_WORDS = /^(each|per|har|every|wala|wali|vala|ka|ki|rate|bhav|prati|प्रति|eka)$/;
const TOTAL_WORDS = /^(total|kul|sab|milake|mila|altogether|overall|कुल)$/;
const STOP = new Set(['and', 'aur', 'or', 'the', 'a', 'an', 'of', 'at', 'for', 'ka', 'ki', 'ke', 'ko', 'me', 'mein', 'se',
  'hai', 'he', 'tha', 'liya', 'li', 'le', 'diya', 'dena', 'do', 'bill', 'banao', 'bana', 'kar', 'karo', 'add', 'please',
  'customer', 'grahak', 'ne', 'wala', 'wali', 'vala', 'each', 'per', 'har', 'rate', 'bhav', 'total', 'kul', 'with', 'is',
  'was', 'bought', 'buy', 'kharida', 'liye', 'ek', 'rupees', 'rs', 'price', 'daam', 'dam', 'kimat', '@', 'x', 'into']);

const STATUS_CONFIRM = /^(yes|yeah|yep|haan|haa|ha|han|ok|okay|okk|theek|thik|confirm|confirmed|save|done|correct|sahi|right|ho gaya|haan ji|ji|bilkul|hmm|हाँ|हां|ठीक|सही|ಹೌದು|சரி|ஆம்)\b/i;
const STATUS_CANCEL = /\b(cancel|radd|rad|clear|discard|delete bill|nahi chahiye|chhodo|chodo|रद्द)\b/i;

export function tokenize(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/₹\s*/g, ' ₹ ')
    .replace(/(\d)(kg|g|gm|gms|ml|l|ltr|rs)\b/g, '$1 $2')
    .replace(/\brs\.?(\d)/g, 'rs $1')
    .replace(/[,;!?]/g, ' , ')
    .replace(/\/-/g, ' rs ')
    .replace(/\bper\s*(kg|kilo|litre|piece|packet)\b/g, 'per $1')
    .split(/\s+/)
    .filter(Boolean);
}

/** Parse a number starting at tokens[i]. Returns { value, next } or null. */
export function readNumber(tokens, i) {
  const tok = tokens[i];
  if (tok === undefined) return null;
  const clean = tok.replace(/[^\d.]/g, '');
  if (/^\d+(\.\d+)?$/.test(clean) && /^[\d.]+$/.test(tok.replace(/^₹/, ''))) return { value: Number(clean), next: i + 1 };
  if (tok in NUM_WORDS && tok !== 'do' && tok !== 'so') {
    let value = NUM_WORDS[tok];
    let j = i + 1;
    // "two hundred fifty", "dedh sau", "paanch sau"
    while (tokens[j] && tokens[j] in NUM_WORDS && tokens[j] !== 'do') {
      const w = tokens[j];
      if (MULTIPLIERS.has(w)) value *= NUM_WORDS[w];
      else if (NUM_WORDS[w] < 100 && value >= 100) value += NUM_WORDS[w];
      else if (NUM_WORDS[w] < 10 && value >= 20 && value % 10 === 0) value += NUM_WORDS[w];
      else break;
      j++;
    }
    return { value, next: j };
  }
  // Hindi "do" (two) only counts as a number when followed by a unit or an item-like word
  if ((tok === 'do' || tok === 'so') && tokens[i + 1] && (tokens[i + 1] in UNITS || !STOP.has(tokens[i + 1]))) {
    if (tok === 'so') return null;
    return { value: 2, next: i + 1 };
  }
  return null;
}

/** Parse one spoken item segment like "2 kg rice 60 per kg" */
export function parseItemSegment(segment) {
  const tokens = tokenize(segment).filter((x) => x !== ',');
  const nums = []; // { value, start, end, unit?, currency?, basis? }
  for (let i = 0; i < tokens.length;) {
    if (tokens[i] === '₹') {
      const n = readNumber(tokens, i + 1);
      if (n) { nums.push({ value: n.value, start: i, end: n.next, currency: true }); i = n.next; continue; }
    }
    const n = readNumber(tokens, i);
    if (n) {
      const rec = { value: n.value, start: i, end: n.next };
      const after = tokens[n.next];
      if (after && UNITS[after]) { rec.unit = UNITS[after]; rec.end = n.next + 1; }
      else if (after && CURRENCY.test(after)) { rec.currency = true; rec.end = n.next + 1; }
      if (i > 0 && /^(at|@|for|price|rate|bhav|daam|dam|₹)$/.test(tokens[i - 1])) rec.currency = true;
      nums.push(rec);
      i = rec.end;
      continue;
    }
    i++;
  }

  let qty = null, unit = null, price = null, basis = 'unknown';
  const priceRec = nums.find((n) => n.currency) || null;
  const qtyRec = nums.find((n) => n.unit && n !== priceRec) || null;
  const bare = nums.filter((n) => n !== priceRec && n !== qtyRec);

  if (qtyRec) { qty = qtyRec.value; unit = qtyRec.unit; }
  if (priceRec) price = priceRec.value;

  // Fill gaps with bare numbers: a number before the first name word = quantity, after = price
  const firstWordIdx = tokens.findIndex((tk, idx) => !nums.some((n) => idx >= n.start && idx < n.end) && !STOP.has(tk) && !CURRENCY.test(tk) && !UNITS[tk]);
  for (const b of bare) {
    if (qty === null && (price !== null || b.start < firstWordIdx || firstWordIdx === -1 || bare.length > 1 && b === bare[0])) { qty = b.value; continue; }
    if (price === null) { price = b.value; continue; }
  }

  // Price basis: words right after the price ("60 per kg", "14 rupees each", "50 kilo")
  const pr = priceRec || (price !== null ? nums.find((n) => n.value === price && n !== qtyRec) : null);
  if (pr) {
    const window = tokens.slice(pr.end, pr.end + 3).concat(tokens.slice(Math.max(0, pr.start - 2), pr.start));
    if (window.some((w) => TOTAL_WORDS.test(w))) basis = 'total';
    else if (window.some((w) => PER_UNIT_WORDS.test(w) || (UNITS[w] && tokens.indexOf(w, pr.end) === pr.end))) basis = 'per_unit';
    else if (tokens.slice(pr.end, pr.end + 2).some((w) => UNITS[w])) basis = 'per_unit';
  }
  if (qty === null && unit === null && price !== null && basis === 'unknown') {
    // "milk 56 rupees" — no quantity spoken; leave quantity missing (question will be asked)
  }

  const nameTokens = tokens.filter((tk, idx) =>
    !nums.some((n) => idx >= n.start && idx < n.end) && !STOP.has(tk) && !CURRENCY.test(tk) && !UNITS[tk] && !/^\d/.test(tk) && tk !== '₹' && !TOTAL_WORDS.test(tk) && !PER_UNIT_WORDS.test(tk));
  const name = nameTokens.join(' ').trim();
  if (!name && qty === null && price === null) return null;

  return {
    name,
    quantity: qty,
    unit,
    unit_price: basis === 'total' ? null : price,
    line_total: basis === 'total' ? price : null,
    price_basis: price === null ? 'unknown' : basis,
  };
}

const EXPENSE_CATEGORIES = [
  ['stock_purchase', /\b(stock|maal|saman|samaan|wholesale|supplier|purchase|kharida|inventory|godown)\b/],
  ['rent', /\b(rent|kiraya|kiraaya|bhada|किराया)\b/],
  ['electricity', /\b(electricity|bijli|light bill|current bill|power|बिजली)\b/],
  ['salary', /\b(salary|tankhwah|tankha|wages|majduri|helper|staff|naukar|पगार|वेतन)\b/],
  ['transport', /\b(transport|petrol|diesel|auto|rickshaw|tempo|delivery|bhada gaadi|fuel|gaadi)\b/],
  ['food_tea', /\b(chai|tea|nashta|food|khana|snacks|coffee)\b/],
  ['maintenance', /\b(repair|maintenance|marammat|plumber|electrician|paint)\b/],
  ['utilities', /\b(water|paani|internet|wifi|mobile recharge|recharge|phone bill|gas)\b/],
  ['taxes_fees', /\b(tax|gst|license|licence|fees|fee|municipal|challan)\b/],
];
export function categorizeExpense(text) {
  const s = String(text || '').toLowerCase();
  for (const [cat, re] of EXPENSE_CATEGORIES) if (re.test(s)) return cat;
  return 'other';
}

function findKnownCustomer(text, customers) {
  const s = ' ' + String(text || '').toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ') + ' ';
  const hits = customers.filter((c) => {
    const first = c.name.toLowerCase().split(/\s+/)[0];
    return s.includes(' ' + c.name.toLowerCase() + ' ') || (first.length > 2 && s.includes(' ' + first + ' '));
  });
  // Prefer full-name hits
  const full = hits.filter((c) => s.includes(' ' + c.name.toLowerCase() + ' '));
  return (full.length ? full : hits)[0]?.name || null;
}

function guessNewCustomerName(text) {
  const m = String(text).match(/(?:for|to|customer|grahak)\s+([A-Za-zऀ-ॿ]+(?:\s+[A-Z][a-z]+)?)/i)
    || String(text).match(/([A-Za-zऀ-ॿ]+)\s+(?:ke liye|ka bill|ko|ke khate|ke khaate|ke naam|ka khata|ne|owes|ki udhaar)/i);
  if (!m) return null;
  const n = m[1].trim();
  if (STOP.has(n.toLowerCase()) || /^\d/.test(n)) return null;
  return n.charAt(0).toUpperCase() + n.slice(1);
}

function detectPeriod(s) {
  if (/\b(yesterday|kal ki|kal ka|kal)\b/.test(s) && !/\bkal tak\b/.test(s)) return 'yesterday';
  if (/\b(week|hafte|hafta|saptah)\b/.test(s)) return 'week';
  if (/\b(month|mahine|mahina)\b/.test(s)) return 'month';
  if (/\b(today|aaj|ajj|aj)\b/.test(s)) return 'today';
  if (/\b(total|ab tak|so far|all)\b/.test(s)) return 'all';
  return 'today';
}

function firstAmount(text) {
  const toks = tokenize(text);
  for (let i = 0; i < toks.length; i++) {
    if (toks[i] === '₹') continue;
    const n = readNumber(toks, i);
    if (n && !(toks[n.next] && UNITS[toks[n.next]])) return n.value;
  }
  return null;
}

/**
 * @param {string} transcript
 * @param {{ draft?: object, pending?: object[], customers?: {name:string,phone?:string}[] }} ctx
 */
export function ruleInterpret(transcript, ctx = {}) {
  const text = String(transcript || '').trim();
  const s = text.toLowerCase();
  const customers = ctx.customers || [];
  const hasDraft = !!(ctx.draft && (ctx.draft.items?.length || ctx.draft.customer));
  const pending = ctx.pending || [];
  const knownName = findKnownCustomer(text, customers);

  // --- Confirmation / cancellation of an open draft
  if (hasDraft && STATUS_CANCEL.test(s)) return { intent: 'cancel', source: 'rules' };
  if (hasDraft && STATUS_CONFIRM.test(s) && s.split(/\s+/).length <= 4 && !pending.length) return { intent: 'confirm', source: 'rules' };

  // --- Answers to pending clarification questions
  if (hasDraft && pending.length) {
    const p = pending[0];
    const upd = {};
    const digits = text.replace(/[^\d]/g, '');
    if (p.code === 'new_customer_phone' && digits.length >= 10) return { intent: 'update_bill', bill_update: { customer_phone: digits.slice(-10) }, source: 'rules' };
    if (p.code === 'ask_kind' || p.code === 'credit_needs_customer') {
      if (/\b(udhaar|udhar|credit|baad|later|khata|khate|likh|उधार)\b/.test(s)) upd.kind = 'credit';
      else if (/\b(upi|gpay|google pay|phonepe|paytm|online|qr|scan)\b/.test(s)) { upd.kind = 'walkin'; upd.payment_method = 'upi'; }
      else if (/\b(cash|nakad|naqad|paid|de diya|diya|haan|yes|nagad)\b/.test(s)) { upd.kind = 'walkin'; upd.payment_method = 'cash'; }
      if (p.code === 'credit_needs_customer') { const nm = knownName || guessNewCustomerName('for ' + text); if (nm) upd.customer_name = nm; }
      if (Object.keys(upd).length) return { intent: 'update_bill', bill_update: upd, source: 'rules' };
    }
    if (p.code === 'ambiguous_price') {
      if (/\b(total|kul|sab|milake|all|poora|pura)\b/.test(s)) return { intent: 'update_bill', bill_update: { update_items: [{ name: p.item, price_basis: 'total' }] }, source: 'rules' };
      if (/\b(per|each|har|ek|kilo|kg|piece|litre|packet|unit|prati)\b/.test(s)) return { intent: 'update_bill', bill_update: { update_items: [{ name: p.item, price_basis: 'per_unit' }] }, source: 'rules' };
    }
    const segAll = parseItemSegment(text);
    const mentionsOtherItem = segAll?.name && !segAll.name.split(' ').some((w) => String(p.item || '').toLowerCase().includes(w)) && segAll.name.split(' ').some((w) => w.length > 2 && !/^(per|each|kilo|total|rupees?|rupaye|ka|ki|hai)$/.test(w));
    if (!mentionsOtherItem && (p.code === 'missing_price' || p.code === 'missing_quantity' || p.code === 'price_conflict')) {
      const seg = parseItemSegment(text);
      const amt = firstAmount(text);
      if (p.code === 'missing_quantity' && (seg?.quantity != null)) return { intent: 'update_bill', bill_update: { update_items: [{ name: p.item, quantity: seg.quantity, unit: seg.unit || undefined }] }, source: 'rules' };
      if (p.code !== 'missing_quantity' && amt != null) {
        const basis = /\b(total|kul|sab)\b/.test(s) ? 'total' : /\b(per|each|har|kilo|kg|piece|litre|packet)\b/.test(s) ? 'per_unit' : undefined;
        return { intent: 'update_bill', bill_update: { update_items: [{ name: p.item, unit_price: basis === 'total' ? undefined : amt, line_total: basis === 'total' ? amt : undefined, price_basis: basis || 'per_unit' }] }, source: 'rules' };
      }
    }
    if (p.code === 'ambiguous_customer') {
      const opt = p.options.find((o) => (o.phone && digits && o.phone.endsWith(digits.slice(-4))) || s.includes(o.name.toLowerCase()));
      if (opt) return { intent: 'update_bill', bill_update: { customer_id: opt.id }, source: 'rules' };
    }
  }

  // --- Queries
  const isQuestion = /\b(how much|kitna|kitne|kitni|what|kya|show|batao|bata|tell|total|owe|owes|baaki|baki|bakaya|pending|due|overdue)\b|\?/.test(s);
  if (isQuestion && !/\b(ne|paid|jama|received)\b.*\d/.test(s)) {
    if (/\b(owe|owes|baaki|baki|bakaya|udhaar|udhar|dena hai|lena hai|balance|due)\b/.test(s) && (knownName || guessNewCustomerName(text))) {
      return { intent: 'query', query: { type: 'customer_balance', customer_name: knownName || guessNewCustomerName(text) }, source: 'rules' };
    }
    if (/\b(overdue|late|der|time nikal)\b/.test(s)) return { intent: 'query', query: { type: 'overdue' }, source: 'rules' };
    if (/\b(profit|munafa|fayda|net)\b/.test(s)) return { intent: 'query', query: { type: 'profit', period: detectPeriod(s) }, source: 'rules' };
    if (/\b(expense|expenses|kharcha|kharch|spent|spend)\b/.test(s)) return { intent: 'query', query: { type: 'expenses', period: detectPeriod(s) }, source: 'rules' };
    if (/\b(received|collected|collection|wasooli|vasooli|aaya|aaye|mila|mile)\b/.test(s)) return { intent: 'query', query: { type: 'collections', period: detectPeriod(s) }, source: 'rules' };
    if (/\b(sales|sale|bikri|becha|bikree|business|dhandha)\b/.test(s)) return { intent: 'query', query: { type: 'sales', period: detectPeriod(s) }, source: 'rules' };
    if (/\b(pending|udhaar|udhar|outstanding|baaki|bakaya|credit)\b/.test(s)) return { intent: 'query', query: { type: 'outstanding' }, source: 'rules' };
  }

  // --- Find / open a customer
  if (/\b(show|open|dikhao|kholo|khata|profile|find|search)\b/.test(s) && knownName && !/\d/.test(s)) {
    return { intent: 'find_customer', customer: { name: knownName }, source: 'rules' };
  }

  // --- Add customer: "add customer Ramesh 9876543210"
  if (/\b(add|new|naya|jodo)\b.*\b(customer|grahak)\b/.test(s)) {
    const phone = (text.match(/\d[\d\s-]{8,}\d/) || [''])[0].replace(/\D/g, '').slice(-10) || null;
    const nm = text.replace(/\d[\d\s-]{8,}\d/, '').replace(/\b(add|new|naya|jodo|customer|grahak|named|name|naam|ka|ki|hai|mobile|number|phone)\b/gi, ' ').replace(/\s+/g, ' ').trim();
    return { intent: 'add_customer', customer: { name: nm ? nm.replace(/\b\w/g, (c) => c.toUpperCase()) : null, phone }, source: 'rules' };
  }

  // --- Payment received: "Ramesh ne 500 diye", "received 300 from Suresh", "Ramesh paid 200 by UPI"
  if (/\b(ne .*(diye|diya|de diye|de diya|jama|chukaya|bhara)|paid|received|got|jama|payment)\b/.test(s) && !/\b(rent|kiraya|bijli|salary|petrol|kharcha|expense)\b/.test(s)) {
    const name = knownName || guessNewCustomerName(text);
    if (name || /\b(received|paid)\b/.test(s)) {
      const method = /\b(upi|gpay|phonepe|paytm|online)\b/.test(s) ? 'upi' : 'cash';
      return { intent: 'record_payment', payment: { customer_name: name, amount: firstAmount(text), method }, source: 'rules' };
    }
  }

  // --- Expense
  if (/\b(expense|kharcha|kharch|spent|spend|rent|kiraya|bijli|electricity|salary|tankhwah|petrol|diesel|chai|maal kharida|stock liya|bill bhara|paid for)\b/.test(s)) {
    const amount = firstAmount(text);
    const desc = text.replace(/₹?\s*\d+(\.\d+)?\s*(rs|rupees|rupaye)?/gi, ' ')
      .replace(/\b(expense|kharcha|kharch|spent|spend|on|ka|ki|ke|me|mein|diya|diye|add|karo|kiya|paid|for|rupees|rupaye|rs)\b/gi, ' ')
      .replace(/\s+/g, ' ').trim();
    return { intent: 'add_expense', expense: { description: desc || null, amount, category: categorizeExpense(text), method: /\b(upi|online)\b/.test(s) ? 'upi' : 'cash' }, source: 'rules' };
  }

  // --- Bill creation / modification
  const bill_update = {};
  const name = knownName || guessNewCustomerName(text);
  if (name) bill_update.customer_name = name;
  const phoneM = text.match(/(?:\+?91)?[6-9]\d{9}/);
  if (phoneM) bill_update.customer_phone = phoneM[0].slice(-10);
  if (/\b(udhaar|udhar|credit|baad me|baad mein|later|khate me|khate mein|likh do|likho|उधार)\b/.test(s)) bill_update.kind = 'credit';
  else if (/\b(upi|gpay|google pay|phonepe|paytm|online|qr)\b/.test(s)) { bill_update.kind = 'walkin'; bill_update.payment_method = 'upi'; }
  else if (/\b(cash|nakad|naqad|nagad)\b/.test(s)) { bill_update.kind = 'walkin'; bill_update.payment_method = 'cash'; }

  // Removal / correction commands on an open draft
  if (hasDraft) {
    const rm = s.match(/\b(?:remove|hatao|hata do|delete|nikalo|cancel)\s+(.+)$/) || s.match(/^(.+?)\s+(?:hatao|hata do|nikal do|remove)\b/);
    if (rm) return { intent: 'update_bill', bill_update: { ...bill_update, remove_items: [rm[1].replace(/\b(the|item)\b/g, '').trim()] }, source: 'rules' };
    const ch = s.match(/\b(?:change|make|badlo|kar do|karo)\b/);
    if (ch) {
      const seg = parseItemSegment(text.replace(/\b(change|make|badlo|kar do|karo|to|instead)\b/gi, ' '));
      if (seg?.name) return { intent: 'update_bill', bill_update: { ...bill_update, update_items: [stripNulls(seg)] }, source: 'rules' };
    }
  }

  // Split into item segments
  let body = text;
  for (const c of customers) body = body.replace(new RegExp(`\\b${escapeRe(c.name)}\\b`, 'ig'), ' ');
  if (name) body = body.replace(new RegExp(`\\b${escapeRe(name)}\\b`, 'ig'), ' ');
  if (phoneM) body = body.replace(phoneM[0], ' ');
  body = body.replace(/\b(udhaar|udhar|credit|baad mein|baad me|later|khate mein|khate me|likh do|likho|upi|gpay|phonepe|paytm|online|cash|nakad|naqad|ke liye|ka bill|bill banao|bill|for|customer|grahak|ko|ne|liya|kharida|bought|mobile|number|phone)\b/gi, ' ');
  const segments = body.split(/\s*(?:,|;|\band\b|\baur\b|\bplus\b|\bthen\b|\bphir\b|\bतथा\b|\bऔर\b)\s*/i).map((x) => x.trim()).filter(Boolean);
  const items = segments.map(parseItemSegment).filter((it) => it && it.name && (it.quantity !== null || it.unit_price !== null || it.line_total !== null));

  if (items.length || Object.keys(bill_update).length) {
    return { intent: hasDraft ? 'update_bill' : 'create_bill', bill_update: { ...bill_update, add_items: items }, source: 'rules' };
  }
  return { intent: 'unknown', source: 'rules' };
}

function stripNulls(o) { return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== 'unknown')); }
function escapeRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
