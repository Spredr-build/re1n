// The JavaScript engine timed on the same work as crates/rein/examples/latency.rs: indexing a store, building a task's
// context, answering the tool, with no network and no model. Same parity file, same groups, same percentiles.
//   node bench/engine-js/latency.mjs <parity file> [repetitions] > latency-js.json

import { readFileSync } from 'node:fs';
import { createRein } from './src/index.mjs';

const WARMUP = 3;
const [path, reps = '30'] = process.argv.slice(2);
const repetitions = Number(reps);
const fixture = JSON.parse(readFileSync(path, 'utf8'));
let sink = 0;

/** Microseconds `work` takes, once warmed up, `repetitions` times. */
function time(work) {
  for (let at = 0; at < WARMUP; at += 1) sink += String(work()).length;
  return Array.from({ length: repetitions }, () => {
    const start = process.hrtime.bigint();
    const result = work();
    const took = Number(process.hrtime.bigint() - start) / 1000;
    sink += result ? 1 : 0;
    return took;
  });
}

function group(source, bytes) {
  if (!source) return null;
  if (source.startsWith('store ')) return source;
  if (bytes < 150_000) return 'LongBench v2, under 150 KB';
  if (bytes < 400_000) return 'LongBench v2, 150 to 400 KB';
  return 'LongBench v2, over 400 KB';
}

const utf8 = (text) => Buffer.byteLength(text, 'utf8');
const options = { purpose: 'You are the agent.' };
const groups = new Map();
for (const one of fixture.stores) {
  const bytes = one.store.docs.reduce((sum, doc) => sum + utf8(doc.text), 0);
  const name = group(one.source, bytes);
  if (!name) continue;
  if (!groups.has(name)) groups.set(name, { sizes: [], index: [], context: [], tool: [] });
  const samples = groups.get(name);
  samples.sizes.push(bytes);
  samples.index.push(...time(() => createRein(one.store, options)));
  const rein = createRein(one.store, options);
  for (const task of one.cases.filter((task) => task.options === 'defaults')) {
    const request = { request: task.request, ...(task.query ? { query: task.query } : {}) };
    samples.context.push(...time(() => rein.context(request).first));
    for (const call of task.calls) {
      const built = rein.context(request);
      samples.tool.push(...time(() => built.run(call.tool, call.input)));
    }
  }
}

function summary(values) {
  values.sort((a, b) => a - b);
  const at = (percent) => values[Math.min(values.length, Math.max(1, Math.ceil((percent * values.length) / 100))) - 1];
  return { n: values.length, p50: at(50), p95: at(95), p99: at(99), max: at(100) };
}

const report = [...groups.entries()].map(([name, samples]) => ({
  group: name, stores: samples.sizes.length, kilobytes: Math.floor(samples.sizes.reduce((sum, size) => sum + size, 0) / samples.sizes.length / 1000),
  index: summary(samples.index), context: summary(samples.context), tool: summary(samples.tool),
}));
console.log(JSON.stringify({ engine: 'js', repetitions, groups: report, sink: sink > 0 }));
