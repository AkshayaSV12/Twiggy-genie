import express from 'express';
import { randomUUID, randomBytes, createHash, scryptSync, timingSafeEqual } from 'node:crypto';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { z } from 'zod';
import { db, seed } from './db.js';
import * as c from './commerce.js';
import { chat, connect, newSession } from './genie.js';
const sha = s => createHash('sha256').update(s).digest('hex');
const Profile = z.object({ diet: z.enum(['veg', 'jain', 'eggetarian', 'nonveg']), allergens: z.array(z.string()).default([]), city: z.string().optional(), address: z.string().max(200).optional(), budget: z.number().positive().optional(), lat: z.number().optional(), lng: z.number().optional() });
const item = z.object({ dish_id: z.string(), restaurant_id: z.string(), name: z.string(), restaurant: z.string(), price: z.number(), spice_level: z.string(), eta_min: z.number(), qty: z.number().optional() });
const cartOut = { items: z.array(item), total: z.number() };
const orderOut = { order_id: z.string(), status: z.string(), total: z.number() };
const allergens = z.array(z.string()).optional();
const diet = z.enum(['veg', 'jain']).optional(); // can only make the profile stricter
function mcp(uid) {
  const s = new McpServer({ name: 'twiggy', version: '1.0.0' });
  const tool = (name, description, inputSchema, outputSchema, fn) =>
    s.registerTool(name, { description, inputSchema, outputSchema }, async a => {
      try {
        const out = fn(a);
        return { content: [{ type: 'text', text: JSON.stringify(out) }], structuredContent: out };
      } catch (e) {
        if (!(e instanceof c.Rule)) console.error(e);
        return { isError: true, content: [{ type: 'text', text: e instanceof c.Rule ? e.message : 'Internal error' }] };
      }
    });
  tool('search_restaurants', 'Search dishes in open restaurants, filtered for user diet and allergens.', { query: z.string().optional(), cuisine: z.string().optional(), veg: z.boolean().optional(), max_price: z.number().optional(), min_rating: z.number().optional(), max_eta_min: z.number().optional(), min_spice: z.number().optional(), exclude_allergens: allergens, diet }, { results: z.array(item) }, a => c.search(uid, a));
  tool('get_menu', 'Safe dishes of one restaurant.', { restaurant_id: z.string() }, { open: z.boolean(), items: z.array(item) }, a => c.menu(uid, a.restaurant_id));
  tool('add_to_cart', 'Set quantity of a dish (0 removes).', { dish_id: z.string(), qty: z.number().int().min(0).max(20), exclude_allergens: allergens, diet }, cartOut, a => c.addToCart(uid, a));
  tool('view_cart', 'Show the cart.', {}, cartOut, () => c.cart(uid));
  tool('preview_order', 'Preview the order. Show it and wait for yes.', {}, { ...cartOut, confirmation_id: z.string(), over_budget: z.boolean(), needs_high_value_confirmation: z.boolean() }, () => c.preview(uid));
  tool('place_order', 'Place a previewed order after the user says yes.', { confirmation_id: z.string(), confirm_high_value: z.boolean().optional() }, orderOut, a => c.place(uid, a));
  tool('track_order', 'Order status.', { order_id: z.string() }, orderOut, a => c.track(uid, a.order_id));
  tool('cancel_order', 'Cancel before preparation starts.', { order_id: z.string() }, orderOut, a => c.cancel(uid, a.order_id));
  return s;
}
seed();
const app = express();
app.use(express.json({ limit: '50kb' }));
// Public by contract: always creates a new, isolated user.
app.post('/api/eval/token', (req, res) => {
  const p = Profile.safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: p.error.issues });
  const id = randomUUID(), token = randomBytes(32).toString('hex');
  db.prepare('INSERT INTO users VALUES(?,?,?,?)').run(id, null, null, JSON.stringify(p.data));
  db.prepare('INSERT INTO tokens VALUES(?,?,?)').run(sha(token), id, Date.now() + 30 * 864e5);
  res.json({ token });
});
const Creds = z.object({ email: z.string().email(), password: z.string().min(8) });
const userFor = token => token && db.prepare('SELECT user_id FROM tokens WHERE hash=? AND expires>?').get(sha(token), Date.now())?.user_id;
const hash = (pw, salt) => scryptSync(pw, salt, 32);
function issue(uid) {
  const token = randomBytes(32).toString('hex');
  db.prepare('INSERT INTO tokens VALUES(?,?,?)').run(sha(token), uid, Date.now() + 30 * 864e5);
  return { token };
}
app.use(express.static('public'));
app.post('/api/signup', (req, res) => {
  const cr = Creds.safeParse(req.body), p = Profile.safeParse(req.body.profile);
  if (!cr.success || !p.success) return res.status(400).json({ error: 'Check email, password (8+ characters) and profile' });
  const id = randomUUID(), salt = randomBytes(16).toString('hex');
  try { db.prepare('INSERT INTO users VALUES(?,?,?,?)').run(id, cr.data.email, `${salt}:${hash(cr.data.password, salt).toString('hex')}`, JSON.stringify(p.data)); }
  catch { return res.status(409).json({ error: 'Email already registered' }); }
  res.json(issue(id));
});
app.post('/api/login', (req, res) => {
  const cr = Creds.safeParse(req.body);
  const u = cr.success && db.prepare('SELECT * FROM users WHERE email=?').get(cr.data.email);
  const [salt, stored] = u?.pass?.split(':') ?? [];
  if (!stored || !timingSafeEqual(hash(cr.data.password, salt), Buffer.from(stored, 'hex'))) return res.status(401).json({ error: 'Wrong email or password' });
  res.json(issue(u.id));
});
// Commerce REST API: same rules as the MCP tools.
const api = (fn) => (req, res) => {
  const uid = userFor(req.headers.authorization?.replace(/^Bearer /, ''));
  if (!uid) return res.status(401).json({ error: 'Unauthorized' });
  try { res.json(fn(uid, req)); }
  catch (e) {
    if (!(e instanceof c.Rule)) console.error(e);
    res.status(e instanceof c.Rule ? 409 : 500).json({ error: e instanceof c.Rule ? e.message : 'Internal error' });
  }
};
const num = v => v === undefined ? undefined : Number(v);
app.get('/api/restaurants/search', api((u, { query: q }) => c.search(u, { query: q.query && String(q.query), cuisine: q.cuisine && String(q.cuisine), veg: q.veg === 'true', max_price: num(q.max_price), min_rating: num(q.min_rating), max_eta_min: num(q.max_eta_min), min_spice: num(q.min_spice) })));
app.get('/api/restaurants/:id/menu', api((u, r) => c.menu(u, r.params.id)));
app.get('/api/usual', api(u => c.usual(u) ?? {}));
// Live tracking: Server-Sent Events, one message per status change.
app.get('/api/orders/:id/stream', (req, res) => {
  const uid = userFor(req.headers.authorization?.replace(/^Bearer /, ''));
  if (!uid) return res.status(401).json({ error: 'Unauthorized' });
  let last, timer;
  const push = () => {
    const o = c.track(uid, req.params.id);
    if (o.status !== last) res.write(`data: ${JSON.stringify(o)}\n\n`);
    last = o.status;
    if (['DELIVERED', 'CANCELLED'].includes(o.status)) { clearInterval(timer); res.end(); }
  };
  try { c.track(uid, req.params.id); } catch { return res.status(404).json({ error: 'Order not found' }); }
  res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
  timer = setInterval(push, 3000);
  res.on('close', () => clearInterval(timer));
  push();
});
app.get('/api/cart', api(u => c.cart(u)));
app.post('/api/cart', api((u, r) => c.addToCart(u, { dish_id: String(r.body.dish_id), qty: r.body.qty })));
app.post('/api/orders/preview', api(u => c.preview(u)));
app.post('/api/orders', api((u, r) => c.place(u, { confirmation_id: String(r.body.confirmation_id), confirm_high_value: r.body.confirm_high_value })));
app.get('/api/orders/:id', api((u, r) => c.track(u, r.params.id)));
app.post('/api/orders/:id/cancel', api((u, r) => c.cancel(u, r.params.id)));
const sessions = new Map();
function loadSession(token) {
  const row = db.prepare('SELECT data FROM sessions WHERE token=?').get(sha(token));
  if (!row) return newSession();
  const d = JSON.parse(row.data);
  return { ...newSession(), ...d, exclude: new Set(d.exclude) };
}
const saveSession = (token, s) => db.prepare('INSERT OR REPLACE INTO sessions VALUES(?,?)').run(sha(token), JSON.stringify({ ...s, busy: false, exclude: [...s.exclude] }));
// Public demo login for judges.
if (!db.prepare('SELECT 1 FROM users WHERE email=?').get('demo@twiggy.test')) {
  const salt = randomBytes(16).toString('hex');
  db.prepare('INSERT INTO users VALUES(?,?,?,?)').run(randomUUID(), 'demo@twiggy.test', `${salt}:${hash('demo-pass-123', salt).toString('hex')}`, JSON.stringify({ diet: 'veg', allergens: ['peanut'], city: 'Bengaluru', budget: 500 }));
}
app.post('/api/chat', async (req, res) => {
  const token = req.headers.authorization?.replace(/^Bearer /, '');
  if (!userFor(token)) return res.status(401).json({ error: 'Unauthorized' });
  const text = String(req.body.text ?? '').slice(0, 1000);
  const session = sessions.get(token) ?? loadSession(token);
  sessions.set(token, session);
  if (session.busy) return res.status(429).json({ error: 'Still working' });
  session.busy = true;
  res.setHeader('content-type', 'application/x-ndjson');
  const emit = e => res.write(JSON.stringify(e) + '\n');
  const before = session.history.length;
  let client;
  try {
    client = await connect(`http://127.0.0.1:${process.env.PORT || 3000}/mcp`, token);
    if (text) await chat({ client, session, text, emit, past: c.usual(userFor(token)) });
    emit({ type: 'cart', out: (await client.callTool({ name: 'view_cart', arguments: {} })).structuredContent });
  } catch (e) {
    console.error(e);
    session.history.length = before;
    emit({ type: 'text', text: 'Something went wrong. Please try again.' });
  } finally { saveSession(token, session); session.busy = false; await client?.close(); res.end(); }
});
app.all('/mcp', async (req, res) => {
  const token = req.headers.authorization?.match(/^Bearer (.+)$/)?.[1];
  const row = token && db.prepare('SELECT user_id FROM tokens WHERE hash=? AND expires>?').get(sha(token), Date.now());
  if (!row) return res.status(401).json({ error: 'Unauthorized' });
  if (req.method !== 'POST') return res.status(405).end();
  const server = mcp(row.user_id);
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
  res.on('close', () => { transport.close(); server.close(); });
  await server.connect(transport);
  await transport.handleRequest(req, res, req.body);
});
app.listen(process.env.PORT || 3000, () => console.log('Twiggy up'));
