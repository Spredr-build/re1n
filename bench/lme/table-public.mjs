// The table for the page: every system graded with LongMemEval's official prompts by the same judge (Claude Opus
// 5.5), on the 500 questions and on the 120 of lme/sample.json, with what each reads before answering and what it
// costs. Reads the runs as they are: lme/runs (the whole history), lme/runs2 (Rein with Haiku), lme/runs2-sonnet
// (Rein with Sonnet), lme/runs-mem0 (mem0's published answers, graded again).
//   node lme/table-public.mjs

import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const HERE = new URL('.', import.meta.url).pathname;
const read = (file) => (existsSync(`${HERE}${file}`) ? readFileSync(`${HERE}${file}`, 'utf8').trim().split('\n').filter(Boolean).map((line) => JSON.parse(line)).filter((row) => !row.error) : []);
const sample = new Set(JSON.parse(readFileSync(`${HERE}sample.json`, 'utf8')).ids);

const SYSTEMS = [
  { key: 'budget', name: 're1n, motor tal cual (7.000)', answerer: 'Haiku 5.5', rows: read('runs2/runs.jsonl').filter((row) => row.arm === 'budget') },
  { key: 'all', name: 're1n con ajustes (7.000) *', answerer: 'Haiku 5.5', rows: read('runs2/runs.jsonl').filter((row) => row.arm === 'all') },
  { key: 'all-sonnet', name: 're1n con ajustes (7.000) *', answerer: 'Sonnet 5.5', rows: read('runs2-sonnet/runs.jsonl').filter((row) => row.arm === 'all') },
  { key: 'mem0', name: 'mem0, plataforma (200 recuerdos)', answerer: 'GPT-5', rows: read('runs-mem0/longmemeval_results.jsonl'), tokens: '~6.800 (según mem0)' },
  { key: 'todo', name: 'historial completo', answerer: 'Haiku 5.5', rows: read('runs/runs.jsonl').filter((row) => row.cond === 'todo') },
];
const pct = (value) => `${(100 * value).toFixed(1)} %`;
function wilson(successes, total) { if (!total) return [0, 0]; const z = 1.96, p = successes / total, c = (p + z * z / (2 * total)) / (1 + z * z / total), h = (z * Math.sqrt(p * (1 - p) / total + z * z / (4 * total * total))) / (1 + z * z / total); return [Math.max(0, c - h), Math.min(1, c + h)]; }
function sign(wins, losses) { const n = wins + losses; if (!n) return 1; let tail = 0, term = 1 / 2 ** n; for (let k = 0; k <= Math.min(wins, losses); k += 1) { tail += term; term = (term * (n - k)) / (k + 1); } return Math.min(1, 2 * tail); }
const mean = (values) => values.reduce((sum, value) => sum + value, 0) / Math.max(1, values.length);

function score(rows) {
  if (!rows.length) return '-';
  const hits = rows.filter((row) => row.label).length;
  const [low, high] = wilson(hits, rows.length);
  return `${pct(hits / rows.length)} (${pct(low)}–${pct(high)}, n = ${rows.length})`;
}

const figures = {};
const lines = ['| sistema | responde | 500 preguntas | 120 de la muestra | tokens antes de responder | costo por pregunta |', '|---|---|---|---|---|---|'];
for (const system of SYSTEMS) {
  const full = system.rows.length >= 500 ? system.rows : [];
  const held = system.rows.filter((row) => sample.has(row.qid));
  const tokens = system.tokens ?? (system.rows.length ? Math.round(mean(system.rows.map((row) => row.start))).toLocaleString('es') : '-');
  const cost = system.rows[0]?.cost === undefined ? '-' : `$${mean(system.rows.map((row) => row.cost)).toFixed(4)}`;
  figures[system.key] = { full: full.length ? full.filter((row) => row.label).length / full.length : null, held: held.length ? held.filter((row) => row.label).length / held.length : null, n: { full: full.length, held: held.length } };
  lines.push(`| ${system.name} | ${system.answerer} | ${score(full)} | ${score(held)} | ${tokens} | ${cost} |`);
}

const types = [...new Set(SYSTEMS.flatMap((system) => system.rows.map((row) => row.type)))].sort();
const wide = SYSTEMS.filter((system) => system.rows.length >= 500);
lines.push('', `| tipo (500) | ${wide.map((system) => `${system.key}`).join(' | ')} |`, `|---|${wide.map(() => '---').join('|')}|`);
for (const type of types) lines.push(`| ${type} | ${wide.map((system) => { const group = system.rows.filter((row) => row.type === type); return pct(group.filter((row) => row.label).length / Math.max(1, group.length)); }).join(' | ')} |`);

lines.push('');
for (const [a, b, only] of [['budget', 'mem0', null], ['all', 'mem0', null], ['all-sonnet', 'mem0', sample], ['all', 'todo', sample], ['budget', 'todo', sample]]) {
  const left = SYSTEMS.find((system) => system.key === a).rows.filter((row) => !only || only.has(row.qid));
  const right = new Map(SYSTEMS.find((system) => system.key === b).rows.map((row) => [row.qid, row]));
  let wins = 0, losses = 0, ties = 0;
  for (const row of left) { const other = right.get(row.qid); if (!other) continue; if (row.label && !other.label) wins += 1; else if (!row.label && other.label) losses += 1; else ties += 1; }
  if (wins + losses + ties) lines.push(`- ${a} contra ${b}${only ? ' (las 120)' : ''}: gana ${wins}, pierde ${losses}, empatan ${ties} · p = ${sign(wins, losses).toFixed(3)}`);
}
// ── the same answers under a second judge (Claude Sonnet 5.5, same official prompts): lme/second-judge.mjs ──
const SECOND = [['budget', 'runs-judge2/runs2-budget-full.jsonl'], ['mem0', 'runs-judge2/runs-mem0-longmemeval_results-full.jsonl']];
const judged = SECOND.map(([key, file]) => ({ key, rows: read(file) })).filter((one) => one.rows.length);
if (judged.length) {
  lines.push('', '| segundo juez (Sonnet 5.5) | preguntas | Opus | Sonnet | coinciden | kappa |', '|---|---|---|---|---|---|');
  for (const { key, rows } of judged) {
    const p1 = rows.filter((row) => row.first).length / rows.length;
    const p2 = rows.filter((row) => row.second).length / rows.length;
    const observed = rows.filter((row) => row.first === row.second).length / rows.length;
    const chance = p1 * p2 + (1 - p1) * (1 - p2);
    lines.push(`| ${key} | ${rows.length} | ${pct(p1)} | ${pct(p2)} | ${pct(observed)} | ${((observed - chance) / (1 - chance)).toFixed(2)} |`);
  }
}
lines.push('', '* Sus dos pesos se fijaron con 374 de las 500 preguntas (no con las 120 de la muestra). La cifra limpia es la del motor tal cual.');
lines.push('Juez: Claude Opus 5.5 con las instrucciones oficiales de LongMemEval (evaluate_qa.py) para todos. mem0: sus respuestas publicadas (memory-benchmarks, commit 4b61c5d), calificadas de nuevo.');
console.log(lines.join('\n'));
writeFileSync(`${HERE}public-table.json`, JSON.stringify(figures, null, 2));
