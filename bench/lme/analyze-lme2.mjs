// The analysis PREREGISTRO-lme-v2.md fixed: accuracy per arm and per type with Wilson intervals, the pairs of its
// hypotheses (sign test), tokens read before thinking and cost per question. The whole history comes from the first
// run (lme/runs), on the same questions.
//   node lme/analyze-lme2.mjs [lme/runs2]

import { readFileSync, writeFileSync } from 'node:fs';

const HERE = new URL('.', import.meta.url).pathname;
const folder = process.argv[2] ?? `${HERE}runs2`;
const read = (file) => readFileSync(file, 'utf8').trim().split('\n').filter(Boolean).map((line) => JSON.parse(line)).filter((row) => !row.error);
const rows = [...read(`${folder}/runs.jsonl`), ...read(`${HERE}runs/runs.jsonl`).filter((row) => row.cond === 'todo').map((row) => ({ ...row, arm: 'todo' }))];
const ARMS = ['todo', 'bare', 'budget', 'all', 'all15k', 'mem0'].filter((arm) => rows.some((row) => row.arm === arm));
const mean = (values) => values.reduce((sum, value) => sum + value, 0) / Math.max(1, values.length);
const pct = (value) => `${(100 * value).toFixed(1)} %`;
function wilson(successes, total) { if (!total) return [0, 0]; const z = 1.96, p = successes / total, c = (p + z * z / (2 * total)) / (1 + z * z / total), h = (z * Math.sqrt(p * (1 - p) / total + z * z / (4 * total * total))) / (1 + z * z / total); return [Math.max(0, c - h), Math.min(1, c + h)]; }
function sign(wins, losses) { const n = wins + losses; if (!n) return 1; let tail = 0, term = 1 / 2 ** n; for (let k = 0; k <= Math.min(wins, losses); k += 1) { tail += term; term = (term * (n - k)) / (k + 1); } return Math.min(1, 2 * tail); }
function pair(a, b) {
  let wins = 0, losses = 0, ties = 0;
  for (const one of rows.filter((row) => row.arm === a)) {
    const other = rows.find((row) => row.arm === b && row.qid === one.qid);
    if (!other) continue;
    if (one.label && !other.label) wins += 1; else if (!one.label && other.label) losses += 1; else ties += 1;
  }
  return { wins, losses, ties, p: sign(wins, losses) };
}

const figures = { accuracy: {}, types: {}, pairs: {}, tokens: {}, cost: {} };
const lines = ['| condición | aciertos (IC 95 %) | tokens antes de pensar | costo por pregunta | corridas |', '|---|---|---|---|---|'];
for (const arm of ARMS) {
  const group = rows.filter((row) => row.arm === arm);
  const hits = group.filter((row) => row.label).length;
  const [low, high] = wilson(hits, group.length);
  figures.accuracy[arm] = { accuracy: hits / Math.max(1, group.length), low, high, runs: group.length };
  figures.tokens[arm] = mean(group.map((row) => row.start));
  figures.cost[arm] = mean(group.map((row) => row.cost));
  lines.push(`| ${arm} | ${pct(hits / Math.max(1, group.length))} (${pct(low)}–${pct(high)}) | ${Math.round(figures.tokens[arm])} | $${figures.cost[arm].toFixed(4)} | ${group.length} |`);
}
const types = [...new Set(rows.map((row) => row.type))].sort();
lines.push('', `| tipo | ${ARMS.join(' | ')} |`, `|---|${ARMS.map(() => '---').join('|')}|`);
for (const type of types) {
  const cells = ARMS.map((arm) => { const group = rows.filter((row) => row.arm === arm && row.type === type); return group.length ? pct(mean(group.map((row) => (row.label ? 1 : 0)))) : '-'; });
  figures.types[type] = cells;
  lines.push(`| ${type} | ${cells.join(' | ')} |`);
}
lines.push('');
for (const [a, b] of [['all15k', 'todo'], ['all', 'bare'], ['all', 'budget'], ['budget', 'bare'], ['mem0', 'all'], ['mem0', 'todo']]) {
  if (!ARMS.includes(a) || !ARMS.includes(b)) continue;
  figures.pairs[`${a}-${b}`] = pair(a, b);
  const { wins, losses, ties, p } = figures.pairs[`${a}-${b}`];
  lines.push(`- ${a} contra ${b}: gana ${wins}, pierde ${losses}, empatan ${ties} · p = ${p.toFixed(4)}`);
}
const accuracy = (arm) => figures.accuracy[arm]?.accuracy ?? NaN;
lines.push('', `H1 · all15k − todo = ${(100 * (accuracy('all15k') - accuracy('todo'))).toFixed(1)} puntos (3 o menos: ${accuracy('all15k') - accuracy('todo') >= -0.03 ? 'sí' : 'no'}) · lee ${(100 * figures.tokens.all15k / figures.tokens.todo).toFixed(1)} % de los tokens`);
lines.push(`H2 · all − bare = ${(100 * (accuracy('all') - accuracy('bare'))).toFixed(1)} puntos`);
lines.push(`H3 · all − budget = ${(100 * (accuracy('all') - accuracy('budget'))).toFixed(1)} puntos`);
lines.push(`H4 · costo all15k $${figures.cost.all15k?.toFixed(4)} contra todo $${figures.cost.todo?.toFixed(4)}`);
const own = rows.filter((row) => row.arm !== 'todo');
lines.push('', `gasto de esta vuelta: responder $${own.reduce((sum, row) => sum + row.cost, 0).toFixed(2)} · juez $${own.reduce((sum, row) => sum + (row.judgeCost ?? 0), 0).toFixed(2)}`);
console.log(lines.join('\n'));
writeFileSync(`${folder}/figures.json`, JSON.stringify(figures, null, 2));
