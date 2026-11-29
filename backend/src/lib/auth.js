import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { getDb } from '../db.js';

export function signToken(shop) {
  return jwt.sign({ sub: shop.id }, config.jwtSecret, { expiresIn: config.jwtExpiresIn });
}

export function requireAuth(req, res, next) {
  const h = req.headers.authorization || '';
  const tok = h.startsWith('Bearer ') ? h.slice(7) : null;
  if (!tok) return res.status(401).json({ error: 'Login required' });
  try {
    const { sub } = jwt.verify(tok, config.jwtSecret);
    const shop = getDb().prepare('SELECT * FROM shops WHERE id = ?').get(sub);
    if (!shop) return res.status(401).json({ error: 'Account not found' });
    req.shop = shop;
    req.shopId = shop.id;
    next();
  } catch {
    res.status(401).json({ error: 'Session expired, please log in again' });
  }
}

export function publicShop(s) {
  const { password_hash, ...rest } = s;
  return { ...rest, languages: safeJson(rest.languages, ['hi', 'en']), notify_shopkeeper: !!rest.notify_shopkeeper };
}
const safeJson = (s, d) => { try { return JSON.parse(s); } catch { return d; } };
