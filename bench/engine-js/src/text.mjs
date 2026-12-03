// Words as the search and the rule triggers read them: no accents, lower case, small words dropped, plurals folded.
// Any script: words are runs of letters and digits in any alphabet; scripts written without spaces (Chinese, Japanese,
// Korean, Thai) are read as overlapping pairs of characters; code names are split where their case changes
// (`getUserName` says get, user, name). Spanish and English stop words, since Rein ships texts in both.

const STOP = new Set(('a al ante con de del el en es la las lo los me mi mis o para por que se si su sus un una uno y yo tu te le les como cual cuanto cuantos hay ya hace '
  + 'the a an and or of to in on for is are was were be it this that with as at by from my your our their do does how what which').split(' '));

const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}]/u;
const RUN = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}]+|[\p{L}\p{N}]+/gu;

export const plain = (text) => String(text).normalize('NFD').replace(/[̀-ͯ]/g, '').normalize('NFC').toLowerCase();

const pairs = (run) => (run.length < 2 ? [run] : Array.from({ length: run.length - 1 }, (_, index) => run.slice(index, index + 2)));
const fold = (word) => (word.length > 4 && word.endsWith('es') ? word.slice(0, -2) : word.length > 3 && word.endsWith('s') ? word.slice(0, -1) : word);
const runs = (text) => plain(String(text).replace(/(\p{Ll}|\p{N})(\p{Lu})/gu, '$1 $2')).match(RUN) ?? [];

/** The words a text says, as the search compares them. */
export const words = (text) => runs(text).flatMap((run) => (UNSPACED.test(run) ? pairs(run) : STOP.has(run) ? [] : [fold(run)]));

/** Every word as written, small ones too: «¿Hay?» says «hay». */
export const tokens = (text) => runs(text).flatMap((run) => (UNSPACED.test(run) ? pairs(run) : [run]));

/** About how many tokens a text costs a model: a character each in the unspaced scripts, four characters elsewhere. */
export function tokensOf(text) {
  const value = String(text);
  const unspaced = value.match(new RegExp(UNSPACED.source, 'gu'))?.length ?? 0;
  return Math.ceil(unspaced + (value.length - unspaced) / 4);
}
