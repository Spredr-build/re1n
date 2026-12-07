// Every figure in the README, from the runs of December 7, 2026 only: the engine as it is today (Rust, `rein serve`).
// The store bench (src/run2.mjs) with Haiku and Opus, and LongBench v2 (lb2/run-lb2.mjs) on 90 questions and on 45 more.
// Store answers are graded again with the current checks; LongBench v2 is graded by the letter.
//   node src/figures.mjs > runs/results.md && node src/charts.mjs

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { makeMessyWorld } from './messy.mjs';
import { grade, tasksFor } from './tasks.mjs';

const STORE = ['runs/2026-12-07-haiku', 'runs/2026-12-07-opus', 'runs/2026-12-07-opus-deposito'];
const LONGBENCH = [['seen', 'lb2/runs-2026-12-07'], ['unseen', 'lb2/runs-fresh-2026-12-07']];
const SIZES = ['S', 'L', 'XXL'];
const MODELS = ['claude-haiku-5-5', 'claude-opus-5-5'];
const STORE_CONDS = ['rust-6', 'rust', 'rag-buscar', 'rag', 'deposito'];
const RIVALS = [['rust-6', 'rag'], ['rust-6', 'rag-buscar'], ['rust-6', 'deposito'], ['rust-6', 'rust'], ['rust', 'rag']];
const LB_CONDS = ['rust', 'rag', 'todo'];

const linesOf = (file) => (existsSync(file) ? readFileSync(file, 'utf8').trim().split('\n').filter(Boolean).map((line) => JSON.parse(line)) : []);
const mean = (values) => values.reduce((sum, value) => sum + value, 0) / Math.max(1, values.length);
const pct = (value) => `${(100 * value).toFixed(1)} %`;
const money = (value) => `$${value.toFixed(4)}`;
function wilson(share, total) {
  if (!total) return [0, 0];
  const z = 1.96, centre = (share + (z * z) / (2 * total)) / (1 + (z * z) / total);
  const half = (z * Math.sqrt((share * (1 - share)) / total + (z * z) / (4 * total * total))) / (1 + (z * z) / total);
  return [Math.max(0, centre - half), Math.min(1, centre + half)];
}
function sign(wins, losses) {
  const total = wins + losses;
  if (!total) return 1;
  let tail = 0, term = 1 / 2 ** total;
  for (let k = 0; k <= Math.min(wins, losses); k += 1) { tail += term; term = (term * (total - k)) / (k + 1); }
  return Math.min(1, 2 * tail);
}
/** Wins and losses of `a` over `b` on units both answered: a unit is right when most of its runs are. */
function pairs(units, a, b) {
  let wins = 0, losses = 0, ties = 0;
  for (const unit of units.values()) {
    if (!unit[a] || !unit[b]) continue;
    const right = (cond) => mean(unit[cond]) > 0.5;
    if (right(a) && !right(b)) wins += 1; else if (!right(a) && right(b)) losses += 1; else ties += 1;
  }
  return { wins, losses, ties, p: sign(wins, losses) };
}
const group = (rows, keyOf, condOf, passOf) => {
  const units = new Map();
  for (const row of rows) {
    const unit = units.get(keyOf(row)) ?? units.set(keyOf(row), {}).get(keyOf(row));
    (unit[condOf(row)] ??= []).push(passOf(row) ? 1 : 0);
  }
  return units;
};

// ── the store ──
const tasks = new Map(SIZES.map((size) => [size, new Map(tasksFor(makeMessyWorld(size), 'all55').map((task) => [task.id, task]))]));
const storeRows = STORE.flatMap((folder) => linesOf(`${folder}/runs.jsonl`))
  .filter((row) => !row.error && tasks.get(row.size)?.has(row.task))
  .map((row) => ({ ...row, ...grade(tasks.get(row.size).get(row.task), row.answer) }));
const out = ['# Results of December 7, 2026', '', '## The store', ''];
const store = { accuracy: [], sizes: [], pairs: [], spent: storeRows.reduce((sum, row) => sum + row.cost, 0) };
for (const model of MODELS) {
  const mine = storeRows.filter((row) => row.model === model);
  if (!mine.length) continue;
  out.push(`### ${model}`, '', '| condition | correct (95 % interval, by question) | runs |', '|---|---|---|');
  const byQuestion = group(mine, (row) => row.task, (row) => row.condition, (row) => row.pass);
  for (const condition of STORE_CONDS) {
    const runs = mine.filter((row) => row.condition === condition);
    if (!runs.length) continue;
    const share = mean(runs.map((row) => (row.pass ? 1 : 0)));
    const [low, high] = wilson(share, new Set(runs.map((row) => row.task)).size);
    store.accuracy.push({ model, condition, share, low, high, runs: runs.length });
    out.push(`| ${condition} | ${pct(share)} (${pct(low)} to ${pct(high)}) | ${runs.length} |`);
  }
  out.push('', '| condition | against | by run | by question |', '|---|---|---|---|');
  const byRun = group(mine, (row) => `${row.size} ${row.task} ${row.round}`, (row) => row.condition, (row) => row.pass);
  for (const [a, b] of RIVALS) {
    const run = pairs(byRun, a, b), question = pairs(byQuestion, a, b);
    if (!(run.wins + run.losses + run.ties)) continue;
    store.pairs.push({ model, a, b, run, question });
    out.push(`| ${a} | ${b} | ${run.wins} to ${run.losses} (p = ${run.p.toFixed(3)}) | ${question.wins} to ${question.losses} (p = ${question.p.toFixed(3)}) |`);
  }
  out.push('', '| size | condition | tokens before thinking | warm cost | cold cost |', '|---|---|---|---|---|');
  for (const size of SIZES) for (const condition of STORE_CONDS) {
    const runs = mine.filter((row) => row.size === size && row.condition === condition);
    if (!runs.length) continue;
    const row = { model, size, condition, start: mean(runs.map((one) => one.start)), warm: mean(runs.map((one) => one.cost)), cold: mean(runs.map((one) => one.coldCost)) };
    store.sizes.push(row);
    out.push(`| ${size} | ${condition} | ${Math.round(row.start)} | ${money(row.warm)} | ${money(row.cold)} |`);
  }
  const failures = {};
  for (const row of mine.filter((one) => one.condition.startsWith('rust') && !one.pass)) {
    const key = `${row.condition} ${row.task}: ${Object.entries(row.checks).filter(([, value]) => !value).map(([name]) => name).join(', ')}`;
    failures[key] = (failures[key] ?? 0) + 1;
  }
  out.push('', 'Rein\'s misses:', '', ...Object.entries(failures).sort().map(([key, count]) => `- ${key} ×${count}`), '');
}

// ── LongBench v2 ──
const longbench = { sets: {}, kinds: [], spent: 0 };
const lbRows = LONGBENCH.flatMap(([set, folder]) => linesOf(`${folder}/runs.jsonl`).filter((row) => !row.error).map((row) => ({ ...row, set, base: row.cond.replace(/@\d+$/, '') })));
longbench.spent = lbRows.reduce((sum, row) => sum + row.cost, 0);
const summary = (rows) => {
  const units = group(rows, (row) => row.id, (row) => row.base, (row) => row.correct);
  const questions = new Set(rows.map((row) => row.id)).size;
  const conds = LB_CONDS.map((cond) => {
    const runs = rows.filter((row) => row.base === cond);
    const share = mean(runs.map((row) => (row.correct ? 1 : 0)));
    const [low, high] = wilson(share, questions);
    return { cond, share, low, high, runs: runs.length, start: mean(runs.map((row) => row.start)), cost: mean(runs.map((row) => row.cost)) };
  });
  const repeats = [...units.values()].filter((unit) => unit.rust?.length > 1);
  const unsteady = repeats.filter((unit) => new Set(unit.rust).size > 1).length;
  return { questions, conds, pairs: { 'rust-todo': pairs(units, 'rust', 'todo'), 'rust-rag': pairs(units, 'rust', 'rag'), 'rag-todo': pairs(units, 'rag', 'todo') }, unsteady, repeated: repeats.length };
};
out.push('## LongBench v2', '');
for (const [set, rows] of [['seen', lbRows.filter((row) => row.set === 'seen')], ['unseen', lbRows.filter((row) => row.set === 'unseen')], ['all', lbRows]]) {
  if (!rows.length) continue;
  const result = summary(rows);
  longbench.sets[set] = result;
  out.push(`### ${set}: ${result.questions} questions`, '', '| condition | correct (95 % interval) | tokens before thinking | cost per answer | runs |', '|---|---|---|---|---|');
  for (const row of result.conds) out.push(`| ${row.cond} | ${pct(row.share)} (${pct(row.low)} to ${pct(row.high)}) | ${Math.round(row.start)} | ${money(row.cost)} | ${row.runs} |`);
  out.push('', ...Object.entries(result.pairs).map(([name, one]) => `- ${name}, by question (most runs right): ${one.wins} to ${one.losses}, ${one.ties} level · p = ${one.p.toFixed(3)}`));
  out.push(`- Rein's three runs disagree on ${result.unsteady} of ${result.repeated} questions`, '');
}
out.push('| kind | rust | rag | todo | questions |', '|---|---|---|---|---|');
for (const domain of [...new Set(lbRows.map((row) => row.domain))].sort()) {
  const mine = lbRows.filter((row) => row.domain === domain);
  const share = (cond) => mean(mine.filter((row) => row.base === cond).map((row) => (row.correct ? 1 : 0)));
  const kind = { domain, questions: new Set(mine.map((row) => row.id)).size, ...Object.fromEntries(LB_CONDS.map((cond) => [cond, share(cond)])) };
  longbench.kinds.push(kind);
  out.push(`| ${domain} | ${pct(kind.rust)} | ${pct(kind.rag)} | ${pct(kind.todo)} | ${kind.questions} |`);
}
out.push('', `Spent answering: store $${store.spent.toFixed(2)} · LongBench v2 $${longbench.spent.toFixed(2)}`);
console.log(out.join('\n'));
writeFileSync('runs/figures.json', JSON.stringify({ store, longbench }, null, 2));
