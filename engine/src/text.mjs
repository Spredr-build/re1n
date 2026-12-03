// Words as the search and the rule triggers read them: no accents, lower case, small words dropped, plurals folded.
// Spanish and English stop words, since Rein serves agents in both.

const STOP = new Set(('a al ante con de del el en es la las lo los me mi mis o para por que se si su sus un una uno y yo tu te le les como cual cuanto cuantos hay ya hace '
  + 'the a an and or of to in on for is are was were be it this that with as at by from my your our their do does how what which').split(' '));

export const plain = (text) => String(text).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** The words a text says, as the search compares them. */
export const words = (text) => plain(text).split(/[^a-z0-9]+/)
  .filter((word) => word && !STOP.has(word))
  .map((word) => (word.length > 4 && word.endsWith('es') ? word.slice(0, -2) : word.length > 3 && word.endsWith('s') ? word.slice(0, -1) : word));

/** Every word as written, small ones too: «¿Hay?» says «hay». */
export const tokens = (text) => plain(text).split(/[^a-z0-9]+/).filter(Boolean);
