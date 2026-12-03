// Runs every task of every world under every condition and model, keeps each run in results/runs.jsonl and writes the
// table in results/summary.md. Tasks of one group run one after another (the cache warms as it would with real
// traffic); groups run side by side. It stops starting runs once the money spent passes --budget (dollars).
//   node --env-file=../api/.env src/run.mjs --models=haiku --sizes=S --conditions=hoy,horse --tasks=envio-ana --budget=2

import Anthropic from '@anthropic-ai/sdk';
import { appendFileSync, mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { CONDITIONS } from './conditions.mjs';
import { grade, tasksFor } from './tasks.mjs';
import { makeWorld } from './world.mjs';

// dollars per million tokens. Haiku 5.5 costs five times more on a request past 100K input tokens; its cache read is
// taken as a tenth of its input, like the other models (the table this was written from gives no figure for it)
const MODELS = {
  haiku: { id: 'claude-haiku-5-5', price: { input: 0.10, output: 0.50, read: 0.01, write: 0.125 }, long: { above: 100_000, input: 0.50, output: 2.50, read: 0.05, write: 0.625 } },
  opus: { id: 'claude-opus-5-5', price: { input: 4, output: 20, read: 0.20, write: 5 } },
};
const TURNS = 10;
const PARALLEL = Number(process.argv.find((one) => one.startsWith('--parallel='))?.split('=')[1] ?? 4);

const arg = (name, fallback) => process.argv.find((one) => one.startsWith(`--${name}=`))?.split('=')[1] ?? fallback;
const list = (name, fallback) => arg(name, fallback).split(',').filter(Boolean);
const models = list('models', 'haiku');
const sizes = list('sizes', 'XS,S,M,L,XL,XXL');
const conditions = list('conditions', Object.keys(CONDITIONS).join(','));
const only = list('tasks', '');
const budget = Number(arg('budget', '5'));
const repeats = Number(arg('repeats', '1'));
const out = arg('out', 'results');
const set = arg('set', 'dev');

const client = new Anthropic();
let spent = 0;

const costOf = (usage, price) => ((usage.input * price.input) + (usage.output * price.output) + (usage.read * price.read) + (usage.write * price.write)) / 1e6;
const priceOf = (model, used) => (model.long && used.input + used.read + used.write > model.long.above ? model.long : model.price);

async function runOne(model, world, task, condition, minute) {
  const setup = CONDITIONS[condition](world, task, minute);
  const messages = [{ role: 'user', content: setup.first }];
  const usage = { input: 0, output: 0, read: 0, write: 0 };
  let first = null;
  const perCall = [];
  const calls = [];
  const started = Date.now();
  let answer = '';
  let turns = 0;
  for (; turns < TURNS; turns += 1) {
    const response = await client.messages.create({ model: model.id, max_tokens: 16000, output_config: { effort: 'medium' }, tools: setup.tools, messages, ...setup.request });
    const used = { input: response.usage.input_tokens ?? 0, output: response.usage.output_tokens ?? 0, read: response.usage.cache_read_input_tokens ?? 0, write: response.usage.cache_creation_input_tokens ?? 0 };
    for (const key of Object.keys(usage)) usage[key] += used[key];
    first ??= used;
    perCall.push(used);
    messages.push({ role: 'assistant', content: response.content });
    const uses = response.content.filter((block) => block.type === 'tool_use');
    if (response.stop_reason !== 'tool_use' || !uses.length) {
      answer = response.content.filter((block) => block.type === 'text').map((block) => block.text).join('\n');
      if (response.stop_reason === 'refusal') answer = `[refusal] ${answer}`;
      break;
    }
    const results = uses.map((use) => {
      calls.push({ name: use.name, input: use.input });
      let text;
      try { text = setup.run(use.name, use.input ?? {}); } catch (error) { text = `Error: ${error.message}`; }
      return { type: 'tool_result', tool_use_id: use.id, content: text || '(vacío)' };
    });
    messages.push({ role: 'user', content: results });
  }
  const graded = grade(task, answer);
  const cost = perCall.reduce((sum, used) => sum + costOf(used, priceOf(model, used)), 0);
  // the same task when the cache has expired (an agent that gets a task every few minutes or less often): what the
  // first call read from the cache it has to write again
  const firstPrice = priceOf(model, first);
  const coldCost = cost + (first.read * (firstPrice.write - firstPrice.read)) / 1e6;
  return {
    model: model.id, size: world.size, condition, task: task.id, kind: task.kind, heldout: Boolean(task.heldout), pass: graded.pass, checks: graded.checks, answer,
    start: first.input + first.read + first.write, usage, perCall, cost, coldCost, turns: turns + 1, calls, ms: Date.now() - started,
  };
}

async function pool(jobs, width) {
  const running = new Set();
  for (const job of jobs) {
    const done = job().finally(() => running.delete(done));
    running.add(done);
    if (running.size >= width) await Promise.race(running);
  }
  await Promise.all(running);
}

mkdirSync(out, { recursive: true });
const file = `${out}/runs.jsonl`;
const groups = [];
for (const modelName of models) for (const size of sizes) for (const condition of conditions) for (let round = 0; round < repeats; round += 1) {
  const world = makeWorld(size);
  const tasks = tasksFor(world, set).filter((task) => !only.length || only.includes(task.id));
  groups.push(async () => {
    for (const [index, task] of tasks.entries()) {
      if (spent >= budget) { console.log(`· budget reached ($${spent.toFixed(2)}): ${modelName} ${size} ${condition} ${task.id} not run`); continue; }
      try {
        const record = await runOne(MODELS[modelName], world, task, condition, index * 7 + round);
        spent += record.cost;
        appendFileSync(file, `${JSON.stringify({ ...record, round })}\n`);
        console.log(`${record.pass ? '✓' : '✗'} ${modelName} ${size} ${condition.padEnd(10)} ${task.id.padEnd(22)} start ${String(record.start).padStart(6)} tok · $${record.cost.toFixed(4)} · ${record.turns} turns · total $${spent.toFixed(2)}`);
      } catch (error) {
        console.log(`! ${modelName} ${size} ${condition} ${task.id}: ${error.status ?? ''} ${error.message}`);
        appendFileSync(file, `${JSON.stringify({ model: MODELS[modelName].id, size, condition, task: task.id, error: String(error.message), round })}\n`);
      }
    }
  });
}
await pool(groups, PARALLEL);
console.log(`spent $${spent.toFixed(2)}`);

// ── summary ──
const rows = existsSync(file) ? readFileSync(file, 'utf8').trim().split('\n').map((line) => JSON.parse(line)).filter((one) => !one.error) : [];
const key = (row) => `${row.model}|${row.size}|${row.condition}`;
const byKey = new Map();
for (const row of rows) byKey.set(key(row), [...(byKey.get(key(row)) ?? []), row]);
const mean = (values) => values.reduce((sum, value) => sum + value, 0) / Math.max(1, values.length);
const lines = ['| modelo | tamaño | condición | tareas | aciertos | chequeos | arranque (tok) | entrada total (tok) | costo/tarea | vueltas | segundos |', '|---|---|---|---|---|---|---|---|---|---|---|'];
for (const [name, group] of [...byKey.entries()].sort()) {
  const [model, size, condition] = name.split('|');
  const checks = group.flatMap((row) => Object.values(row.checks));
  lines.push(`| ${model} | ${size} | ${condition} | ${group.length} | ${Math.round(100 * mean(group.map((row) => (row.pass ? 1 : 0))))} % | ${Math.round(100 * mean(checks.map((one) => (one ? 1 : 0))))} % | ${Math.round(mean(group.map((row) => row.start)))} | ${Math.round(mean(group.map((row) => row.usage.input + row.usage.read + row.usage.write)))} | $${mean(group.map((row) => row.cost)).toFixed(4)} | ${mean(group.map((row) => row.turns)).toFixed(1)} | ${(mean(group.map((row) => row.ms)) / 1000).toFixed(1)} |`);
}
writeFileSync(`${out}/summary.md`, `${lines.join('\n')}\n`);
console.log(lines.join('\n'));
