/**
 * Deterministic billing engine.
 * All money is integer paise. The AI only proposes structured fields; every number that ends up
 * on a bill is validated and calculated here. Missing or ambiguous prices/quantities are NEVER
 * filled in — they become clarification questions instead.
 */
import { t } from '../lib/i18n.js';

export const toPaise = (rupees) => Math.round(Number(rupees) * 100);
export const fromPaise = (paise) => Math.round(paise) / 100;
export const rupees = (paise) => {
  const v = fromPaise(paise);
  return '₹' + v.toLocaleString('en-IN', { minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2 });
};

const isNum = (v) => v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v));

/** Empty voice draft. Shared shape with the mobile app. */
export function emptyDraft() {
  return {
    kind: null,                 // 'walkin' | 'credit' | null (unknown yet)
    customer: null,             // { id?, name, phone? }
    walkin_phone: null,         // receipt-only number for walk-ins
    payment_method: null,       // 'cash' | 'upi' (walk-in)
    paid_now: null,             // rupees paid now on a credit bill (optional, partial)
    discount: null,             // rupees
    items: [],                  // { name, quantity, unit, unit_price, line_total, price_basis }
  };
}

/**
 * Normalise one AI/rule-proposed item. Returns { item, problems[] }.
 * price_basis: 'per_unit' | 'total' | 'unknown'
 */
export function normalizeItem(raw) {
  const problems = [];
  const name = String(raw?.name || '').trim();
  const qty = isNum(raw?.quantity) ? Number(raw.quantity) : null;
  const unitPrice = isNum(raw?.unit_price) ? Number(raw.unit_price) : null;
  const lineTotal = isNum(raw?.line_total) ? Number(raw.line_total) : null;
  let basis = raw?.price_basis || (unitPrice !== null ? 'per_unit' : lineTotal !== null ? 'total' : 'unknown');

  const item = {
    name,
    quantity: qty,
    unit: raw?.unit ? String(raw.unit).trim().toLowerCase() : null,
    unit_price: unitPrice,
    line_total: lineTotal,
    price_basis: basis,
  };

  if (!name) problems.push({ code: 'missing_name' });
  if (qty === null) problems.push({ code: 'missing_quantity', item: name });
  else if (qty <= 0) problems.push({ code: 'bad_quantity', item: name });

  if (unitPrice === null && lineTotal === null) {
    problems.push({ code: 'missing_price', item: name });
  } else if (basis === 'unknown' && qty !== null && qty !== 1) {
    // "2 kg rice 100 rupees" – per kg or total? Ask, don't guess.
    problems.push({ code: 'ambiguous_price', item: name, amount: unitPrice ?? lineTotal, quantity: qty, unit: item.unit });
  } else if (qty !== null && qty > 0) {
    if (basis === 'unknown') basis = item.price_basis = 'per_unit'; // qty == 1 → same thing
    if (unitPrice !== null && lineTotal !== null) {
      // Both said — must agree (±1 paisa rounding)
      if (Math.abs(toPaise(unitPrice) * qty - toPaise(lineTotal)) > 1) {
        problems.push({ code: 'price_conflict', item: name, unit_price: unitPrice, line_total: lineTotal, quantity: qty });
      }
    } else if (basis === 'per_unit' && unitPrice === null) {
      item.unit_price = lineTotal; item.line_total = null;
    } else if (basis === 'total' && lineTotal === null) {
      item.line_total = unitPrice; item.unit_price = null;
    }
  }
  if ((unitPrice !== null && unitPrice < 0) || (lineTotal !== null && lineTotal < 0)) problems.push({ code: 'bad_price', item: name });
  return { item, problems };
}

/** Compute a bill from a draft. Never throws for user errors; returns questions instead. */
const BILL_LEVEL = ['ask_kind', 'credit_needs_customer', 'new_customer_phone', 'ambiguous_customer', 'overpay'];

export function computeBill(draft, lang = 'en') {
  const items = [];
  const problems = [];
  for (const raw of draft.items || []) {
    const { item, problems: p } = normalizeItem(raw);
    // Checklist: unticked items stay visible but are not billed and raise no questions
    item.excluded = !!raw?.excluded;
    if (!item.excluded) problems.push(...p);
    if (p.length === 0) {
      let unitPaise, linePaise;
      if (item.unit_price !== null) {
        unitPaise = toPaise(item.unit_price);
        linePaise = Math.round(unitPaise * item.quantity);
      } else {
        linePaise = toPaise(item.line_total);
        unitPaise = Math.round(linePaise / item.quantity);
      }
      items.push({ ...item, unit_price_paise: unitPaise, line_total_paise: linePaise });
    } else {
      items.push({ ...item, unit_price_paise: null, line_total_paise: null });
    }
  }
  if (!items.some((i) => !i.excluded)) problems.push({ code: 'no_items' });

  const subtotal = items.reduce((s, i) => s + (i.excluded ? 0 : i.line_total_paise || 0), 0);
  const discount = isNum(draft.discount) ? toPaise(draft.discount) : 0;
  if (discount < 0 || discount > subtotal) problems.push({ code: 'bad_discount' });
  const total = Math.max(0, subtotal - discount);

  // Bill-level checks
  if (draft.kind === 'credit') {
    if (!draft.customer?.name) problems.push({ code: 'credit_needs_customer' });
    else if (!draft.customer.id && !draft.customer.phone) problems.push({ code: 'new_customer_phone', name: draft.customer.name });
    if (isNum(draft.paid_now) && toPaise(draft.paid_now) > total) problems.push({ code: 'overpay', total });
  }
  if (!draft.kind) {
    if (draft.customer?.name) problems.push({ code: 'ask_kind', name: draft.customer.name });
    // no customer at all → walk-in by default (decided by caller)
  }
  if (draft.customer?.ambiguous?.length) problems.push({ code: 'ambiguous_customer', options: draft.customer.ambiguous });

  const questions = problems.map((p) => questionFor(p, lang));
  return {
    items,
    subtotal_paise: subtotal,
    discount_paise: discount,
    total_paise: total,
    complete: problems.length === 0,
    // Items are fully priced; only "who pays / how" is still open (decided by the action buttons)
    items_complete: problems.every((p) => BILL_LEVEL.includes(p.code)),
    problems,
    questions,
  };
}

export function questionFor(p, lang) {
  switch (p.code) {
    case 'missing_quantity': return t(lang, 'q_quantity', { item: p.item });
    case 'missing_price': return t(lang, 'q_price', { item: p.item });
    case 'ambiguous_price': return t(lang, 'q_ambiguous_price', { item: p.item, amount: p.amount, qty: p.quantity, unit: p.unit || '' });
    case 'price_conflict': return t(lang, 'q_price_conflict', { item: p.item });
    case 'missing_name': return t(lang, 'q_item_name');
    case 'bad_quantity': return t(lang, 'q_quantity', { item: p.item });
    case 'bad_price': return t(lang, 'q_price', { item: p.item });
    case 'no_items': return t(lang, 'q_no_items');
    case 'bad_discount': return t(lang, 'q_discount');
    case 'credit_needs_customer': return t(lang, 'q_credit_customer');
    case 'new_customer_phone': return t(lang, 'q_new_customer_phone', { name: p.name });
    case 'overpay': return t(lang, 'q_overpay', { total: rupees(p.total) });
    case 'ask_kind': return t(lang, 'q_kind', { name: p.name });
    case 'ambiguous_customer': return t(lang, 'q_which_customer', { options: p.options.map((o) => `${o.name} (${maskPhone(o.phone)})`).join(', ') });
    default: return t(lang, 'q_generic');
  }
}

export function maskPhone(phone) {
  if (!phone) return '—';
  const s = String(phone);
  return s.length > 4 ? '••••' + s.slice(-4) : s;
}

/** Status from totals */
export function statusFor(totalPaise, paidPaise) {
  if (paidPaise <= 0) return totalPaise === 0 ? 'PAID' : 'UNPAID';
  if (paidPaise >= totalPaise) return 'PAID';
  return 'PARTIALLY_PAID';
}

/**
 * Allocate a customer-level payment across their open bills, oldest due first (FIFO).
 * bills: [{ id, total_paise, paid_paise }] sorted by priority. Returns [{ bill_id, amount_paise }].
 */
export function allocatePayment(bills, amountPaise) {
  let remaining = amountPaise;
  const out = [];
  for (const b of bills) {
    if (remaining <= 0) break;
    const due = b.total_paise - b.paid_paise;
    if (due <= 0) continue;
    const take = Math.min(due, remaining);
    out.push({ bill_id: b.id, amount_paise: take });
    remaining -= take;
  }
  return { allocations: out, unallocated_paise: remaining };
}
