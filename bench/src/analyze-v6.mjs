// The v5 and v6 analysis, as PREREGISTRO-v5.md and PREREGISTRO-v6.md fixed it: for horse-5a, horse-5b and horse-6,
// accuracy on the 55 tasks and on the 10 new ones; pairs against horse-4, horse-5b and RAG; the start and the cold cost
// against RAG per size. Every answer is graded again with the current checks.
//   node src/analyze-v6.mjs > runs/v6-results.md

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { makeMessyWorld } from './messy.mjs';
import { grade, tasksFor } from './tasks.mjs';

const SIZES = ['S', 'L', 'XXL'];
const FOLDERS = ['runs/v2-haiku', 'runs/v2-opus', 'runs/v3-haiku-new', 'runs/v3-opus-new', 'runs/v4-haiku', 'runs/v4-opus', 'runs/v6-haiku', 'runs/v6-opus', 'runs/v6-haiku-rivals', 'runs/v6-opus-rivals'];
const tasks = new Map(SIZES.map((size) => [size, new Map(tasksFor(makeMessyWorld(size), 'all55').map((task) => [task.id, task]))]));
const rows = FOLDERS.filter((folder) => existsSync(`${folder}/runs.jsonl`)).flatMap((folder) => readFileSync(`${folder}/runs.jsonl`, 'utf8').trim().split('\n').map((line) => JSON.parse(line)))
  .filter((row) => !row.error && row.task !== 'cotizacion' && tasks.get(row.size)?.has(row.task))
  .map((row) => { const task = tasks.get(row.size).get(row.task); return { ...row, newTask: Boolean(task.heldout4), ...grade(task, row.answer) }; });
const mean = (values) => values.reduce((sum, value) => sum + value, 0) / Math.max(1, values.length);
const pct = (value) => `${(100 * value).toFixed(1)} %`;
function sign(wins, losses) { const n = wins + losses; if (!n) return 1; let tail = 0; let term = 1 / 2 ** n; for (let k = 0; k <= Math.min(wins, losses); k += 1) { tail += term; term = (term * (n - k)) / (k + 1); } return Math.min(1, 2 * tail); }
function pair(list, a, b) {
  let wins = 0, losses = 0, ties = 0;
  for (const one of list.filter((row) => row.condition === a)) {
    const other = list.find((row) => row.condition === b && row.model === one.model && row.size === one.size && row.task === one.task && row.round === one.round);
    if (!other) continue;
    if (one.pass && !other.pass) wins += 1; else if (!one.pass && other.pass) losses += 1; else ties += 1;
  }
  return { wins, losses, ties, p: sign(wins, losses) };
}
const show = (r) => `${r.wins}–${r.losses} (empatan ${r.ties}) p = ${r.p.toFixed(3)}`;
const out = [];
const figures = { accuracy: [], pairs: [], sizes: [] };
for (const model of ['claude-haiku-5-5', 'claude-opus-5-5']) {
  const mine = rows.filter((row) => row.model === model);
  out.push(`\n## ${model}\n`);
  out.push('| condición | aciertos, 55 tareas | aciertos, 10 nuevas | corridas |');
  out.push('|---|---|---|---|');
  for (const condition of ['rag', 'rag-buscar', 'horse-4', 'horse-5a', 'horse-5b', 'horse-6']) {
    const all = mine.filter((row) => row.condition === condition);
    const fresh = all.filter((row) => row.newTask);
    figures.accuracy.push({ model, condition, all: mean(all.map((row) => (row.pass ? 1 : 0))), fresh: mean(fresh.map((row) => (row.pass ? 1 : 0))), runs: all.length });
    out.push(`| ${condition} | ${all.length ? pct(mean(all.map((row) => (row.pass ? 1 : 0)))) : '-'} | ${fresh.length ? pct(mean(fresh.map((row) => (row.pass ? 1 : 0)))) : '-'} | ${all.length} |`);
  }
  out.push('\n| variante | contra | 55 tareas | 10 nuevas |');
  out.push('|---|---|---|---|');
  for (const variant of ['horse-5a', 'horse-5b', 'horse-6']) for (const rival of ['horse-4', 'horse-5b', 'rag', 'rag-buscar']) {
    if (variant === rival) continue;
    const all = pair(mine, variant, rival);
    const fresh = pair(mine.filter((row) => row.newTask), variant, rival);
    figures.pairs.push({ model, variant, rival, all, fresh });
    out.push(`| ${variant} | ${rival} | ${show(all)} | ${show(fresh)} |`);
  }
  out.push('\n| tamaño | condición | arranque (tok) | ÷ RAG | costo frío | ÷ RAG | costo caliente |');
  out.push('|---|---|---|---|---|---|---|');
  for (const size of SIZES) {
    const of = (condition) => mine.filter((row) => row.size === size && row.condition === condition);
    const ragStart = mean(of('rag').map((row) => row.start));
    const ragCold = mean(of('rag').map((row) => row.coldCost));
    for (const condition of ['rag', 'horse-4', 'horse-5a', 'horse-5b', 'horse-6']) {
      const group = of(condition);
      if (!group.length) continue;
      const start = mean(group.map((row) => row.start));
      const cold = mean(group.map((row) => row.coldCost));
      figures.sizes.push({ model, size, condition, start, cold, warm: mean(group.map((row) => row.cost)), startRatio: start / ragStart, coldRatio: cold / ragCold });
      out.push(`| ${size} | ${condition} | ${Math.round(start)} | ${(start / ragStart).toFixed(2)} | $${cold.toFixed(4)} | ${(cold / ragCold).toFixed(2)} | $${mean(group.map((row) => row.cost)).toFixed(4)} |`);
    }
  }
  const failures = {};
  for (const row of mine.filter((one) => ['horse-5a', 'horse-5b', 'horse-6'].includes(one.condition) && !one.pass)) {
    const key = `${row.condition} ${row.task}: ${Object.entries(row.checks).filter(([, value]) => !value).map(([name]) => name).join(', ')}`;
    failures[key] = (failures[key] ?? 0) + 1;
  }
  out.push('\nFallas de las variantes:\n');
  for (const [key, count] of Object.entries(failures).sort()) out.push(`- ${key} ×${count}`);
}
const spent = rows.filter((row) => ['horse-5a', 'horse-5b', 'horse-6'].includes(row.condition) || (row.newTask && ['rag', 'rag-buscar', 'horse-4'].includes(row.condition))).reduce((sum, row) => sum + row.cost, 0);
out.push(`\nGasto de la v5 y la v6 en tareas: $${spent.toFixed(2)}`);
console.log(out.join('\n'));
writeFileSync('runs/v6-figures.json', JSON.stringify(figures, null, 2));
