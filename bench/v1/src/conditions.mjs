// The four ways of giving an agent what it knows, built from the same world and the same task.
//   hoy        what spredr's templates do today (core/think.mjs): the moment third in the system prompt, the files
//              inline up to 80 KB (the rest only named), every rule, the customer's memory without dates, and each
//              tool result in raw JSON cut at 20.000 characters.
//   deposito   the best version of «everything inline»: no 80 KB cap, no cut, and the fixed part first so the cache
//              holds it between tasks. The fair rival of the thesis.
//   horse      the thesis: a fixed start (purpose + index), the rules that apply, the customer's facts true today,
//              three pieces found by an automatic search, and the rest asked for in pieces; orders are queried.
//   horse-toon the same, with the rows that come back from a query in TOON instead of JSON.

import { encode } from '@toon-format/toon';
import { bm25, chunksOf, indexOf, words } from './retrieval.mjs';
import { factsOn } from './world.mjs';

export const TODAY = '2026-12-03';
const PURPOSE = 'Eres el agente de atención de Andina Hogar, una tienda de artículos para el hogar con envíos a Colombia, Perú y Ecuador. Respondes a clientes (y a veces al equipo) con lo que sabes por tus archivos, tu memoria y tus herramientas. Si algo no está ahí, dilo: no inventes.';
const LANGUAGE = 'Responde en español, en pocas frases.';
const RESULT_MAX = 20_000;
const TEXT_MOST = 80_000;
const ORDER_FIELDS = ['id', 'cliente', 'ciudad', 'pais', 'estado', 'total', 'creado'];

const nowLine = (minute) => `Ahora es ${TODAY}T15:${String(minute % 60).padStart(2, '0')}:00.000Z (UTC). Úsalo para «hoy», «ayer» o «las últimas horas».`;
const customerOf = (world, task) => world.customers.find((one) => one.name === task.customer) ?? null;
const opening = (task) => (task.staff ? `Te escribe alguien del equipo de Andina Hogar.\n\n${task.text}` : task.customer ? `Te escribe ${task.customer}, cliente (el canal ya verificó su identidad).\n\n${task.text}` : `Te escribe un cliente.\n\n${task.text}`);
const rulesText = (rules) => ['Reglas que tu dueño te dio (síguelas siempre):', ...rules.map((rule) => `- ${rule.text}`)].join('\n');

/** What an orders API answers: a page of at most 100, and how many more there are. */
const ORDERS_PAGE = 100;
function ordersPage(world, filters) {
  const found = ordersMatching(world, filters);
  const page = JSON.stringify(found.slice(0, ORDERS_PAGE));
  return found.length > ORDERS_PAGE ? `${page}\n(${found.length - ORDERS_PAGE} pedidos más no mostrados: usa filtros)` : page;
}

function ordersMatching(world, filters) {
  return world.orders.filter((order) => Object.entries(filters ?? {}).every(([field, value]) => value === undefined || value === '' || String(order[field] ?? '').toLowerCase() === String(value).toLowerCase()));
}

const LIST_ORDERS = {
  name: 'pedidos',
  description: 'Lista los pedidos de la tienda con todos sus datos. Filtros opcionales y exactos: cliente, ciudad, estado (pendiente, preparando, enviado, entregado, cancelado) o id.',
  input_schema: { type: 'object', properties: { cliente: { type: 'string' }, ciudad: { type: 'string' }, estado: { type: 'string' }, id: { type: 'string' } } },
};

/** Today's template: files as knowledgeText writes them, within its 80 KB. */
function knowledgeToday(docs) {
  const parts = ['Lo que sabes por tus archivos (responde con esto; si algo no está aquí ni en tus herramientas, dilo):'];
  const left = [];
  let bytes = 0;
  for (const doc of docs) {
    const size = Buffer.byteLength(doc.text);
    if (bytes + size <= TEXT_MOST) {
      bytes += size;
      parts.push(`### ${doc.path}\n${doc.text.trim()}`);
    } else left.push(doc.path);
  }
  if (left.length) parts.push(`Archivos demasiado grandes o de un tipo que no leo: ${left.join(', ')}.`);
  return parts.join('\n\n');
}

function memoryToday(customer) {
  if (!customer) return '';
  // recall orders by the newest first and says no date (core/memory.mjs)
  const facts = [...customer.facts].sort((a, b) => b.from.localeCompare(a.from));
  return ['Lo que recuerdas de esta persona o conversación:', ...facts.map((fact) => `- ${fact.text}`)].join('\n');
}

function hoy(world, task, minute) {
  const system = [`${PURPOSE}\n\n${LANGUAGE}\n\n${nowLine(minute)}`, knowledgeToday(world.docs), memoryToday(customerOf(world, task)), rulesText(world.rules)].filter(Boolean).join('\n\n');
  return {
    request: { system, cache_control: { type: 'ephemeral' } },
    first: opening(task),
    tools: [LIST_ORDERS],
    run: (name, input) => (name === 'pedidos' ? ordersPage(world, input).slice(0, RESULT_MAX) : `No existe la herramienta ${name}.`),
  };
}

function deposito(world, task, minute) {
  const everything = ['Lo que sabes por tus archivos (responde con esto; si algo no está aquí ni en tus herramientas, dilo):', ...world.docs.map((doc) => `### ${doc.path}\n${doc.text.trim()}`)].join('\n\n');
  const fixed = [PURPOSE, LANGUAGE, everything, rulesText(world.rules)].join('\n\n');
  const memory = memoryToday(customerOf(world, task));
  return {
    request: { system: [{ type: 'text', text: fixed, cache_control: { type: 'ephemeral' } }], cache_control: { type: 'ephemeral' } },
    first: [nowLine(minute), memory, opening(task)].filter(Boolean).join('\n\n'),
    tools: [LIST_ORDERS],
    run: (name, input) => (name === 'pedidos' ? ordersPage(world, input) : `No existe la herramienta ${name}.`),
  };
}

const TOOLS_HORSE = [
  { name: 'buscar', description: 'Busca en tus archivos (políticas, catálogo, sedes, procedimientos, preguntas frecuentes) y devuelve los 5 pedazos más parecidos, cada uno con su archivo y su sección. Busca con las palabras que usaría el archivo; si no aparece, prueba otras.', input_schema: { type: 'object', properties: { consulta: { type: 'string' } }, required: ['consulta'] } },
  { name: 'leer', description: 'Lee un archivo del índice, o solo una sección si das su título (o parte de él).', input_schema: { type: 'object', properties: { archivo: { type: 'string' }, seccion: { type: 'string' } }, required: ['archivo'] } },
  { name: 'consultar_pedidos', description: `Consulta los pedidos sin traerlos todos. Filtros exactos por campo (cliente, ciudad, pais, estado, id, metodo_pago, canal). Puede contar, sumar un campo numérico y ordenar. Campos disponibles: ${ORDER_FIELDS.join(', ')}, items, metodo_pago, transportadora, guia, direccion, notas, canal, descuento.`, input_schema: { type: 'object', properties: { filtros: { type: 'object', additionalProperties: { type: 'string' } }, campos: { type: 'array', items: { type: 'string' } }, contar: { type: 'boolean' }, sumar: { type: 'string' }, ordenar_por: { type: 'string' }, descendente: { type: 'boolean' }, limite: { type: 'number' } } } },
];

/** Every word of a text as it is written (no stop words dropped, no stem): «¿Hay?» says «hay». */
const tokens = (text) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
const saysAny = (text, rule) => {
  const said = new Set([...tokens(text), ...words(text)]);
  return (rule.when ?? []).some((word) => said.has(word) || words(word).some((one) => said.has(one)));
};

/** horse (version 1): the design as it was before any result. version 2 adds what its first results asked for: a
 *  rule's trigger reads every word of the request, and the rules travel with the data, so a piece that speaks of stock
 *  or prices arrives with the rules about stock or prices, whatever words the request used. */
function horse(world, task, minute, format, version = 1) {
  const chunks = chunksOf(world.docs);
  const search = bm25(chunks, (chunk) => `${chunk.title} ${chunk.heading} ${chunk.text}`);
  const ruleSearch = bm25(world.rules, (rule) => rule.text);
  const piece = (chunk) => `[${chunk.path} › ${chunk.heading}]\n${chunk.text.slice(0, 900)}`;

  // the rules that apply: the ones always on, the ones whose words the request uses, and the three closest by search
  const asked = new Set(words(task.text));
  const chosen = new Map();
  for (const rule of world.rules) if (rule.always || (rule.when ?? []).some((word) => words(word).some((one) => asked.has(one))) || (version > 1 && saysAny(task.text, rule))) chosen.set(rule.id, rule);
  for (const { item } of ruleSearch(task.text, 3)) chosen.set(item.id, item);
  /** The rules a piece of data brings with it (version 2), each once per task. */
  const travelling = (text) => {
    if (version < 2) return [];
    const found = world.rules.filter((rule) => !chosen.has(rule.id) && saysAny(text, rule));
    for (const rule of found) chosen.set(rule.id, rule);
    return found;
  };
  const withRules = (text) => {
    const found = travelling(text);
    return found.length ? `${text}\n\nReglas de tu dueño que aplican a esto:\n${found.map((rule) => `- ${rule.text}`).join('\n')}` : text;
  };

  const customer = customerOf(world, task);
  const facts = customer ? factsOn(customer, TODAY) : [];
  const memory = facts.length ? ['Lo que es cierto hoy de esta persona (con desde cuándo):', ...facts.map((fact) => `- ${fact.text} (desde ${fact.from})`)].join('\n') : '';
  const net = search(task.text, 3).map(({ item }) => piece(item));
  travelling(net.join('\n'));
  const fixed = [PURPOSE, LANGUAGE, 'Tus archivos (este es su índice, no su contenido: pide lo que necesites con buscar o leer antes de responder, y no adivines lo que no leíste):', indexOf(world.docs)].join('\n\n');

  const rows = (list) => (format === 'toon' ? encode({ pedidos: list }) : JSON.stringify(list));
  return {
    request: { system: [{ type: 'text', text: fixed, cache_control: { type: 'ephemeral' } }], cache_control: { type: 'ephemeral' } },
    first: [rulesText([...chosen.values()]), memory, net.length ? `Pedazos de tus archivos que pueden servir (búsqueda automática; busca más si no alcanza):\n\n${net.join('\n\n')}` : '', nowLine(minute), opening(task)].filter(Boolean).join('\n\n'),
    tools: TOOLS_HORSE,
    run(name, input) {
      return withRules(answer(name, input));
    },
  };

  function answer(name, input) {
    {
      if (name === 'buscar') return search(String(input.consulta ?? ''), 5).map(({ item }) => piece(item)).join('\n\n') || 'Nada parecido. Prueba con otras palabras.';
      if (name === 'leer') {
        const doc = world.docs.find((one) => one.path === input.archivo) ?? world.docs.find((one) => one.path.includes(String(input.archivo ?? '')));
        if (!doc) return `No hay un archivo ${input.archivo}. Mira el índice.`;
        if (input.seccion) {
          const wanted = words(String(input.seccion)).join(' ');
          const found = chunks.filter((chunk) => chunk.path === doc.path && words(chunk.heading).join(' ').includes(wanted));
          return found.length ? found.slice(0, 3).map(piece).join('\n\n') : `No hay una sección «${input.seccion}» en ${doc.path}.`;
        }
        if (doc.text.length <= 6_000) return doc.text;
        const headings = [...doc.text.matchAll(/^## (.+)$/gm)].map((match) => match[1]);
        return `${doc.path} es largo (${headings.length} secciones). Pide una sección con «seccion» o usa buscar. Secciones: ${headings.join('; ')}`;
      }
      if (name === 'consultar_pedidos') {
        let found = ordersMatching(world, input.filtros);
        const out = { coinciden: found.length };
        if (input.sumar) out.suma = found.reduce((sum, order) => sum + (Number(order[input.sumar]) || 0), 0);
        if (input.ordenar_por) found = [...found].sort((a, b) => (a[input.ordenar_por] > b[input.ordenar_por] ? 1 : -1) * (input.descendente ? -1 : 1));
        if (input.contar && !input.campos) return JSON.stringify(out);
        const fields = input.campos?.length ? input.campos : ORDER_FIELDS;
        const limit = Math.min(Number(input.limite) || 20, 50);
        const list = found.slice(0, limit).map((order) => Object.fromEntries(fields.map((field) => [field, order[field]])));
        return `${JSON.stringify(out)}\n${rows(list)}${found.length > limit ? `\n(${found.length - limit} más: filtra o sube el límite)` : ''}`;
      }
      return `No existe la herramienta ${name}.`;
    }
  }
}

export const CONDITIONS = {
  hoy,
  deposito,
  horse: (world, task, minute) => horse(world, task, minute, 'json'),
  'horse-toon': (world, task, minute) => horse(world, task, minute, 'toon'),
  'horse-2': (world, task, minute) => horse(world, task, minute, 'json', 2),
};
