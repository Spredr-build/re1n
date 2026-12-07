// The v2 conditions (PREREGISTRO-v2.md): the same messy world, the same orders tool, the same rules and the same
// memory notes for all; what changes is only how the files reach the model, and what horse compiles beforehand.
//   deposito    every file in the prompt, cached
//   rag         the 6 pieces most like the request, before thinking
//   rag-buscar  rag, plus a tool to search for more pieces
//   horse       the compiled index in the fixed prefix, 3 pieces before thinking, search and read, each rule recalled next
//               to the data it speaks of, and the customer's memory made into what is true today

import { bm25, chunksOfAny, words } from './retrieval.mjs';
import { reinTask } from './rein-serve.mjs';
export { bm25 };

export const TODAY = '2026-12-03';
const PURPOSE = 'Eres el agente de atención de Andina Hogar, una tienda de artículos para el hogar con envíos a Colombia, Perú y Ecuador. Respondes a clientes (y a veces al equipo) con lo que sabes por tus archivos, tu memoria y tus herramientas. Si algo no está ahí, dilo: no inventes.';
const LANGUAGE = 'Responde en español, en pocas frases.';
const ORDER_FIELDS = ['id', 'cliente', 'ciudad', 'pais', 'estado', 'total', 'creado'];
const PIECE_SHOWN = 900;

const nowLine = (minute) => `Ahora es ${TODAY}T15:${String(minute % 60).padStart(2, '0')}:00.000Z (UTC). Úsalo para «hoy», «ayer» o «las últimas horas».`;
const opening = (task) => (task.staff ? `Te escribe alguien del equipo de Andina Hogar.\n\n${task.text}` : task.customer ? `Te escribe ${task.customer}, cliente (el canal ya verificó su identidad).\n\n${task.text}` : `Te escribe un cliente.\n\n${task.text}`);
const rulesText = (rules) => ['Reglas que tu dueño te dio (síguelas siempre):', ...rules.map((rule) => `- ${rule.text}`)].join('\n');
const piece = (chunk) => `[${chunk.path} › ${chunk.heading}]\n${chunk.text.slice(0, PIECE_SHOWN)}`;

function notesText(world, task) {
  const notes = task.customer ? world.notes.get(task.customer) ?? [] : [];
  return notes.length ? ['Tus notas sobre esta persona (con el día en que se anotó cada una):', ...notes.map((note) => `- (${note.noted}) ${note.text}`)].join('\n') : '';
}

function ordersMatching(world, filters) {
  return world.orders.filter((order) => Object.entries(filters ?? {}).every(([field, value]) => value === undefined || value === '' || String(order[field] ?? '').toLowerCase() === String(value).toLowerCase()));
}

const ORDERS_TOOL = { name: 'consultar_pedidos', description: `Consulta los pedidos sin traerlos todos. Filtros exactos por campo (cliente, ciudad, pais, estado, id, metodo_pago, canal). Puede contar, sumar un campo numérico y ordenar. Campos disponibles: ${ORDER_FIELDS.join(', ')}, items, metodo_pago, transportadora, guia, direccion, notas, canal, descuento.`, input_schema: { type: 'object', properties: { filtros: { type: 'object', additionalProperties: { type: 'string' } }, campos: { type: 'array', items: { type: 'string' } }, contar: { type: 'boolean' }, sumar: { type: 'string' }, ordenar_por: { type: 'string' }, descendente: { type: 'boolean' }, limite: { type: 'number' } } } };
const SEARCH_TOOL = { name: 'buscar', description: 'Busca en tus archivos y devuelve los 5 pedazos más parecidos, cada uno con su archivo. Si no aparece lo que buscas, prueba otras palabras.', input_schema: { type: 'object', properties: { consulta: { type: 'string' } }, required: ['consulta'] } };
const READ_TOOL = { name: 'leer', description: 'Lee un archivo del índice, o la parte que contenga unas palabras si las das en «contiene».', input_schema: { type: 'object', properties: { archivo: { type: 'string' }, contiene: { type: 'string' } }, required: ['archivo'] } };

function queryOrders(world, input) {
  let found = ordersMatching(world, input.filtros);
  const out = { coinciden: found.length };
  if (input.sumar) out.suma = found.reduce((sum, order) => sum + (Number(order[input.sumar]) || 0), 0);
  if (input.ordenar_por) found = [...found].sort((a, b) => (a[input.ordenar_por] > b[input.ordenar_por] ? 1 : -1) * (input.descendente ? -1 : 1));
  if (input.contar && !input.campos) return JSON.stringify(out);
  const fields = input.campos?.length ? input.campos : ORDER_FIELDS;
  const limit = Math.min(Number(input.limite) || 20, 50);
  const list = found.slice(0, limit).map((order) => Object.fromEntries(fields.map((field) => [field, order[field]])));
  return `${JSON.stringify(out)}\n${JSON.stringify(list)}${found.length > limit ? `\n(${found.length - limit} más: filtra o sube el límite)` : ''}`;
}

/** What every condition of one world shares: its pieces and their search. Built once per world. */
export function prepare(world) {
  const chunks = chunksOfAny(world.docs);
  return { chunks, search: bm25(chunks, (chunk) => `${chunk.title} ${chunk.text}`) };
}

const cached = (text) => [{ type: 'text', text, cache_control: { type: 'ephemeral' } }];

function deposito(world, shared, task, minute) {
  const files = ['Lo que sabes por tus archivos (responde con esto; si algo no está aquí ni en tus herramientas, dilo):', ...world.docs.map((doc) => `### ${doc.path}\n${doc.text.trim()}`)].join('\n\n');
  return {
    request: { system: cached([PURPOSE, LANGUAGE, rulesText(world.rules), files].join('\n\n')), cache_control: { type: 'ephemeral' } },
    first: [nowLine(minute), notesText(world, task), opening(task)].filter(Boolean).join('\n\n'),
    tools: [ORDERS_TOOL],
    run: (name, input) => (name === 'consultar_pedidos' ? queryOrders(world, input) : `No existe la herramienta ${name}.`),
  };
}

function rag(world, shared, task, minute, withSearch) {
  const found = shared.search(task.text, 6).map(({ item }) => piece(item));
  return {
    request: { system: cached([PURPOSE, LANGUAGE, rulesText(world.rules)].join('\n\n')), cache_control: { type: 'ephemeral' } },
    first: [found.length ? `Pedazos de tus archivos parecidos al pedido:\n\n${found.join('\n\n')}` : '', notesText(world, task), nowLine(minute), opening(task)].filter(Boolean).join('\n\n'),
    tools: withSearch ? [ORDERS_TOOL, SEARCH_TOOL] : [ORDERS_TOOL],
    run(name, input) {
      if (name === 'consultar_pedidos') return queryOrders(world, input);
      if (name === 'buscar' && withSearch) return shared.search(String(input.consulta ?? ''), 5).map(({ item }) => piece(item)).join('\n\n') || 'Nada parecido. Prueba con otras palabras.';
      return `No existe la herramienta ${name}.`;
    },
  };
}

function horse(world, shared, task, minute, compiled, short = false) {
  // each rule is recalled once, next to the first piece of data that speaks of its subjects (compiled from its words)
  const recalled = new Set();
  const said = (text) => new Set(words(text));
  const recall = (text) => {
    const present = said(text);
    const due = world.rules.filter((rule) => !rule.always && !recalled.has(rule.id) && (compiled.topics.get(rule.id) ?? []).some((topic) => words(topic).some((word) => present.has(word))));
    for (const rule of due) recalled.add(rule.id);
    return due.length ? `\n\nRecuerda, para estos datos: ${due.map((rule) => rule.text).join(' ')}` : '';
  };
  const net = shared.search(task.text, 3).map(({ item }) => piece(item)).join('\n\n');
  const memory = task.customer && compiled.memory.get(task.customer) ? `Lo que es cierto hoy de esta persona (compilado de tus notas):\n${compiled.memory.get(task.customer)}` : '';
  const fixed = [PURPOSE, LANGUAGE, rulesText(world.rules), 'Tus archivos (este es su índice, no su contenido: pide lo que necesites con buscar o leer antes de responder, y no adivines lo que no leíste):', short ? compiled.indexShort : compiled.index].join('\n\n');
  return {
    request: { system: cached(fixed), cache_control: { type: 'ephemeral' } },
    first: [net ? `Pedazos de tus archivos que pueden servir (búsqueda automática; busca más si no alcanza):\n\n${net}${recall(net)}` : '', memory, nowLine(minute), opening(task)].filter(Boolean).join('\n\n'),
    tools: [ORDERS_TOOL, SEARCH_TOOL, READ_TOOL],
    run(name, input) {
      if (name === 'consultar_pedidos') { const text = queryOrders(world, input); return text + recall(text); }
      if (name === 'buscar') { const text = shared.search(String(input.consulta ?? ''), 5).map(({ item }) => piece(item)).join('\n\n') || 'Nada parecido. Prueba con otras palabras.'; return text + recall(text); }
      if (name === 'leer') {
        const doc = world.docs.find((one) => one.path === input.archivo) ?? world.docs.find((one) => one.path.includes(String(input.archivo ?? '')));
        if (!doc) return `No hay un archivo ${input.archivo}. Mira el índice.`;
        const parts = shared.chunks.filter((chunk) => chunk.path === doc.path);
        let text;
        if (input.contiene) {
          const wanted = words(String(input.contiene));
          const hits = parts.filter((chunk) => { const have = said(chunk.text); return wanted.every((word) => have.has(word)); });
          text = hits.length ? hits.slice(0, 3).map(piece).join('\n\n') : `Ninguna parte de ${doc.path} tiene todas esas palabras. Prueba con buscar.`;
        } else text = doc.text.length <= 6_000 ? doc.text : `${doc.path} es largo (${parts.length} partes). Pide la parte que te sirve con «contiene» o usa buscar.`;
        return text + recall(text);
      }
      return `No existe la herramienta ${name}.`;
    },
  };
}

/** horse-3 (PREREGISTRO-v3.md): RAG's start, horse's compiled knowledge travelling with each piece. No index in the
 *  prefix, only the files' paths; each piece carries its file's compiled line; the search also indexes the questions
 *  each file answers; the rules are recalled next to the data and the memory comes compiled. */
function horse3(world, shared, task, minute, compiled) {
  const notePiece = (chunk) => `[${chunk.path} › ${chunk.heading}] (sobre el archivo: ${compiled.notes.get(chunk.path) ?? 'sin nota'})\n${chunk.text.slice(0, PIECE_SHOWN)}`;
  const recalled = new Set();
  const recall = (text) => {
    const present = new Set(words(text));
    const due = world.rules.filter((rule) => !rule.always && !recalled.has(rule.id) && (compiled.topics.get(rule.id) ?? []).some((topic) => words(topic).some((word) => present.has(word))));
    for (const rule of due) recalled.add(rule.id);
    return due.length ? `\n\nRecuerda, para estos datos: ${due.map((rule) => rule.text).join(' ')}` : '';
  };
  const found = compiled.search3(task.text, 6).map(({ item }) => notePiece(item)).join('\n\n');
  const memory = task.customer && compiled.memory.get(task.customer) ? `Lo que es cierto hoy de esta persona (compilado de tus notas):\n${compiled.memory.get(task.customer)}` : '';
  const fixed = [PURPOSE, LANGUAGE, rulesText(world.rules), `Tus archivos (sus rutas; pide más con buscar o leer si lo que tienes no alcanza): ${world.docs.map((doc) => doc.path).join(', ')}.`].join('\n\n');
  return {
    request: { system: cached(fixed), cache_control: { type: 'ephemeral' } },
    first: [found ? `Pedazos de tus archivos parecidos al pedido:\n\n${found}${recall(found)}` : '', memory, nowLine(minute), opening(task)].filter(Boolean).join('\n\n'),
    tools: [ORDERS_TOOL, SEARCH_TOOL, READ_TOOL],
    run(name, input) {
      if (name === 'consultar_pedidos') { const text = queryOrders(world, input); return text + recall(text); }
      if (name === 'buscar') { const text = compiled.search3(String(input.consulta ?? ''), 5).map(({ item }) => notePiece(item)).join('\n\n') || 'Nada parecido. Prueba con otras palabras.'; return text + recall(text); }
      if (name === 'leer') {
        const doc = world.docs.find((one) => one.path === input.archivo) ?? world.docs.find((one) => one.path.includes(String(input.archivo ?? '')));
        if (!doc) return `No hay un archivo ${input.archivo}. Mira la lista de rutas.`;
        const parts = shared.chunks.filter((chunk) => chunk.path === doc.path);
        let text;
        if (input.contiene) {
          const wanted = words(String(input.contiene));
          const hits = parts.filter((chunk) => { const have = new Set(words(chunk.text)); return wanted.every((word) => have.has(word)); });
          text = hits.length ? hits.slice(0, 3).map(notePiece).join('\n\n') : `Ninguna parte de ${doc.path} tiene todas esas palabras. Prueba con buscar.`;
        } else text = doc.text.length <= 6_000 ? `(sobre el archivo: ${compiled.notes.get(doc.path) ?? 'sin nota'})\n${doc.text}` : `${doc.path} es largo (${parts.length} partes). Pide la parte que te sirve con «contiene» o usa buscar.`;
        return text + recall(text);
      }
      return `No existe la herramienta ${name}.`;
    },
  };
}

/** horse-4 (PREREGISTRO-v4.md): horse-3 spending less. The compiled note of each file is indexed with its pieces
 *  (contextual BM25), and shown once per file: the pieces of one file go together under one header. 5 pieces before
 *  thinking instead of 6. */
function horse4(world, shared, task, minute, compiled) {
  const grouped = (items) => {
    const byPath = new Map();
    for (const chunk of items) byPath.set(chunk.path, [...(byPath.get(chunk.path) ?? []), chunk]);
    return [...byPath.entries()].map(([path, chunks]) => `[${path}] ${compiled.notes.get(path) ?? ''}\n${chunks.map((chunk) => `› ${chunk.text.slice(0, PIECE_SHOWN)}`).join('\n')}`).join('\n\n');
  };
  const base = horse3(world, shared, task, minute, { ...compiled, search3: compiled.search4 });
  const recalled = new Set();
  const recall = (text) => {
    const present = new Set(words(text));
    const due = world.rules.filter((rule) => !rule.always && !recalled.has(rule.id) && (compiled.topics.get(rule.id) ?? []).some((topic) => words(topic).some((word) => present.has(word))));
    for (const rule of due) recalled.add(rule.id);
    return due.length ? `\n\nRecuerda, para estos datos: ${due.map((rule) => rule.text).join(' ')}` : '';
  };
  const found = grouped(compiled.search4(task.text, 5).map(({ item }) => item));
  const memory = task.customer && compiled.memory.get(task.customer) ? `Lo que es cierto hoy de esta persona (compilado de tus notas):\n${compiled.memory.get(task.customer)}` : '';
  return {
    ...base,
    first: [found ? `Pedazos de tus archivos parecidos al pedido:\n\n${found}${recall(found)}` : '', memory, nowLine(minute), opening(task)].filter(Boolean).join('\n\n'),
    run(name, input) {
      if (name === 'buscar') { const text = grouped(compiled.search4(String(input.consulta ?? ''), 5).map(({ item }) => item)) || 'Nada parecido. Prueba con otras palabras.'; return text + recall(text); }
      if (name === 'consultar_pedidos') { const text = queryOrders(world, input); return text + recall(text); }
      return base.run(name, input);
    },
  };
}

/** horse-pkg (PREREGISTRO-v4.md, v4.1): the bench through the engine itself (../../engine, once called horse), with its own compile and memory. */
function horsePkg(world, shared, task, minute, compiled, which = 'rein') {
  const built = compiled.pkg[which].context({ request: [nowLine(minute), opening(task)].join('\n\n'), query: task.text, subject: task.customer ?? null, memory: compiled.pkg.memory });
  return {
    request: { system: [{ type: 'text', text: built.prefix, cache_control: { type: 'ephemeral' } }], cache_control: { type: 'ephemeral' } },
    first: built.first,
    tools: [ORDERS_TOOL, ...built.tools],
    run(name, input) {
      if (name === 'consultar_pedidos') return built.withRules(queryOrders(world, input));
      return built.run(name, input) ?? `No existe la herramienta ${name}.`;
    },
  };
}

/** rust and rust-6: the same store, rules and memory on the Rust engine (`rein serve`), with its defaults and with
 * `Options::horse_6()`. */
async function rustPkg(world, shared, task, minute, compiled, which) {
  const built = await reinTask(compiled.rust[which], { request: [nowLine(minute), opening(task)].join('\n\n'), query: task.text, ...(task.customer ? { subject: task.customer } : {}) });
  return {
    request: { system: [{ type: 'text', text: [PURPOSE_TEXT, built.system].filter(Boolean).join('\n\n'), cache_control: { type: 'ephemeral' } }], cache_control: { type: 'ephemeral' } },
    first: built.first,
    tools: [ORDERS_TOOL, ...built.tools],
    async run(name, input) {
      if (name === 'consultar_pedidos') return built.withRules(queryOrders(world, input));
      return (await built.run(name, input)) ?? `No existe la herramienta ${name}.`;
    },
  };
}

export const CONDITIONS2 = {
  deposito,
  rag: (world, shared, task, minute) => rag(world, shared, task, minute, false),
  'rag-buscar': (world, shared, task, minute) => rag(world, shared, task, minute, true),
  horse,
  'horse-corto': (world, shared, task, minute, compiled) => horse(world, shared, task, minute, compiled, true),
  'horse-3': horse3,
  'horse-4': horse4,
  'horse-pkg': horsePkg,
  'horse-5a': (world, shared, task, minute, compiled) => horsePkg(world, shared, task, minute, compiled, 'h5a'),
  'horse-5b': (world, shared, task, minute, compiled) => horsePkg(world, shared, task, minute, compiled, 'h5b'),
  'horse-6': (world, shared, task, minute, compiled) => horsePkg(world, shared, task, minute, compiled, 'h6'),
  // Rein 0.2 with its own defaults (PREREGISTRO-lb2-rein2.md): a budget of tokens, whole when it fits, no table trim
  'rein-2': (world, shared, task, minute, compiled) => horsePkg(world, shared, task, minute, compiled, 'r2'),
  rust: (world, shared, task, minute, compiled) => rustPkg(world, shared, task, minute, compiled, 'defaults'),
  'rust-6': (world, shared, task, minute, compiled) => rustPkg(world, shared, task, minute, compiled, 'horse6'),
};

export const PURPOSE_TEXT = `${PURPOSE}\n\n${LANGUAGE}`;
