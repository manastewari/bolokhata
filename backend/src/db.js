import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';

let db;

const SCHEMA = `
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS shops (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_name TEXT NOT NULL,
  shop_name TEXT NOT NULL,
  phone TEXT NOT NULL UNIQUE,
  email TEXT,
  address TEXT,
  upi_id TEXT,
  password_hash TEXT NOT NULL,
  languages TEXT NOT NULL DEFAULT '["hi","en"]',
  ui_language TEXT NOT NULL DEFAULT 'en',
  receipt_channel TEXT NOT NULL DEFAULT 'whatsapp',   -- whatsapp | sms
  notify_shopkeeper INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS customers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  shop_id INTEGER NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  phone TEXT,
  notify_consent INTEGER NOT NULL DEFAULT 0,          -- customer agreed to receive SMS/WhatsApp
  consent_at TEXT,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(shop_id, phone)
);
CREATE INDEX IF NOT EXISTS idx_customers_shop ON customers(shop_id);

-- Every sale is a bill. Sales are counted ONCE, on the bill's created_at (never again when money is collected).
CREATE TABLE IF NOT EXISTS bills (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  shop_id INTEGER NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  bill_no TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('walkin','credit')),
  customer_id INTEGER REFERENCES customers(id),
  walkin_name TEXT,
  walkin_phone TEXT,                                   -- receipt only; not a registered customer
  subtotal_paise INTEGER NOT NULL,
  discount_paise INTEGER NOT NULL DEFAULT 0,
  total_paise INTEGER NOT NULL,
  paid_paise INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL CHECK (status IN ('PAID','PARTIALLY_PAID','UNPAID')),
  due_date TEXT,                                       -- credit bills only
  transcript TEXT,
  public_token TEXT NOT NULL UNIQUE,
  last_reminder_at TEXT,
  reminder_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(shop_id, bill_no)
);
CREATE INDEX IF NOT EXISTS idx_bills_shop_created ON bills(shop_id, created_at);
CREATE INDEX IF NOT EXISTS idx_bills_customer ON bills(customer_id);

CREATE TABLE IF NOT EXISTS bill_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  bill_id INTEGER NOT NULL REFERENCES bills(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  quantity REAL NOT NULL,
  unit TEXT,
  unit_price_paise INTEGER NOT NULL,
  line_total_paise INTEGER NOT NULL
);

-- Money received. Linked to a bill. Collections != sales.
CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  shop_id INTEGER NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  bill_id INTEGER NOT NULL REFERENCES bills(id),
  customer_id INTEGER REFERENCES customers(id),
  amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
  method TEXT NOT NULL CHECK (method IN ('cash','upi','online')),
  reference TEXT,
  gateway_payment_id TEXT UNIQUE,                       -- idempotency for webhook retries
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_payments_shop_created ON payments(shop_id, created_at);

CREATE TABLE IF NOT EXISTS payment_links (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  shop_id INTEGER NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  customer_id INTEGER REFERENCES customers(id),
  bill_id INTEGER REFERENCES bills(id),                 -- null = pay a customer's total outstanding
  amount_paise INTEGER NOT NULL,
  provider TEXT NOT NULL,
  provider_link_id TEXT,
  token TEXT NOT NULL UNIQUE,
  short_url TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'created',               -- created | paid | expired
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS expenses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  shop_id INTEGER NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  description TEXT NOT NULL,
  category TEXT NOT NULL,
  amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
  method TEXT NOT NULL DEFAULT 'cash',
  transcript TEXT,
  spent_on TEXT NOT NULL DEFAULT (datetime('now')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_expenses_shop ON expenses(shop_id, spent_on);

-- Outbox of every SMS / WhatsApp sent (real or simulated) + in-app notifications for the shopkeeper
CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  shop_id INTEGER NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  audience TEXT NOT NULL CHECK (audience IN ('customer','shopkeeper')),
  channel TEXT NOT NULL,                                 -- whatsapp | sms | in_app
  to_phone TEXT,
  type TEXT NOT NULL,                                    -- receipt | reminder | payment_received | info
  bill_id INTEGER,
  customer_id INTEGER,
  body TEXT NOT NULL,
  status TEXT NOT NULL,                                  -- sent | simulated | failed | skipped_no_consent
  provider_ref TEXT,
  error TEXT,
  is_read INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_notifications_shop ON notifications(shop_id, created_at);

CREATE TABLE IF NOT EXISTS webhook_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  provider TEXT NOT NULL,
  event_id TEXT UNIQUE,
  payload TEXT NOT NULL,
  verified INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`;

export function getDb() {
  if (!db) initDb(config.dbPath);
  return db;
}

export function initDb(dbPath = config.dbPath) {
  if (dbPath !== ':memory:') fs.mkdirSync(path.dirname(path.resolve(dbPath)), { recursive: true });
  db = new Database(dbPath);
  db.pragma('journal_mode = WAL');
  db.exec(SCHEMA);
  return db;
}

export function closeDb() {
  if (db) db.close();
  db = undefined;
}

/** SQLite datetime string (UTC) for a JS Date */
export function sqlTime(d = new Date()) {
  return d.toISOString().replace('T', ' ').slice(0, 19);
}
