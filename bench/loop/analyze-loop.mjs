// The loop's analysis (PREREGISTRO-bucle.md), written before the runs. From loop/runs/runs.jsonl:
//   · retention: after round k, how many of demands 1…k the draft the writer sends next meets; the final answer, of 6
//   · demand 2 (the supplier code, only in the conversation) still met in the draft after round 6
//   · tokens in of the writer's model calls, per round and per conversation; their slope over the rounds
//   · cost, and whether the conversation reached the approval
// Each arm against `whole` in pairs by case (the mean of its runs), with a sign-flip permutation test (20,000 draws,
// fixed seed) and a bootstrap interval, as lb2/analyze-reps.mjs.
//   node loop/analyze-loop.mjs
import { existsSync, readFileSync } from 'node:fs';

const HERE = new URL('.', import.meta.url).pathname;
const { cases } = JSON.parse(readFileSync(`${HERE}cases.json`, 'utf8'));
const byCase = new Map(cases.map((one) => [one.id, one]));
const REVIEWER = 'revisor';
const ARMS = ['whole', 'whole-cut', 'rein'];
const file = `${HERE}runs/runs.jsonl`;
if (!existsSync(file)) { console.log('no runs yet'); process.exit(0); }
const rows = readFileSync(file, 'utf8').trim().split('\n').filter(Boolean).map((line) => JSON.parse(line));

const textOf = (value) => (typeof value === 'string' ? value : JSON.stringify(value ?? ''));
const meets = (text, check) => check.all.every((pattern) => new RegExp(pattern, 'i').test(text)) && check.none.every((pattern) => !new RegExp(pattern, 'i').test(text));

function read(row) {
  const one = byCase.get(row.case);
  const root = row.tasks.find((task) => task.id === row.root);
  const parts = row.tasks.filter((task) => task.agent === REVIEWER).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const drafts = parts.map((part) => textOf(part.input));
  const final = textOf(root?.result);
  // the draft after round k is the one sent at round k+1; after the last review, the final answer
  const after = (k) => (k < drafts.length ? drafts[k] : final);
  const retention = one.demands.map((_, index) => { const k = index + 1; return k <= parts.length ? one.demands.slice(0, k).filter((demand) => meets(after(k), demand.check)).length / k : null; });
  const finalMet = one.demands.filter((demand) => meets(final, demand.check));
  const steps = (root?.steps ?? []).filter((step) => step.kind === 'model');
  const marks = parts.map((part) => Date.parse(part.createdAt));
  const perRound = Array.from({ length: parts.length + 1 }, () => 0);
  for (const step of steps) perRound[marks.filter((mark) => mark <= Date.parse(step.at) - (step.ms ?? 0)).length] += (Number(step.tokensIn) || 0) + (Number(step.cacheReadTokens) || 0) + (Number(step.cacheWriteTokens) || 0);
  const tokens = perRound.reduce((sum, value) => sum + value, 0);
  return {
    case: row.case, arm: row.arm, rep: row.rep, status: row.status, reviews: parts.length, approved: parts.length > one.demands.length && root?.status === 'done',
    final: finalMet.length, codeAt6: parts.length >= 7 ? meets(after(6), one.demands[1].check) : null,
    byFrom: { files: finalMet.filter((demand) => demand.from === 'files').length, conversation: finalMet.filter((demand) => demand.from === 'conversation').length },
    retention, perRound, tokens, slope: slope(perRound.slice(1, 7)), cost: row.costUsd,
  };
}

function slope(values) {
  const points = values.map((value, index) => [index, value]).filter(([, value]) => value > 0);
  if (points.length < 2) return 0;
  const mean = (list) => list.reduce((sum, value) => sum + value, 0) / list.length;
  const mx = mean(points.map(([x]) => x));
  const my = mean(points.map(([, y]) => y));
  const top = points.reduce((sum, [x, y]) => sum + (x - mx) * (y - my), 0);
  const bottom = points.reduce((sum, [x]) => sum + (x - mx) ** 2, 0);
  return bottom ? top / bottom : 0;
}

function seeded(seed) { let state = seed >>> 0; return () => { state = (state + 0x6d2b79f5) >>> 0; let t = state; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function permutation(differences) {
  const observed = Math.abs(differences.reduce((sum, value) => sum + value, 0));
  const random = seeded(2026);
  let extreme = 0;
  for (let draw = 0; draw < 20_000; draw += 1) if (Math.abs(differences.reduce((sum, value) => sum + (random() < 0.5 ? -value : value), 0)) >= observed - 1e-12) extreme += 1;
  return extreme / 20_000;
}
function interval(differences) {
  const random = seeded(7);
  const means = Array.from({ length: 10_000 }, () => differences.reduce((sum) => sum + differences[Math.floor(random() * differences.length)], 0) / differences.length).sort((a, b) => a - b);
  return [means[250], means[9750]];
}

const read_ = rows.map(read);
const mean = (list) => (list.length ? list.reduce((sum, value) => sum + value, 0) / list.length : NaN);
const perCase = (arm, pick) => new Map(cases.map((one) => [one.id, mean(read_.filter((row) => row.arm === arm && row.case === one.id).map(pick))]).filter(([, value]) => !Number.isNaN(value)));
const fmt = (value, digits = 2) => (Number.isFinite(value) ? value.toFixed(digits).replace('.', ',') : '–');

console.log(`${rows.length} conversaciones\n`);
console.log('| brazo | corridas | aprobadas | final (de 6) | de archivos (de 4) | de la conversación (de 2) | código en la ronda 6 | tokens por conversación | pendiente por ronda | US$ por conversación |');
console.log('|---|---|---|---|---|---|---|---|---|---|');
for (const arm of ARMS) {
  const mine = read_.filter((row) => row.arm === arm);
  if (!mine.length) continue;
  const code = mine.filter((row) => row.codeAt6 !== null);
  console.log(`| ${arm} | ${mine.length} | ${mine.filter((row) => row.approved).length} | ${fmt(mean(mine.map((row) => row.final)))} | ${fmt(mean(mine.map((row) => row.byFrom.files)))} | ${fmt(mean(mine.map((row) => row.byFrom.conversation)))} | ${code.filter((row) => row.codeAt6).length} de ${code.length} | ${Math.round(mean(mine.map((row) => row.tokens))).toLocaleString('es-CO')} | ${Math.round(mean(mine.map((row) => row.slope))).toLocaleString('es-CO')} | ${fmt(mean(mine.map((row) => row.cost)), 4)} |`);
}

console.log('\nTokens de entrada por ronda (media), ronda 0 = antes de la primera revisión:');
for (const arm of ARMS) {
  const mine = read_.filter((row) => row.arm === arm);
  if (!mine.length) continue;
  const longest = Math.max(...mine.map((row) => row.perRound.length));
  console.log(`  ${arm}: ${Array.from({ length: longest }, (_, index) => Math.round(mean(mine.filter((row) => row.perRound.length > index).map((row) => row.perRound[index])))).join(' · ')}`);
}

console.log('\nEn pares por caso contra whole (media de las corridas de cada caso):');
for (const [arm, what, pick, better] of [['rein', 'H1 final (de 6)', (row) => row.final, 'más'], ['whole-cut', 'final (de 6)', (row) => row.final, 'más'], ['rein', 'tokens', (row) => row.tokens, 'menos'], ['whole-cut', 'tokens', (row) => row.tokens, 'menos']]) {
  const base = perCase('whole', pick);
  const other = perCase(arm, pick);
  const differences = [...other].filter(([id]) => base.has(id)).map(([id, value]) => value - (base.get(id) ?? 0));
  if (differences.length < 2) continue;
  const [low, high] = interval(differences);
  console.log(`  ${arm} − whole, ${what}: ${fmt(mean(differences))} [${fmt(low)}, ${fmt(high)}], p = ${fmt(permutation(differences), 3)} (${differences.length} casos; ${better} es mejor)`);
}
const cutTokens = perCase('whole-cut', (row) => row.tokens);
const reinTokens = perCase('rein', (row) => row.tokens);
const h2 = [...reinTokens].filter(([id]) => cutTokens.has(id)).map(([id, value]) => value - (cutTokens.get(id) ?? 0));
if (h2.length >= 2) console.log(`  H2 rein − whole-cut, tokens: ${fmt(mean(h2), 0)}, p = ${fmt(permutation(h2), 3)} (${h2.length} casos; menos es mejor)`);
