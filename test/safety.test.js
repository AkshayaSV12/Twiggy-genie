import test from 'node:test';
import assert from 'node:assert';
process.env.DB_PATH = ':memory:';
const { db, seed } = await import('../src/db.js');
const c = await import('../src/commerce.js');
const { learn, newSession } = await import('../src/genie.js');
seed();

test('allergy words people type are all blocked', () => {
  const cases = { 'tree nuts': 'tree_nut', milk: 'dairy', prawns: 'shellfish', groundnut: 'peanut', 'Soya': 'soy', nuts: 'peanut' };
  for (const [typed, tag] of Object.entries(cases)) assert.ok(c.violation({ allergens: [typed] }, { allergens: [tag] }), typed);
});
test('chat limits are learned', () => {
  const s = newSession();
  learn(s, "I'm allergic to peanuts and soy, I am vegetarian, under ₹300 in 30 minutes");
  assert.deepEqual([...s.exclude].sort(), ['peanut', 'soy']);
  assert.deepEqual([s.diet, s.cap, s.eta], ['veg', 300, 30]);
  const t = newSession();
  learn(t, 'no dairy or gluten. non-veg egg fried rice');
  assert.deepEqual([...t.exclude].sort(), ['dairy', 'gluten']);
  assert.equal(t.diet, null);
});
db.prepare('INSERT INTO users VALUES(?,?,?,?)').run('n', null, null, JSON.stringify({ diet: 'nonveg', allergens: [], city: 'Bengaluru' }));
test('diet said in chat is enforced by the server', () => {
  const rows = c.search('n', { diet: 'veg' }).results;
  assert.ok(rows.length);
  const open = new Set(db.prepare('SELECT data FROM restaurants').all().map(x => JSON.parse(x.data)).filter(r => r.is_open).map(r => r.id));
  const meat = db.prepare('SELECT data FROM dishes').all().map(x => JSON.parse(x.data)).find(d => d.veg_type === 'nonveg' && open.has(d.restaurant_id));
  assert.throws(() => c.addToCart('n', { dish_id: meat.id, qty: 1, diet: 'veg' }), /vegetarian/);
});
test('order moves through every status, and becomes the usual', t => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
  c.addToCart('n', { dish_id: c.search('n', {}).results[0].dish_id, qty: 1 });
  const { order_id } = c.place('n', { confirmation_id: c.preview('n').confirmation_id });
  for (const status of ['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED']) {
    assert.equal(c.track('n', order_id).status, status);
    t.mock.timers.tick(30_000);
  }
  assert.throws(() => c.cancel('n', order_id), /Too late/);
  assert.equal(c.usual('n').items.length, 1);
});
test('search filters work', () => {
  const r = c.search('n', { max_price: 200, max_eta_min: 45, veg: true }).results;
  assert.ok(r.every(x => x.price <= 200 && x.eta_min <= 45));
});
