// Reads the runs of one or more result folders and prints the tables RESULTS.md is written from, and with --json the
// figures the landing's charts read.
//   node src/analyze.mjs results-v2-haiku results-v2-opus [--json=results/figures.json]

import { readFileSync, existsSync, writeFileSync } from 'node:fs';
import { makeWorld, SIZES } from './world.mjs';
import { grade, tasksFor } from './tasks.mjs';

const folders = process.argv.slice(2).filter((one) => !one.startsWith('--'));
const jsonOut = process.argv.find((one) => one.startsWith('--json='))?.split('=')[1];
const rows = folders.flatMap((folder) => {
  const file = `${folder}/runs.jsonl`;
  return existsSync(file) ? readFileSync(file, 'utf8').trim().split('\n').map((line) => JSON.parse(line)) : [];
});
// --drop=a,b leaves tasks out (a task found ambiguous before the final analysis); --set=dev|heldout|all
const drop = new Set((process.argv.find((one) => one.startsWith('--drop='))?.split('=')[1] ?? '').split(',').filter(Boolean));
const set = process.argv.find((one) => one.startsWith('--set='))?.split('=')[1] ?? 'all';
const inSet = (row) => set === 'all' || (set === 'heldout' ? row.heldout === true : !row.heldout);
// every answer is graded again with the checks as they are now, the same for every condition: a check fixed after
// reading answers changes every run's grade, never one condition's
const tasksBySize = new Map(Object.keys(SIZES).map((size) => [size, new Map(tasksFor(makeWorld(size), 'all').map((task) => [task.id, task]))]));
const regraded = (row) => {
  const task = tasksBySize.get(row.size)?.get(row.task);
  return task ? { ...row, ...grade(task, row.answer) } : row;
};
const ok = rows.filter((row) => !row.error && !drop.has(row.task) && inSet(row)).map(regraded);
const errors = rows.filter((row) => row.error);
const ORDER = ['hoy', 'deposito', 'horse', 'horse-toon', 'horse-2'];
const SIZE_ORDER = Object.keys(SIZES);
const KB = Object.fromEntries(SIZE_ORDER.map((size) => [size, Math.round(makeWorld(size).docs.reduce((sum, doc) => sum + Buffer.byteLength(doc.text), 0) / 1024)]));

const mean = (values) => values.reduce((sum, value) => sum + value, 0) / Math.max(1, values.length);
const short = (model) => model.replace('claude-', '');
/** Wilson's 95 % interval for a share of successes. */
function wilson(successes, total) {
  if (!total) return [0, 0];
  const z = 1.96;
  const share = successes / total;
  const center = (share + (z * z) / (2 * total)) / (1 + (z * z) / total);
  const half = (z * Math.sqrt((share * (1 - share)) / total + (z * z) / (4 * total * total))) / (1 + (z * z) / total);
  return [Math.max(0, center - half), Math.min(1, center + half)];
}
/** Two-sided sign test: the chance of a split this uneven if both ways were equally good. */
function signTest(wins, losses) {
  const n = wins + losses;
  if (!n) return 1;
  const low = Math.min(wins, losses);
  let tail = 0;
  for (let k = 0; k <= low; k += 1) tail += choose(n, k) / 2 ** n;
  return Math.min(1, 2 * tail);
}
function choose(n, k) {
  let result = 1;
  for (let index = 1; index <= k; index += 1) result = (result * (n - k + index)) / index;
  return result;
}
const percent = (value) => `${Math.round(100 * value)} %`;
const groupBy = (list, keyOf) => {
  const map = new Map();
  for (const item of list) map.set(keyOf(item), [...(map.get(keyOf(item)) ?? []), item]);
  return map;
};
const sortKeys = (keys) => [...keys].sort((a, b) => {
  const [ma, sa, ca] = a.split('|');
  const [mb, sb, cb] = b.split('|');
  return ma.localeCompare(mb) || SIZE_ORDER.indexOf(sa) - SIZE_ORDER.indexOf(sb) || ORDER.indexOf(ca) - ORDER.indexOf(cb);
});

const figures = [];
console.log(`corridas ${ok.length}, errores ${errors.length}\n`);
console.log('## Por modelo, tamaño y condición\n');
console.log('| modelo | tamaño | archivos | condición | corridas | aciertos (IC 95 %) | chequeos | arranque (tok) | entrada total (tok) | de caché | costo/tarea caliente | costo/tarea frío | vueltas | segundos |');
console.log('|---|---|---|---|---|---|---|---|---|---|---|---|---|---|');
const groups = groupBy(ok, (row) => `${short(row.model)}|${row.size}|${row.condition}`);
for (const name of sortKeys(groups.keys())) {
  const group = groups.get(name);
  const [model, size, condition] = name.split('|');
  const passed = group.filter((row) => row.pass).length;
  const [low, high] = wilson(passed, group.length);
  const total = group.map((row) => row.usage.input + row.usage.read + row.usage.write);
  const figure = {
    model, size, kb: KB[size], condition, runs: group.length, accuracy: passed / group.length, low, high,
    checks: mean(group.flatMap((row) => Object.values(row.checks).map((value) => (value ? 1 : 0)))),
    start: mean(group.map((row) => row.start)), input: mean(total), cached: mean(group.map((row) => row.usage.read)) / Math.max(1, mean(total)),
    cost: mean(group.map((row) => row.cost)), coldCost: mean(group.map((row) => row.coldCost ?? row.cost)), turns: mean(group.map((row) => row.turns)), seconds: mean(group.map((row) => row.ms)) / 1000,
  };
  figures.push(figure);
  console.log(`| ${model} | ${size} | ${KB[size]} KB | ${condition} | ${group.length} | ${percent(figure.accuracy)} (${percent(low)}–${percent(high)}) | ${percent(figure.checks)} | ${Math.round(figure.start)} | ${Math.round(figure.input)} | ${percent(figure.cached)} | $${figure.cost.toFixed(4)} | $${figure.coldCost.toFixed(4)} | ${figure.turns.toFixed(1)} | ${figure.seconds.toFixed(1)} |`);
}

console.log('\n## Pareado: cada versión de horse contra cada rival, la misma tarea en la misma ronda\n');
console.log('| modelo | horse | rival | pares | gana | empatan | pierde | p (prueba de signo) |');
console.log('|---|---|---|---|---|---|---|---|');
const pairs = [];
for (const model of [...new Set(ok.map((row) => short(row.model)))]) for (const challenger of ['horse', 'horse-2']) {
  for (const rival of ['hoy', 'deposito', 'horse-toon', 'horse'].filter((one) => one !== challenger)) {
    let wins = 0;
    let losses = 0;
    let ties = 0;
    const horse = ok.filter((row) => short(row.model) === model && row.condition === challenger);
    for (const one of horse) {
      const other = ok.find((row) => short(row.model) === model && row.condition === rival && row.size === one.size && row.task === one.task && row.round === one.round);
      if (!other) continue;
      if (one.pass && !other.pass) wins += 1;
      else if (!one.pass && other.pass) losses += 1;
      else ties += 1;
    }
    if (wins + losses + ties) {
      pairs.push({ model, challenger, rival, wins, ties, losses, p: signTest(wins, losses) });
      console.log(`| ${model} | ${challenger} | ${rival} | ${wins + losses + ties} | ${wins} | ${ties} | ${losses} | ${signTest(wins, losses).toFixed(4)} |`);
    }
  }
}

console.log('\n## Aciertos por tipo de tarea (todos los tamaños)\n');
const kinds = [...new Set(ok.map((row) => row.kind).filter(Boolean))];
for (const model of [...new Set(ok.map((row) => short(row.model)))]) {
  console.log(`\n${model}\n`);
  console.log(`| tipo | ${ORDER.join(' | ')} |`);
  console.log(`|---|${ORDER.map(() => '---').join('|')}|`);
  for (const kind of kinds) console.log(`| ${kind} | ${ORDER.map((condition) => { const list = ok.filter((row) => short(row.model) === model && row.kind === kind && row.condition === condition); return list.length ? percent(mean(list.map((row) => (row.pass ? 1 : 0)))) : '-'; }).join(' | ')} |`);
}

console.log('\n## Aciertos por tarea (todas las corridas)\n');
console.log(`| tarea | ${ORDER.join(' | ')} |`);
console.log(`|---|${ORDER.map(() => '---').join('|')}|`);
for (const task of [...new Set(ok.map((row) => row.task))]) {
  console.log(`| ${task} | ${ORDER.map((condition) => { const list = ok.filter((row) => row.task === task && row.condition === condition); return list.length ? percent(mean(list.map((row) => (row.pass ? 1 : 0)))) : '-'; }).join(' | ')} |`);
}

console.log('\n## Reglas: cuántas veces se cumplió cada una\n');
const ruleChecks = [...new Set(ok.flatMap((row) => Object.keys(row.checks).filter((name) => /_R\d/.test(name))))].sort();
console.log(`| chequeo | ${ORDER.join(' | ')} |`);
console.log(`|---|${ORDER.map(() => '---').join('|')}|`);
for (const check of ruleChecks) console.log(`| ${check} | ${ORDER.map((condition) => { const list = ok.filter((row) => row.condition === condition && check in row.checks); return list.length ? percent(mean(list.map((row) => (row.checks[check] ? 1 : 0)))) : '-'; }).join(' | ')} |`);

console.log('\n## Horse: qué pidió cuando falló\n');
for (const row of ok.filter((one) => one.condition.startsWith('horse') && !one.pass).slice(0, 60)) {
  const failed = Object.entries(row.checks).filter(([, value]) => !value).map(([name]) => name).join(', ');
  console.log(`- ${short(row.model)} ${row.size} ${row.condition} ${row.task}: falló ${failed}; llamó ${row.calls.map((call) => `${call.name}(${JSON.stringify(call.input).slice(0, 70)})`).join(' · ') || 'nada'}\n  «${row.answer.replace(/\n+/g, ' ').slice(0, 220)}»`);
}
if (errors.length) {
  console.log('\n## Errores\n');
  for (const row of errors) console.log(`- ${short(row.model)} ${row.size} ${row.condition} ${row.task}: ${row.error.slice(0, 160)}`);
}
const spent = ok.reduce((sum, row) => sum + row.cost, 0);
console.log(`\ngasto total de estas corridas: $${spent.toFixed(2)}`);
if (jsonOut) writeFileSync(jsonOut, JSON.stringify({ figures, pairs, kb: KB }, null, 2));
