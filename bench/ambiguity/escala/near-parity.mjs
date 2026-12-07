// The near search with the sorted index must answer exactly what walking every key answers. Two checks:
// 1. every request of the bench (dev and held-out), as written and with typos put into its words: the whole verdict,
//    with and without the index, must be the same;
// 2. 300 thousand made-up names: 3,000 words (keys with 0 to 3 edits, and strangers), each searched both ways.
//
//   node escala/near-parity.mjs

import { DOMAINS, seeded } from '../src/domains.mjs';
import { HELD_OUT } from '../src/held-out.mjs';
import { dictionaryOf, tablesOfRows } from '../src/dictionary.mjs';
import { link, judge } from '../src/resolve.mjs';
import { nearIndex, typed, sharing } from '../src/near.mjs';
import { within } from '../src/terms.mjs';

const random = seeded(5);
const LETTERS = 'abcdefghijklmnopqrstuvwxyz';
const letter = () => LETTERS[Math.floor(random() * LETTERS.length)];
function mutate(word, edits) {
  let out = word;
  for (let at = 0; at < edits; at += 1) {
    const place = Math.floor(random() * (out.length + 1));
    const kind = Math.floor(random() * 3);
    if (kind === 0) out = out.slice(0, place) + letter() + out.slice(place);
    else if (kind === 1 && out.length > 1) out = out.slice(0, place) + out.slice(place + 1);
    else out = out.slice(0, place) + letter() + out.slice(place + 1);
  }
  return out;
}
const withTypos = (text) => text.split(' ').map((word) => (word.length > 3 && random() < 0.4 ? mutate(word, 1 + Math.floor(random() * 2)) : word)).join(' ');

let checked = 0;
let different = 0;
for (const make of [...DOMAINS, ...HELD_OUT]) {
  const domain = make();
  const plain = dictionaryOf(tablesOfRows(domain.tables));
  const indexed = { ...plain, near: nearIndex(plain.single) };
  for (const request of domain.requests) {
    for (const text of [request.text, withTypos(request.text), withTypos(request.text), withTypos(request.text)]) {
      const one = JSON.stringify(judge(link(plain, text), plain), (key, value) => (value instanceof Set ? [...value] : value));
      const two = JSON.stringify(judge(link(indexed, text), indexed), (key, value) => (value instanceof Set ? [...value] : value));
      checked += 1;
      if (one !== two) { different += 1; console.log(`distinto: [${domain.name}] «${text}»`); }
    }
  }
}
console.log(`veredictos: ${checked} pedidos, ${different} distintos`);

const SYLLABLES = 'ma ri lo na ta ve ga so ce li ru da po mi ne xi ba fe co lu sa te vi do ra ni ge zu ca pe mo le ji ha ko fa bo cu se'.split(' ');
const name = () => Array.from({ length: 2 + Math.floor(random() * 3) }, () => SYLLABLES[Math.floor(random() * SYLLABLES.length)]).join('');
const keys = [...new Set(Array.from({ length: 300_000 }, name))];
const index = nearIndex(keys);
const allowance = (word) => (word.length <= 2 ? 0 : word.length <= 5 ? 1 : 2);
const words = Array.from({ length: 3000 }, (_, at) => (at % 5 === 4 ? Array.from({ length: 4 + Math.floor(random() * 6) }, letter).join('') : mutate(keys[Math.floor(random() * keys.length)], at % 4)));
let walked = 0;
let sorted = 0;
let mismatches = 0;
for (const word of words) {
  const most = allowance(word);
  let started = performance.now();
  const naive = most ? keys.filter((key) => key !== word && Math.abs(key.length - word.length) <= most && within(word, key, most)) : [];
  const naivePrefix = word.length >= 3 ? keys.filter((key) => key.length >= 3 && (key.startsWith(word) || word.startsWith(key))) : [];
  walked += performance.now() - started;
  started = performance.now();
  const fast = most ? typed(index, word, most) : [];
  const fastPrefix = word.length >= 3 ? sharing(index, word, 3) : [];
  sorted += performance.now() - started;
  if (naive.join('|') !== fast.join('|') || naivePrefix.join('|') !== fastPrefix.join('|')) {
    mismatches += 1;
    if (mismatches <= 5) console.log(`distinto: «${word}» · ${naive.length}/${fast.length} · ${naivePrefix.length}/${fastPrefix.length}`);
  }
}
console.log(`palabras: ${words.length} contra ${keys.length.toLocaleString('es')} llaves, ${mismatches} distintas · recorrer todo ${(1000 * walked / words.length).toFixed(0)} µs por palabra · índice ${(1000 * sorted / words.length).toFixed(0)} µs por palabra`);
