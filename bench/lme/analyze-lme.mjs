// The LongMemEval analysis, as PREREGISTRO-lme.md fixed it: accuracy per condition and per question type with Wilson
// intervals, Rein against the whole history and against RAG in pairs (sign test), tokens read before thinking, and the
// cost per question counting what compiling cost.
//   node lme/analyze-lme.mjs [lme/runs]

import { readdirSync, readFileSync, writeFileSync } from 'node:fs';

const HERE = new URL('.', import.meta.url).pathname;
const folder = process.argv[2] ?? `${HERE}runs`;
const rows = readFileSync(`${folder}/runs.jsonl`, 'utf8').trim().split('\n').map((line) => JSON.parse(line)).filter((row) => !row.error);
// what compiling cost: every call the compiler made is kept in the cache with its price (runs may have been resumed,
// so a run's own compile.json only counts its part)
const compileBill = { dollars: readdirSync(`${HERE}cache`).reduce((sum, name) => sum + (JSON.parse(readFileSync(`${HERE}cache/${name}`, 'utf8')).dollars ?? 0), 0) };
const CONDS = [['todo', 'the whole history'], ['rag', 'RAG'], ['rein', 'Rein']];
const mean = (values) => values.reduce((sum, value) => sum + value, 0) / Math.max(1, values.length);
const pct = (value) => `${(100 * value).toFixed(1)} %`;
function wilson(successes, total) { if (!total) return [0, 0]; const z = 1.96, p = successes / total, c = (p + z * z / (2 * total)) / (1 + z * z / total), h = (z * Math.sqrt(p * (1 - p) / total + z * z / (4 * total * total))) / (1 + z * z / total); return [Math.max(0, c - h), Math.min(1, c + h)]; }
function sign(wins, losses) { const n = wins + losses; if (!n) return 1; let tail = 0, term = 1 / 2 ** n; for (let k = 0; k <= Math.min(wins, losses); k += 1) { tail += term; term = (term * (n - k)) / (k + 1); } return Math.min(1, 2 * tail); }
function pair(a, b) {
  let wins = 0, losses = 0, ties = 0;
  for (const one of rows.filter((row) => row.cond === a)) {
    const other = rows.find((row) => row.cond === b && row.qid === one.qid);
    if (!other) continue;
    if (one.label && !other.label) wins += 1; else if (!one.label && other.label) losses += 1; else ties += 1;
  }
  return { wins, losses, ties, p: sign(wins, losses) };
}

const ids = new Set(rows.map((row) => row.qid));
const complete = [...ids].filter((id) => CONDS.every(([cond]) => rows.some((row) => row.qid === id && row.cond === cond)));
const lines = [`preguntas con las tres condiciones: ${complete.length} de ${ids.size}`, ''];
const types = [...new Set(rows.map((row) => row.type))].sort();
const figures = { accuracy: [], types: [], pairs: {}, tokens: {}, cost: {} };
lines.push('| condición | aciertos (IC 95 %) | arranque medio (tok) | costo por pregunta | corridas |', '|---|---|---|---|---|');
const compilePerQuestion = compileBill.dollars / Math.max(1, rows.filter((row) => row.cond === 'rein').length);
for (const [cond, name] of CONDS) {
  const group = rows.filter((row) => row.cond === cond);
  const hits = group.filter((row) => row.label).length;
  const [low, high] = wilson(hits, group.length);
  const answerCost = mean(group.map((row) => row.cost));
  const total = answerCost + (cond === 'rein' ? compilePerQuestion : 0);
  figures.accuracy.push({ cond, name, accuracy: hits / Math.max(1, group.length), low, high, runs: group.length });
  figures.tokens[cond] = mean(group.map((row) => row.start));
  figures.cost[cond] = { answer: answerCost, total };
  lines.push(`| ${name} | ${pct(hits / Math.max(1, group.length))} (${pct(low)}–${pct(high)}) | ${Math.round(figures.tokens[cond])} | $${total.toFixed(4)}${cond === 'rein' ? ` (responder $${answerCost.toFixed(4)} + compilar $${compilePerQuestion.toFixed(4)})` : ''} | ${group.length} |`);
}
lines.push('', '| tipo | ' + CONDS.map(([, name]) => name).join(' | ') + ' |', '|---|' + CONDS.map(() => '---').join('|') + '|');
for (const type of types) {
  const cells = CONDS.map(([cond]) => { const group = rows.filter((row) => row.cond === cond && row.type === type); return group.length ? pct(mean(group.map((row) => (row.label ? 1 : 0)))) : '-'; });
  figures.types.push({ type, cells });
  lines.push(`| ${type} | ${cells.join(' | ')} |`);
}
const abstention = CONDS.map(([cond]) => { const group = rows.filter((row) => row.cond === cond && row.abstention); return group.length ? `${pct(mean(group.map((row) => (row.label ? 1 : 0))))} de ${group.length}` : '-'; });
lines.push(`| (abstención, dentro de los tipos) | ${abstention.join(' | ')} |`);
lines.push('');
for (const [a, b] of [['rein', 'todo'], ['rein', 'rag'], ['rag', 'todo']]) {
  const result = pair(a, b);
  figures.pairs[`${a}-${b}`] = result;
  lines.push(`- ${a} contra ${b}: gana ${result.wins}, pierde ${result.losses}, empatan ${result.ties} · p = ${result.p.toFixed(4)}`);
}
const h1 = figures.accuracy.find((one) => one.cond === 'rein').accuracy - figures.accuracy.find((one) => one.cond === 'todo').accuracy;
lines.push('', `H1 · rein − todo = ${(100 * h1).toFixed(1)} puntos (pierde por más de 5: ${h1 < -0.05 ? 'sí' : 'no'}; pares ${JSON.stringify(figures.pairs['rein-todo'])})`);
lines.push(`H2 · rein contra rag: ${JSON.stringify(figures.pairs['rein-rag'])}`);
lines.push(`H3 · arranque rein / todo = ${(figures.tokens.rein / figures.tokens.todo * 100).toFixed(2)} % · costo rein (con compilar) $${figures.cost.rein.total.toFixed(4)} contra todo $${figures.cost.todo.total.toFixed(4)}`);
const judge = rows.reduce((sum, row) => sum + (row.judgeCost ?? 0), 0);
lines.push('', `gasto: responder $${rows.reduce((sum, row) => sum + row.cost, 0).toFixed(2)} · compilar $${compileBill.dollars.toFixed(2)} · juez $${judge.toFixed(2)}`);
console.log(lines.join('\n'));
writeFileSync(`${folder}/figures.json`, JSON.stringify(figures, null, 2));
