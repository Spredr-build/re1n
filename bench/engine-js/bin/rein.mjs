#!/usr/bin/env node
// Rein's command line.
//   rein compile <folder> [--store .rein] [--rules rules.md] [--lang en|es] [--model claude-haiku-5-5]
//       compiles every .md and .txt file under <folder> (and the rules, one per line, «!» first = always) into the store;
//       only what changed is asked again
//   rein context "<request>" [--subject name] [--store .rein]    prints what a task would read before thinking
//   rein mcp [--store .rein]                                     serves the store over MCP (stdio)

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { compile } from '../src/compile.mjs';
import { createRein } from '../src/context.mjs';
import { createServer } from '../src/mcp.mjs';
import { loadMemory, loadStore, saveMemory, saveStore } from '../src/store.mjs';

const [command, ...rest] = process.argv.slice(2);
const flag = (name, fallback = null) => { const at = rest.indexOf(`--${name}`); return at >= 0 ? rest[at + 1] : fallback; };
const positional = rest.filter((one, index) => !one.startsWith('--') && !rest[index - 1]?.startsWith('--'));
const dir = flag('store', '.rein');

function filesUnder(root) {
  const out = [];
  for (const name of readdirSync(root)) {
    if (name.startsWith('.') || name === 'node_modules') continue;
    const path = join(root, name);
    if (statSync(path).isDirectory()) out.push(...filesUnder(path));
    else if (/\.(md|txt)$/i.test(name)) out.push(path);
  }
  return out;
}

if (command === 'compile') {
  const root = positional[0];
  if (!root) { console.error('rein compile <folder>'); process.exit(1); }
  const docs = filesUnder(root).map((path) => ({ path: relative(root, path), text: readFileSync(path, 'utf8') }));
  const rulesFile = flag('rules');
  const rules = rulesFile ? readFileSync(rulesFile, 'utf8').split('\n').map((line) => line.trim()).filter(Boolean).map((line, index) => ({ id: `R${index + 1}`, text: line.replace(/^!\s*/, ''), always: line.startsWith('!') })) : [];
  const { anthropicAsk } = await import('../src/anthropic.mjs');
  const { ask, bill } = await anthropicAsk({ model: flag('model', 'claude-haiku-5-5') });
  const store = await compile({ docs, rules, ask, lang: flag('lang') ?? undefined, previous: loadStore(dir) });
  saveStore(store, dir);
  console.log(`${docs.length} files, ${rules.length} rules → ${dir}/store.json · ${bill.calls} calls to the model · $${bill.dollars.toFixed(4)}`);
} else if (command === 'context') {
  const store = loadStore(dir);
  if (!store) { console.error(`No store in ${dir}: run rein compile first.`); process.exit(1); }
  const rein = createRein(store);
  const built = rein.context({ request: positional.join(' '), subject: flag('subject'), memory: loadMemory(dir) });
  console.log(`--- prefix (cached) ---\n${built.prefix}\n\n--- first message ---\n${built.first}`);
} else if (command === 'mcp') {
  const store = loadStore(dir);
  if (!store) { console.error(`No store in ${dir}: run rein compile first.`); process.exit(1); }
  let ask = null;
  if (process.env.ANTHROPIC_API_KEY) { try { ask = (await (await import('../src/anthropic.mjs')).anthropicAsk()).ask; } catch { ask = null; } }
  const memory = loadMemory(dir);
  createServer({ store, memory, ask, onMemoryChange: (changed) => saveMemory(changed, dir) }).serve();
} else {
  console.log('rein compile <folder> | rein context "<request>" | rein mcp   (--store .rein)');
}
