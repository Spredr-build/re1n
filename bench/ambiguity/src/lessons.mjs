// Rein-L's side of the ladder: what a person confirmed a word means («eng» is the Engineering team), kept as a lesson.
// With validity, a lesson is used only while its target is still in the data; once the target is gone (Ana Ruiz left,
// plant AB closed) it is expired, and the word is asked again: never acted on, never dropped. A correction after the fact
// («no, I meant the Sales Executives») replaces it. Without validity, a lesson holds until it is corrected.

import { meaningOf } from './resolve.mjs';

/** Every meaning the data holds now, to check a lesson against. */
export function present(dictionary) {
  const meanings = new Set();
  for (const targets of dictionary.entries.values()) for (const target of targets) if (target.fit === 'full') meanings.add(meaningOf(target));
  return meanings;
}

/** A person's lessons. `validity` says whether a lesson whose target left the data is set aside. */
export function lessons({ validity = true } = {}) {
  const book = new Map();
  return {
    learn(key, targets, at) { book.set(key, { targets, at }); },
    /** The aliases to use against the data as it is now, and the keys whose target is gone. */
    view(meanings) {
      const aliases = new Map();
      const expired = new Set();
      for (const [key, lesson] of book) {
        if (!validity || lesson.targets.every((target) => meanings.has(meaningOf(target)))) aliases.set(key, lesson.targets);
        else expired.add(key);
      }
      return { aliases, expired };
    },
    get size() { return book.size; },
  };
}
