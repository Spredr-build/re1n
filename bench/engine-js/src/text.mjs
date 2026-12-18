// Words as the search and the rule triggers read them: lower case, in one Unicode form (NFC). Rein knows no language:
// it drops no word, folds no ending and keeps every mark a letter carries. Any script: words are runs of letters and
// digits in any alphabet; scripts written without spaces (Chinese, Japanese, Thai, Lao, Khmer, Myanmar; Korean too) are
// read as overlapping pairs of characters; code names are split where their case changes (`getUserName` says get,
// user, name). Until 11 December 2026 this engine dropped Spanish and English stop words, folded plurals and removed
// accents; every number measured before then is reproduced at commit 0758ed6.

const UNSPACED_CLASS = '\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}\\p{Script=Hangul}\\p{Script=Thai}\\p{Script=Lao}\\p{Script=Khmer}\\p{Script=Myanmar}';
const UNSPACED = new RegExp(`[${UNSPACED_CLASS}]`, 'u');
const RUN = new RegExp(`[${UNSPACED_CLASS}]+|[\\p{L}\\p{N}]+`, 'gu');

export const plain = (text) => String(text).normalize('NFC').toLowerCase();

const pairs = (run) => (run.length < 2 ? [run] : Array.from({ length: run.length - 1 }, (_, index) => run.slice(index, index + 2)));
const runs = (text) => plain(String(text).replace(/(\p{Ll}|\p{N})(\p{Lu})/gu, '$1 $2')).match(RUN) ?? [];

/** The words a text says, as the search compares them: every one, as written but in lower case. */
export const words = (text) => runs(text).flatMap((run) => (UNSPACED.test(run) ? pairs(run) : [run]));

/** The same as `words`, kept for callers of the measured API. */
export const tokens = words;

/** About how many tokens a text costs a model: a character each in the unspaced scripts, four characters elsewhere. */
export function tokensOf(text) {
  const value = String(text);
  const unspaced = value.match(new RegExp(UNSPACED.source, 'gu'))?.length ?? 0;
  return Math.ceil(unspaced + (value.length - unspaced) / 4);
}
