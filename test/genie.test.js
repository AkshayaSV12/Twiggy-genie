import test from 'node:test';
import assert from 'node:assert';
import { chat, newSession } from '../src/genie.js';
const preview = total => ({ structuredContent: { confirmation_id: 'c1', total, items: [], needs_high_value_confirmation: total > 2000 } });
async function run(total, replies) {
  const calls = [], session = newSession();
  const client = {
    listTools: async () => ({ tools: [] }),
    callTool: async ({ name }) => { calls.push(name); return name === 'preview_order' ? preview(total) : { structuredContent: { order_id: 'o', status: 'PLACED' } }; },
  };
  let n = 0; // fake model: previews, then tries to place on its own
  const llm = async () => [[{ functionCall: { name: 'preview_order' } }], [{ functionCall: { name: 'place_order' } }], [{ text: 'ok' }]][n++] ?? [{ text: 'ok' }];
  for (const text of ['dosa', ...replies]) await chat({ client, session, text, emit: () => {}, llm });
  return calls.filter(c => c === 'place_order').length;
}
test('model cannot place an order by itself', async () => assert.equal(await run(100, []), 0));
test('yes places the order', async () => assert.equal(await run(100, ['yes']), 1));
test('other replies cancel the pending yes', async () => assert.equal(await run(100, ['wait', 'yes']), 0));
test('above 2000 needs two yeses', async () => { assert.equal(await run(2500, ['yes']), 0); assert.equal(await run(2500, ['yes', 'yes']), 1); });
