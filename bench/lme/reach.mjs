// What reaches the first message of each LongMemEval question, read by lme/evidence.mjs, for any arm of lme/v2.mjs at
// any budget. No model is called. Read a change on `whole` and `touched` together; `sessions` is shown beside them
// because it once read a loss as a saving (the session named while the turn with the answer was left out).
//   node lme/reach.mjs                                               the engine (`budget`) at 2,000 and 7,000 tokens
//   node lme/reach.mjs --arms=budget,all --budgets=2000,7000         the first arm is the one the others are read against
//   node lme/reach.mjs --data=<m.jsonl> --ids=<ids.txt> --out=<rows.jsonl>     another set (json or jsonl), some questions, every row kept
// The report gives each reading in %, `whole` by type, and for every other arm the questions it loses and gains whole
// against the first arm at the same budget.

import { createReadStream, createWriteStream, readFileSync } from 'node:fs';
import { tokensOf } from '../engine-js/src/text.mjs';
import { evidenceIn } from './evidence.mjs';
import { ARMS, buildContext, forget } from './v2.mjs';

const HERE = new URL('.', import.meta.url).pathname;
const arg = (name, fallback) => process.argv.find((one) => one.startsWith(`--${name}=`))?.split('=').slice(1).join('=') ?? fallback;
const arms = arg('arms', 'budget').split(',');
const budgets = arg('budgets', '2000,7000').split(',').map(Number);
const source = arg('data', `${HERE}data/longmemeval_s_cleaned.json`);
const only = arg('ids', null);
const keep = only ? new Set(readFileSync(only, 'utf8').split('\n').filter(Boolean)) : null;
const out = arg('out', null);
const READINGS = ['sessions', 'touched', 'whole'];
for (const name of arms) if (!ARMS[name]) throw new Error(`no arm «${name}»: ${Object.keys(ARMS).join(', ')}`);

/** The questions with marked evidence, one at a time: a json array is read whole, a jsonl line by line. */
async function* questions() {
  const wanted = (item) => !item.question_id.endsWith('_abs') && (!keep || keep.has(item.question_id));
  if (source.endsWith('.json')) {
    for (const item of JSON.parse(readFileSync(source, 'utf8'))) if (wanted(item)) yield item;
    return;
  }
  // only "\n" ends a line: the texts hold U+2028, which readline also cuts at
  let rest = '';
  for await (const chunk of createReadStream(source, { encoding: 'utf8' })) {
    rest += chunk;
    let at;
    while ((at = rest.indexOf('\n')) >= 0) {
      const line = rest.slice(0, at);
      rest = rest.slice(at + 1);
      if (line.trim()) { const item = JSON.parse(line); if (wanted(item)) yield item; }
    }
  }
  if (rest.trim()) { const item = JSON.parse(rest); if (wanted(item)) yield item; }
}

const rows = [];
const written = out ? createWriteStream(out) : null;
for await (const item of questions()) {
  for (const budget of budgets) for (const name of arms) {
    const { first } = buildContext(name, item, undefined, { ...ARMS[name], budget });
    const read = evidenceIn(item, first);
    if (!read) continue;
    const row = { id: item.question_id, type: item.question_type, arm: name, budget, tokens: tokensOf(first), ...read };
    rows.push(row);
    written?.write(`${JSON.stringify(row)}\n`);
  }
  forget(item);
}
written?.end();

// ── the report ──

const percent = (count, total) => `${((100 * count) / Math.max(1, total)).toFixed(1)} %`;
const of = (name, budget) => rows.filter((row) => row.arm === name && row.budget === budget);
const types = [...new Set(rows.map((row) => row.type))].sort();
console.log(`| arm | budget | questions | ${READINGS.join(' | ')} | tokens |\n|---|---|---|${READINGS.map(() => '---').join('|')}|---|`);
for (const budget of budgets) for (const name of arms) {
  const set = of(name, budget);
  const tokens = Math.round(set.reduce((sum, row) => sum + row.tokens, 0) / Math.max(1, set.length));
  console.log(`| ${name} | ${budget} | ${set.length} | ${READINGS.map((reading) => percent(set.filter((row) => row[reading]).length, set.length)).join(' | ')} | ${tokens} |`);
}
console.log(`\n| whole by type | ${budgets.flatMap((budget) => arms.map((name) => `${name} ${budget}`)).join(' | ')} |\n|---|${budgets.flatMap(() => arms.map(() => '---')).join('|')}|`);
for (const type of types) {
  const cells = budgets.flatMap((budget) => arms.map((name) => { const set = of(name, budget).filter((row) => row.type === type); return percent(set.filter((row) => row.whole).length, set.length); }));
  console.log(`| ${type} | ${cells.join(' | ')} |`);
}
const [base, ...others] = arms;
for (const budget of budgets) for (const name of others) {
  const before = new Map(of(base, budget).map((row) => [row.id, row]));
  const pairs = of(name, budget).filter((row) => before.has(row.id)).map((row) => [before.get(row.id), row]);
  const moved = (reading) => `−${pairs.filter(([a, b]) => a[reading] && !b[reading]).length} +${pairs.filter(([a, b]) => !a[reading] && b[reading]).length}`;
  console.log(`\n${name} against ${base} at ${budget}: whole ${moved('whole')} · touched ${moved('touched')} · sessions ${moved('sessions')}`);
}
