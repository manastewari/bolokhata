// Minimal Buffer for the payment-webhook path
class B extends Uint8Array {
  static from(x) { if (typeof x === 'string') { const u = new TextEncoder().encode(x); const b = new B(u.length); b.set(u); return b; } const b = new B(x.length); b.set(x); return b; }
  toString() { return new TextDecoder().decode(this); }
  every(fn) { return Array.prototype.every.call(this, fn); }
}
export const Buffer = B;
