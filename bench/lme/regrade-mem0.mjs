// mem0's own LongMemEval answers, graded again with the benchmark's official prompts (lme/grading.mjs) and the judge
// every Rein run here uses (Claude Opus 5.5). mem0 publishes its 500 answers (GPT-5 answering, GPT-5 judging with a
// prompt of its own) in mem0ai/memory-benchmarks, Apache-2.0; this reads them at a fixed commit, so anyone gets the
// same file. Nothing of mem0 runs here: only its published answers are read.
//   node --env-file-if-exists=../.env lme/regrade-mem0.mjs --budget=1.2 [--file=longmemeval_results.json]

import Anthropic from '@anthropic-ai/sdk';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { grade } from './grading.mjs';

const HERE = new URL('.', import.meta.url).pathname;
const arg = (name, fallback) => process.argv.find((one) => one.startsWith(`--${name}=`))?.split('=')[1] ?? fallback;
const COMMIT = '4b61c5d31b9c668a12b4f5e78064248a02c82d2b';
const name = arg('file', 'longmemeval_results.json');
const budget = Number(arg('budget', '1.2'));
const parallel = Number(arg('parallel', '8'));
const JUDGE = 'claude-opus-5-5';
const ANSWER_MARK = /^Generated answer:\s*/;

// ── mem0's published file, fetched once at the pinned commit ──
mkdirSync(`${HERE}data/mem0`, { recursive: true });
const local = `${HERE}data/mem0/${COMMIT.slice(0, 7)}-${name}`;
if (!existsSync(local)) {
  const response = await fetch(`https://raw.githubusercontent.com/mem0ai/memory-benchmarks/${COMMIT}/results/platform/${name}`);
  if (!response.ok) throw new Error(`mem0's file did not come: ${response.status}`);
  writeFileSync(local, await response.text());
}
const published = JSON.parse(readFileSync(local, 'utf8'));
const data = JSON.parse(readFileSync(`${HERE}data/longmemeval_s_cleaned.json`, 'utf8'));
const byId = new Map(data.map((item) => [item.question_id, item]));

/** One published record as { qid, answer, theirs }: the answer as mem0's answerer wrote it, and mem0's own verdict. */
function recordOf(evaluation) {
  const [cutoff] = Object.values(evaluation.cutoff_results);
  const answer = cutoff.generated_answer ?? String(cutoff.reason ?? '').replace(ANSWER_MARK, '');
  return { qid: evaluation.question_id, answer, theirs: cutoff.judgment === 'PASS' };
}

const client = new Anthropic();
let spent = 0;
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

const out = `${HERE}runs-mem0`;
mkdirSync(out, { recursive: true });
const file = `${out}/${name.replace(/\.json$/, '')}.jsonl`;
const done = new Set(existsSync(file) ? readFileSync(file, 'utf8').trim().split('\n').filter(Boolean).map((line) => JSON.parse(line)).filter((row) => !row.error).map((row) => row.qid) : []);
const jobs = published.evaluations.map(recordOf).filter((record) => !done.has(record.qid)).map((record) => async () => {
  const item = byId.get(record.qid);
  if (!item) { console.log(`! ${record.qid} is not in longmemeval_s_cleaned`); return; }
  if (spent >= budget) { console.log(`· budget reached ($${spent.toFixed(2)}): ${record.qid} not graded`); return; }
  try {
    const graded = await judged(item, record.answer);
    appendFileSync(file, `${JSON.stringify({ qid: record.qid, type: item.question_type, abstention: item.question_id.endsWith('_abs'), label: graded.label, theirs: record.theirs, judge: graded.said, verdict: graded.verdict, last: graded.last, answer: record.answer, judgeCost: graded.cost })}\n`);
    console.log(`${graded.label ? '✓' : '✗'} (mem0's judge ${record.theirs ? '✓' : '✗'}) ${item.question_type.padEnd(26)} ${record.qid.padEnd(16)} total $${spent.toFixed(2)}`);
  } catch (error) {
    console.log(`! ${record.qid}: ${error.status ?? ''} ${String(error.message).slice(0, 160)}`);
    appendFileSync(file, `${JSON.stringify({ qid: record.qid, error: String(error.message) })}\n`);
    if (/usage limits/.test(String(error.message))) spent = budget;
  }
});
await pool(jobs, parallel);

// ── the two judges side by side ──
const rows = readFileSync(file, 'utf8').trim().split('\n').map((line) => JSON.parse(line)).filter((row) => !row.error);
const pct = (part, whole) => `${(100 * part / Math.max(1, whole)).toFixed(1)} %`;
const lines = [`${rows.length} answers of mem0 (${name}, commit ${COMMIT.slice(0, 7)})`, '', '| tipo | preguntas | juez de mem0 | juez oficial |', '|---|---|---|---|'];
for (const type of [...new Set(rows.map((row) => row.type))].sort()) {
  const group = rows.filter((row) => row.type === type);
  lines.push(`| ${type} | ${group.length} | ${pct(group.filter((row) => row.theirs).length, group.length)} | ${pct(group.filter((row) => row.label).length, group.length)} |`);
}
lines.push(`| **todas** | ${rows.length} | ${pct(rows.filter((row) => row.theirs).length, rows.length)} | ${pct(rows.filter((row) => row.label).length, rows.length)} |`);
const flips = { lost: rows.filter((row) => row.theirs && !row.label).length, gained: rows.filter((row) => !row.theirs && row.label).length };
lines.push('', `aprobadas por su juez y no por el oficial: ${flips.lost} · al revés: ${flips.gained} · gasto del juez $${rows.reduce((sum, row) => sum + row.judgeCost, 0).toFixed(2)}`);
console.log(lines.join('\n'));
