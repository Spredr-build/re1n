// Words a letter or two away, without walking every key. The keys are kept sorted; the edit distance is computed one
// letter of the key at a time, and two keys that start the same share the rows of their common beginning. When every
// cell of a row is past the allowance, no key that starts that way can come back under it, so the whole run of keys
// with that beginning is skipped with a binary search. The answer is the same as comparing every key (the bench checks
// it); the work is about the keys that look like the word, not all of them. A sorted array stands in for an FST here.

/** The index over the dictionary's single-word keys. */
export function nearIndex(single) {
  const sorted = [...single].sort();
  const order = new Map(single.map((key, at) => [key, at]));
  return { sorted, order, all: new Set(single) };
}

// the first place after `from` whose key does not start with `prefix`
function pastPrefix(sorted, prefix, from) {
  const bound = `${prefix}￿`;
  let low = from;
  let high = sorted.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (sorted[middle] < bound) low = middle + 1;
    else high = middle;
  }
  return low;
}

// the first place whose key is at least `prefix`
function atLeast(sorted, prefix) {
  let low = 0;
  let high = sorted.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (sorted[middle] < prefix) low = middle + 1;
    else high = middle;
  }
  return low;
}

/** Keys within `most` edits of `term` (the term itself left out), in the dictionary's own order. */
export function typed(index, term, most) {
  const { sorted } = index;
  const width = term.length + 1;
  const rows = [Int32Array.from({ length: width }, (_, at) => at)];
  const found = [];
  let previous = '';
  let at = 0;
  while (at < sorted.length) {
    const key = sorted[at];
    const reach = Math.min(previous.length, key.length, rows.length - 1);
    let common = 0;
    while (common < reach && previous.charCodeAt(common) === key.charCodeAt(common)) common += 1;
    rows.length = common + 1;
    let cut = -1;
    for (let depth = common; depth < key.length; depth += 1) {
      const above = rows[depth];
      const row = new Int32Array(width);
      row[0] = depth + 1;
      let best = row[0];
      const letter = key.charCodeAt(depth);
      for (let column = 1; column < width; column += 1) {
        const cost = term.charCodeAt(column - 1) === letter ? 0 : 1;
        const value = Math.min(above[column] + 1, row[column - 1] + 1, above[column - 1] + cost);
        row[column] = value;
        if (value < best) best = value;
      }
      rows.push(row);
      if (best > most) { cut = depth + 1; break; }
    }
    if (cut > 0) {
      previous = key.slice(0, cut);
      at = pastPrefix(sorted, previous, at + 1);
      continue;
    }
    if (key !== term && rows[key.length][term.length] <= most) found.push(key);
    previous = key;
    at += 1;
  }
  return found.sort((left, right) => index.order.get(left) - index.order.get(right));
}

/** Keys sharing a beginning with `term`: the ones that start with it, and the ones it starts with (at least `shortest`
 * letters), in the dictionary's own order. */
export function sharing(index, term, shortest) {
  const { sorted, all } = index;
  const found = [];
  for (let at = atLeast(sorted, term); at < sorted.length && sorted[at].startsWith(term); at += 1) found.push(sorted[at]);
  for (let size = shortest; size < term.length; size += 1) if (all.has(term.slice(0, size))) found.push(term.slice(0, size));
  const unique = [...new Set(found)].filter((key) => key.length >= shortest);
  return unique.sort((left, right) => index.order.get(left) - index.order.get(right));
}
