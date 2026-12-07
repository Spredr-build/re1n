// Terms as the value dictionary compares them: no accents, lower case, code names split (`manufacturer_name`,
// `AssignsPilotToFlight`), plurals folded in English and Spanish (cities → city, which engine-js/src/text.mjs folds to
// «citi» while city stays «city»), and stop words dropped. Request words ("show", "list") are kept apart: they are not
// stop words, but nobody means a field by them.

const STOP = new Set(('a al ante con de del el en es la las lo los me mi mis o para por que se si su sus un una uno y yo tu te le les como cual '
  + 'the a an and or of to in on for is are was were be been it its this that these those with as at by from my your our their they them '
  + 'do does did how what which who whom whose there here i we you he she his her him not no than then so such also any some '
  + 'cuanto cuanta cuantos cuantas hay donde quien quienes algo pero solo tambien mas').split(' '));

const REQUEST = new Set(('show list give tell find display return get provide name names see want need know retrieve fetch '
  + 'muestra muestrame lista dame dime busca encuentra envia enviale manda mandale quiero necesito mensaje pausa').split(' '));

const QUANTIFIERS = new Set('all every each both either neither same common todos todas cada ambos mismo misma'.split(' '));

const RUN = /[\p{L}\p{N}]+/gu;

export const plain = (text) => String(text).normalize('NFD').replace(/[̀-ͯ]/g, '').normalize('NFC').toLowerCase();

// Light folding, English and Spanish: -ies → -y, -sses/-xes/-ches → drop -es, Spanish -les/-res/-nes/-des/-jes → drop
// -es (ciudades, flores, canciones; not suites), a plain -s; then -ing and -ed on long words, so air-conditioned meets
// Air Conditioning. A real stemmer per language (Snowball) would do this properly; this is enough to measure.
function fold(word) {
  if (word.length <= 3 || /\d/.test(word)) return word;
  let stem = word;
  if (stem.endsWith('ies') && stem.length > 4) stem = `${stem.slice(0, -3)}y`;
  else if (/(ss|x|ch|sh|z)es$/.test(stem)) stem = stem.slice(0, -2);
  else if (/[lrndj]es$/.test(stem) && stem.length > 5) stem = stem.slice(0, -2);
  else if (stem.endsWith('s') && !/(ss|us|is)$/.test(stem)) stem = stem.slice(0, -1);
  if (stem.length > 6 && stem.endsWith('ing')) stem = stem.slice(0, -3);
  else if (stem.length > 5 && stem.endsWith('ed') && !stem.endsWith('eed')) stem = stem.slice(0, -2);
  return stem;
}

const split = (text) => String(text).replace(/([a-z\d])([A-Z])/g, '$1 $2').replace(/([A-Z])([A-Z][a-z])/g, '$1 $2').replace(/_/g, ' ');

/** Every word as written, folded, with its kind: content, request, quantifier, stop. A single capital letter is a code
 * («planta A y B»), never the article or the conjunction it looks like. */
export function tokens(text) {
  return (split(text).match(RUN) ?? []).map((written) => {
    const raw = plain(written);
    const term = fold(raw);
    const code = written.length === 1 && /\p{Lu}/u.test(written);
    const kind = code ? 'content' : STOP.has(raw) ? 'stop' : QUANTIFIERS.has(raw) ? 'quantifier' : REQUEST.has(raw) || REQUEST.has(term) ? 'request' : 'content';
    return { raw, term, kind };
  });
}

/** The content terms of a name or a value, in order: what a dictionary key is made of. */
export const keyTerms = (text) => tokens(text).filter((token) => token.kind !== 'stop').map((token) => token.term);

/** Edit distance with a ceiling: stops as soon as every path is past `most`. */
export function within(left, right, most) {
  if (Math.abs(left.length - right.length) > most) return false;
  let previous = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let row = 1; row <= left.length; row += 1) {
    const current = [row];
    let best = row;
    for (let column = 1; column <= right.length; column += 1) {
      const cost = left[row - 1] === right[column - 1] ? 0 : 1;
      current[column] = Math.min(previous[column] + 1, current[column - 1] + 1, previous[column - 1] + cost);
      best = Math.min(best, current[column]);
    }
    if (best > most) return false;
    previous = current;
  }
  return previous[right.length] <= most;
}

/** How many letters a word may be off, as Lucene's AUTO: none up to 2 letters, one up to 5, two past that. */
export const allowance = (word) => (word.length <= 2 ? 0 : word.length <= 5 ? 1 : 2);
