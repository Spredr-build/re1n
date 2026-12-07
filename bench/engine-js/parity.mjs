// What the measured engine produces, written down so the Rust engine can be held to it word for word.
//   node parity.mjs                     → ../../crates/rein/tests/parity.json (small, kept in git)
//   node parity.mjs --big <out.json>    → every LongBench v2 context and every store task (needs ../lb2/data)
//   --full                              → long texts written out, not sealed (to see where two engines part)

import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { bm25, chunk, compile, createRein, emptyMemory, remember, words } from './src/index.mjs';
import { tokens, tokensOf } from './src/text.mjs';
import { recallSubject } from './src/memory.mjs';

const HERE = new URL('.', import.meta.url).pathname;
const big = process.argv.includes('--big');
const full = process.argv.includes('--full');
/** A long text as the first 16 hex digits of its SHA-256 (what `rein::digest` gives), unless --full. */
const seal = (text) => (full || text === null ? text : createHash('sha256').update(text).digest('hex').slice(0, 16));
const out = big ? process.argv[process.argv.indexOf('--big') + 1] : `${HERE}../../crates/rein/tests/parity.json`;

/** A compiler that answers the same way every time, so a store is the same in both engines. */
const fakeAsk = async (system, content, { schema } = {}) => {
  if (schema) return { rules: content.split('\n').map((line) => ({ id: line.split(':')[0], topics: words(line).slice(1, 4) })) };
  const head = content.split('\n')[0];
  if (/preguntas|questions/.test(system)) return `¿Qué dice ${head}?\nWhat is in ${head}?`;
  return `Nota de ${head}, con   espacios\n y saltos.`;
};

const STRINGS = [
  '¿Cuánto vale el taladro TX-405?', 'getUserName parseHTTPResponse snake_case_name', '北京大学 東京タワー 서울 กรุงเทพ',
  'Москва — столица России', 'Ação, über, naïve, Œuvre', 'the price of shipping to Quito is $ 41.000 COP',
  'devoluciones reembolsos clases casas mes', '', '   ', 'abc北京xyz', 'İstanbul ΣΟΦΟΣ',
];

const csv = `artist,album,rating\n${Array.from({ length: 200 }, (_, index) => `Artist ${index},Album ${index},${index}`).join('\n')}`;
const json = `{"concepts": {${Array.from({ length: 300 }, (_, index) => `"Q${index}": {"name": "thing ${index}", "subclassOf": ["Q${index + 1}"]}`).join(', ')}}}`;
const code = Array.from({ length: 150 }, (_, index) => `  const value${index} = compute(${index});`).join('\n');
const aligned = `Code       Date  Opening Price\n${Array.from({ length: 100 }, (_, index) => `60000${index}  2020-01-${index}  ${10 + index}.5`).join('\n')}`;
const prose = 'Sentence about returns and refunds. '.repeat(60) + '\n\nAnother paragraph? Yes! It ends here.';
const sections = `# Policies\n\nIntro text.\n\n## Returns\n\n${'Returns take 30 days, says the manager. '.repeat(40)}\n\n## Shipping\n\nQuito: $ 41.000 COP.`;
const table = ['# Catálogo', '', '| SKU | Producto | Precio |', '|---|---|---|', ...Array.from({ length: 40 }, (_, index) => `| AH-${index} | Lijadora ${index} | $ ${index}0.000 COP |`), '| AH-99 | Taladro TX-405 | $ 319.900 COP |'].join('\n');
const crlf = '# Title\r\n\r\nLine one.\r\nLine two.';
const cjk = `# 中文\n\n${'北京大学是一所大学。'.repeat(150)}`;
const DOCS = [
  { path: 'data/albums.csv', text: csv }, { path: 'data/graph.json', text: json }, { path: 'src/compute.js', text: code },
  { path: 'data/prices.txt', text: aligned }, { path: 'notes/prose.md', text: prose }, { path: 'policies.md', text: sections },
  { path: 'catalogo.md', text: table }, { path: 'crlf.md', text: crlf }, { path: 'cjk.md', text: cjk },
  { path: 'empty.md', text: '' }, { path: 'only-title.md', text: '# Just a title\n' },
];
const RULES = [
  { id: 'R1', text: 'Never say how many units are in stock.' }, { id: 'R2', text: 'Sign as «The team».', always: true },
  { id: 'R3', text: 'For shipping outside Colombia, mention taxes on the price.' },
];
const OPTIONS = {
  defaults: {}, horse6: { pieces: 5, budget: null, whole: 0, trimTables: true }, eight: { pieces: 8 },
  tight: { budget: 300 }, wide: { budget: 100000 }, twoTools: { oneTool: false, rulesByNumber: false, listPaths: true, compactTools: true },
  spread7: { spread: 0.7 },
};
const toJs = (options) => ({ ...options, ...(options.budget === null ? { budget: Infinity } : {}) });

async function contextCases(docs, rules, requests, lang, optionNames, runs) {
  const store = await compile({ docs, rules, ask: fakeAsk, lang });
  const memory = emptyMemory();
  remember(memory, 'Ana', 'Lives in Lima.', '2025-03-02');
  remember(memory, 'Ana', 'Moved to Quito.', '2026-09-15');
  const cases = [];
  for (const name of optionNames) {
    const rein = createRein(store, { purpose: 'You are the agent.', ...toJs(OPTIONS[name]) });
    for (const { request, query } of requests) {
      const built = rein.context({ request, query, subject: 'Ana', memory, now: 'Now: 2026-12-03 10:00' });
      const calls = runs(store, query ?? request).map(([tool, input]) => ({ tool, input, output: seal(built.run(tool, input) ?? null) }));
      cases.push({ options: name, request, query: query ?? null, prefix: built.prefix, first: seal(built.first), whole: built.whole, tools: built.tools, calls });
    }
  }
  return { store, cases };
}

const standardRuns = (store, query) => {
  const path = store.docs.find((doc) => doc.text.length > 3000)?.path ?? store.docs[0]?.path ?? 'none';
  return [
    ['knowledge', { query }], ['knowledge', { contains: query }], ['knowledge', { path }], ['knowledge', { path, page: 2 }],
    ['knowledge', { path, page: '3' }], ['knowledge', { path, contains: query.split(' ').slice(0, 3).join(' ') }],
    ['search_knowledge', { query: 'stock units' }], ['read_knowledge', { path: 'missing/file.md' }], ['read_knowledge', { path: path.slice(2, 8) }],
    ['other_tool', {}],
  ];
};

const result = { words: [], chunks: [], bm25: [], memory: [], stores: [] };
for (const text of STRINGS) result.words.push({ text, words: words(text), tokens: tokens(text), tokensOf: tokensOf(text) });
result.chunks.push({ docs: DOCS, pieces: chunk(DOCS) });
const items = chunk(DOCS).map((piece, index) => ({ text: piece.text, index }));
for (const query of ['artist album 42', 'returns refunds manager', 'thing 17 subclassOf', 'Taladro TX-405 precio', '北京大学', 'nothing matches zzz', 'album 42 album 42 artist']) {
  result.bm25.push({ query, hits: bm25(items, (item) => item.text)(query, 12).map(({ item, score }) => ({ index: item.index, score })) });
}
{
  const memory = emptyMemory();
  remember(memory, 'Ana', '  Lives in Lima.  ', '2025-03-02');
  remember(memory, 'Ana', 'Moved to Quito.', '2026-09-15');
  result.memory.push({ memory, recall: { es: recallSubject(memory, 'Ana', 'es'), en: recallSubject(memory, 'Ana', 'en') } });
}
const requests = [{ request: 'How much is the Taladro TX-405?' }, { request: 'x', query: 'returns refunds shipping taxes Quito' }, { request: 'albums by Artist 42 rating' }, { request: '北京大学' }];
for (const lang of ['es', 'en']) result.stores.push({ lang, ...(await contextCases(DOCS, RULES, requests, lang, Object.keys(OPTIONS), standardRuns)) });

if (big) {
  const lb2 = `${HERE}../lb2/data/data.json`;
  if (existsSync(lb2)) {
    const data = JSON.parse(readFileSync(lb2, 'utf8'));
    const wanted = new Set([...JSON.parse(readFileSync(`${HERE}../lb2/sample.json`, 'utf8')).ids, ...JSON.parse(readFileSync(`${HERE}../lb2/sample-fresh.json`, 'utf8')).ids]);
    const PART = 10_000;
    for (const item of data.filter((one) => wanted.has(one._id))) {
      const parts = [];
      let rest = item.context;
      while (rest.length) { let cut = Math.min(PART, rest.length); if (cut < rest.length) { const at = rest.lastIndexOf('\n', cut); if (at > PART * 0.5) cut = at; } parts.push(rest.slice(0, cut)); rest = rest.slice(cut); }
      const docs = parts.map((text, index) => ({ path: `context/part-${String(index + 1).padStart(3, '0')}`, text: `# Part ${index + 1} of ${parts.length}\n\n${text}` }));
      const query = `${item.question} ${item.choice_A} ${item.choice_B} ${item.choice_C} ${item.choice_D}`;
      result.stores.push({ lang: 'en', source: `lb2 ${item._id}`, ...(await contextCases(docs, [], [{ request: 'x', query }], 'en', ['defaults', 'eight'], standardRuns)) });
    }
  }
  const { makeMessyWorld } = await import('../src/messy.mjs');
  const { tasksFor } = await import('../src/tasks.mjs');
  for (const size of ['S', 'L', 'XXL']) {
    const world = makeMessyWorld(size);
    const rules = world.rules.map((rule) => ({ id: rule.id, text: rule.text, always: Boolean(rule.always) }));
    const requests = tasksFor(world, 'all55').map((task) => ({ request: task.text }));
    result.stores.push({ lang: 'es', source: `store ${size}`, ...(await contextCases(world.docs, rules, requests, 'es', ['defaults', 'horse6'], standardRuns)) });
  }
}

writeFileSync(out, JSON.stringify(result));
console.log(`${out}: ${result.stores.reduce((sum, one) => sum + one.cases.length, 0)} contexts, ${result.chunks[0].pieces.length} pieces, ${result.words.length} texts`);
