import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { randomInt } from 'node:crypto';
import path from 'node:path';
import { menu, tableCount } from './seed.js';

export const dataDir = path.resolve(process.env.DATA_DIR || path.join(import.meta.dirname, 'data'));
export const uploadDir = path.join(dataDir, 'uploads');
mkdirSync(uploadDir, { recursive: true });

export const db = new DatabaseSync(path.join(dataDir, 'restaurant.db'));
db.exec(`
PRAGMA foreign_keys = ON;
PRAGMA busy_timeout = 5000;
PRAGMA journal_mode = WAL;
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS staff (id INTEGER PRIMARY KEY CHECK (id = 1), username TEXT NOT NULL, salt TEXT NOT NULL, hash TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS categories (id INTEGER PRIMARY KEY, name TEXT NOT NULL, image TEXT, sort INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS items (
  id INTEGER PRIMARY KEY, category_id INTEGER NOT NULL REFERENCES categories(id), name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '', price INTEGER NOT NULL, image TEXT,
  available INTEGER NOT NULL DEFAULT 1, sort INTEGER NOT NULL DEFAULT 0, deleted INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS tables (id INTEGER PRIMARY KEY, label TEXT NOT NULL, code TEXT NOT NULL UNIQUE, active INTEGER NOT NULL DEFAULT 1, pin TEXT);
CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY, key TEXT NOT NULL UNIQUE, day TEXT NOT NULL, number INTEGER NOT NULL,
  table_id INTEGER NOT NULL REFERENCES tables(id), table_label TEXT NOT NULL,
  customer TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '', total INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','preparing','ready','served','cancelled')),
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, paid_at INTEGER, UNIQUE (day, number));
CREATE TABLE IF NOT EXISTS order_items (
  id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL REFERENCES orders(id), item_id INTEGER NOT NULL,
  name TEXT NOT NULL, price INTEGER NOT NULL, qty INTEGER NOT NULL, note TEXT NOT NULL DEFAULT '');
CREATE INDEX IF NOT EXISTS order_items_order ON order_items(order_id);
CREATE TABLE IF NOT EXISTS calls (
  id INTEGER PRIMARY KEY, table_id INTEGER NOT NULL REFERENCES tables(id), type TEXT NOT NULL CHECK (type IN ('waiter','bill')),
  created_at INTEGER NOT NULL, done_at INTEGER);
-- Only what staff are still working on, so a long order history never slows the kitchen screen.
CREATE INDEX IF NOT EXISTS orders_open ON orders(id) WHERE status != 'cancelled' AND (status != 'served' OR paid_at IS NULL);
CREATE INDEX IF NOT EXISTS calls_open ON calls(id) WHERE done_at IS NULL;
`);

export function tx(fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const r = fn();
    db.exec('COMMIT');
    return r;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

// Table codes are random so nobody can order to another table by guessing a number.
export function newCode() {
  const abc = 'abcdefghjkmnpqrstuvwxyz23456789';
  return Array.from({ length: 10 }, () => abc[randomInt(abc.length)]).join('');
}

// Printed under the QR code and typed by the customer with each order. It is never part of the QR link,
// so a saved or shared link cannot order by itself.
export const newPin = () => String(randomInt(1000, 10000));

export const getSetting = (k, d) => db.prepare('SELECT value FROM settings WHERE key = ?').get(k)?.value ?? d;
export const setSetting = (k, v) => db.prepare('INSERT INTO settings VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(k, String(v));

if (!getSetting('seeded')) tx(() => {
  const c = db.prepare('INSERT INTO categories (name, image, sort) VALUES (?, ?, ?)');
  const i = db.prepare('INSERT INTO items (category_id, name, description, price, sort) VALUES (?, ?, ?, ?, ?)');
  menu.forEach(([name, img, items], s) => {
    const id = c.run(name, img ? `/img/${img}.webp` : null, s).lastInsertRowid;
    items.forEach(([n, p, d = ''], k) => i.run(id, n, d, p * 100, k));
  });
  const t = db.prepare('INSERT INTO tables (label, code, pin) VALUES (?, ?, ?)');
  for (let n = 1; n <= tableCount; n++) t.run(String(n), newCode(), newPin());
  setSetting('open', '1');
  setSetting('seeded', '1');
});

// Databases made before tables had a number to type.
if (!db.prepare('PRAGMA table_info(tables)').all().some((c) => c.name === 'pin')) db.exec('ALTER TABLE tables ADD COLUMN pin TEXT');
for (const t of db.prepare('SELECT id FROM tables WHERE pin IS NULL').all()) db.prepare('UPDATE tables SET pin = ? WHERE id = ?').run(newPin(), t.id);
