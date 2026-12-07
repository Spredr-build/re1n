// One pass over the tickets: what Rein would do when the data is written. For every ticket it keeps where its line
// starts in the file, and each field the ladder reads as a small number (a code into that column's list of values),
// with how many tickets hold each value. Long text (subject, body) and identifiers (id, email) stay in the file.
// It writes the index next to the file, so the other measures open it instead of reading 5 GiB again.
//
//   node --max-old-space-size=8000 escala/build.mjs [--file=~/rein-datasets/escala-5gb/tickets.jsonl] [--rows=N]

import { closeSync, mkdirSync, openSync, readFileSync, readSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';

const argument = (name, fallback) => process.argv.find((one) => one.startsWith(`--${name}=`))?.split('=')[1] ?? fallback;
const FILE = argument('file', `${homedir()}/rein-datasets/escala-5gb/tickets.jsonl`).replace(/^~/, homedir());
const OUT = FILE.replace(/\.jsonl$/, '.index');
const LIMIT = Number(argument('rows', 'Infinity'));
const CODED = ['plant', 'team', 'agent', 'agent_role', 'agent_language', 'city', 'product', 'channel', 'status', 'priority', 'created', 'customer'];
const READ = 64 * 2 ** 20;

const manifest = JSON.parse(readFileSync(FILE.replace(/\.jsonl$/, '.manifest.json'), 'utf8'));
const rows = Math.min(manifest.rows, LIMIT);
const columns = CODED.map((name) => ({ name, codes: new Map(), values: [], counts: [], of: name === 'customer' ? new Uint32Array(rows) : new Uint16Array(rows) }));
const offsets = new Float64Array(rows + 1);
let peak = 0;
const sample = () => { peak = Math.max(peak, process.memoryUsage().rss); };

const started = performance.now();
const file = openSync(FILE, 'r');
const size = statSync(FILE).size;
const buffer = Buffer.allocUnsafe(READ);
let position = 0;
let carried = Buffer.alloc(0);
let row = 0;
let end = 0;
while (position < size && row < rows) {
  const read = readSync(file, buffer, 0, READ, position);
  const chunk = carried.length ? Buffer.concat([carried, buffer.subarray(0, read)]) : buffer.subarray(0, read);
  const chunkStart = position - carried.length;
  let lineStart = 0;
  for (let newline = chunk.indexOf(10, lineStart); newline !== -1 && row < rows; newline = chunk.indexOf(10, lineStart)) {
    const ticket = JSON.parse(chunk.toString('utf8', lineStart, newline));
    offsets[row] = chunkStart + lineStart;
    for (const column of columns) {
      const value = ticket[column.name];
      let code = column.codes.get(value);
      if (code === undefined) { code = column.values.length; column.codes.set(value, code); column.values.push(value); column.counts.push(0); }
      column.counts[code] += 1;
      column.of[row] = code;
    }
    row += 1;
    lineStart = newline + 1;
    end = chunkStart + lineStart;
  }
  carried = Buffer.from(chunk.subarray(lineStart));
  position += read;
  sample();
}
offsets[row] = end;
closeSync(file);
const passSeconds = (performance.now() - started) / 1000;
const bytesRead = end;

mkdirSync(OUT, { recursive: true });
const writeStarted = performance.now();
let indexBytes = 0;
const save = (name, data) => { writeFileSync(`${OUT}/${name}`, data); indexBytes += data.byteLength ?? Buffer.byteLength(data); };
save('offsets.bin', Buffer.from(offsets.buffer, 0, (row + 1) * 8));
for (const column of columns) {
  save(`${column.name}.codes.bin`, Buffer.from(column.of.buffer, 0, row * column.of.BYTES_PER_ELEMENT));
  save(`${column.name}.values.json`, JSON.stringify(column.values.map((value, code) => [value, column.counts[code]])));
}
const summary = {
  file: FILE,
  rows: row,
  gib: Number((bytesRead / 2 ** 30).toFixed(2)),
  passSeconds: Number(passSeconds.toFixed(1)),
  mibPerSecond: Math.round(bytesRead / 2 ** 20 / passSeconds),
  writeSeconds: Number(((performance.now() - writeStarted) / 1000).toFixed(1)),
  indexMib: Math.round(indexBytes / 2 ** 20),
  peakRssMib: Math.round(peak / 2 ** 20),
  distinct: Object.fromEntries(columns.map((column) => [column.name, column.values.length])),
};
save('summary.json', JSON.stringify(summary, null, 2));
console.log(JSON.stringify(summary, null, 2));
