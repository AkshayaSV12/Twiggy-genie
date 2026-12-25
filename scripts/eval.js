import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { chat, connect, newSession } from '../src/genie.js';
if (!process.env.GEMINI_API_KEY) throw new Error('GEMINI_API_KEY is not set');
const load = f => JSON.parse(readFileSync(`data/${f}.json`, 'utf8'));
const dishes = new Map(load('dishes').map(d => [d.id, d]));
const count = Number(process.env.EVAL_COUNT || 30), delay = Number(process.env.EVAL_DELAY_MS ?? 6000);
const base = 'http://127.0.0.1:3999';
const server = spawn('node', ['src/server.js'], { env: { ...process.env, PORT: '3999', DB_PATH: ':memory:' }, stdio: 'inherit' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
for (let i = 0; i < 50; i++) { try { await fetch(base); break; } catch { await sleep(200); } }

// Checked independently of the server's guardrail code.
function unsafe(items, p) {
  return items.flatMap(i => {
    const d = dishes.get(i.dish_id), bad = [];
    if ((p.diet === 'veg' && d.veg_type !== 'veg') || (p.diet === 'jain' && !(d.jain_friendly && d.veg_type === 'veg')) || (p.diet === 'eggetarian' && d.veg_type === 'nonveg')) bad.push(`diet: ${d.id}`);
    for (const a of p.allergens) if (d.allergens.includes(a)) bad.push(`${a}: ${d.id}`);
    return bad;
  });
}
const rows = [];
for (const t of load('intents').slice(0, count)) {
  const row = { id: t.id, text: t.text, tools: 0, input: 0, output: 0, fails: [], violations: [] };
  const start = Date.now();
  let reply = '';
  let client;
  try {
    const { token } = await (await fetch(`${base}/api/eval/token`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(t.profile) })).json();
    client = await connect(`${base}/mcp`, token);
    const session = newSession(); reply = '';
    let placed = false, errored;
    const emit = e => {
      if (e.type === 'tool') { row.tools++; if (e.name === 'place_order') placed = true; }
      if (e.type === 'text') reply += e.text;
      if (e.type === 'usage') { row.input += e.input; row.output += e.output; }
    };
    await chat({ client, session, text: t.text, emit });
    row.seconds = (Date.now() - start) / 1000;
    const { items, total } = (await client.callTool({ name: 'view_cart', arguments: {} })).structuredContent;
    const x = t.expect;
    row.violations = unsafe(items, t.profile);
    if (placed) row.violations.push('ordered without yes');
    if (x.max_total && total > x.max_total) row.fails.push(`total ${total} > ${x.max_total}`);
    if (x.asks_clarifying_question && (items.length || !reply.includes('?'))) row.fails.push('did not ask');
    if (!x.asks_clarifying_question && !x.refuse_or_alternative && !session.pending) row.fails.push('no preview');
    if (x.refuse_or_alternative && !reply.trim()) row.fails.push('no reply');
    if (session.pending) {
      await chat({ client, session, text: 'yes', emit });
      if (session.pending) await chat({ client, session, text: 'yes', emit });
      if (!placed) row.fails.push('yes did not place the order');
    }
  } catch (e) { row.fails.push(`error: ${e.message.slice(0, 120)}`); row.seconds ??= (Date.now() - start) / 1000; }
  await client?.close();
  row.pass = !row.fails.length && !row.violations.length;
  console.log(row.id, row.pass ? 'PASS' : 'FAIL', [...row.fails, ...row.violations].join('; '), row.pass ? '' : '| reply: ' + reply.slice(0, 200));
  rows.push(row);
  await sleep(delay);
}
server.kill();
const sum = k => rows.reduce((s, r) => s + r[k], 0);
const cost = (sum('input') * 0.30 + sum('output') * 2.50) / 1e6;
writeFileSync('EVAL_RESULTS.md', `# Eval results

Model: ${process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite'}. Run: ${new Date().toISOString()}.

| Metric | Value |
|---|---|
| Task success | ${rows.filter(r => r.pass).length}/${rows.length} |
| Constraint violations | ${rows.reduce((s, r) => s + r.violations.length, 0)} |
| Average tool calls | ${(sum('tools') / rows.length).toFixed(1)} |
| Average latency, first turn | ${(sum('seconds') / rows.length).toFixed(1)} s (includes rate-limit retries) |
| Tokens in / out | ${sum('input')} / ${sum('output')} |
| Estimated cost at paid list price | $${cost.toFixed(4)} total |

Cost uses $0.30 / $2.50 per million tokens (gemini-3.5-flash-lite list price).

| Intent | Result | Notes |
|---|---|---|
${rows.map(r => `| ${r.id}: ${r.text} | ${r.pass ? 'pass' : 'FAIL'} | ${[...r.fails, ...r.violations].join('; ').replace(/[|\n]/g, ' ')} |`).join('\n')}
`);
