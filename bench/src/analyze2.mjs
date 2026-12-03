// The v2 analysis, in the order PREREGISTRO-v2.md fixed before any run: first the main result (held-out tasks, horse
// against rag, in pairs, per model), then the secondary ones. Every answer is graded again with the current checks.
//   node src/analyze2.mjs runs/v2-haiku runs/v2-opus [--json=runs/v2-figures.json]

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { makeMessyWorld } from './messy.mjs';
import { grade, tasksFor } from './tasks.mjs';

const folders = process.argv.slice(2).filter((one) => !one.startsWith('--'));
const jsonOut = process.argv.find((one) => one.startsWith('--json='))?.split('=')[1];
const SIZES = ['S', 'L', 'XXL'];
const ORDER = ['deposito', 'rag', 'rag-buscar', 'horse', 'horse-corto', 'horse-3', 'horse-4'];
const rows = folders.flatMap((folder) => (existsSync(`${folder}/runs.jsonl`) ? readFileSync(`${folder}/runs.jsonl`, 'utf8').trim().split('\n').map((line) => JSON.parse(line)) : []));
const tasksBySize = new Map(SIZES.map((size) => [size, new Map([...tasksFor(makeMessyWorld(size), 'all'), ...tasksFor(makeMessyWorld(size), 'heldout3')].map((task) => [task.id, task]))]));
const ok = rows.filter((row) => !row.error && row.task !== 'cotizacion').map((row) => ({ ...row, ...grade(tasksBySize.get(row.size).get(row.task), row.answer) }));
const errors = rows.filter((row) => row.error);
const KB = Object.fromEntries(SIZES.map((size) => [size, Math.round(makeMessyWorld(size).docs.reduce((sum, doc) => sum + Buffer.byteLength(doc.text), 0) / 1024)]));
const compile = Object.fromEntries(folders.filter((folder) => existsSync(`${folder}/compile.json`)).map((folder) => [folder, JSON.parse(readFileSync(`${folder}/compile.json`, 'utf8'))]));

const mean = (values) => values.reduce((sum, value) => sum + value, 0) / Math.max(1, values.length);
const pct = (value) => `${Math.round(100 * value)} %`;
const short = (model) => model.replace('claude-', '');
function wilson(successes, total) {
  if (!total) return [0, 0];
  const z = 1.96;
  const share = successes / total;
  const center = (share + (z * z) / (2 * total)) / (1 + (z * z) / total);
  const half = (z * Math.sqrt((share * (1 - share)) / total + (z * z) / (4 * total * total))) / (1 + (z * z) / total);
  return [Math.max(0, center - half), Math.min(1, center + half)];
}
function signTest(wins, losses) {
  const n = wins + losses;
  if (!n) return 1;
  let tail = 0;
  let term = 1 / 2 ** n;
  for (let k = 0; k <= Math.min(wins, losses); k += 1) { tail += term; term = (term * (n - k)) / (k + 1); }
  return Math.min(1, 2 * tail);
}
/** Pairs: the same model, size, task and round under two conditions. */
function paired(list, a, b) {
  let wins = 0, losses = 0, ties = 0, both = 0;
  for (const one of list.filter((row) => row.condition === a)) {
    const other = list.find((row) => row.condition === b && row.model === one.model && row.size === one.size && row.task === one.task && row.round === one.round);
    if (!other) continue;
    both += 1;
    if (one.pass && !other.pass) wins += 1; else if (!one.pass && other.pass) losses += 1; else ties += 1;
  }
  return { pairs: both, wins, losses, ties, p: signTest(wins, losses) };
}
const models = [...new Set(ok.map((row) => row.model))];
const figures = { primary: [], groups: [], pairs: [], kinds: [], kb: KB, compile };

console.log(`corridas ${ok.length}, errores ${errors.length}\n`);
console.log('## Resultado principal: tareas held-out, horse contra rag, en pares\n');
console.log('| modelo | pares | horse gana | empatan | horse pierde | p | aciertos horse | aciertos rag | diferencia |');
console.log('|---|---|---|---|---|---|---|---|---|');
for (const model of models) {
  const held = ok.filter((row) => row.model === model && row.heldout);
  const result = paired(held, 'horse', 'rag');
  const horse = held.filter((row) => row.condition === 'horse');
  const rag = held.filter((row) => row.condition === 'rag');
  const diff = mean(horse.map((row) => (row.pass ? 1 : 0))) - mean(rag.map((row) => (row.pass ? 1 : 0)));
  figures.primary.push({ model: short(model), ...result, horse: mean(horse.map((row) => (row.pass ? 1 : 0))), rag: mean(rag.map((row) => (row.pass ? 1 : 0))), diff });
  console.log(`| ${short(model)} | ${result.pairs} | ${result.wins} | ${result.ties} | ${result.losses} | ${result.p.toFixed(4)} | ${pct(mean(horse.map((row) => (row.pass ? 1 : 0))))} | ${pct(mean(rag.map((row) => (row.pass ? 1 : 0))))} | ${(diff * 100).toFixed(1)} pp |`);
}

console.log('\n## Por modelo, tamaño y condición (las 35 tareas)\n');
console.log('| modelo | tamaño | archivos | condición | corridas | aciertos (IC 95 %) | held-out | arranque (tok) | entrada total | costo/tarea caliente | costo/tarea frío | vueltas | segundos |');
console.log('|---|---|---|---|---|---|---|---|---|---|---|---|---|');
for (const model of models) for (const size of SIZES) for (const condition of ORDER) {
  const group = ok.filter((row) => row.model === model && row.size === size && row.condition === condition);
  if (!group.length) continue;
  const passed = group.filter((row) => row.pass).length;
  const [low, high] = wilson(passed, group.length);
  const held = group.filter((row) => row.heldout);
  const figure = { model: short(model), size, kb: KB[size], condition, runs: group.length, accuracy: passed / group.length, low, high, heldout: mean(held.map((row) => (row.pass ? 1 : 0))), start: mean(group.map((row) => row.start)), input: mean(group.map((row) => row.usage.input + row.usage.read + row.usage.write)), cost: mean(group.map((row) => row.cost)), coldCost: mean(group.map((row) => row.coldCost)), turns: mean(group.map((row) => row.turns)), seconds: mean(group.map((row) => row.ms)) / 1000 };
  figures.groups.push(figure);
  console.log(`| ${figure.model} | ${size} | ${KB[size]} KB | ${condition} | ${group.length} | ${pct(figure.accuracy)} (${pct(low)}–${pct(high)}) | ${pct(figure.heldout)} | ${Math.round(figure.start)} | ${Math.round(figure.input)} | $${figure.cost.toFixed(4)} | $${figure.coldCost.toFixed(4)} | ${figure.turns.toFixed(1)} | ${figure.seconds.toFixed(1)} |`);
}

console.log('\n## Pares, las 35 tareas\n');
console.log('| modelo | horse contra | pares | gana | empatan | pierde | p |');
console.log('|---|---|---|---|---|---|---|');
for (const model of models) for (const [challenger, rival] of [['horse', 'rag'], ['horse', 'rag-buscar'], ['horse', 'deposito'], ['horse-corto', 'horse'], ['horse-corto', 'rag'], ['horse-corto', 'rag-buscar']]) {
  const result = paired(ok.filter((row) => row.model === model), challenger, rival);
  if (!result.pairs) continue;
  figures.pairs.push({ model: short(model), challenger, rival, ...result });
  console.log(`| ${short(model)} | ${challenger} contra ${rival} | ${result.pairs} | ${result.wins} | ${result.ties} | ${result.losses} | ${result.p.toFixed(4)} |`);
}

console.log('\n## Aciertos por tipo de tarea\n');
const kinds = [...new Set(ok.map((row) => row.kind))];
for (const model of models) {
  console.log(`\n${short(model)}\n\n| tipo | ${ORDER.join(' | ')} |\n|---|${ORDER.map(() => '---').join('|')}|`);
  for (const kind of kinds) {
    const cells = ORDER.map((condition) => { const list = ok.filter((row) => row.model === model && row.kind === kind && row.condition === condition); return list.length ? pct(mean(list.map((row) => (row.pass ? 1 : 0)))) : '-'; });
    figures.kinds.push({ model: short(model), kind, cells });
    console.log(`| ${kind} | ${cells.join(' | ')} |`);
  }
}

console.log('\n## Aciertos por tarea\n');
console.log(`| tarea | ${ORDER.join(' | ')} |\n|---|${ORDER.map(() => '---').join('|')}|`);
for (const task of [...new Set(ok.map((row) => row.task))]) console.log(`| ${task}${ok.find((row) => row.task === task)?.heldout ? ' (held-out)' : ''} | ${ORDER.map((condition) => { const list = ok.filter((row) => row.task === task && row.condition === condition); return list.length ? pct(mean(list.map((row) => (row.pass ? 1 : 0)))) : '-'; }).join(' | ')} |`);

console.log('\n## horse: fallas, con lo que pidió\n');
for (const row of ok.filter((one) => one.condition === 'horse' && !one.pass).slice(0, 60)) {
  console.log(`- ${short(row.model)} ${row.size} ${row.task}: falló ${Object.entries(row.checks).filter(([, value]) => !value).map(([name]) => name).join(', ')}; llamó ${row.calls.map((call) => `${call.name}(${JSON.stringify(call.input).slice(0, 60)})`).join(' · ') || 'nada'}\n  «${row.answer.replace(/\n+/g, ' ').slice(0, 220)}»`);
}
console.log(`\ncompilar: ${JSON.stringify(compile)}`);
console.log(`gasto en tareas: $${ok.reduce((sum, row) => sum + row.cost, 0).toFixed(2)}`);
if (errors.length) console.log(`errores: ${errors.length} (${[...new Set(errors.map((row) => row.error.slice(0, 80)))].join(' | ')})`);
if (jsonOut) writeFileSync(jsonOut, JSON.stringify(figures, null, 2));
