// LongBench v2 with repetitions (PREREGISTRO-lb2-leer-mas.md): each condition's runs (`cond`, `cond@2`, `cond@3`)
// averaged per question, then compared in pairs by question with a sign-flip permutation test, so the model's own
// noise between runs does not pass for a difference.
//   node lb2/analyze-reps.mjs

import { existsSync, readFileSync } from 'node:fs';

const HERE = new URL('.', import.meta.url).pathname;
const BASE = process.env.BASE ?? 'rust';
const CONDS = [['rag', 'RAG'], ['rust', 'Rein 0.2 (2.000)'], ['rust-b4000-a1', 'presupuesto 4.000, vecinos 1'], ['rust-b8000-a1', 'presupuesto 8.000, vecinos 1'], ['rust-nn', 'Rein 0.2 sin notas'], ['rust-b4000-a1-nn', '4.000 con vecinos, sin notas']];
const SETS = process.env.SET === 'confirm'
  ? [['confirm', 'las de confirmación', (row) => row.set === 'confirm']]
  : [['all', 'las 135', (row) => row.set !== 'confirm'], ['fresh', 'las 45 nuevas', (row) => row.set === 'fresh'], ['dev', 'las 90', (row) => row.set === 'dev']];

const rows = [['runs', 'dev'], ['runs-fresh', 'fresh'], ...(existsSync(`${HERE}runs-confirm/runs.jsonl`) ? [['runs-confirm', 'confirm']] : [])].flatMap(([folder, set]) => readFileSync(`${HERE}${folder}/runs.jsonl`, 'utf8').trim().split('\n').map((line) => JSON.parse(line)).filter((row) => !row.error).map((row) => ({ ...row, set, base: row.cond.replace(/@\d+$/, '') })));

/** Per question: the share of its runs that were right, the runs, and the tokens read before thinking. */
function scores(cond, filter) {
  const by = new Map();
  for (const row of rows.filter((one) => one.base === cond && filter(one))) {
    const key = `${row.set} ${row.id}`;
    const one = by.get(key) ?? { right: 0, runs: 0, start: 0, cost: 0, domain: row.domain };
    one.right += row.correct ? 1 : 0;
    one.runs += 1;
    one.start += row.start;
    one.cost += row.cost;
    by.set(key, one);
  }
  return by;
}

function seeded(seed) { let state = seed >>> 0; return () => { state = (state + 0x6d2b79f5) >>> 0; let t = state; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

/** Two-sided sign-flip permutation test on per-question differences, 20,000 draws, fixed seed. */
function permutation(differences) {
  const observed = Math.abs(differences.reduce((sum, value) => sum + value, 0));
  const random = seeded(2026);
  let extreme = 0;
  const draws = 20_000;
  for (let draw = 0; draw < draws; draw += 1) {
    const total = differences.reduce((sum, value) => sum + (random() < 0.5 ? -value : value), 0);
    if (Math.abs(total) >= observed - 1e-12) extreme += 1;
  }
  return (extreme + 1) / (draws + 1);
}

/** A 95 % interval for the mean, by resampling questions (2,000 draws, fixed seed). */
function bootstrap(values) {
  const random = seeded(7);
  const means = Array.from({ length: 2000 }, () => { let sum = 0; for (let at = 0; at < values.length; at += 1) sum += values[Math.floor(random() * values.length)]; return sum / values.length; }).sort((a, b) => a - b);
  return [means[50], means[1949]];
}

const pct = (value) => `${(100 * value).toFixed(1)} %`;
const lines = [];
for (const [, setName, filter] of SETS) {
  lines.push(`## ${setName}`, '', '| condición | aciertos (IC 95 %) | corridas por pregunta | arranque (tok) | costo por pregunta | contra Rein 0.2 (puntos, p) |', '|---|---|---|---|---|---|');
  const base = scores(BASE, filter);
  for (const [cond, name] of CONDS) {
    const mine = scores(cond, filter);
    if (!mine.size) continue;
    const share = [...mine.values()].map((one) => one.right / one.runs);
    const [low, high] = bootstrap(share);
    const mean = share.reduce((sum, value) => sum + value, 0) / share.length;
    const runs = [...mine.values()].reduce((sum, one) => sum + one.runs, 0) / mine.size;
    const start = [...mine.values()].reduce((sum, one) => sum + one.start / one.runs, 0) / mine.size;
    const cost = [...mine.values()].reduce((sum, one) => sum + one.cost / one.runs, 0) / mine.size;
    let against = '-';
    if (cond !== BASE) {
      const shared = [...mine.keys()].filter((key) => base.has(key));
      const differences = shared.map((key) => mine.get(key).right / mine.get(key).runs - base.get(key).right / base.get(key).runs);
      const diff = differences.reduce((sum, value) => sum + value, 0) / Math.max(1, differences.length);
      against = `${diff >= 0 ? '+' : ''}${(100 * diff).toFixed(1)} (p = ${permutation(differences).toFixed(3)}, ${shared.length} preguntas)`;
    }
    lines.push(`| ${name} | ${pct(mean)} (${pct(low)}–${pct(high)}) | ${runs.toFixed(1)} | ${Math.round(start)} | $${cost.toFixed(4)} | ${against} |`);
  }
  lines.push('');
}
lines.push(`## por clase, ${SETS[0][1]} (aciertos medios)`, '', `| clase | ${CONDS.map(([, name]) => name).join(' | ')} |`, `|---|${CONDS.map(() => '---').join('|')}|`);
const inSet = SETS[0][2];
for (const domain of [...new Set(rows.filter(inSet).map((row) => row.domain))].sort()) {
  const cells = CONDS.map(([cond]) => { const mine = [...scores(cond, (row) => row.domain === domain && inSet(row)).values()]; return mine.length ? pct(mine.reduce((sum, one) => sum + one.right / one.runs, 0) / mine.length) : '-'; });
  lines.push(`| ${domain} | ${cells.join(' | ')} |`);
}
console.log(lines.join('\n'));
