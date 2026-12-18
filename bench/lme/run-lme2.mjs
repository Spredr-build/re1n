// PREREGISTRO-lme-v2.md: the arms of lme/v2.mjs on the 120 questions of the first run (lme/sample.json), Claude
// Haiku 5.5 answering and Claude Opus 5.5 grading with the benchmark's own prompts. Nothing is compiled: no model
// reads the history before a question arrives.
//   node lme/run-lme2.mjs --dry --set=tune                       free: evidence recall and tokens, no model
//   node lme/run-lme2.mjs --dry --set=tune --grid                free: the tuning grid of «Ajuste»
//   node --env-file-if-exists=../.env lme/run-lme2.mjs --pilot --budget=1
//   node --env-file-if-exists=../.env lme/run-lme2.mjs --budget=3
//   node --env-file-if-exists=../.env lme/run-lme2.mjs --arms=budget --set=full --budget=2              the 500
//   node --env-file-if-exists=../.env lme/run-lme2.mjs --arms=all --model=claude-sonnet-5-5 --out=runs2-neutral-sonnet --budget=4.6

import Anthropic from '@anthropic-ai/sdk';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tokensOf } from '../engine-js/src/text.mjs';
import { grade } from './grading.mjs';
import { SESSION_FORMAT, previousRows } from './sessions.mjs';
import { evidenceIn, latestShown } from './evidence.mjs';
import { ARMS, TUNED, buildContext, forget } from './v2.mjs';

const HERE = new URL('.', import.meta.url).pathname;
const arg = (name, fallback) => process.argv.find((one) => one.startsWith(`--${name}=`))?.split('=')[1] ?? fallback;
const flag = (name) => process.argv.includes(`--${name}`);
const pilot = flag('pilot');
// the paid run takes the four arms the $10 allow (PREREGISTRO-lme-v2.md, «Presupuesto»); the free measure, all of them
const arms = arg('arms', flag('dry') ? Object.keys(ARMS).join(',') : 'bare,budget,all,all15k').split(',');
const budget = Number(arg('budget', '1'));
const parallel = Number(arg('parallel', '6'));
const out = `${HERE}${arg('out', pilot ? 'runs2-neutral-pilot' : 'runs2-neutral')}`;
const TURNS = 8;
// the model that answers: Haiku 5.5 by default; Sonnet 5.5 for the same-class comparison with mem0's GPT-5
const MODEL = arg('model', 'claude-haiku-5-5');
const JUDGE = 'claude-opus-5-5';
const PRICE = {
  'claude-haiku-5-5': { input: 0.10, output: 0.50, read: 0.01, write: 0.125 },
  'claude-haiku-5-5 long': { input: 0.50, output: 2.50, read: 0.05, write: 0.625 },
  'claude-sonnet-5-5': { input: 2, output: 10, read: 0.10, write: 2.5 },
};
if (!PRICE[MODEL]) throw new Error(`No price for ${MODEL}`);

// ── the questions: the first run's sample, its pilot, and everything else to tune on ──
const data = JSON.parse(readFileSync(`${HERE}data/longmemeval_s_cleaned.json`, 'utf8'));
const byId = new Map(data.map((item) => [item.question_id, item]));
const fixed = JSON.parse(readFileSync(`${HERE}sample.json`, 'utf8'));
const taken = new Set([...fixed.ids, ...fixed.pilot]);
const SETS = { sample: () => fixed.ids.map((id) => byId.get(id)), pilot: () => fixed.pilot.map((id) => byId.get(id)), tune: () => data.filter((item) => !taken.has(item.question_id)), full: () => data };

const mean = (values) => values.reduce((sum, value) => sum + value, 0) / Math.max(1, values.length);

// ── the free measure: did the marked evidence reach the first message, and at how many tokens; one history at a time,
// let go before the next ──
function measure(items, armList, settings) {
  const rows = [];
  for (const item of items) {
    for (const tuned of settings) for (const name of armList) {
      const context = buildContext(name, item, tuned);
      rows.push({ arm: name, setting: `${tuned.entity}/${tuned.recency}`, type: item.question_type, recall: evidenceIn(item, context.first)?.turns ?? null, latest: latestShown(item, context.first), tokens: tokensOf(context.first) });
    }
    forget(item);
  }
  return rows;
}
function report(rows, armList) {
  const types = [...new Set(rows.map((row) => row.type))].sort();
  const short = (type) => type.replace('single-session-', 'ss-').replace('knowledge-update', 'ku').replace('temporal-reasoning', 'temporal').replace('multi-session', 'multi');
  console.log(`${'arm'.padEnd(8)} ${'recall'.padStart(7)} ${'tokens'.padStart(7)}  ${types.map((type) => short(type).padStart(9)).join(' ')} ${'ku latest'.padStart(10)}`);
  for (const name of armList) {
    const own = rows.filter((row) => row.arm === name);
    const scored = own.filter((row) => row.recall !== null);
    const cells = types.map((type) => (100 * mean(scored.filter((row) => row.type === type).map((row) => row.recall))).toFixed(1).padStart(9));
    const latest = own.filter((row) => row.type === 'knowledge-update' && row.latest !== null).map((row) => (row.latest ? 1 : 0));
    console.log(`${name.padEnd(8)} ${(100 * mean(scored.map((row) => row.recall))).toFixed(1).padStart(6)}% ${String(Math.round(mean(own.map((row) => row.tokens)))).padStart(7)}  ${cells.join(' ')} ${(100 * mean(latest)).toFixed(1).padStart(10)}`);
  }
}

if (flag('dry')) {
  const items = SETS[arg('set', 'tune')]();
  if (flag('grid')) {
    // each single-change arm moves only its own parameter; the combined arms take what wins here
    const settings = [...[0.25, 0.5, 1, 2].map((entity) => ({ entity, recency: 0 })), ...[0.1, 0.25, 0.5, 1].map((recency) => ({ entity: 0, recency }))];
    const rows = measure(items, ['lemma', 'recent'], settings);
    for (const { entity, recency } of settings) {
      const name = entity ? 'lemma' : 'recent';
      const own = rows.filter((row) => row.arm === name && row.setting === `${entity}/${recency}`);
      const recall = (list) => (100 * mean(list.filter((row) => row.recall !== null).map((row) => row.recall))).toFixed(2);
      const latest = (100 * mean(own.filter((row) => row.type === 'knowledge-update' && row.latest !== null).map((row) => (row.latest ? 1 : 0)))).toFixed(1);
      console.log(`${name.padEnd(7)} entity ${entity} recency ${recency} · recall ${recall(own)}% · temporal ${recall(own.filter((row) => row.type === 'temporal-reasoning'))}% · ku latest ${latest}%`);
    }
  } else {
    const tuned = { entity: Number(arg('entity', TUNED.entity)), recency: Number(arg('recency', TUNED.recency)) };
    console.log(`${items.length} questions · entity ${tuned.entity} · recency ${tuned.recency}`);
    report(measure(items, arms, [tuned]), arms);
  }
  process.exit(0);
}

// ── the paid run ──
const client = new Anthropic();
let spent = 0;
const costOf = (used) => {
  const price = PRICE[`${MODEL} long`] && used.input + used.read + used.write > 100_000 ? PRICE[`${MODEL} long`] : PRICE[MODEL];
  return (used.input * price.input + used.output * price.output + used.read * price.read + used.write * price.write) / 1e6;
};

async function answer(name, item) {
  const built = buildContext(name, item);
  const messages = [{ role: 'user', content: built.first }];
  const usage = { input: 0, output: 0, read: 0, write: 0 };
  let start = null;
  let cost = 0;
  let text = '';
  let stop = null;
  let turns = 0;
  const calls = [];
  for (; turns < TURNS; turns += 1) {
    const response = await client.messages.create({ model: MODEL, max_tokens: 4000, output_config: { effort: 'medium' }, system: built.system, messages, tools: built.tools });
    const used = { input: response.usage.input_tokens ?? 0, output: response.usage.output_tokens ?? 0, read: response.usage.cache_read_input_tokens ?? 0, write: response.usage.cache_creation_input_tokens ?? 0 };
    for (const key of Object.keys(usage)) usage[key] += used[key];
    start ??= used.input + used.read + used.write;
    cost += costOf(used);
    messages.push({ role: 'assistant', content: response.content });
    const uses = response.content.filter((block) => block.type === 'tool_use');
    // a refusal (stop_reason «refusal») is kept as it came and graded like any other answer: no fallback to another model
    if (response.stop_reason !== 'tool_use' || !uses.length) { stop = response.stop_reason; text = response.content.filter((block) => block.type === 'text').map((block) => block.text).join('\n'); break; }
    messages.push({ role: 'user', content: uses.map((use) => { calls.push({ name: use.name, input: use.input }); return { type: 'tool_result', tool_use_id: use.id, content: built.run(use.name, use.input ?? {}) ?? `No tool ${use.name}.` }; }) });
  }
  spent += cost;
  return { text, stop, usage, start, cost, turns: turns + 1, calls, recall: evidenceIn(item, built.first)?.turns ?? null };
}

async function judged(item, response) {
  const graded = await grade(client, JUDGE, item, response);
  spent += graded.cost;
  return graded;
}

async function pool(jobs, width) {
  const running = new Set();
  for (const job of jobs) { const done = job().finally(() => running.delete(done)); running.add(done); if (running.size >= width) await Promise.race(running); }
  await Promise.all(running);
}

const questions = SETS[pilot ? 'pilot' : arg('set', 'sample')]();
mkdirSync(out, { recursive: true });
const file = `${out}/runs.jsonl`;
const done = new Set(existsSync(file) ? previousRows(readFileSync(file, 'utf8')).map((row) => `${row.arm} ${row.qid}`) : []);
const jobs = [];
for (const name of arms) for (const item of questions) {
  if (done.has(`${name} ${item.question_id}`)) continue;
  jobs.push(async () => {
    if (spent >= budget) { console.log(`· budget reached ($${spent.toFixed(2)}): ${name} ${item.question_id} not run`); return; }
    try {
      const got = await answer(name, item);
      const graded = await judged(item, got.text);
      const row = { sessionFormat: SESSION_FORMAT, qid: item.question_id, type: item.question_type, abstention: item.question_id.endsWith('_abs'), arm: name, model: MODEL, stop: got.stop, label: graded.label, judge: graded.said, verdict: graded.verdict, last: graded.last, answer: got.text, start: got.start, recall: got.recall, usage: got.usage, cost: got.cost, judgeCost: graded.cost, turns: got.turns, calls: got.calls };
      appendFileSync(file, `${JSON.stringify(row)}\n`);
      console.log(`${graded.label ? '✓' : '✗'} ${name.padEnd(7)} ${item.question_type.padEnd(26)} ${item.question_id.padEnd(16)} start ${String(got.start).padStart(6)} · $${got.cost.toFixed(4)} · ${got.turns}t · total $${spent.toFixed(2)}`);
    } catch (error) {
      console.log(`! ${name} ${item.question_id}: ${error.status ?? ''} ${String(error.message).slice(0, 160)}`);
      appendFileSync(file, `${JSON.stringify({ sessionFormat: SESSION_FORMAT, qid: item.question_id, arm: name, error: String(error.message) })}\n`);
      if (/usage limits/.test(String(error.message))) spent = budget;
    }
  });
}
await pool(jobs, parallel);
console.log(`spent $${spent.toFixed(2)}`);
