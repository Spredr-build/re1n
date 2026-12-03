//! Words as the search and the rule triggers read them: no accents, lower case, small words dropped, plurals folded.
//! Any script: scripts written without spaces (Chinese, Japanese, Korean, Thai) are read as overlapping pairs of
//! characters, and code names are split where their case changes (`getUserName` says get, user, name).

use regex::Regex;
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

static UNSPACED_CHAR: LazyLock<Regex> = LazyLock::new(|| Regex::new(&format!("[{UNSPACED}]")).expect("valid"));
static RUN: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(&format!(r"[{UNSPACED}]+|[\p{{L}}\p{{N}}]+")).expect("valid"));
static CASE_CHANGE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(\p{Ll}|\p{N})(\p{Lu})").expect("valid"));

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
pub fn plain(text: &str) -> String {
    let bare: String = text.nfd().filter(|c| !('\u{300}'..='\u{36F}').contains(c)).collect();
    bare.nfc().collect::<String>().to_lowercase()
}

fn runs(text: &str) -> Vec<String> {
    let split = CASE_CHANGE.replace_all(text, "$1 $2");
    RUN.find_iter(&plain(&split)).map(|run| run.as_str().to_owned()).collect()
}

fn pairs(run: &str) -> Vec<String> {
    let chars: Vec<char> = run.chars().collect();
    if chars.len() < 2 {
        return vec![run.to_owned()];
    }
    chars.windows(2).map(|pair| pair.iter().collect()).collect()
}

fn fold(word: String) -> String {
    let length = length(&word);
    if length > 4 && word.ends_with("es") {
        word[..word.len() - 2].to_owned()
    } else if length > 3 && word.ends_with('s') {
        word[..word.len() - 1].to_owned()
    } else {
        word
    }
}

/// The words a text says, as the search compares them.
pub fn words(text: &str) -> Vec<String> {
    runs(text)
        .into_iter()
        .flat_map(|run| {
            if UNSPACED_CHAR.is_match(&run) {
                pairs(&run)
            } else if STOP.contains(&run.as_str()) {
                Vec::new()
            } else {
                vec![fold(run)]
            }
        })
        .collect()
}

/// Every word as written, small ones too: «¿Hay?» says «hay».
pub fn tokens(text: &str) -> Vec<String> {
    runs(text).into_iter().flat_map(|run| if UNSPACED_CHAR.is_match(&run) { pairs(&run) } else { vec![run] }).collect()
}

/// About how many tokens a text costs a model: a character each in the unspaced scripts, four characters elsewhere.
pub fn tokens_of(text: &str) -> usize {
    let unspaced = UNSPACED_CHAR.find_iter(text).count();
    let rest = length(text) - unspaced;
    unspaced + rest.div_ceil(4)
}
