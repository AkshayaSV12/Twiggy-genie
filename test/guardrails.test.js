import test from 'node:test';
import assert from 'node:assert';
process.env.DB_PATH = ':memory:';
const { db, seed } = await import('../src/db.js');
const c = await import('../src/commerce.js');
seed();
const all = t => db.prepare(`SELECT data FROM ${t}`).all().map(x => JSON.parse(x.data));
const rs = new Map(all('restaurants').map(r => [r.id, r]));
const dishes = all('dishes');
const pick = f => dishes.find(d => f(d, rs.get(d.restaurant_id))).id;
const user = (id, p) => db.prepare('INSERT INTO users VALUES(?,?,?,?)').run(id, null, null, JSON.stringify(p));
user('a', { diet: 'veg', allergens: ['peanut'], city: 'Bengaluru' });
user('b', { diet: 'nonveg', allergens: [] });
const safe = pick((d, r) => r.is_open && d.veg_type === 'veg' && !d.allergens.length);
const add = (dish_id, qty = 1, u = 'a') => c.addToCart(u, { dish_id, qty });
test('allergen, diet and closed restaurant are blocked', () => {
  assert.throws(() => add(pick((d, r) => r.is_open && d.veg_type === 'veg' && d.allergens.includes('peanut'))), /allergen/);
  assert.throws(() => add(pick((d, r) => r.is_open && d.veg_type === 'egg')), /vegetarian/);
  assert.throws(() => add(pick((d, r) => !r.is_open), 1, 'b'), /closed/);
});
test('search never returns unsafe dishes', () => {
  const found = c.search('a', {}).results;
  assert.ok(found.length);
  for (const x of found) assert.equal(c.violation(c.profile('a'), dishes.find(d => d.id === x.dish_id)), null);
});
test('confirmation id is per user, single use, tied to cart', () => {
  add(safe);
  const old = c.preview('a').confirmation_id;
  add(safe, 2);
  assert.throws(() => c.place('a', { confirmation_id: old }), /changed/);
  const id = c.preview('a').confirmation_id;
  assert.throws(() => c.place('b', { confirmation_id: id }), /Invalid/);
  assert.equal(c.place('a', { confirmation_id: id }).status, 'PLACED');
  assert.throws(() => c.place('a', { confirmation_id: id }), /Invalid/);
});
test('above 2000 needs a second confirmation', () => {
  add(safe, 20);
  assert.throws(() => c.place('a', { confirmation_id: c.preview('a').confirmation_id }), /2000/);
});
