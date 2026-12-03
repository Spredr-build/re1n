// How much of each LongBench v2 context Rein 0.1 could never show (PREREGISTRO-lb2-rein2.md): its chunker left blocks
// with no blank lines as one piece, and a piece was cut at 900 characters when shown. Measured over the 90 questions,
// against the frozen 0.1 chunker and the current one. No API.
//   node lb2/hidden.mjs   → lb2/hidden.json

import { readFileSync, writeFileSync } from 'node:fs';
import { chunk as chunkV1 } from './chunk-v1.mjs';
import { chunk } from '../../engine/src/chunk.mjs';

const HERE = new URL('.', import.meta.url).pathname;
const SHOWN = 900;
const PART = 10_000;
const data = JSON.parse(readFileSync(`${HERE}data/data.json`, 'utf8'));
const ids = new Set(JSON.parse(readFileSync(`${HERE}sample.json`, 'utf8')).ids);
function partsOf(item) {
  const parts = [];
  let rest = item.context;
  while (rest.length) { let cut = Math.min(PART, rest.length); if (cut < rest.length) { const at = rest.lastIndexOf('\n', cut); if (at > PART * 0.5) cut = at; } parts.push(rest.slice(0, cut)); rest = rest.slice(cut); }
  return parts.map((text, index) => ({ path: `context/part-${index + 1}`, text: `# Part ${index + 1} of ${parts.length}\n\n${text}` }));
}
// per kind of context, the share of all its characters (not the mean of each question's share)
const hidden = (pieces) => pieces.reduce((sum, piece) => sum + Math.max(0, piece.text.length - SHOWN), 0);
const total = (pieces) => pieces.reduce((sum, piece) => sum + piece.text.length, 0);
const byDomain = new Map();
for (const item of data.filter((one) => ids.has(one._id))) {
  const docs = partsOf(item);
  const one = byDomain.get(item.domain) ?? { v1: [0, 0], v2: [0, 0], questions: 0 };
  const old = chunkV1(docs), now = chunk(docs);
  one.v1 = [one.v1[0] + hidden(old), one.v1[1] + total(old)];
  one.v2 = [one.v2[0] + hidden(now), one.v2[1] + total(now)];
  one.questions += 1;
  byDomain.set(item.domain, one);
}
const out = [...byDomain.entries()].map(([domain, one]) => ({ domain, v1: one.v1[0] / one.v1[1], v2: one.v2[0] / one.v2[1], questions: one.questions })).sort((a, b) => b.v1 - a.v1);
writeFileSync(`${HERE}hidden.json`, JSON.stringify(out, null, 2));
for (const row of out) console.log(row.domain.padEnd(36), `0.1 ${(100 * row.v1).toFixed(1)} %`.padEnd(12), `0.2 ${(100 * row.v2).toFixed(1)} %`);
