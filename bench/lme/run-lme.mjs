// Rein on LongMemEval (PREREGISTRO-lme.md). A stratified sample of longmemeval_s_cleaned, three conditions on Claude
// Haiku 5.5 (the whole history, RAG, Rein), graded with the benchmark's own grading prompts by Claude Opus 5.5.
//   node --env-file-if-exists=../.env lme/run-lme.mjs --pilot --budget=1
//   node --env-file-if-exists=../.env lme/run-lme.mjs --conds=todo,rag,rein --budget=15
// The data stays in lme/data (not in git); the sample's ids go to lme/sample.json.

import Anthropic from '@anthropic-ai/sdk';
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { bm25, chunk, compile, createRein } from '../../engine/src/index.mjs';

const HERE = new URL('.', import.meta.url).pathname;
const arg = (name, fallback) => process.argv.find((one) => one.startsWith(`--${name}=`))?.split('=')[1] ?? fallback;
const pilot = process.argv.includes('--pilot');
const conds = arg('conds', 'todo,rag,rein').split(',');
const budget = Number(arg('budget', '1'));
const parallel = Number(arg('parallel', '6'));
const out = `${HERE}${arg('out', pilot ? 'runs-pilot' : 'runs')}`;
const PER_TYPE = 20;
const PIECES = 8;
const TURNS = 8;
const MODEL = 'claude-haiku-5-5';
const JUDGE = 'claude-opus-5-5';
const PRICE = { haiku: { input: 0.10, output: 0.50, read: 0.01, write: 0.125 }, haikuLong: { input: 0.50, output: 2.50, read: 0.05, write: 0.625 }, opus: { input: 4, output: 20 } };

const client = new Anthropic();
let spent = 0;

// ── the sample: per type, a seeded shuffle; the first 20 are the sample, the next one is the pilot's ──
function seeded(seed) { let state = seed >>> 0; return () => { state = (state + 0x6d2b79f5) >>> 0; let t = state; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const data = JSON.parse(readFileSync(`${HERE}data/longmemeval_s_cleaned.json`, 'utf8'));
const byType = new Map();
for (const item of data) byType.set(item.question_type, [...(byType.get(item.question_type) ?? []), item]);
const sample = [];
const pilotSet = [];
for (const [type, items] of [...byType.entries()].sort()) {
  const random = seeded(2026 + type.length);
  const shuffled = items.map((item) => ({ item, key: random() })).sort((a, b) => a.key - b.key).map((one) => one.item);
  sample.push(...shuffled.slice(0, PER_TYPE));
  pilotSet.push(shuffled[PER_TYPE]);
}
writeFileSync(`${HERE}sample.json`, JSON.stringify({ perType: PER_TYPE, ids: sample.map((item) => item.question_id), pilot: pilotSet.map((item) => item.question_id) }, null, 2));
const questions = pilot ? pilotSet : sample;

// ── what each condition reads ──
const INSTRUCTION = 'Answer the question using the chat history. Be concise. If the history does not contain what is needed, say that you do not know.';
const sessionText = (session) => session.map((turn) => `${turn.role}: ${turn.content}`).join('\n');
const docsOf = (item) => item.haystack_sessions.map((session, index) => ({ path: `sessions/${item.haystack_dates[index]} · ${item.haystack_session_ids[index]}`, text: `# Session of ${item.haystack_dates[index]}\n\n${sessionText(session)}` }));
const ask = (item) => `Current date: ${item.question_date}\nQuestion: ${item.question}`;

// the compiler's answers kept by content, so a session shared by several questions is compiled once
mkdirSync(`${HERE}cache`, { recursive: true });
const compileBill = { calls: 0, dollars: 0 };
async function cachedAsk(system, content, { schema } = {}) {
  const key = createHash('sha256').update(`${MODEL}\n${system}\n${content}\n${JSON.stringify(schema ?? null)}`).digest('hex').slice(0, 32);
  const file = `${HERE}cache/${key}.json`;
  if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8')).output;
  const response = await client.messages.create({ model: MODEL, max_tokens: 2000, system, messages: [{ role: 'user', content }], output_config: { effort: 'low', ...(schema ? { format: { type: 'json_schema', schema } } : {}) } });
  const text = response.content.filter((block) => block.type === 'text').map((block) => block.text).join('').trim();
  const output = schema ? JSON.parse(text) : text;
  const dollars = ((response.usage.input_tokens ?? 0) * PRICE.haiku.input + (response.usage.output_tokens ?? 0) * PRICE.haiku.output) / 1e6;
  compileBill.calls += 1;
  compileBill.dollars += dollars;
  spent += dollars;
  writeFileSync(file, JSON.stringify({ output, dollars }));
  return output;
}

async function setup(cond, item) {
  if (cond === 'todo') {
    const history = docsOf(item).map((doc) => `### ${doc.text.replace(/^# /, '')}`).join('\n\n');
    return { system: INSTRUCTION, first: `Chat history:\n\n${history}\n\n${ask(item)}`, tools: [], run: () => null };
  }
  if (cond === 'rag') {
    const pieces = chunk(docsOf(item));
    const found = bm25(pieces, (piece) => `${piece.title} ${piece.text}`)(item.question, PIECES).map(({ item: piece }) => `[${piece.title}]\n${piece.text}`);
    return { system: INSTRUCTION, first: `Pieces of the chat history like the question:\n\n${found.join('\n\n')}\n\n${ask(item)}`, tools: [], run: () => null };
  }
  const store = await compile({ docs: docsOf(item), rules: [], ask: cachedAsk, lang: 'en' });
  const built = createRein(store, { purpose: INSTRUCTION, pieces: PIECES }).context({ request: ask(item), query: item.question });
  return { system: [{ type: 'text', text: built.prefix, cache_control: { type: 'ephemeral' } }], first: built.first, tools: built.tools, run: built.run };
}

const costOf = (used) => {
  const price = used.input + used.read + used.write > 100_000 ? PRICE.haikuLong : PRICE.haiku;
  return (used.input * price.input + used.output * price.output + used.read * price.read + used.write * price.write) / 1e6;
};

async function answer(cond, item) {
  const built = await setup(cond, item);
  const messages = [{ role: 'user', content: built.first }];
  const usage = { input: 0, output: 0, read: 0, write: 0 };
  let start = null;
  let cost = 0;
  let text = '';
  let turns = 0;
  const calls = [];
  for (; turns < TURNS; turns += 1) {
    const response = await client.messages.create({ model: MODEL, max_tokens: 4000, output_config: { effort: 'medium' }, system: built.system, messages, ...(built.tools.length ? { tools: built.tools } : {}) });
    const used = { input: response.usage.input_tokens ?? 0, output: response.usage.output_tokens ?? 0, read: response.usage.cache_read_input_tokens ?? 0, write: response.usage.cache_creation_input_tokens ?? 0 };
    for (const key of Object.keys(usage)) usage[key] += used[key];
    start ??= used.input + used.read + used.write;
    cost += costOf(used);
    messages.push({ role: 'assistant', content: response.content });
    const uses = response.content.filter((block) => block.type === 'tool_use');
    if (response.stop_reason !== 'tool_use' || !uses.length) { text = response.content.filter((block) => block.type === 'text').map((block) => block.text).join('\n'); break; }
    messages.push({ role: 'user', content: uses.map((use) => { calls.push({ name: use.name, input: use.input }); return { type: 'tool_result', tool_use_id: use.id, content: built.run(use.name, use.input ?? {}) ?? `No tool ${use.name}.` }; }) });
  }
  spent += cost;
  return { text, usage, start, cost, turns: turns + 1, calls };
}

// ── the benchmark's own grading prompts (src/evaluation/evaluate_qa.py), word for word ──
function gradingPrompt(task, question, answer, response, abstention) {
  if (abstention) return `I will give you an unanswerable question, an explanation, and a response from a model. Please answer yes if the model correctly identifies the question as unanswerable. The model could say that the information is incomplete, or some other information is given but the asked information is not.\n\nQuestion: ${question}\n\nExplanation: ${answer}\n\nModel Response: ${response}\n\nDoes the model correctly identify the question as unanswerable? Answer yes or no only.`;
  if (['single-session-user', 'single-session-assistant', 'multi-session'].includes(task)) return `I will give you a question, a correct answer, and a response from a model. Please answer yes if the response contains the correct answer. Otherwise, answer no. If the response is equivalent to the correct answer or contains all the intermediate steps to get the correct answer, you should also answer yes. If the response only contains a subset of the information required by the answer, answer no. \n\nQuestion: ${question}\n\nCorrect Answer: ${answer}\n\nModel Response: ${response}\n\nIs the model response correct? Answer yes or no only.`;
  if (task === 'temporal-reasoning') return `I will give you a question, a correct answer, and a response from a model. Please answer yes if the response contains the correct answer. Otherwise, answer no. If the response is equivalent to the correct answer or contains all the intermediate steps to get the correct answer, you should also answer yes. If the response only contains a subset of the information required by the answer, answer no. In addition, do not penalize off-by-one errors for the number of days. If the question asks for the number of days/weeks/months, etc., and the model makes off-by-one errors (e.g., predicting 19 days when the answer is 18), the model's response is still correct. \n\nQuestion: ${question}\n\nCorrect Answer: ${answer}\n\nModel Response: ${response}\n\nIs the model response correct? Answer yes or no only.`;
  if (task === 'knowledge-update') return `I will give you a question, a correct answer, and a response from a model. Please answer yes if the response contains the correct answer. Otherwise, answer no. If the response contains some previous information along with an updated answer, the response should be considered as correct as long as the updated answer is the required answer.\n\nQuestion: ${question}\n\nCorrect Answer: ${answer}\n\nModel Response: ${response}\n\nIs the model response correct? Answer yes or no only.`;
  if (task === 'single-session-preference') return `I will give you a question, a rubric for desired personalized response, and a response from a model. Please answer yes if the response satisfies the desired response. Otherwise, answer no. The model does not need to reflect all the points in the rubric. The response is correct as long as it recalls and utilizes the user's personal information correctly.\n\nQuestion: ${question}\n\nRubric: ${answer}\n\nModel Response: ${response}\n\nIs the model response correct? Answer yes or no only.`;
  throw new Error(`No grading prompt for ${task}`);
}

async function grade(item, response) {
  const result = await client.messages.create({ model: JUDGE, max_tokens: 400, output_config: { effort: 'low' }, messages: [{ role: 'user', content: gradingPrompt(item.question_type, item.question, String(item.answer), response, item.question_id.endsWith('_abs')) }] });
  const said = result.content.filter((block) => block.type === 'text').map((block) => block.text).join('').trim().toLowerCase();
  const cost = ((result.usage.input_tokens ?? 0) * PRICE.opus.input + (result.usage.output_tokens ?? 0) * PRICE.opus.output) / 1e6;
  spent += cost;
  return { label: said.includes('yes'), said: said.slice(0, 40), cost };
}

async function pool(jobs, width) {
  const running = new Set();
  for (const job of jobs) { const done = job().finally(() => running.delete(done)); running.add(done); if (running.size >= width) await Promise.race(running); }
  await Promise.all(running);
}

mkdirSync(out, { recursive: true });
const file = `${out}/runs.jsonl`;
const done = new Set(existsSync(file) ? readFileSync(file, 'utf8').trim().split('\n').filter(Boolean).map((line) => JSON.parse(line)).filter((row) => !row.error).map((row) => `${row.cond} ${row.qid}`) : []);
const jobs = [];
// rein first, so its compile is paid before the budget runs out on the whole-history condition
for (const cond of ['rein', 'rag', 'todo'].filter((one) => conds.includes(one))) for (const item of questions) {
  if (done.has(`${cond} ${item.question_id}`)) continue;
  jobs.push(async () => {
    if (spent >= budget) { console.log(`· budget reached ($${spent.toFixed(2)}): ${cond} ${item.question_id} not run`); return; }
    try {
      const got = await answer(cond, item);
      const graded = await grade(item, got.text);
      const row = { qid: item.question_id, type: item.question_type, abstention: item.question_id.endsWith('_abs'), cond, label: graded.label, judge: graded.said, answer: got.text, start: got.start, usage: got.usage, cost: got.cost, judgeCost: graded.cost, turns: got.turns, calls: got.calls };
      appendFileSync(file, `${JSON.stringify(row)}\n`);
      console.log(`${graded.label ? '✓' : '✗'} ${cond.padEnd(4)} ${item.question_type.padEnd(26)} ${item.question_id.padEnd(16)} start ${String(got.start).padStart(7)} · $${got.cost.toFixed(4)} · ${got.turns}t · total $${spent.toFixed(2)}`);
    } catch (error) {
      console.log(`! ${cond} ${item.question_id}: ${error.status ?? ''} ${String(error.message).slice(0, 160)}`);
      appendFileSync(file, `${JSON.stringify({ qid: item.question_id, cond, error: String(error.message) })}\n`);
      if (/usage limits/.test(String(error.message))) spent = budget;
    }
  });
}
await pool(jobs, parallel);
writeFileSync(`${out}/compile.json`, JSON.stringify(compileBill));
console.log(`spent $${spent.toFixed(2)} (compile $${compileBill.dollars.toFixed(2)} in ${compileBill.calls} calls)`);
