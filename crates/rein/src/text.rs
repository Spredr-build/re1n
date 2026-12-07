//! Words as the search and the rule triggers read them: no accents, lower case, small words dropped, plurals folded.
//! Any script: scripts written without spaces (Chinese, Japanese, Korean, Thai) are read as overlapping pairs of
//! characters, and code names are split where their case changes (`getUserName` says get, user, name).

use regex::Regex;
use std::collections::HashSet;
use std::sync::LazyLock;
use unicode_normalization::UnicodeNormalization;

const STOP: &[&str] = &[
    "a", "al", "ante", "con", "de", "del", "el", "en", "es", "la", "las", "lo", "los", "me", "mi", "mis", "o", "para",
    "por", "que", "se", "si", "su", "sus", "un", "una", "uno", "y", "yo", "tu", "te", "le", "les", "como", "cual",
    "cuanto", "cuantos", "hay", "ya", "hace", "the", "an", "and", "or", "of", "to", "in", "on", "for", "is", "are",
    "was", "were", "be", "it", "this", "that", "with", "as", "at", "by", "from", "my", "your", "our", "their", "do",
    "does", "how", "what", "which",
];

const UNSPACED: &str = r"\p{Han}\p{Hiragana}\p{Katakana}\p{Hangul}\p{Thai}";

static STOP_WORDS: LazyLock<HashSet<&'static str>> = LazyLock::new(|| STOP.iter().copied().collect());
static UNSPACED_ONE: LazyLock<Regex> = LazyLock::new(|| Regex::new(&format!("^[{UNSPACED}]$")).expect("valid"));
static WORD_ONE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^[\p{L}\p{N}]$").expect("valid"));
static CASE_CHANGE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(\p{Ll}|\p{N})(\p{Lu})").expect("valid"));

/// What a character is to the search: written without spaces, part of a word, both (a Chinese character), or neither.
/// ASCII is answered without a regex; it is nearly all of most text.
#[derive(Clone, Copy)]
struct Kind {
    unspaced: bool,
    word: bool,
}

fn kind(c: char) -> Kind {
    if c.is_ascii() {
        return Kind { unspaced: false, word: c.is_ascii_alphanumeric() };
    }
    let mut buffer = [0; 4];
    let one = c.encode_utf8(&mut buffer);
    Kind { unspaced: UNSPACED_ONE.is_match(one), word: WORD_ONE.is_match(one) }
}

/// One run of a text, as `[unspaced]+|[letters and numbers]+` finds it, and whether it holds an unspaced character.
struct Run<'a> {
    text: &'a str,
    unspaced: bool,
}

/// The runs of an already plain text, in one pass.
fn runs_of(bare: &str) -> Vec<Run<'_>> {
    let mut runs = Vec::new();
    let mut chars = bare.char_indices().map(|(at, c)| (at, c, kind(c))).peekable();
    while let Some((start, c, first)) = chars.next() {
        if !first.unspaced && !first.word {
            continue;
        }
        let mut end = start + c.len_utf8();
        let mut unspaced = first.unspaced;
        while let Some(&(at, next, next_kind)) = chars.peek() {
            if if first.unspaced { !next_kind.unspaced } else { !next_kind.word } {
                break;
            }
            unspaced |= next_kind.unspaced;
            end = at + next.len_utf8();
            chars.next();
        }
        runs.push(Run { text: &bare[start..end], unspaced });
    }
    runs
}

/// The plain text a text's runs are read from: code names split where their case changes, then [`plain`].
fn bare(text: &str) -> String {
    plain(&CASE_CHANGE.replace_all(text, "$1 $2"))
}

/// Whitespace, as every measured version of Rein read it.
pub(crate) fn is_space(c: char) -> bool {
    matches!(
        c,
        '\t' | '\n' | '\u{0B}' | '\u{0C}' | '\r' | ' ' | '\u{A0}' | '\u{1680}' | '\u{2000}'
            ..='\u{200A}' | '\u{2028}' | '\u{2029}' | '\u{202F}' | '\u{205F}' | '\u{3000}' | '\u{FEFF}'
    )
}

pub(crate) const SPACE_CLASS: &str =
    r"\t\n\x0B\x0C\r \x{A0}\x{1680}\x{2000}-\x{200A}\x{2028}\x{2029}\x{202F}\x{205F}\x{3000}\x{FEFF}";

pub(crate) fn trim(text: &str) -> &str {
    text.trim_matches(is_space)
}

/// A text's length as JavaScript counts it, in UTF-16 units: the measured engine cut and budgeted by it.
pub(crate) fn length(text: &str) -> usize {
    text.encode_utf16().count()
}

/// Lower case with the accents of the Latin alphabet removed.
///
/// Only the stretches around non-ASCII characters are normalized. That is exact: combining marks attach to the
/// character before them, an ASCII character never composes with what precedes it, and it blocks what follows it from
/// composing with anything earlier.
pub fn plain(text: &str) -> String {
    if text.is_ascii() {
        return text.to_ascii_lowercase();
    }
    let mut bare = String::with_capacity(text.len());
    let mut rest = text;
    while !rest.is_empty() {
        let end = rest.char_indices().skip(1).find(|(_, c)| c.is_ascii()).map_or(rest.len(), |(at, _)| at);
        let (stretch, after) = rest.split_at(end);
        if stretch.is_ascii() {
            bare.push_str(stretch);
        } else {
            bare.extend(stretch.nfd().filter(|c| !('\u{300}'..='\u{36F}').contains(c)).nfc());
        }
        rest = after;
    }
    bare.to_lowercase()
}

fn pairs(run: &str, into: &mut Vec<String>) {
    let chars: Vec<char> = run.chars().collect();
    if chars.len() < 2 {
        into.push(run.to_owned());
    } else {
        into.extend(chars.windows(2).map(|pair| pair.iter().collect::<String>()));
    }
}

/// The letters after which a plural takes «es» (papel, ciudad, color, mes, reloj, ley in Spanish; box, buzz, match and
/// wish in English): an «e» left after them, once the «s» goes, is the plural's own.
const BEFORE_ES: &str = "lnrdsxzjy";

/// One word in the singular, as far as its end says: an «s» goes (not the second of «ss»), then an «e» left after the
/// letters a plural takes «es» after, and when that «e» followed an «s», the «s» too. A word and its plural are one
/// whether it took «s» or «es»: cliente and clientes, papel and papeles, match and matches, and a singular that ends in
/// «s» itself, status and statuses, país and países. A singular that ends the same way loses its «e» too (file and
/// files are both «fil», house and houses «hou»), and a few short words meet others (care and car); before, every
/// plural of a word ending in «e» missed it.
fn fold(word: &str) -> String {
    let length = |word: &str| if word.is_ascii() { word.len() } else { length(word) };
    let single = |word: &str| length(word) > 3 && word.ends_with('s') && !word.ends_with("ss");
    let mut folded = word;
    if single(folded) {
        folded = &folded[..folded.len() - 1];
    }
    if length(folded) > 3
        && let Some(stem) = folded.strip_suffix('e')
        && (stem.ends_with("ch") || stem.ends_with("sh") || stem.ends_with(|letter| BEFORE_ES.contains(letter)))
    {
        folded = if single(stem) { &stem[..stem.len() - 1] } else { stem };
    }
    folded.to_owned()
}

/// The words a text says, as the search compares them.
pub fn words(text: &str) -> Vec<String> {
    let bare = bare(text);
    let mut words = Vec::new();
    for run in runs_of(&bare) {
        if run.unspaced {
            pairs(run.text, &mut words);
        } else if !STOP_WORDS.contains(run.text) {
            words.push(fold(run.text));
        }
    }
    words
}

/// Every word as written, small ones too: «¿Hay?» says «hay».
pub fn tokens(text: &str) -> Vec<String> {
    let bare = bare(text);
    let mut tokens = Vec::new();
    for run in runs_of(&bare) {
        if run.unspaced {
            pairs(run.text, &mut tokens);
        } else {
            tokens.push(run.text.to_owned());
        }
    }
    tokens
}

/// About how many tokens a text costs a model: a character each in the unspaced scripts, four characters elsewhere.
pub fn tokens_of(text: &str) -> usize {
    if text.is_ascii() {
        return text.len().div_ceil(4);
    }
    let (mut unspaced, mut units) = (0, 0);
    for c in text.chars() {
        units += c.len_utf16();
        if !c.is_ascii() && kind(c).unspaced {
            unspaced += 1;
        }
    }
    unspaced + (units - unspaced).div_ceil(4)
}
