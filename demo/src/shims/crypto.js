import { sha256 } from 'js-sha256';
const b64url = (u8) => btoa(String.fromCharCode(...u8)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const hex = (u8) => Array.from(u8, (b) => b.toString(16).padStart(2, '0')).join('');
export function randomBytes(n) {
  const u8 = crypto.getRandomValues(new Uint8Array(n));
  return { toString: (enc) => (enc === 'hex' ? hex(u8) : b64url(u8)) };
}
export function createHmac(_alg, key) {
  let data = '';
  return {
    update(d) { data += typeof d === 'string' ? d : new TextDecoder().decode(d); return this; },
    digest() { return sha256.hmac(key, data); },
  };
}
export function timingSafeEqual(a, b) { return a.length === b.length && a.every((x, i) => x === b[i]); }
export default { randomBytes, createHmac, timingSafeEqual };
