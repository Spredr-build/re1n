// The questions of the store bench (Andina Hogar, size XL) asked of the two lab agents through ai's task endpoint, as
// the panel's «Nueva conversación» asks them: kind «reply», the customer's message as its input, each in a thread of
// its own (no memory of another question leaks in). The answer is graded by the bench's own checks; what each task
// read and spent comes from its tally (GET /tasks/:id). One line per task in runs.jsonl.
//   node run.mjs [--reps=3] [--budget=4] [--only=s06-rein] [--parallel=3] [--via=s06-whole]
// --via: ask the condition named by --only through another agent's endpoint (the lab had no machine for s06-full,
// so s06-whole ran it with SPREDR_TEXT_MOST=400000); the rows keep the condition's name.
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { AI, call, must } from './lab.mjs';
import { AGENTS, SIZE } from './setup.mjs';
import { makeMessyWorld } from '../src/messy.mjs';
import { grade, tasksFor } from '../src/tasks.mjs';

const HERE = new URL('.', import.meta.url).pathname;
const arg = (name, fallback) => process.argv.find((one) => one.startsWith(`--${name}=`))?.split('=')[1] ?? fallback;
const reps = Number(arg('reps', '3'));
const budget = Number(arg('budget', '4'));
const parallel = Number(arg('parallel', '3'));
const only = arg('only', '');
const via = arg('via', '');
const KINDS = new Set(['gemelo', 'salto', 'regla', 'dato']);
const FILE = `${HERE}runs.jsonl`;

const world = makeMessyWorld(SIZE);
const tasks = tasksFor(world, 'all55').filter((task) => KINDS.has(task.kind) && !task.customer && task.id !== 'cotizacion');
const done = new Set(existsSync(FILE) ? readFileSync(FILE, 'utf8').trim().split('\n').filter(Boolean).map((line) => JSON.parse(line)).filter((row) => !row.error && row.status === 'done').map((row) => `${row.agent} ${row.task} ${row.rep}`) : []);
let spent = 0;

async function ask(agent, task, rep) {
  const started = Date.now();
  const thread = `s06-${agent}-${task.id}-${rep}-${started.toString(36)}`;
  const made = await must(call(AI, 'POST', `/agents/${via && agent === only ? via : agent}/tasks`, { kind: 'reply', input: { message: task.text }, thread, title: `${task.id} · ${rep}`, wait: 55 }), `${agent} ${task.id}`);
  let view = made.task;
  for (let at = 0; at < 12 && !['done', 'failed', 'canceled'].includes(view.status); at += 1) view = (await must(call(AI, 'GET', `/tasks/${view.id}?wait=55`), 'the task')).task;
  const answer = typeof view.result === 'string' ? view.result : typeof view.result?.text === 'string' ? view.result.text : JSON.stringify(view.result ?? '');
  const graded = grade(task, answer);
  // the tally is on the task itself; its steps say how often it read its files through Rein
  const steps = (await call(AI, 'GET', `/tasks/${view.id}/steps`)).body?.steps ?? [];
  const reads = steps.filter((step) => /^(Leyó sus archivos|Read its files)/.test(step.name)).length;
  const tally = { tokens: view.tokens ?? 0, costUsd: view.costUsd ?? 0, modelCalls: view.modelCalls ?? 0, steps: view.steps ?? 0, reads, workMs: view.startedAt && view.finishedAt ? Date.parse(view.finishedAt) - Date.parse(view.startedAt) : null };
  return { agent, task: task.id, kind: task.kind, rep, id: view.id, status: view.status, pass: view.status === 'done' && graded.pass, checks: graded.checks, answer, tally, cost: tally.costUsd, ms: Date.now() - started };
}

const jobs = [];
for (let rep = 1; rep <= reps; rep += 1) for (const task of tasks) for (const agent of Object.keys(AGENTS)) {
  if (only && agent !== only) continue;
  if (!done.has(`${agent} ${task.id} ${rep}`)) jobs.push({ agent, task, rep });
}
console.log(`${tasks.length} questions × ${reps} · ${jobs.length} to ask`);
const running = new Set();
for (const job of jobs) {
  if (spent >= budget) { console.log(`budget reached ($${spent.toFixed(2)})`); break; }
  const one = ask(job.agent, job.task, job.rep).then((row) => {
    spent += Number(row.cost) || 0;
    appendFileSync(FILE, `${JSON.stringify(row)}\n`);
    console.log(`${row.pass ? '✓' : '✗'} ${row.agent.padEnd(10)} ${row.task.padEnd(22)} ${row.status} · tokens ${row.tally?.tokens ?? '?'} · $${(Number(row.cost) || 0).toFixed(4)} · total $${spent.toFixed(2)}`);
  }, (error) => { appendFileSync(FILE, `${JSON.stringify({ ...job, task: job.task.id, error: String(error.message) })}\n`); console.log(`! ${job.agent} ${job.task.id}: ${String(error.message).slice(0, 200)}`); }).finally(() => running.delete(one));
  running.add(one);
  if (running.size >= parallel) await Promise.race(running);
}
await Promise.all(running);
console.log(`spent $${spent.toFixed(2)}`);
