// What runs.jsonl says: each agent's hits (all and by kind of question), the paired difference of Rein minus whole
// over the same question and repetition with a bootstrap 95 % interval and a sign-flip permutation p, the same counted
// by question (the unit to quote: a question's repetitions are not independent), and what a task
// spent (tokens, dollars, model calls, time working) and how often it read its files through Rein.
//   node analyze.mjs [runs.jsonl]
import { readFileSync } from 'node:fs';

const FILE = process.argv[2] ?? new URL('runs.jsonl', import.meta.url).pathname;
const rows = readFileSync(FILE, 'utf8').trim().split('\n').filter(Boolean).map((line) => JSON.parse(line)).filter((row) => !row.error && ['done', 'failed'].includes(row.status));
const AGENTS = ['s06-rein', 's06-whole', 's06-full', 's06-notes'].filter((agent) => rows.some((row) => row.agent === agent));
// who is measured against whom: Rein against the agent as shipped and against reading everything, and Rein with its
// model's notes against Rein without them and against reading everything
const PAIRS = [['s06-rein', 's06-whole'], ['s06-rein', 's06-full'], ['s06-notes', 's06-rein'], ['s06-notes', 's06-full']].filter((pair) => pair.every((agent) => AGENTS.includes(agent)));
const mean = (list) => (list.length ? list.reduce((sum, one) => sum + one, 0) / list.length : 0);
const median = (list) => { const sorted = [...list].sort((a, b) => a - b); return sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0; };
const pct = (value) => `${(value * 100).toFixed(1)} %`;

console.log(`${rows.length} answers\n`);
console.log('agent        hits            tokens (median)  $ per answer  model calls  work s (median)  read its files');
for (const agent of AGENTS) {
  const mine = rows.filter((row) => row.agent === agent);
  const hits = mine.filter((row) => row.pass).length;
  console.log(`${agent.padEnd(12)} ${`${hits}/${mine.length} ${pct(hits / (mine.length || 1))}`.padEnd(15)} ${String(median(mine.map((row) => row.tally.tokens))).padEnd(16)} ${`$${mean(mine.map((row) => row.cost)).toFixed(4)}`.padEnd(13)} ${mean(mine.map((row) => row.tally.modelCalls)).toFixed(2).padEnd(12)} ${(median(mine.map((row) => row.tally.workMs ?? 0)) / 1000).toFixed(0).padEnd(16)} ${mean(mine.map((row) => row.tally.reads)).toFixed(2)} per answer`);
}

console.log('\nby kind');
for (const kind of [...new Set(rows.map((row) => row.kind))]) {
  const line = AGENTS.map((agent) => { const mine = rows.filter((row) => row.agent === agent && row.kind === kind); return `${agent} ${mine.filter((row) => row.pass).length}/${mine.length}`; });
  console.log(`  ${kind.padEnd(8)} ${line.join('   ')}`);
}

// paired: the same question and repetition answered by Rein and by each rival
const key = (row) => `${row.task} ${row.rep}`;
let seed = 7;
const random = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
for (const [me, rival] of PAIRS) {
  const theirs = new Map(rows.filter((row) => row.agent === rival).map((row) => [key(row), row]));
  const pairs = rows.filter((row) => row.agent === me && theirs.has(key(row))).map((row) => Number(row.pass) - Number(theirs.get(key(row)).pass));
  if (!pairs.length) continue;
  const observed = mean(pairs);
  const boots = Array.from({ length: 10000 }, () => mean(pairs.map(() => pairs[Math.floor(random() * pairs.length)]))).sort((a, b) => a - b);
  let extreme = 0;
  for (let at = 0; at < 10000; at += 1) if (Math.abs(mean(pairs.map((one) => (random() < 0.5 ? -one : one)))) >= Math.abs(observed) - 1e-12) extreme += 1;
  console.log(`\n${me} − ${rival}, paired over ${pairs.length}: ${observed >= 0 ? '+' : ''}${(observed * 100).toFixed(1)} points · 95 % CI ${(boots[250] * 100).toFixed(1)} to ${(boots[9750] * 100).toFixed(1)} · p ${(extreme / 10000).toFixed(4)}`);
  console.log(`  ${me} right where ${rival} was wrong: ${pairs.filter((one) => one > 0).length} · the other way: ${pairs.filter((one) => one < 0).length}`);

  // by question, the honest unit: a question's repetitions are not independent (bench/DIAGNOSTICO.md §5)
  const byQuestion = new Map();
  for (const row of rows.filter((one) => one.agent === me || one.agent === rival)) {
    const one = byQuestion.get(row.task) ?? { mine: [], theirs: [] };
    one[row.agent === me ? 'mine' : 'theirs'].push(Number(row.pass));
    byQuestion.set(row.task, one);
  }
  const questions = [...byQuestion.values()].filter((one) => one.mine.length && one.theirs.length);
  const deltas = questions.map((one) => mean(one.mine) - mean(one.theirs));
  const wins = deltas.filter((one) => one > 0).length;
  const losses = deltas.filter((one) => one < 0).length;
  const choose = (n, k) => { let value = 1; for (let index = 1; index <= k; index += 1) value = (value * (n - k + index)) / index; return value; };
  let tail = 0;
  for (let k = 0; k <= Math.min(wins, losses); k += 1) tail += choose(wins + losses, k);
  let questionSeed = 2026;
  const draw = () => { questionSeed = (questionSeed * 1103515245 + 12345) % 2147483648; return questionSeed / 2147483648; };
  const questionBoots = Array.from({ length: 10000 }, () => mean(deltas.map(() => deltas[Math.floor(draw() * deltas.length)]))).sort((a, b) => a - b);
  console.log(`  by question (${questions.length}): ${me} more ${wins} · ${rival} more ${losses} · tied ${questions.length - wins - losses} · sign test p ${Math.min(1, (2 * tail) / 2 ** (wins + losses)).toPrecision(2)} · 95 % CI ${(questionBoots[249] * 100).toFixed(1)} to ${(questionBoots[9749] * 100).toFixed(1)}`);
}

const failed = {};
for (const row of rows.filter((one) => !one.pass)) for (const [check, ok] of Object.entries(row.checks ?? {})) if (!ok) failed[`${row.agent} ${check}`] = (failed[`${row.agent} ${check}`] ?? 0) + 1;
console.log('\nchecks that failed most');
for (const [what, count] of Object.entries(failed).sort((a, b) => b[1] - a[1]).slice(0, 12)) console.log(`  ${count}× ${what}`);
