// Rein on LongBench v2 (PREREGISTRO-lb2.md): any context. A stratified sample of short and medium contexts, three
// conditions on Claude Haiku 5.5 (the whole context, RAG, Rein), graded by the letter: no judge.
//   node --env-file-if-exists=../.env lb2/run-lb2.mjs --pilot --budget=1
//   node --env-file-if-exists=../.env lb2/run-lb2.mjs --budget=10
// The data stays in lb2/data (not in git); the sample's ids go to lb2/sample.json.

import Anthropic from '@anthropic-ai/sdk';
import { createHash } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { bm25, chunk as chunk2, compile, createRein } from '../engine-js/src/index.mjs';
import { tokensOf } from '../engine-js/src/text.mjs';
import { chunk } from './chunk-v1.mjs';

const HERE = new URL('.', import.meta.url).pathname;
const arg = (name, fallback) => process.argv.find((one) => one.startsWith(`--${name}=`))?.split('=')[1] ?? fallback;
const pilot = process.argv.includes('--pilot');
const fresh = arg('set', 'sample') === 'fresh';
const confirm = arg('set', 'sample') === 'confirm';
const conds = arg('conds', 'rein,rag,todo').split(',');
const budget = Number(arg('budget', '1'));
const parallel = Number(arg('parallel', '6'));
const parallelTodo = Number(arg('parallel-todo', '3'));
const out = `${HERE}${arg('out', pilot ? 'runs-pilot' : fresh ? 'runs-fresh' : confirm ? 'runs-confirm' : 'runs')}`;
const PER_DOMAIN = 15;
const PER_DOMAIN_FRESH = 8;
const PIECES = 8;
const REIN_BUDGET = 2000;
const PART = 10_000;
const TURNS = 8;
const MODEL = 'claude-haiku-5-5';
const PRICE = { short: { input: 0.10, output: 0.50, read: 0.01, write: 0.125 }, long: { input: 0.50, output: 2.50, read: 0.05, write: 0.625 } };
const client = new Anthropic();
let spent = 0;

// ── the sample: short and medium contexts, per domain a seeded shuffle; first 15 the sample, the next the pilot's ──
function seeded(seed) { let state = seed >>> 0; return () => { state = (state + 0x6d2b79f5) >>> 0; let t = state; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const data = JSON.parse(readFileSync(`${HERE}data/data.json`, 'utf8')).filter((item) => item.length !== 'long');
const byDomain = new Map();
for (const item of data) byDomain.set(item.domain, [...(byDomain.get(item.domain) ?? []), item]);
const sample = [];
const pilotSet = [];
for (const [domain, items] of [...byDomain.entries()].sort()) {
  const random = seeded(2026 + domain.length);
  const shuffled = items.map((item) => ({ item, key: random() })).sort((a, b) => a.key - b.key).map((one) => one.item);
  sample.push(...shuffled.slice(0, PER_DOMAIN));
  if (shuffled[PER_DOMAIN]) pilotSet.push(shuffled[PER_DOMAIN]);
}
writeFileSync(`${HERE}sample.json`, JSON.stringify({ perDomain: PER_DOMAIN, ids: sample.map((item) => item._id), pilot: pilotSet.map((item) => item._id) }, null, 2));
// PREREGISTRO-lb2-rein2.md: questions never run before, drawn after Rein 0.2 was written, by the same rule with another
// seed, from what the sample and the pilot did not take
const taken = new Set([...sample, ...pilotSet].map((item) => item._id));
const freshSet = [];
for (const [domain, items] of [...byDomain.entries()].sort()) {
  const random = seeded(7919 + domain.length);
  freshSet.push(...items.filter((item) => !taken.has(item._id)).map((item) => ({ item, key: random() })).sort((a, b) => a.key - b.key).slice(0, PER_DOMAIN_FRESH).map((one) => one.item));
}
writeFileSync(`${HERE}sample-fresh.json`, JSON.stringify({ perDomain: PER_DOMAIN_FRESH, ids: freshSet.map((item) => item._id) }, null, 2));
// PREREGISTRO-lb2-confirmar.md: every short and medium question that the sample, the pilot and the fresh set left
const freshTaken = new Set(freshSet.map((item) => item._id));
const confirmSet = data.filter((item) => !taken.has(item._id) && !freshTaken.has(item._id));
writeFileSync(`${HERE}sample-confirm.json`, JSON.stringify({ ids: confirmSet.map((item) => item._id) }, null, 2));
const questions = pilot ? pilotSet : fresh ? freshSet : confirm ? confirmSet : sample;

// ── the paper's own answer template (prompts/0shot.txt), word for word ──
const TEMPLATE = readFileSync(`${HERE}0shot.txt`, 'utf8');
const promptOf = (item, doc) => TEMPLATE.replace('$DOC$', doc).replace('$Q$', item.question).replace('$C_A$', item.choice_A).replace('$C_B$', item.choice_B).replace('$C_C$', item.choice_C).replace('$C_D$', item.choice_D);
const queryOf = (item) => `${item.question} ${item.choice_A} ${item.choice_B} ${item.choice_C} ${item.choice_D}`;
/** A context as Rein's files: parts of about 10,000 characters, cut at a line where it can. */
function partsOf(item) {
  const parts = [];
  let rest = item.context;
  while (rest.length) {
    let cut = Math.min(PART, rest.length);
    if (cut < rest.length) { const at = rest.lastIndexOf('\n', cut); if (at > PART * 0.5) cut = at; }
    parts.push(rest.slice(0, cut));
    rest = rest.slice(cut);
  }
  return parts.map((text, index) => ({ path: `context/part-${String(index + 1).padStart(3, '0')}`, text: `# Part ${index + 1} of ${parts.length}\n\n${text}` }));
}

mkdirSync(`${HERE}cache`, { recursive: true });
const compileBill = { calls: 0, dollars: 0 };
async function cachedAsk(system, content, { schema } = {}, bill = null) {
  const key = createHash('sha256').update(`${MODEL}\n${system}\n${content}\n${JSON.stringify(schema ?? null)}`).digest('hex').slice(0, 32);
  const file = `${HERE}cache/${key}.json`;
  if (existsSync(file)) { const kept = JSON.parse(readFileSync(file, 'utf8')); if (bill) bill.dollars += kept.dollars ?? 0; return kept.output; }
  const response = await client.messages.create({ model: MODEL, max_tokens: 2000, system, messages: [{ role: 'user', content }], output_config: { effort: 'low', ...(schema ? { format: { type: 'json_schema', schema } } : {}) } });
  const text = response.content.filter((block) => block.type === 'text').map((block) => block.text).join('').trim();
  const output = schema ? JSON.parse(text) : text;
  const dollars = ((response.usage.input_tokens ?? 0) * PRICE.short.input + (response.usage.output_tokens ?? 0) * PRICE.short.output) / 1e6;
  compileBill.calls += 1;
  compileBill.dollars += dollars;
  spent += dollars;
  if (bill) bill.dollars += dollars;
  writeFileSync(file, JSON.stringify({ output, dollars, engine: '0.2' }));
  return output;
}

async function setup(cond, item) {
  if (cond === 'todo') return { system: undefined, first: promptOf(item, item.context), tools: [], run: () => null };
  if (cond === 'rag') {
    const pieces = chunk(partsOf(item));
    const found = bm25(pieces, (piece) => piece.text)(queryOf(item), PIECES).map(({ item: piece }) => `[${piece.path}]\n${piece.text}`);
    return { system: undefined, first: promptOf(item, found.join('\n\n')), tools: [], run: () => null };
  }
  // PREREGISTRO-lb2-rag2.md: RAG on Rein 0.2's chunker, so the chunker stops being a difference between the two.
  // rag2: the same rule as rag (8 pieces); rag2b: the same budget as Rein (2,000 estimated tokens), best first
  if (cond === 'rag2' || cond === 'rag2b') {
    const ranked = bm25(chunk2(partsOf(item)), (piece) => piece.text)(queryOf(item), Infinity).map(({ item: piece }) => piece);
    const chosen = [];
    let used = 0;
    for (const piece of ranked) {
      if (cond === 'rag2' && chosen.length >= PIECES) break;
      if (cond === 'rag2b' && used + tokensOf(piece.text) > REIN_BUDGET) continue;
      chosen.push(piece);
      used += tokensOf(piece.text);
    }
    return { system: undefined, first: promptOf(item, chosen.map((piece) => `[${piece.path}]\n${piece.text}`).join('\n\n')), tools: [], run: () => null };
  }
  // rust: Rein 0.2 served by the Rust binary (`rein serve`) from the index `rein compile` wrote, over the same stores
  // rein2 compiled (the cache answers, so compiling costs nothing). Rein 0.2's purpose goes before its prefix, as in rein2.
  // a repetition (`@2`, `@3`) is the same condition run again: Haiku answers otherwise on the same input about 6 times
  // in 45 (PREREGISTRO-lb2-leer-mas.md)
  if (/@\d+$/.test(cond)) return setup(cond.replace(/@\d+$/, ''), item);
  // rust-b<budget>-a<around>: rein serve reading more, and with the neighbours of each piece found
  // …-nn: the same store with no notes and no questions, as an agent that compiles without a model would have
  const reading = cond.match(/^rust(?:-b(\d+))?(?:-a(\d+))?(-nn)?$/);
  if (reading) return rustSetup(item, [...(reading[1] ? ['--budget', reading[1]] : []), ...(reading[2] ? ['--around', reading[2]] : [])], { notes: !reading[3] });
  // rein2again: rein2 run a second time, to see how often the same model on the same input answers otherwise
  if (cond === 'rein2again') return setup('rein2', item);
  if (cond === 'rein') throw new Error('rein is Rein 0.1, measured at commit a48468f; this engine is 0.2 (rein2)');
  const bill = { dollars: 0 };
  const store = await compile({ docs: partsOf(item), rules: [], ask: (system, content, options) => cachedAsk(system, content, options, bill), lang: 'en' });
  // rein: Rein 0.1 as preregistered (8 pieces); rein2: Rein 0.2 with its defaults (PREREGISTRO-lb2-rein2.md)
  const rein = createRein(store, { purpose: 'You answer questions about a long text. Ask for more of it with the knowledge tool when the pieces you have are not enough.', ...(cond === 'rein' ? { pieces: PIECES } : {}) });
  const built = rein.context({ request: 'x', query: queryOf(item) });
  // Rein's first message is its pieces (with its notes and the rules it recalls); the paper's template wraps them
  const pieces = built.first.slice(0, built.first.lastIndexOf('\n\nx')).trim();
  return { system: [{ type: 'text', text: built.prefix, cache_control: { type: 'ephemeral' } }], first: promptOf(item, pieces), tools: built.tools, run: built.run, compileCost: bill.dollars };
}

const REIN_BIN = new URL('../../target/release/rein', import.meta.url).pathname;
const PURPOSE = 'You answer questions about a long text. Ask for more of it with the knowledge tool when the pieces you have are not enough.';
async function rustSetup(item, flags = [], { notes = true } = {}) {
  const bill = { dollars: 0 };
  const compiled = await compile({ docs: partsOf(item), rules: [], ask: (system, content, options) => cachedAsk(system, content, options, bill), lang: 'en' });
  const store = notes ? compiled : { ...compiled, docs: compiled.docs.map((doc) => ({ ...doc, note: '', questions: '' })) };
  const dir = `${HERE}rust-stores/${item._id}${notes ? '' : '-nn'}`;
  mkdirSync(`${dir}/.rein`, { recursive: true });
  mkdirSync(`${dir}/docs/context`, { recursive: true });
  for (const doc of store.docs) writeFileSync(`${dir}/docs/${doc.path}.md`, doc.text);
  writeFileSync(`${dir}/.rein/store.json`, JSON.stringify({ ...store, docs: store.docs.map((doc) => ({ ...doc, path: `${doc.path}.md` })) }));
  const built = spawnSync(REIN_BIN, ['compile', `${dir}/docs`, '--store', `${dir}/.rein`, '--lang', 'en'], { env: { ...process.env, ANTHROPIC_API_KEY: '', ANTHROPIC_AUTH_TOKEN: '' }, encoding: 'utf8' });
  if (built.status !== 0 || !existsSync(`${dir}/.rein/index.json`)) throw new Error(`rein compile: ${built.stderr}`);
  const child = spawn(REIN_BIN, ['serve', '--store', `${dir}/.rein`, ...flags], { stdio: ['pipe', 'pipe', 'inherit'] });
  const waiting = new Map();
  let last = 0;
  createInterface({ input: child.stdout }).on('line', (line) => { const reply = JSON.parse(line); waiting.get(reply.id)(reply); waiting.delete(reply.id); });
  const call = (method, params) => new Promise((resolve, reject) => { last += 1; waiting.set(last, (reply) => (reply.error ? reject(new Error(reply.error.message)) : resolve(reply.result))); child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: last, method, params })}\n`); });
  const context = await call('rein/context', { request: 'x', query: queryOf(item) });
  let recalled = context.recalled;
  const pieces = context.first.slice(0, context.first.lastIndexOf('\n\nx')).trim();
  const run = async (name, input) => { const answer = await call('rein/run', { name, input, recalled }); recalled = answer.recalled; return answer.text; };
  return { system: [{ type: 'text', text: `${PURPOSE}\n\n${context.system}`, cache_control: { type: 'ephemeral' } }], first: promptOf(item, pieces), tools: context.tools, run, stop: () => child.stdin.end(), compileCost: bill.dollars };
}

const costOf = (used) => { const price = used.input + used.read + used.write > 100_000 ? PRICE.long : PRICE.short; return (used.input * price.input + used.output * price.output + used.read * price.read + used.write * price.write) / 1e6; };
const letterOf = (text) => (text.match(/correct answer is[^A-D]*\(?([A-D])\)?/i) ?? text.match(/\(([A-D])\)/) ?? [])[1] ?? null;

async function answer(cond, item) {
  const built = await setup(cond, item);
  const messages = [{ role: 'user', content: built.first }];
  const usage = { input: 0, output: 0, read: 0, write: 0 };
  let start = null, cost = 0, text = '', turns = 0;
  const calls = [];
  for (; turns < TURNS; turns += 1) {
    const response = await client.messages.create({ model: MODEL, max_tokens: 8000, output_config: { effort: 'medium' }, ...(built.system ? { system: built.system } : {}), messages, ...(built.tools.length ? { tools: built.tools } : {}) });
    const used = { input: response.usage.input_tokens ?? 0, output: response.usage.output_tokens ?? 0, read: response.usage.cache_read_input_tokens ?? 0, write: response.usage.cache_creation_input_tokens ?? 0 };
    for (const key of Object.keys(usage)) usage[key] += used[key];
    start ??= used.input + used.read + used.write;
    cost += costOf(used);
    messages.push({ role: 'assistant', content: response.content });
    const uses = response.content.filter((block) => block.type === 'tool_use');
    if (response.stop_reason !== 'tool_use' || !uses.length) { text = response.content.filter((block) => block.type === 'text').map((block) => block.text).join('\n'); break; }
    const results = [];
    for (const use of uses) { calls.push({ name: use.name, input: use.input }); results.push({ type: 'tool_result', tool_use_id: use.id, content: (await built.run(use.name, use.input ?? {})) ?? `No tool ${use.name}.` }); }
    messages.push({ role: 'user', content: results });
  }
  built.stop?.();
  spent += cost;
  return { text, usage, start, cost, turns: turns + 1, calls, compileCost: built.compileCost };
}

async function pool(jobs, width) {
  const running = new Set();
  for (const job of jobs) { const done = job().finally(() => running.delete(done)); running.add(done); if (running.size >= width) await Promise.race(running); }
  await Promise.all(running);
}

mkdirSync(out, { recursive: true });
const file = `${out}/runs.jsonl`;
const done = new Set(existsSync(file) ? readFileSync(file, 'utf8').trim().split('\n').filter(Boolean).map((line) => JSON.parse(line)).filter((row) => !row.error).map((row) => `${row.cond} ${row.id}`) : []);
for (const cond of conds) {
  const jobs = questions.filter((item) => !done.has(`${cond} ${item._id}`)).map((item) => async () => {
    if (spent >= budget) { console.log(`· budget reached ($${spent.toFixed(2)}): ${cond} ${item._id} not run`); return; }
    try {
      const got = await answer(cond, item);
      const letter = letterOf(got.text);
      const row = { id: item._id, domain: item.domain, length: item.length, difficulty: item.difficulty, cond, letter, answer: item.answer, correct: letter === item.answer, start: got.start, usage: got.usage, cost: got.cost, ...(got.compileCost !== undefined ? { compileCost: got.compileCost } : {}), turns: got.turns, calls: got.calls, text: got.text.slice(0, 2000) };
      appendFileSync(file, `${JSON.stringify(row)}\n`);
      console.log(`${row.correct ? '✓' : '✗'} ${cond.padEnd(4)} ${item.domain.padEnd(36)} ${item.length.padEnd(6)} ${String(letter)}/${item.answer} start ${String(got.start).padStart(7)} · $${got.cost.toFixed(4)} · ${got.turns}t · total $${spent.toFixed(2)}`);
    } catch (error) {
      console.log(`! ${cond} ${item._id}: ${error.status ?? ''} ${String(error.message).slice(0, 160)}`);
      appendFileSync(file, `${JSON.stringify({ id: item._id, cond, error: String(error.message) })}\n`);
      if (/usage limits/.test(String(error.message))) spent = budget;
    }
  });
  await pool(jobs, cond.startsWith('todo') ? parallelTodo : parallel);
}
if (compileBill.calls) writeFileSync(`${out}/compile.json`, JSON.stringify(compileBill));
console.log(`spent $${spent.toFixed(2)} (compile $${compileBill.dollars.toFixed(2)} in ${compileBill.calls} calls)`);
