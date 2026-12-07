// The v2 runner (PREREGISTRO-v2.md): the messy world, the four v2 conditions, horse's compile done first and its cost
// kept per size. Each run goes to <out>/runs.jsonl; what compiling cost, to <out>/compile.json.
//   node --env-file=../api/.env src/run2.mjs --models=haiku --sizes=S --conditions=rag,horse --set=all --budget=1

import Anthropic from '@anthropic-ai/sdk';
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { compileBill, compileIndex, compileQuestions, compileTopics, consolidate, linesByPath } from './compile.mjs';
import { CONDITIONS2, PURPOSE_TEXT, TODAY, bm25, prepare } from './conditions2.mjs';
import { compile as compilePkg, createRein, emptyMemory, remember, consolidate as consolidatePkg } from '../engine-js/src/index.mjs';
import { anthropicAsk } from '../engine-js/src/anthropic.mjs';
import { makeMessyWorld } from './messy.mjs';
import { serveRein } from './rein-serve.mjs';
import { grade, tasksFor } from './tasks.mjs';

const MODELS = {
  haiku: { id: 'claude-haiku-5-5', price: { input: 0.10, output: 0.50, read: 0.01, write: 0.125 }, long: { above: 100_000, input: 0.50, output: 2.50, read: 0.05, write: 0.625 } },
  opus: { id: 'claude-opus-5-5', price: { input: 4, output: 20, read: 0.20, write: 5 } },
};
const TURNS = 10;

const arg = (name, fallback) => process.argv.find((one) => one.startsWith(`--${name}=`))?.split('=')[1] ?? fallback;
const list = (name, fallback) => arg(name, fallback).split(',').filter(Boolean);
const models = list('models', 'haiku');
const sizes = list('sizes', 'S,L,XXL');
const conditions = list('conditions', Object.keys(CONDITIONS2).join(','));
const only = list('tasks', '');
const skip = new Set(list('skip', 'cotizacion'));
const set = arg('set', 'all');
const budget = Number(arg('budget', '5'));
const repeats = Number(arg('repeats', '1'));
const parallel = Number(arg('parallel', '4'));
const out = arg('out', 'runs/v2');

const client = new Anthropic();
let spent = 0;
const costOf = (usage, price) => ((usage.input * price.input) + (usage.output * price.output) + (usage.read * price.read) + (usage.write * price.write)) / 1e6;
const priceOf = (model, used) => (model.long && used.input + used.read + used.write > model.long.above ? model.long : model.price);

async function runOne(model, world, shared, compiled, task, condition, minute) {
  const setup = await CONDITIONS2[condition](world, shared, task, minute, compiled);
  const messages = [{ role: 'user', content: setup.first }];
  const usage = { input: 0, output: 0, read: 0, write: 0 };
  const perCall = [];
  const calls = [];
  const started = Date.now();
  let answer = '';
  let turns = 0;
  for (; turns < TURNS; turns += 1) {
    const response = await client.messages.create({ model: model.id, max_tokens: 16000, output_config: { effort: 'medium' }, tools: setup.tools, messages, ...setup.request });
    const used = { input: response.usage.input_tokens ?? 0, output: response.usage.output_tokens ?? 0, read: response.usage.cache_read_input_tokens ?? 0, write: response.usage.cache_creation_input_tokens ?? 0 };
    for (const key of Object.keys(usage)) usage[key] += used[key];
    perCall.push(used);
    messages.push({ role: 'assistant', content: response.content });
    const uses = response.content.filter((block) => block.type === 'tool_use');
    if (response.stop_reason !== 'tool_use' || !uses.length) {
      answer = response.content.filter((block) => block.type === 'text').map((block) => block.text).join('\n');
      if (response.stop_reason === 'refusal') answer = `[refusal] ${answer}`;
      break;
    }
    // one after another: what a call recalls changes what the next one shows
    const results = [];
    for (const use of uses) {
      calls.push({ name: use.name, input: use.input });
      let text;
      try { text = await setup.run(use.name, use.input ?? {}); } catch (error) { text = `Error: ${error.message}`; }
      results.push({ type: 'tool_result', tool_use_id: use.id, content: text || '(vacío)' });
    }
    messages.push({ role: 'user', content: results });
  }
  const graded = grade(task, answer);
  const first = perCall[0];
  const cost = perCall.reduce((sum, used) => sum + costOf(used, priceOf(model, used)), 0);
  const firstPrice = priceOf(model, first);
  const coldCost = cost + (first.read * (firstPrice.write - firstPrice.read)) / 1e6;
  return {
    version: 2, world: 'sucio', model: model.id, size: world.size, condition, task: task.id, kind: task.kind, heldout: Boolean(task.heldout), heldout3: Boolean(task.heldout3), pass: graded.pass, checks: graded.checks, answer,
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
const compileCosts = {};
const servers = [];
const groups = [];
for (const size of sizes) {
  const world = makeMessyWorld(size);
  const shared = prepare(world);
  const tasks = tasksFor(world, set).filter((task) => !skip.has(task.id) && (!only.length || only.includes(task.id)));
  let compiled = null;
  if (conditions.some((condition) => condition.startsWith('horse'))) {
    const before = compileBill.cost;
    const customers = [...new Set(tasks.map((task) => task.customer).filter(Boolean))];
    const wantsShort = conditions.includes('horse-corto') || conditions.includes('horse-3') || conditions.includes('horse-4');
    compiled = { index: await compileIndex(world.docs), indexShort: wantsShort ? await compileIndex(world.docs, 12) : '', topics: await compileTopics(world.rules), memory: new Map() };
    if (conditions.includes('horse-3') || conditions.includes('horse-4')) {
      compiled.notes = linesByPath(compiled.indexShort);
      const questions = new Map();
      for (const doc of world.docs) questions.set(doc.path, await compileQuestions(doc));
      compiled.questions = questions;
      compiled.search3 = bm25(shared.chunks, (chunk) => `${chunk.title} ${chunk.text} ${questions.get(chunk.path) ?? ''}`);
      compiled.search4 = bm25(shared.chunks, (chunk) => `${chunk.title} ${compiled.notes.get(chunk.path) ?? ''} ${chunk.text} ${questions.get(chunk.path) ?? ''}`);
    }
    for (const name of customers) compiled.memory.set(name, await consolidate(name, world.notes.get(name) ?? [], TODAY));
    // the compile of every customer in this world, from the ones done here: memory is compiled per customer when written
    const perCustomer = customers.length ? (compileBill.cost - before) / customers.length : 0;
    compileCosts[size] = { compiled: compileBill.cost - before, customersInWorld: world.customers.length };
    writeFileSync(`${out}/compile-${size}.json`, JSON.stringify({ index: compiled.index, questions: compiled.questions ? Object.fromEntries(compiled.questions) : undefined, topics: Object.fromEntries(compiled.topics), memory: Object.fromEntries(compiled.memory), cost: compileCosts[size], perCustomerUpperBound: perCustomer }, null, 2));
    console.log(`compiled ${size}: $${(compileBill.cost - before).toFixed(4)} (cached ${compileBill.cached.toFixed(4)})`);
  }
  if (conditions.some((condition) => ['horse-pkg', 'horse-5a', 'horse-5b', 'horse-6', 'rein-2', 'rust', 'rust-6'].includes(condition))) {
    // the package compiles with its own words and keeps its own memory; what it costs is counted apart
    const { ask, bill } = await anthropicAsk({ client: new Anthropic(), model: 'claude-haiku-5-5' });
    const rules = world.rules.map((rule) => ({ id: rule.id, text: rule.text, always: Boolean(rule.always) }));
    const store = await compilePkg({ docs: world.docs, rules, ask, lang: 'es' });
    const memory = emptyMemory();
    for (const name of [...new Set(tasks.map((task) => task.customer).filter(Boolean))]) {
      const notes = [...(world.notes.get(name) ?? [])].sort((a, b) => a.noted.localeCompare(b.noted));
      for (const note of notes) remember(memory, name, note.text, note.noted);
      await consolidatePkg(memory, name, { ask, today: TODAY, lang: 'es' });
    }
    compiled = { ...(compiled ?? {}), pkg: { rein: createRein(store, { purpose: PURPOSE_TEXT }), h5a: createRein(store, { purpose: PURPOSE_TEXT, listPaths: false, compactTools: true }), h5b: createRein(store, { purpose: PURPOSE_TEXT, listPaths: false, compactTools: true, trimTables: true }), h6: createRein(store, { purpose: PURPOSE_TEXT, pieces: 5, budget: Infinity, whole: 0, listPaths: false, trimTables: true, oneTool: true, rulesByNumber: true }), r2: createRein(store, { purpose: PURPOSE_TEXT }), memory } };
    if (conditions.some((condition) => condition.startsWith('rust'))) {
      // the Rust engine reads the very store and memory compiled above; `rein serve` asks no model
      const dir = `${out}/rust-${size}/.rein`;
      mkdirSync(dir, { recursive: true });
      writeFileSync(`${dir}/store.json`, JSON.stringify(store));
      writeFileSync(`${dir}/memory.json`, JSON.stringify(memory));
      compiled.rust = { defaults: serveRein(dir), horse6: serveRein(dir, ['--options', 'horse6']) };
      servers.push(compiled.rust.defaults, compiled.rust.horse6);
    }
    compileCosts[`${size}-pkg`] = { dollars: bill.dollars, calls: bill.calls };
    console.log(`package compiled ${size}: $${bill.dollars.toFixed(4)} in ${bill.calls} calls`);
  }
  for (const modelName of models) for (const condition of conditions) for (let round = 0; round < repeats; round += 1) {
    groups.push(async () => {
      for (const [index, task] of tasks.entries()) {
        if (spent >= budget) { console.log(`· budget reached ($${spent.toFixed(2)}): ${modelName} ${size} ${condition} ${task.id} not run`); continue; }
        try {
          const record = await runOne(MODELS[modelName], world, shared, compiled, task, condition, index * 7 + round);
          spent += record.cost;
          appendFileSync(file, `${JSON.stringify({ ...record, round })}\n`);
          console.log(`${record.pass ? '✓' : '✗'} ${modelName} ${size} ${condition.padEnd(10)} ${task.id.padEnd(22)} start ${String(record.start).padStart(6)} · $${record.cost.toFixed(4)} · ${record.turns}t · total $${spent.toFixed(2)}`);
        } catch (error) {
          console.log(`! ${modelName} ${size} ${condition} ${task.id}: ${error.status ?? ''} ${String(error.message).slice(0, 160)}`);
          appendFileSync(file, `${JSON.stringify({ version: 2, model: MODELS[modelName].id, size, condition, task: task.id, error: String(error.message), round })}\n`);
          if (/usage limits/.test(String(error.message))) { spent = budget; }
        }
      }
    });
  }
}
await pool(groups, parallel);
for (const served of servers) served.stop();
writeFileSync(`${out}/compile.json`, JSON.stringify({ ...compileCosts, bill: compileBill }, null, 2));
console.log(`spent on tasks $${spent.toFixed(2)} · compile $${compileBill.cost.toFixed(4)}`);
