// The tally of each task in runs.jsonl read again, once ai has added it up: read at the moment a task ended, a few
// came back with no tokens (4 Dec 2026). Rewrites runs.jsonl in place; the answers and grades stay as they were.
import { readFileSync, writeFileSync } from 'node:fs';
import { AI, call } from './lab.mjs';

const FILE = new URL('runs.jsonl', import.meta.url).pathname;
const rows = readFileSync(FILE, 'utf8').trim().split('\n').map((line) => JSON.parse(line));
let fixed = 0;
for (const row of rows) {
  if (!row.id) continue;
  const view = (await call(AI, 'GET', `/tasks/${row.id}`)).body?.task;
  if (!view) continue;
  const steps = (await call(AI, 'GET', `/tasks/${row.id}/steps`)).body?.steps ?? [];
  const reads = steps.filter((step) => /^(Leyó sus archivos|Read its files)/.test(step.name)).length;
  const tally = { tokens: view.tokens ?? 0, costUsd: view.costUsd ?? 0, modelCalls: view.modelCalls ?? 0, steps: view.steps ?? 0, reads, workMs: view.startedAt && view.finishedAt ? Date.parse(view.finishedAt) - Date.parse(view.startedAt) : null };
  if (tally.tokens !== row.tally?.tokens) fixed += 1;
  Object.assign(row, { tally, cost: tally.costUsd, status: view.status, failure: view.error || undefined });
}
writeFileSync(FILE, `${rows.map((row) => JSON.stringify(row)).join('\n')}\n`);
console.log(`${rows.length} tasks read again · ${fixed} tallies changed`);
