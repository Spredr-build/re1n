// The LongBench v2 analysis, as PREREGISTRO-lb2.md fixed it: accuracy per condition and per kind of context with Wilson
// intervals, Rein against the whole context and against RAG in pairs (sign test), tokens read before thinking, and the
// cost per question counting what compiling cost (every compile call is in the cache with its price).
//   node lb2/analyze-lb2.mjs [lb2/runs]

import { readdirSync, readFileSync, writeFileSync } from 'node:fs';

const HERE = new URL('.', import.meta.url).pathname;
const folder = process.argv[2] ?? `${HERE}runs`;
const rows = readFileSync(`${folder}/runs.jsonl`, 'utf8').trim().split('\n').map((line) => JSON.parse(line)).filter((row) => !row.error);
// what compiling cost: each cache entry carries its price and, since 0.2, which engine asked for it (0.1 entries have none)
const entries = readdirSync(`${HERE}cache`).map((name) => JSON.parse(readFileSync(`${HERE}cache/${name}`, 'utf8')));
const compiledBy = { rein: entries.filter((one) => !one.engine).reduce((sum, one) => sum + (one.dollars ?? 0), 0), rein2: entries.filter((one) => one.engine === '0.2').reduce((sum, one) => sum + (one.dollars ?? 0), 0) };
const compiled = compiledBy.rein + compiledBy.rein2;
// Rein 0.1 rows carry no compile price: its compile is the cache's 0.1 entries spread over its runs; 0.2 rows carry theirs
const compileOf = (cond, group) => (cond === 'rein' ? compiledBy.rein / Math.max(1, group.length) : cond === 'rein2' || cond === 'rein2again' || cond === 'rust' ? mean(group.map((row) => row.compileCost ?? 0)) : 0);
const CONDS = [['todo', 'the whole context'], ['rag', 'RAG'], ['rag2', 'RAG, divisor 0.2'], ['rag2b', 'RAG, divisor 0.2, presupuesto de Rein'], ['rein', 'Rein 0.1'], ['rein2', 'Rein 0.2'], ['rein2again', 'Rein 0.2, otra vez'], ['rust', 'Rein 0.2 en Rust (rein serve)']].filter(([cond]) => rows.some((row) => row.cond === cond));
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
const lines = [`preguntas con todas las condiciones: ${[...new Set(rows.map((row) => row.id))].filter((id) => CONDS.every(([cond]) => rows.some((row) => row.id === id && row.cond === cond))).length}`, ''];
const figures = { accuracy: [], domains: [], pairs: {}, tokens: {}, cost: {} };
lines.push('| condición | aciertos (IC 95 %) | arranque medio (tok) | costo por pregunta | corridas |', '|---|---|---|---|---|');
for (const [cond, name] of CONDS) {
  const group = rows.filter((row) => row.cond === cond);
  const hits = group.filter((row) => row.correct).length;
  const [low, high] = wilson(hits, group.length);
  const answer = mean(group.map((row) => row.cost));
  const total = answer + compileOf(cond, group);
  figures.accuracy.push({ cond, name, accuracy: hits / Math.max(1, group.length), low, high, runs: group.length });
  figures.tokens[cond] = mean(group.map((row) => row.start));
  figures.cost[cond] = { answer, total };
  lines.push(`| ${name} | ${pct(hits / Math.max(1, group.length))} (${pct(low)}–${pct(high)}) | ${Math.round(figures.tokens[cond])} | $${total.toFixed(4)}${cond.startsWith('rein') ? ` (responder $${answer.toFixed(4)} + compilar $${(total - answer).toFixed(4)})` : ''} | ${group.length} |`);
}
const main = CONDS.some(([cond]) => cond === 'rein2') ? 'rein2' : 'rein';
lines.push('', `| clase de contexto | ${CONDS.map(([, name]) => name).join(' | ')} | ${main} contra todo | ${main} contra rag |`, `|---|${CONDS.map(() => '---').join('|')}|---|---|`);
for (const domain of [...new Set(rows.map((row) => row.domain))].sort()) {
  const cells = CONDS.map(([cond]) => { const group = rows.filter((row) => row.cond === cond && row.domain === domain); return group.length ? `${pct(mean(group.map((row) => (row.correct ? 1 : 0))))} (${group.length})` : '-'; });
  const vsTodo = pair(main, 'todo', (row) => row.domain === domain);
  const vsRag = pair(main, 'rag', (row) => row.domain === domain);
  figures.domains.push({ domain, cells, vsTodo, vsRag });
  lines.push(`| ${domain} | ${cells.join(' | ')} | ${vsTodo.wins}–${vsTodo.losses} | ${vsRag.wins}–${vsRag.losses} |`);
}
lines.push('');
const has = (cond) => CONDS.some(([one]) => one === cond);
for (const [a, b] of [['rein', 'todo'], ['rein', 'rag'], ['rag', 'todo'], ['rein2', 'rein'], ['rein2', 'todo'], ['rein2', 'rag'], ['rein2', 'rag2'], ['rein2', 'rag2b'], ['rag2', 'rag'], ['rust', 'rein2'], ['rein2again', 'rein2'], ['rust', 'rein2again']].filter(([x, y]) => has(x) && has(y))) {
  const result = pair(a, b);
  figures.pairs[`${a}-${b}`] = result;
  lines.push(`- ${a} contra ${b}: gana ${result.wins}, pierde ${result.losses}, empatan ${result.ties} · p = ${result.p.toFixed(4)}`);
}
const noLetter = CONDS.map(([cond]) => `${cond} ${rows.filter((row) => row.cond === cond && !row.letter).length}`).join(', ');
lines.push('', `respuestas sin letra (cuentan como error): ${noLetter}`);
if (has('rein') && has('todo')) {
  const h1 = figures.accuracy.find((one) => one.cond === 'rein').accuracy - figures.accuracy.find((one) => one.cond === 'todo').accuracy;
  lines.push(`0.1 · H1 · rein − todo = ${(100 * h1).toFixed(1)} puntos (pares ${JSON.stringify(figures.pairs['rein-todo'])}) · H2 · rein contra rag: ${JSON.stringify(figures.pairs['rein-rag'])}`);
}
for (const cond of ['rein', 'rein2'].filter(has)) lines.push(`${cond}: arranque / todo = ${has('todo') ? `${(figures.tokens[cond] / figures.tokens.todo * 100).toFixed(2)} %` : '-'} · arranque / rag = ${has('rag') ? (figures.tokens[cond] / figures.tokens.rag).toFixed(2) : '-'}× · costo con compilar $${figures.cost[cond].total.toFixed(4)}`);
lines.push('', `gasto en esta carpeta: responder $${rows.reduce((sum, row) => sum + row.cost, 0).toFixed(2)} · compilar 0.2 $${rows.reduce((sum, row) => sum + (row.compileCost ?? 0), 0).toFixed(2)} · caché entera: 0.1 $${compiledBy.rein.toFixed(2)}, 0.2 $${compiledBy.rein2.toFixed(2)}`);
console.log(lines.join('\n'));
writeFileSync(`${folder}/figures.json`, JSON.stringify(figures, null, 2));
