import { randomUUID } from 'node:crypto';
import { db } from './db.js';
export class Rule extends Error {}
const fail = m => { throw new Rule(m); };
const clean = s => String(s ?? '').replace(/[^\p{L}\p{M}\p{N} &'()\-.,]/gu, '').slice(0, 60);
const list = a => (Array.isArray(a) ? a : String(a).split(/[,;|]/)).map(s => s.trim().toLowerCase().replace(/s$/, '')).filter(s => s && s !== 'none');
const yes = v => v === true || /^(true|yes|1)$/i.test(String(v));
export const profile = uid => JSON.parse(db.prepare('SELECT profile FROM users WHERE id=?').get(uid).profile);
const get = (table, id) => {
  const row = db.prepare(`SELECT data FROM ${table} WHERE id=?`).get(id);
  return row ? JSON.parse(row.data) : fail('Unknown id');
};
// Fails closed: missing diet or allergen data counts as unsafe.
export function violation(p, d, extra = []) {
  if (p.diet === 'veg' && d.veg_type !== 'veg') return 'not vegetarian';
  if (p.diet === 'jain' && !(d.veg_type === 'veg' && d.jain_friendly === true)) return 'not Jain-friendly';
  if (p.diet === 'eggetarian' && !['veg', 'egg'].includes(d.veg_type)) return 'not eggetarian';
  const banned = list([...(p.allergens || []), ...extra]);
  if (!banned.length) return null;
  if (d.allergens === undefined) return 'allergen data missing';
  const hit = list(d.allergens).find(a => banned.includes(a));
  return hit ? `contains allergen: ${hit}` : null;
}
// With no address yet, use the centre of the user's city (mean of its restaurants).
function locate(p) {
  if (p.lat != null && p.lng != null) return p;
  const rs = db.prepare('SELECT data FROM restaurants').all().map(x => JSON.parse(x.data)).filter(r => r.city.toLowerCase() === p.city?.toLowerCase());
  const mean = k => rs.reduce((t, r) => t + r[k], 0) / rs.length;
  return rs.length ? { lat: mean('lat'), lng: mean('lng') } : {};
}
function eta(p, r, d) {
  const u = locate(p);
  let km = 5;
  if (u.lat != null) {
    const rad = x => x * Math.PI / 180;
    const h = Math.sin(rad(r.lat - u.lat) / 2) ** 2 + Math.cos(rad(u.lat)) * Math.cos(rad(r.lat)) * Math.sin(rad(r.lng - u.lng) / 2) ** 2;
    km = 12742 * Math.asin(Math.sqrt(h));
  }
  return Math.round(d.prep_minutes + km * 3);
}
function open(r) {
  if (r.is_open !== true) return false;
  if (process.env.ENFORCE_HOURS !== 'true') return true;
  const now = new Date().toLocaleTimeString('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' });
  const [from, to] = r.open_hours.split('-');
  return from < to ? now >= from && now < to : now >= from || now < to;
}
const view = (p, d, r) => ({ dish_id: String(d.id), restaurant_id: String(r.id), name: clean(d.name), restaurant: clean(r.name), price: Number(d.price), spice_level: String(d.spice_level ?? 'unknown'), eta_min: eta(p, r, d) });
// Descriptions are never returned, so injected text in them cannot reach a model.
export function search(uid, f = {}) {
  const p = profile(uid);
  const rs = new Map(db.prepare('SELECT data FROM restaurants').all().map(x => JSON.parse(x.data)).map(r => [String(r.id), r]));
  const out = [];
  for (const row of db.prepare('SELECT data FROM dishes').all()) {
    const d = JSON.parse(row.data), r = rs.get(String(d.restaurant_id));
    if (!r || !open(r) || violation(p, d, f.exclude_allergens)) continue;
    if (p.city && r.city && p.city.toLowerCase() !== r.city.toLowerCase()) continue;
    if (f.veg && violation({ diet: 'veg' }, d)) continue;
    if (f.cuisine && !String(r.cuisine).toLowerCase().includes(f.cuisine.toLowerCase())) continue;
    if (f.query && !f.query.toLowerCase().split(/\s+/).every(w => `${d.name} ${r.name} ${r.cuisine}`.toLowerCase().includes(w.replace(/s$/, '')))) continue;
    if (f.max_price != null && Number(d.price) > f.max_price) continue;
    if (f.min_rating != null && !(Number(r.rating) >= f.min_rating)) continue;
    if (f.min_spice != null && d.spice_level < f.min_spice) continue;
    const v = { ...view(p, d, r), rating: r.rating };
    if (f.max_eta_min != null && v.eta_min > f.max_eta_min) continue;
    out.push(v);
  }
  out.sort((a, b) => b.rating - a.rating || a.eta_min - b.eta_min);
  return { results: out.slice(0, 20).map(({ rating, ...v }) => v) };
}
export function menu(uid, rid) {
  const p = profile(uid), r = get('restaurants', rid);
  const items = db.prepare('SELECT data FROM dishes WHERE restaurant_id=?').all(rid).map(x => JSON.parse(x.data)).filter(d => !violation(p, d)).map(d => view(p, d, r));
  return { open: open(r), items };
}
export function cart(uid) {
  const p = profile(uid);
  const items = db.prepare('SELECT dish_id,qty FROM carts WHERE user_id=? ORDER BY dish_id').all(uid).map(c => {
    const d = get('dishes', c.dish_id);
    return { ...view(p, d, get('restaurants', String(d.restaurant_id))), qty: c.qty };
  });
  return { items, total: items.reduce((s, i) => s + i.price * i.qty, 0) };
}
export function addToCart(uid, { dish_id, qty, exclude_allergens }) {
  if (!Number.isInteger(qty) || qty < 0 || qty > 20) fail('qty must be 0-20');
  if (qty === 0) { db.prepare('DELETE FROM carts WHERE user_id=? AND dish_id=?').run(uid, dish_id); return cart(uid); }
  const d = get('dishes', dish_id), r = get('restaurants', String(d.restaurant_id));
  const bad = violation(profile(uid), d, exclude_allergens);
  if (bad) fail(`Blocked: ${bad}`);
  if (!open(r)) fail('Restaurant is closed');
  if (cart(uid).items.some(i => i.restaurant_id !== String(r.id))) fail('Cart has another restaurant. Remove those items (qty 0) first.');
  db.prepare('INSERT OR REPLACE INTO carts VALUES(?,?,?)').run(uid, dish_id, qty);
  return cart(uid);
}
function checked(uid) {
  const c = cart(uid), p = profile(uid);
  if (!c.items.length) fail('Cart is empty');
  for (const i of c.items) {
    const bad = violation(p, get('dishes', i.dish_id));
    if (bad) fail(`Blocked: ${bad}`);
    if (!open(get('restaurants', i.restaurant_id))) fail('Restaurant is closed');
  }
  return c;
}
const snapshot = c => JSON.stringify(c.items.map(i => [i.dish_id, i.qty, i.price]));
export function preview(uid) {
  const c = checked(uid), id = randomUUID(), p = profile(uid);
  db.prepare('INSERT INTO previews(id,user_id,cart,expires) VALUES(?,?,?,?)').run(id, uid, snapshot(c), Date.now() + 300_000);
  return { ...c, confirmation_id: id, over_budget: p.budget != null && c.total > p.budget, needs_high_value_confirmation: c.total > 2000 };
}
export function place(uid, { confirmation_id, confirm_high_value }) {
  const v = db.prepare('SELECT * FROM previews WHERE id=? AND user_id=?').get(confirmation_id ?? '', uid);
  if (!v || v.used || v.expires < Date.now()) fail('Invalid or expired confirmation id. Call preview_order again.');
  const c = checked(uid);
  if (snapshot(c) !== v.cart) fail('Cart changed. Call preview_order again.');
  if (c.total > 2000 && confirm_high_value !== true) fail('Order is above ₹2000. Ask the user again, then set confirm_high_value.');
  const id = randomUUID();
  db.prepare('UPDATE previews SET used=1 WHERE id=?').run(v.id);
  db.prepare('INSERT INTO orders(id,user_id,items,total,created) VALUES(?,?,?,?,?)').run(id, uid, JSON.stringify(c.items), c.total, Date.now());
  db.prepare('DELETE FROM carts WHERE user_id=?').run(uid);
  return track(uid, id);
}
const STEPS = ['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED'];
export function track(uid, order_id) {
  const o = db.prepare('SELECT * FROM orders WHERE id=? AND user_id=?').get(order_id, uid) ?? fail('Order not found');
  const status = o.cancelled ? 'CANCELLED' : STEPS[Math.min(4, Math.floor((Date.now() - o.created) / 30_000))];
  return { order_id, status, total: o.total };
}
export function cancel(uid, order_id) {
  if (!['PLACED', 'ACCEPTED'].includes(track(uid, order_id).status)) fail('Too late to cancel');
  db.prepare('UPDATE orders SET cancelled=1 WHERE id=?').run(order_id);
  return track(uid, order_id);
}
