// Demo data: `npm run seed` → login 9999999999 / demo123
import bcrypt from 'bcryptjs';
import { config } from './config.js';
import { initDb, getDb, sqlTime } from './db.js';
import { saveBill, createCustomer, recordPayment, addExpense } from './services/ledger.js';
import { computeBill } from './services/billing.js';

initDb(config.dbPath);
const db = getDb();
const PHONE = '9999999999';
const old = db.prepare('SELECT id FROM shops WHERE phone=?').get(PHONE);
if (old) {
  for (const t of ['notifications', 'payment_links', 'payments', 'expenses']) db.prepare(`DELETE FROM ${t} WHERE shop_id=?`).run(old.id);
  db.prepare('DELETE FROM bill_items WHERE bill_id IN (SELECT id FROM bills WHERE shop_id=?)').run(old.id);
  db.prepare('DELETE FROM bills WHERE shop_id=?').run(old.id);
  db.prepare('DELETE FROM customers WHERE shop_id=?').run(old.id);
  db.prepare('DELETE FROM shops WHERE id=?').run(old.id);
}
const shopId = db.prepare('INSERT INTO shops (owner_name, shop_name, phone, address, upi_id, password_hash, languages, ui_language) VALUES (?,?,?,?,?,?,?,?)')
  .run('Mahesh Gupta', 'Gupta General Store', PHONE, 'MG Road, Bengaluru', 'guptastore@okaxis', bcrypt.hashSync('demo123', 10), '["hi","en"]', 'en').lastInsertRowid;

const cust = {
  suresh: createCustomer(shopId, { name: 'Suresh Kumar', phone: '9876543210', notify_consent: true }),
  lakshmi: createCustomer(shopId, { name: 'Lakshmi', phone: '9845001122', notify_consent: true }),
  anwar: createCustomer(shopId, { name: 'Anwar Bhai', phone: '9900112233', notify_consent: true }),
  priya: createCustomer(shopId, { name: 'Priya Sharma', phone: '9811223344', notify_consent: false }),
};

const CATALOG = [
  ['rice', 'kg', 60], ['toor dal', 'kg', 140], ['sugar', 'kg', 45], ['sunflower oil', 'litre', 180], ['atta', 'kg', 42],
  ['Maggi', 'packet', 14], ['Parle-G', 'packet', 10], ['milk', 'litre', 56], ['eggs', 'pc', 7], ['soap', 'pc', 35], ['tea powder', 'packet', 120],
];
let seed = 7;
const rnd = (n) => { seed = (seed * 9301 + 49297) % 233280; return Math.floor((seed / 233280) * n); };
const items = () => Array.from({ length: 1 + rnd(4) }, () => { const [name, unit, p] = CATALOG[rnd(CATALOG.length)]; return { name, unit, quantity: 1 + rnd(3), unit_price: p, price_basis: 'per_unit' }; });
const at = (daysAgo, hour = 11) => { const d = new Date(Date.now() - daysAgo * 86400000); d.setUTCHours(hour - 5, 30 - (hour % 2) * 15, 0, 0); return d; };
const backdate = (billId, d, credit) => {
  db.prepare('UPDATE bills SET created_at=?, due_date=? WHERE id=?').run(sqlTime(d), credit ? sqlTime(new Date(d.getTime() + 7 * 86400000)) : null, billId);
  db.prepare('UPDATE payments SET created_at=? WHERE bill_id=?').run(sqlTime(d), billId);
};

for (let day = 13; day >= 0; day--) {
  const n = 3 + rnd(4);
  for (let i = 0; i < n; i++) {
    const draft = { kind: 'walkin', payment_method: rnd(2) ? 'upi' : 'cash', items: items() };
    const b = saveBill(shopId, draft, computeBill(draft));
    backdate(b.id, at(day, 9 + rnd(11)), false);
  }
}
const credit = (c, daysAgo, its) => {
  const draft = { kind: 'credit', customer: { id: c.id, name: c.name }, items: its };
  const b = saveBill(shopId, draft, computeBill(draft));
  backdate(b.id, at(daysAgo), true);
  return b;
};
credit(cust.suresh, 9, [{ name: 'rice', unit: 'kg', quantity: 5, unit_price: 60, price_basis: 'per_unit' }, { name: 'sunflower oil', unit: 'litre', quantity: 2, unit_price: 180, price_basis: 'per_unit' }]); // overdue
const lb = credit(cust.lakshmi, 6, [{ name: 'atta', unit: 'kg', quantity: 10, unit_price: 42, price_basis: 'per_unit' }, { name: 'sugar', unit: 'kg', quantity: 2, unit_price: 45, price_basis: 'per_unit' }]); // due tomorrow
recordPayment(shopId, { billId: lb.id, amountPaise: 20000, method: 'cash', reference: 'manual' });
credit(cust.anwar, 2, [{ name: 'tea powder', unit: 'packet', quantity: 3, unit_price: 120, price_basis: 'per_unit' }, { name: 'Parle-G', unit: 'packet', quantity: 12, unit_price: 10, price_basis: 'per_unit' }]);
const pb = credit(cust.priya, 12, [{ name: 'toor dal', unit: 'kg', quantity: 2, unit_price: 140, price_basis: 'per_unit' }]);
recordPayment(shopId, { billId: pb.id, amountPaise: 28000, method: 'upi', reference: 'manual' });
db.prepare("UPDATE payments SET created_at=datetime('now','-3 days') WHERE bill_id=? AND reference='manual'").run(pb.id);

for (const [d, desc, cat, amt] of [[10, 'Shop rent', 'rent', 12000], [8, 'Bijli bill', 'electricity', 1450], [5, 'Wholesale stock – rice & dal', 'stock_purchase', 8600], [3, 'Helper salary', 'salary', 4000], [1, 'Chai for staff', 'food_tea', 60], [0, 'Auto to mandi', 'transport', 150]]) {
  const e = addExpense(shopId, { description: desc, category: cat, amountPaise: amt * 100 });
  db.prepare('UPDATE expenses SET spent_on=? WHERE id=?').run(sqlTime(at(d, 10)), e.id);
}
console.log(`Seeded demo shop "Gupta General Store" – login ${PHONE} / demo123`);
