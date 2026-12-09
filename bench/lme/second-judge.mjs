// A second judge (Claude Sonnet 5.5) over answers the first one (Claude Opus 5.5) already graded, with the same
// official prompts (lme/grading.mjs): how often the two agree says how much a score depends on who judges.
//   node --env-file-if-exists=../.env lme/second-judge.mjs --from=runs2 --arm=budget --set=sample --budget=0.5
//   node --env-file-if-exists=../.env lme/second-judge.mjs --from=runs-mem0/longmemeval_results.jsonl --set=full --budget=0.5

import Anthropic from '@anthropic-ai/sdk';
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { grade } from './grading.mjs';

const HERE = new URL('.', import.meta.url).pathname;
const arg = (name, fallback) => process.argv.find((one) => one.startsWith(`--${name}=`))?.split('=')[1] ?? fallback;
const from = arg('from', 'runs2');
const arm = arg('arm', null);
const set = arg('set', 'sample');
const budget = Number(arg('budget', '0.5'));
const parallel = Number(arg('parallel', '8'));
const JUDGE = 'claude-sonnet-5-5';

const read = (file) => (existsSync(file) ? readFileSync(file, 'utf8').trim().split('\n').filter(Boolean).map((line) => JSON.parse(line)).filter((row) => !row.error) : []);
const data = JSON.parse(readFileSync(`${HERE}data/longmemeval_s_cleaned.json`, 'utf8'));
const byId = new Map(data.map((item) => [item.question_id, item]));
const sample = new Set(JSON.parse(readFileSync(`${HERE}sample.json`, 'utf8')).ids);
// a run folder (its runs.jsonl, one arm of it) or one file of graded answers, as runs-mem0 keeps them
const source = from.endsWith('.jsonl') ? from : `${from}/runs.jsonl`;
const answers = read(`${HERE}${source}`).filter((row) => (!arm || row.arm === arm) && (set === 'full' || sample.has(row.qid)));

const out = `${HERE}runs-judge2`;
mkdirSync(out, { recursive: true });
const file = `${out}/${[from.replace(/\.jsonl$/, '').replace(/\//g, '-'), arm, set].filter(Boolean).join('-')}.jsonl`;
const done = new Set(read(file).map((row) => row.qid));
const client = new Anthropic();
let spent = 0;

async function pool(jobs, width) {
  const running = new Set();
  for (const job of jobs) { const finished = job().finally(() => running.delete(finished)); running.add(finished); if (running.size >= width) await Promise.race(running); }
  await Promise.all(running);
}

await pool(answers.filter((row) => !done.has(row.qid)).map((row) => async () => {
  if (spent >= budget) return;
  try {
    const graded = await grade(client, JUDGE, byId.get(row.qid), row.answer);
    spent += graded.cost;
    appendFileSync(file, `${JSON.stringify({ qid: row.qid, type: row.type, first: row.label, second: graded.label, verdict: graded.verdict, last: graded.last, cost: graded.cost })}\n`);
  } catch (error) {
    console.log(`! ${row.qid}: ${error.status ?? ''} ${String(error.message).slice(0, 160)}`);
    if (/usage limits/.test(String(error.message))) spent = budget;
  }
}), parallel);

// ── agreement: the share where both judges say the same, and Cohen's kappa (agreement beyond what chance gives) ──
const rows = read(file);
const both = rows.filter((row) => row.first === row.second).length;
const p1 = rows.filter((row) => row.first).length / Math.max(1, rows.length);
const p2 = rows.filter((row) => row.second).length / Math.max(1, rows.length);
const observed = both / Math.max(1, rows.length);
const chance = p1 * p2 + (1 - p1) * (1 - p2);
const kappa = chance < 1 ? (observed - chance) / (1 - chance) : 1;
console.log(`${rows.length} answers (${[from, arm, set].filter(Boolean).join(', ')}) · Opus ${(100 * p1).toFixed(1)} % · Sonnet ${(100 * p2).toFixed(1)} % · agree ${(100 * observed).toFixed(1)} % · kappa ${kappa.toFixed(2)} · only Opus yes ${rows.filter((row) => row.first && !row.second).length} · only Sonnet yes ${rows.filter((row) => !row.first && row.second).length} · spent $${rows.reduce((sum, row) => sum + row.cost, 0).toFixed(2)}`);
