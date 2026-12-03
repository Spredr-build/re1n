// The LongBench v2 analysis, as PREREGISTRO-lb2.md fixed it: accuracy per condition and per kind of context with Wilson
// intervals, Rein against the whole context and against RAG in pairs (sign test), tokens read before thinking, and the
// cost per question counting what compiling cost (every compile call is in the cache with its price).
//   node lb2/analyze-lb2.mjs [lb2/runs]

import { readdirSync, readFileSync, writeFileSync } from 'node:fs';

const HERE = new URL('.', import.meta.url).pathname;
const folder = process.argv[2] ?? `${HERE}runs`;
const rows = readFileSync(`${folder}/runs.jsonl`, 'utf8').trim().split('\n').map((line) => JSON.parse(line)).filter((row) => !row.error);
const compiled = readdirSync(`${HERE}cache`).reduce((sum, name) => sum + (JSON.parse(readFileSync(`${HERE}cache/${name}`, 'utf8')).dollars ?? 0), 0);
const CONDS = [['todo', 'the whole context'], ['rag', 'RAG'], ['rein', 'Rein']];
const mean = (values) => values.reduce((sum, value) => sum + value, 0) / Math.max(1, values.length);
const pct = (value) => `${(100 * value).toFixed(1)} %`;
function wilson(successes, total) { if (!total) return [0, 0]; const z = 1.96, p = successes / total, c = (p + z * z / (2 * total)) / (1 + z * z / total), h = (z * Math.sqrt(p * (1 - p) / total + z * z / (4 * total * total))) / (1 + z * z / total); return [Math.max(0, c - h), Math.min(1, c + h)]; }
function sign(wins, losses) { const n = wins + losses; if (!n) return 1; let tail = 0, term = 1 / 2 ** n; for (let k = 0; k <= Math.min(wins, losses); k += 1) { tail += term; term = (term * (n - k)) / (k + 1); } return Math.min(1, 2 * tail); }
function pair(a, b, filter = () => true) {
  let wins = 0, losses = 0, ties = 0;
  for (const one of rows.filter((row) => row.cond === a && filter(row))) {
    const other = rows.find((row) => row.cond === b && row.id === one.id);
    if (!other) continue;
    if (one.correct && !other.correct) wins += 1; else if (!one.correct && other.correct) losses += 1; else ties += 1;
  }
  return { wins, losses, ties, p: sign(wins, losses) };
}
const reinRuns = rows.filter((row) => row.cond === 'rein').length;
const lines = [`preguntas con las tres condiciones: ${[...new Set(rows.map((row) => row.id))].filter((id) => CONDS.every(([cond]) => rows.some((row) => row.id === id && row.cond === cond))).length}`, ''];
const figures = { accuracy: [], domains: [], pairs: {}, tokens: {}, cost: {} };
lines.push('| condición | aciertos (IC 95 %) | arranque medio (tok) | costo por pregunta | corridas |', '|---|---|---|---|---|');
for (const [cond, name] of CONDS) {
  const group = rows.filter((row) => row.cond === cond);
  const hits = group.filter((row) => row.correct).length;
  const [low, high] = wilson(hits, group.length);
  const answer = mean(group.map((row) => row.cost));
  const total = answer + (cond === 'rein' ? compiled / Math.max(1, reinRuns) : 0);
  figures.accuracy.push({ cond, name, accuracy: hits / Math.max(1, group.length), low, high, runs: group.length });
  figures.tokens[cond] = mean(group.map((row) => row.start));
  figures.cost[cond] = { answer, total };
  lines.push(`| ${name} | ${pct(hits / Math.max(1, group.length))} (${pct(low)}–${pct(high)}) | ${Math.round(figures.tokens[cond])} | $${total.toFixed(4)}${cond === 'rein' ? ` (responder $${answer.toFixed(4)} + compilar $${(total - answer).toFixed(4)})` : ''} | ${group.length} |`);
}
lines.push('', `| clase de contexto | ${CONDS.map(([, name]) => name).join(' | ')} | rein contra todo | rein contra rag |`, `|---|${CONDS.map(() => '---').join('|')}|---|---|`);
for (const domain of [...new Set(rows.map((row) => row.domain))].sort()) {
  const cells = CONDS.map(([cond]) => { const group = rows.filter((row) => row.cond === cond && row.domain === domain); return group.length ? `${pct(mean(group.map((row) => (row.correct ? 1 : 0))))} (${group.length})` : '-'; });
  const vsTodo = pair('rein', 'todo', (row) => row.domain === domain);
  const vsRag = pair('rein', 'rag', (row) => row.domain === domain);
  figures.domains.push({ domain, cells, vsTodo, vsRag });
  lines.push(`| ${domain} | ${cells.join(' | ')} | ${vsTodo.wins}–${vsTodo.losses} | ${vsRag.wins}–${vsRag.losses} |`);
}
lines.push('');
for (const [a, b] of [['rein', 'todo'], ['rein', 'rag'], ['rag', 'todo']]) {
  const result = pair(a, b);
  figures.pairs[`${a}-${b}`] = result;
  lines.push(`- ${a} contra ${b}: gana ${result.wins}, pierde ${result.losses}, empatan ${result.ties} · p = ${result.p.toFixed(4)}`);
}
const noLetter = CONDS.map(([cond]) => `${cond} ${rows.filter((row) => row.cond === cond && !row.letter).length}`).join(', ');
const h1 = figures.accuracy.find((one) => one.cond === 'rein').accuracy - figures.accuracy.find((one) => one.cond === 'todo').accuracy;
lines.push('', `respuestas sin letra (cuentan como error): ${noLetter}`);
lines.push(`H1 · rein − todo = ${(100 * h1).toFixed(1)} puntos (pierde por más de 5: ${h1 < -0.05 ? 'sí' : 'no'}; pares ${JSON.stringify(figures.pairs['rein-todo'])})`);
lines.push(`H2 · rein contra rag: ${JSON.stringify(figures.pairs['rein-rag'])}`);
lines.push(`H3 · arranque rein / todo = ${(figures.tokens.rein / figures.tokens.todo * 100).toFixed(2)} % · costo rein (con compilar) $${figures.cost.rein.total.toFixed(4)} contra todo $${figures.cost.todo.total.toFixed(4)}`);
lines.push('', `gasto: responder $${rows.reduce((sum, row) => sum + row.cost, 0).toFixed(2)} · compilar $${compiled.toFixed(2)} (incluye la prueba piloto)`);
console.log(lines.join('\n'));
writeFileSync(`${folder}/figures.json`, JSON.stringify(figures, null, 2));
