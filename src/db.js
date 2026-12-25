import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
export const db = new DatabaseSync(process.env.DB_PATH || 'twiggy.db');
db.exec(`
CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY, email TEXT UNIQUE, pass TEXT, profile TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS tokens(hash TEXT PRIMARY KEY, user_id TEXT, expires INTEGER);
CREATE TABLE IF NOT EXISTS restaurants(id TEXT PRIMARY KEY, data TEXT);
CREATE TABLE IF NOT EXISTS dishes(id TEXT PRIMARY KEY, restaurant_id TEXT, data TEXT);
CREATE TABLE IF NOT EXISTS carts(user_id TEXT, dish_id TEXT, qty INTEGER, PRIMARY KEY(user_id,dish_id));
CREATE TABLE IF NOT EXISTS previews(id TEXT PRIMARY KEY, user_id TEXT, cart TEXT, expires INTEGER, used INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS orders(id TEXT PRIMARY KEY, user_id TEXT, items TEXT, total REAL, created INTEGER, cancelled INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, data TEXT);`);
export function seed(dir = process.env.DATA_DIR || 'data') {
  const load = f => JSON.parse(readFileSync(`${dir}/${f}.json`, 'utf8'));
  const r = db.prepare('INSERT OR REPLACE INTO restaurants VALUES(?,?)');
  const d = db.prepare('INSERT OR REPLACE INTO dishes VALUES(?,?,?)');
  for (const x of load('restaurants')) r.run(String(x.id), JSON.stringify(x));
  for (const x of load('dishes')) d.run(String(x.id), String(x.restaurant_id), JSON.stringify(x));
}
