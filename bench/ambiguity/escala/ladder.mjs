// The ladder over 5 GiB of tickets, from the index escala/build.mjs wrote:
// 1. opening the index and building the value dictionary, with the cap on distinct values (the 1.9 million customers
//    keep their column but not their names) and without it;
// 2. each request through the ladder, walking every key and with the sorted index (src/near.mjs): same verdict, time;
// 3. when the ladder acts, finding the tickets: the request's values as filters over the coded columns, the count and
//    the first 20 tickets read from the file by their offset; and, for two requests, reading all 5 GiB instead.
//
//   node --max-old-space-size=12000 escala/ladder.mjs [--scan]

import { closeSync, openSync, readFileSync, readSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { dictionaryOf } from '../src/dictionary.mjs';
import { link, judge } from '../src/resolve.mjs';
import { nearIndex } from '../src/near.mjs';

const FILE = `${homedir()}/rein-datasets/escala-5gb/tickets.jsonl`;
const INDEX = FILE.replace(/\.jsonl$/, '.index');
const SCAN = process.argv.includes('--scan');
const SHOWN = 20;
const REPEAT = 5;
const UNCODED = ['id', 'email', 'subject', 'body'];
const REQUESTS = [
  'Lista los tickets de la planta F con prioridad urgent',
  'Tickets escalated de Cali',
  'Muéstrame los tickets del Turbina NOVA-160',
  'Tickets del Turbna NOVA-160',
  'Lista los tickets de Marina Lopeta',
  'Lista los tickets de Marina Lopta',
  'Tickets de Vijini Bagada',
  'Tickets de Vijni Bagada',
  'Tickets de Ana Ruiz',
  'Tickets de Ana',
  'Tickets pending de Medellín',
  'Tickets por WhatsApp de Lima',
  'Tickets de los eng de la planta A',
  'Tickets de Bombas en Bogotá',
  'Tickets del Sensor TX-110',
  'Tickets con prioridad hgh',
  'Lista los tickets de Guadalajra',
  'Tickets solved de los Field Engineers',
  'Tickets de la planta ab',
  'Muéstrame los tickets de los Sales Executive en Spanish',
  'Tickets del Compresor ECO-120 en Monterrey',
  'Borra los tickets closed de Rosario',
];

let peak = 0;
const sample = () => { peak = Math.max(peak, process.memoryUsage().rss); };
const percentile = (list, share) => [...list].sort((a, b) => a - b)[Math.min(list.length - 1, Math.floor(share * list.length))];
const round = (value, places = 2) => Number(value.toFixed(places));

// ── open ──
let started = performance.now();
const summary = JSON.parse(readFileSync(`${INDEX}/summary.json`, 'utf8'));
const columns = Object.keys(summary.distinct).map((name) => {
  const list = JSON.parse(readFileSync(`${INDEX}/${name}.values.json`, 'utf8'));
  const raw = readFileSync(`${INDEX}/${name}.codes.bin`);
  const codes = name === 'customer' ? new Uint32Array(raw.buffer, raw.byteOffset, summary.rows) : new Uint16Array(raw.buffer, raw.byteOffset, summary.rows);
  return { name, list, codes, values: new Map(list), code: new Map(list.map(([value], at) => [value, at])) };
});
const rawOffsets = readFileSync(`${INDEX}/offsets.bin`);
const offsets = new Float64Array(rawOffsets.buffer, rawOffsets.byteOffset, summary.rows + 1);
const openMs = performance.now() - started;
sample();
const tables = [{ name: 'tickets', columns: [...columns.map((column) => ({ name: column.name, values: column.values })), ...UNCODED.map((name) => ({ name, values: null }))] }];

function build(label, mostDistinct) {
  global.gc?.();
  const before = process.memoryUsage().heapUsed;
  let at = performance.now();
  const dictionary = dictionaryOf(tables, { mostDistinct });
  const dictionaryMs = performance.now() - at;
  at = performance.now();
  const near = nearIndex(dictionary.single);
  const nearMs = performance.now() - at;
  global.gc?.();
  sample();
  return { label, plain: dictionary, indexed: { ...dictionary, near }, dictionaryMs, nearMs, keys: dictionary.entries.size, single: dictionary.single.length, heapMib: (process.memoryUsage().heapUsed - before) / 2 ** 20 };
}

// ── finding the tickets ──
const byName = new Map(columns.map((column) => [column.name, column]));
function filtersOf(verdict) {
  const wanted = new Map();
  for (const piece of verdict.pieces) {
    if (piece.step > 3) continue;
    for (const meaning of piece.meanings ?? []) {
      const match = /^value:tickets\.([^=]+)=(.*)$/.exec(meaning);
      if (!match) continue;
      const column = byName.get(match[1]);
      if (!column) continue;
      if (!wanted.has(column.name)) wanted.set(column.name, new Set());
      wanted.get(column.name).add(column.code.get(match[2]));
    }
  }
  return [...wanted].map(([name, codes]) => ({ column: byName.get(name), codes }));
}
const file = openSync(FILE, 'r');
function rowsOf(filters) {
  const at = performance.now();
  // the most selective column first
  const order = [...filters].sort((left, right) => [...left.codes].reduce((sum, code) => sum + left.column.list[code][1], 0) - [...right.codes].reduce((sum, code) => sum + right.column.list[code][1], 0));
  // each filter as a table of yes/no by code, so a row costs one array read per column
  const masks = order.map((filter) => { const mask = new Uint8Array(filter.column.list.length); for (const code of filter.codes) mask[code] = 1; return { mask, codes: filter.column.codes }; });
  let count = 0;
  const first = [];
  outer: for (let row = 0; row < summary.rows; row += 1) {
    for (let at = 0; at < masks.length; at += 1) if (masks[at].mask[masks[at].codes[row]] === 0) continue outer;
    count += 1;
    if (first.length < SHOWN) first.push(row);
  }
  const filterMs = performance.now() - at;
  const read = performance.now();
  const tickets = first.map((row) => {
    const length = offsets[row + 1] - offsets[row];
    const buffer = Buffer.allocUnsafe(length);
    readSync(file, buffer, 0, length, offsets[row]);
    return JSON.parse(buffer.toString('utf8'));
  });
  return { count, filterMs, readMs: performance.now() - read, tickets };
}

function scanAll(filters) {
  const at = performance.now();
  const size = statSync(FILE).size;
  const scanFile = openSync(FILE, 'r');
  const buffer = Buffer.allocUnsafe(64 * 2 ** 20);
  let position = 0;
  let carried = Buffer.alloc(0);
  let count = 0;
  const wanted = filters.map((filter) => ({ name: filter.column.name, values: new Set([...filter.codes].map((code) => filter.column.list[code][0])) }));
  while (position < size) {
    const read = readSync(scanFile, buffer, 0, buffer.length, position);
    const chunk = carried.length ? Buffer.concat([carried, buffer.subarray(0, read)]) : buffer.subarray(0, read);
    let start = 0;
    for (let newline = chunk.indexOf(10, start); newline !== -1; newline = chunk.indexOf(10, start)) {
      const ticket = JSON.parse(chunk.toString('utf8', start, newline));
      if (wanted.every((filter) => filter.values.has(ticket[filter.name]))) count += 1;
      start = newline + 1;
    }
    carried = Buffer.from(chunk.subarray(start));
    position += read;
  }
  closeSync(scanFile);
  return { count, seconds: (performance.now() - at) / 1000 };
}

// ── run ──
const out = { gib: summary.gib, tickets: summary.rows, openMs: round(openMs), dictionaries: [], requests: [] };
for (const [label, cap] of [['con tope (5000 valores por columna)', 5000], ['sin tope (los 1,9 millones de clientes adentro)', Infinity]]) {
  const built = build(label, cap);
  out.dictionaries.push({ label, keys: built.keys, singleKeys: built.single, dictionaryMs: Math.round(built.dictionaryMs), nearIndexMs: Math.round(built.nearMs), heapMib: Math.round(built.heapMib) });
  let scanned = 0;
  for (const text of REQUESTS) {
    const timings = { walk: [], sorted: [] };
    let verdicts = [];
    for (let at = 0; at < REPEAT; at += 1) {
      for (const [name, dictionary] of [['walk', built.plain], ['sorted', built.indexed]]) {
        const begin = performance.now();
        const verdict = judge(link(dictionary, text), dictionary);
        timings[name].push(performance.now() - begin);
        if (at === 0) verdicts.push(verdict);
      }
    }
    const same = JSON.stringify(verdicts[0], (key, value) => (value instanceof Set ? [...value] : value)) === JSON.stringify(verdicts[1], (key, value) => (value instanceof Set ? [...value] : value));
    const verdict = verdicts[1];
    const entry = {
      dictionary: label, text, ask: verdict.ask, same,
      words: verdict.pieces.map((piece) => `${piece.text}:${piece.step}`).join(' '),
      walkMs: round(percentile(timings.walk, 0.5)), sortedMs: round(percentile(timings.sorted, 0.5), 3),
    };
    if (!verdict.ask) {
      const filters = filtersOf(verdict);
      if (filters.length) {
        const found = rowsOf(filters);
        Object.assign(entry, { filters: filters.map((filter) => `${filter.column.name}∈{${[...filter.codes].map((code) => filter.column.list[code][0]).join(', ')}}`).join(' y '), tickets: found.count, filterMs: round(found.filterMs), readFirstMs: round(found.readMs), firstId: found.tickets[0]?.id ?? null });
        if (SCAN && scanned < 2 && cap === 5000) { const whole = scanAll(filters); entry.scanAll = { tickets: whole.count, seconds: round(whole.seconds, 1) }; scanned += 1; }
      }
    }
    out.requests.push(entry);
    sample();
    console.error(`${entry.ask ? 'pregunta' : 'actúa   '} ${String(entry.walkMs).padStart(8)} ms → ${String(entry.sortedMs).padStart(7)} ms ${entry.same ? '' : 'DISTINTO '}«${text}» ${entry.tickets !== undefined ? `· ${entry.tickets} tickets en ${entry.filterMs} ms` : ''}${entry.scanAll ? ` · leyendo todo: ${entry.scanAll.seconds} s` : ''}`);
  }
}
out.peakRssMib = Math.round(peak / 2 ** 20);
closeSync(file);
console.log(JSON.stringify(out, null, 1));
