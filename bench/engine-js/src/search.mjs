// BM25 over anything: give it the items and how to read each one. Used over the pieces (with each file's compiled
// note and questions read alongside, so «the money back» finds «refund») and over the rules.

import { words } from './text.mjs';

export function bm25(items, textOf, { k1 = 1.2, b = 0.75 } = {}) {
  const docs = items.map((item) => words(textOf(item)));
  const df = new Map();
  for (const terms of docs) for (const term of new Set(terms)) df.set(term, (df.get(term) ?? 0) + 1);
  const average = docs.reduce((sum, terms) => sum + terms.length, 0) / Math.max(1, docs.length);
  const counts = docs.map((terms) => { const map = new Map(); for (const term of terms) map.set(term, (map.get(term) ?? 0) + 1); return map; });
  return (query, limit = 5) => {
    // each word of the query once: a log or a code pasted in it repeats its numbers and names
    const terms = new Set(words(query));
    return counts.map((count, index) => {
      let score = 0;
      for (const term of terms) {
        const frequency = count.get(term) ?? 0;
        if (!frequency) continue;
        const known = df.get(term) ?? 0;
        score += Math.log(1 + (docs.length - known + 0.5) / (known + 0.5)) * ((frequency * (k1 + 1)) / (frequency + k1 * (1 - b + (b * docs[index].length) / average)));
      }
      return { item: items[index], score };
    }).filter((one) => one.score > 0).sort((x, y) => y.score - x.score).slice(0, limit);
  };
}
