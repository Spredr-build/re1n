// Rein (the JavaScript engine of bench/engine-js, untouched) over the tickets as text: the first N MiB of the file,
// 500 tickets per file, each ticket a «## » section, so each ticket is one piece. No model: no notes, no questions,
// what Rein does on its own. It measures indexing (cutting the pieces and building the search), the memory it holds,
// a task's context, and whether the context holds the ticket the request is about: each request is made from one
// ticket's own details (its serial number, its tracking number, or its error code with its product and lot).
//
//   node --expose-gc --max-old-space-size=14000 escala/rein-text.mjs --mib=64 [--requests-only]   (only writes the requests, for the Rust side)

import { closeSync, openSync, readSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { createRein } from '../../engine-js/src/index.mjs';
import { seeded } from '../src/domains.mjs';

const argument = (name, fallback) => process.argv.find((one) => one.startsWith(`--${name}=`))?.split('=')[1] ?? fallback;
const MIB = Number(argument('mib', '64'));
const FILE = `${homedir()}/rein-datasets/escala-5gb/tickets.jsonl`;
const PER_FILE = 500;
const REQUESTS = 60;

const megabytes = () => { global.gc?.(); return process.memoryUsage().rss / 2 ** 20; };
const percentile = (list, share) => [...list].sort((a, b) => a - b)[Math.min(list.length - 1, Math.floor(share * list.length))];
const baseline = megabytes();

// the first MIB of tickets
let started = performance.now();
const want = Math.round(MIB * 2 ** 20);
const buffer = Buffer.allocUnsafe(want);
const file = openSync(FILE, 'r');
const read = readSync(file, buffer, 0, want, 0);
closeSync(file);
// line by line: past about 512 MiB, Node cannot hold the whole text as one string
const tickets = [];
for (let start = 0, newline = buffer.indexOf(10); newline !== -1 && newline < read; start = newline + 1, newline = buffer.indexOf(10, start)) tickets.push(JSON.parse(buffer.toString('utf8', start, newline)));
const section = (ticket) => `## ${ticket.id} · ${ticket.created} · planta ${ticket.plant} · ${ticket.product} · ${ticket.city} · ${ticket.status}\n${ticket.subject}. Cliente: ${ticket.customer}. Agente: ${ticket.agent}.\n${ticket.body}`;
const docs = [];
for (let at = 0; at < tickets.length; at += PER_FILE) {
  const group = tickets.slice(at, at + PER_FILE);
  docs.push({ path: `tickets/${group[0].id}-${group[group.length - 1].id}.md`, hash: '', text: `# Tickets ${group[0].id} a ${group[group.length - 1].id}\n\n${group.map(section).join('\n\n')}`, note: '', questions: '' });
}
const store = { version: 1, lang: 'es', noteWords: 0, compiledAt: '', asked: 0, docs, rules: [] };
const textMib = docs.reduce((sum, doc) => sum + Buffer.byteLength(doc.text), 0) / 2 ** 20;
const readMs = performance.now() - started;

// requests made from one ticket's own details
const random = seeded(11);
const asked = Array.from({ length: REQUESTS }, (_, at) => {
  const ticket = tickets[Math.floor(random() * tickets.length)];
  const serial = /SN\d+/.exec(ticket.body)?.[0];
  const tracking = /guía (\d+)/.exec(ticket.body)?.[1];
  const code = /E-\d{4}/.exec(ticket.body)?.[0];
  const lot = /lote (L\d+)/.exec(ticket.body)?.[1];
  const text = at % 3 === 0 && serial ? `¿Qué pasó con el equipo de número de serie ${serial}?`
    : at % 3 === 1 && tracking ? `¿Llegó el repuesto con guía ${tracking}?`
      : code ? `El ${ticket.product} marca el código ${code}, ¿qué ticket es?`
        : lot ? `La fuga del lote ${lot}, ¿quién la atendió?`
          : `${ticket.subject} de ${ticket.customer} en ${ticket.city}`;
  return { id: ticket.id, text };
});

writeFileSync(`${homedir()}/rein-datasets/escala-5gb/rein-requests-${MIB}.json`, JSON.stringify(asked));
if (process.argv.includes('--requests-only')) process.exit(0);

// indexing
global.gc?.();
started = performance.now();
const rein = createRein(store, { purpose: 'Eres el agente de soporte de la empresa.' });
const indexMs = performance.now() - started;
const heldMib = megabytes() - baseline;

const times = [];
let found = 0;
for (const request of asked) {
  const begin = performance.now();
  const context = rein.context({ request: request.text });
  times.push(performance.now() - begin);
  if (`${context.prefix}\n${JSON.stringify(context.first)}`.includes(request.id)) found += 1;
}
const result = {
  mib: MIB, textMib: Math.round(textMib), tickets: tickets.length, files: docs.length,
  readMs: Math.round(readMs), indexSeconds: Number((indexMs / 1000).toFixed(2)), heldMib: Math.round(heldMib),
  contextMs: { p50: Number(percentile(times, 0.5).toFixed(1)), p95: Number(percentile(times, 0.95).toFixed(1)) },
  found: `${found} de ${asked.length}`,
};
console.log(JSON.stringify(result));
