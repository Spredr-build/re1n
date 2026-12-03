// Rein without a model: a fake `ask` that answers deterministically, so the tests cost nothing and say exactly what
// the package does with what the compiler returns.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chunk, compile, consolidate, createRein, emptyMemory, recallSubject, remember } from '../src/index.mjs';
import { createServer } from '../src/mcp.mjs';

const DOCS = [
  { path: 'politicas/devoluciones.md', text: '# Devoluciones\n\nPlazos por categoría. Iluminación: 45 días. Pinturas: 15 días. El reembolso llega en 5 a 10 días hábiles.' },
  { path: 'precios/lista-2025.md', text: '# Lista de precios 2025\n\n| SKU | Producto | Precio |\n|---|---|---|\n| AH-1 | Taladro TX-405 | $ 299.900 COP |' },
  { path: 'catalogo/herramientas.md', text: '# Catálogo\n\n| SKU | Producto | Precio | Stock |\n|---|---|---|---|\n| AH-1 | Taladro TX-405 | $ 319.900 COP | 14 |' },
];
const RULES = [{ id: 'R1', text: 'Nunca digas cuántas unidades exactas hay en stock.' }, { id: 'R2', text: 'Despídete con «Equipo».', always: true }];

function fakeAsk() {
  const log = [];
  const ask = async (system, content, { schema } = {}) => {
    log.push(system.slice(0, 20));
    if (schema) return { rules: [{ id: 'R1', topics: ['stock', 'unidades'] }] };
    if (system.includes('Escribe de 5 a 10')) return content.includes('devoluciones') ? '¿Cuándo me devuelven la plata?' : '¿Cuánto vale?';
    if (content.includes('lista-2025')) return 'Precios de 2025, histórica; no sirve para precios actuales.';
    return `Archivo ${content.split('\n')[0]}`;
  };
  return { ask, log };
}

test('cuts tables keeping their header, and prose in paragraphs', () => {
  const parts = chunk(DOCS);
  assert.equal(parts.filter((part) => part.path === 'catalogo/herramientas.md').length, 1);
  assert.match(parts.find((part) => part.path === 'catalogo/herramientas.md').text, /^\| SKU/);
});

test('compiles notes, questions and rule topics; compiling again only asks about what changed', async () => {
  const { ask, log } = fakeAsk();
  const store = await compile({ docs: DOCS, rules: RULES, ask });
  assert.equal(store.docs.length, 3);
  assert.deepEqual(store.rules.find((rule) => rule.id === 'R1').topics, ['stock', 'unidades']);
  assert.deepEqual(store.rules.find((rule) => rule.id === 'R2').topics, []);
  const before = log.length;
  const changed = [...DOCS.slice(0, 2), { ...DOCS[2], text: `${DOCS[2].text}\n| AH-2 | Lijadora | $ 1 COP | 3 |` }];
  const again = await compile({ docs: changed, rules: RULES, ask, previous: store });
  assert.equal(log.length - before, 2, 'only the changed file is asked about: its note and its questions');
  assert.equal(again.docs[0].note, store.docs[0].note);
});

test('the search finds a file by the questions it answers, in other words', async () => {
  const store = await compile({ docs: DOCS, rules: RULES, ask: fakeAsk().ask });
  const found = createRein(store).search('¿cuándo me devuelven la plata?', 1);
  assert.equal(found[0].path, 'politicas/devoluciones.md');
});

test('the context groups pieces under their file note and recalls the rule the data touches', async () => {
  const store = await compile({ docs: DOCS, rules: RULES, ask: fakeAsk().ask });
  const built = createRein(store, { purpose: 'Eres el agente.', listPaths: true, trimTables: false, oneTool: false, rulesByNumber: false }).context({ request: '¿Precio del taladro TX-405?' });
  assert.match(built.prefix, /Nunca digas cuántas unidades/);
  assert.match(built.prefix, /catalogo\/herramientas\.md/);
  assert.match(built.first, /\[precios\/lista-2025\.md\] Precios de 2025, histórica/);
  assert.match(built.first, /Recuerda, para estos datos: Nunca digas/);
  assert.equal(built.first.match(/Recuerda/g).length, 1, 'a rule is recalled once per task');
});

test('memory: notes with their days until consolidated, then what is true today', async () => {
  const memory = emptyMemory();
  remember(memory, 'Ana', 'Vive en Lima.', '2025-03-02');
  remember(memory, 'Ana', 'Se mudó a Quito.', '2026-09-15');
  assert.match(recallSubject(memory, 'Ana'), /\(2026-09-15\) Se mudó a Quito/);
  let asked = 0;
  const ask = async () => { asked += 1; return '- Vive en Quito. (desde 2026-09-15)'; };
  await consolidate(memory, 'Ana', { ask, today: '2026-12-03' });
  await consolidate(memory, 'Ana', { ask, today: '2026-12-03' });
  assert.equal(asked, 1, 'unchanged notes are not consolidated again');
  assert.match(recallSubject(memory, 'Ana'), /compilado de tus notas/);
  remember(memory, 'Ana', 'Prefiere WhatsApp.', '2026-12-03');
  assert.match(recallSubject(memory, 'Ana'), /Tus notas/, 'a new note makes the consolidated text stale');
});

test('the MCP server answers initialize, lists its tools and calls them', async () => {
  const store = await compile({ docs: DOCS, rules: RULES, ask: fakeAsk().ask });
  const server = createServer({ store, memory: emptyMemory() });
  const init = await server.handle({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } });
  assert.equal(init.result.serverInfo.name, 'rein');
  const list = await server.handle({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
  assert.deepEqual(list.result.tools.map((tool) => tool.name), ['rein_context', 'search_knowledge', 'read_knowledge', 'rein_remember', 'rein_memory']);
  const call = await server.handle({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'rein_context', arguments: { request: '¿cuándo me devuelven la plata?' } } });
  assert.match(call.result.content[0].text, /devoluciones/);
  assert.equal(await server.handle({ jsonrpc: '2.0', method: 'notifications/initialized' }), null);
});

test('v5 options: no paths in the prefix, compact tools, and tables trimmed to the rows that touch the query', async () => {
  const table = ['# Catálogo', '', '| SKU | Producto | Precio |', '|---|---|---|', ...Array.from({ length: 8 }, (_, index) => `| AH-${index} | Lijadora ${index} | $ ${index}0.000 COP |`), '| AH-9 | Taladro TX-405 | $ 319.900 COP |'].join('\n');
  const store = await compile({ docs: [{ path: 'catalogo.md', text: table }], rules: RULES, ask: fakeAsk().ask });
  const horse4Form = createRein(store, { listPaths: true, trimTables: false, oneTool: false, rulesByNumber: false }).context({ request: '¿Precio del taladro TX-405?' });
  const lean = createRein(store, { listPaths: false, compactTools: true, trimTables: true, oneTool: false, rulesByNumber: false }).context({ request: '¿Precio del taladro TX-405?' });
  assert.match(horse4Form.prefix, /catalogo\.md/);
  assert.doesNotMatch(lean.prefix, /catalogo\.md/);
  assert.ok(JSON.stringify(lean.tools).length < JSON.stringify(horse4Form.tools).length);
  assert.match(lean.first, /Taladro TX-405/);
  assert.doesNotMatch(lean.first, /Lijadora 3/);
  assert.match(lean.first, /8 filas más en catalogo\.md/);
  assert.ok(lean.first.length < horse4Form.first.length);
});

test('the defaults are the measured horse-6: one tool that searches or reads, and rules recalled by number', async () => {
  const store = await compile({ docs: DOCS, rules: RULES, ask: fakeAsk().ask });
  const built = createRein(store).context({ request: '¿Precio del taladro TX-405?' });
  assert.deepEqual(built.tools.map((tool) => tool.name), ['knowledge']);
  assert.match(built.prefix, /1\. Nunca digas cuántas unidades/);
  assert.match(built.first, /Recuerda tu regla 1 para estos datos\./);
  assert.doesNotMatch(built.first, /Recuerda, para estos datos: Nunca/);
  assert.match(built.run('knowledge', { query: 'devoluciones reembolso' }), /devoluciones/);
  assert.match(built.run('knowledge', { path: 'politicas/devoluciones.md' }), /45 días/);
});
