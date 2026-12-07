//! A word of a query the index does not have is read as the words it has one letter away, as a hurried hand types
//! them: one left out, one put in beside the same key or one next to it, one changed for a key next to it, or two side
//! by side swapped. «tpye» finds «type» instead of being dropped, and the task is told; «paso» does not find «caso»,
//! since «p» and «c» are far apart.
//!
//! Only a word some text says beside the rarest words of the query the index has, as many of them as it takes for
//! chance alone not to put them all in one text: a mistyped word of a request is one of the files' own, said with the
//! rest of the request. A real word the files do not have is one letter from others by chance («alta» from «atla»),
//! and those are seldom said beside it; read in its place, they would tell the task something false and pull up texts
//! about something else. When the rarest word is common too («annual», for «pzrameterized»), the next rarest is
//! asked for as well, and the next, until chance could not explain them all together.
//!
//! The keys are known only for the letters of a Latin keyboard. A word in other letters (Cyrillic, Greek, Arabic) is
//! mended with the letters the index's own words are written with in the same stretch of Unicode as it, a change or a
//! letter left out at any key: Rein knows no other keyboard, and the rule of the words beside it is what keeps a real
//! word from being read as another.

use std::collections::BTreeSet;

use super::{Bm25, place, take};

/// Words shorter than this are not mended: one letter away from a short word are too many others.
const MEND_FROM: usize = 4;
/// At most this many words are read in place of one, the ones most texts say first.
const MEND_MOST: usize = 4;
/// From this many texts on, two words said together by chance are told apart from two said together by meaning. In a
/// store of a few files every two words meet by chance, and a reading stands on the slip alone.
const CHANCE_FROM: usize = 1_000;
/// The letters a word of the Latin alphabet is mended with: the index keeps those words folded to these.
const LETTERS: &str = "abcdefghijklmnopqrstuvwxyz0123456789";
/// The keys of a keyboard, row by row; each row sits half a key to the right of the one above.
const ROWS: [&str; 4] = ["1234567890", "qwertyuiop", "asdfghjkl", "zxcvbnm"];
/// A letter is mended with the letters of the index in its stretch of Unicode: the code points that share all but the
/// last eight bits (Cyrillic is 0x400 to 0x4FF, Greek 0x370 to 0x3FF, Arabic 0x600 to 0x6FF).
const STRETCH_BITS: u32 = 8;

/// Where a key is: its row, and its place in the row; none for a letter no keyboard Rein knows has.
fn key(letter: char) -> Option<(usize, usize)> {
    ROWS.iter().enumerate().find_map(|(row, keys)| keys.chars().position(|key| key == letter).map(|place| (row, place)))
}

/// Whether two keys touch: side by side on a row, or on the row above or below, which sit half a key off. Two letters
/// whose keys Rein does not know might touch.
fn touching(one: char, other: char) -> bool {
    let (Some((row, place)), Some((other_row, other_place))) = (key(one), key(other)) else {
        return key(one).is_none() || key(other).is_none();
    };
    if other_row == row {
        place.abs_diff(other_place) == 1
    } else if other_row + 1 == row {
        other_place == place || other_place == place + 1
    } else if row + 1 == other_row {
        other_place + 1 == place || other_place == place
    } else {
        false
    }
}

/// Whether the letter at `at` of a typed word is one a hurried hand puts in: the same key as a letter beside it
/// pressed twice, or one next to it.
fn put_in(typed: &[char], at: usize) -> bool {
    [at.checked_sub(1), Some(at + 1)]
        .into_iter()
        .flatten()
        .filter_map(|other| typed.get(other))
        .any(|&other| other == typed[at] || touching(other, typed[at]))
}

/// Where the reading of a word's postings stands: how far into them, and the last text read there.
pub(super) struct Reading<'a> {
    word: usize,
    list: &'a [u8],
    there: usize,
    before: usize,
    reached: Option<usize>,
    /// How many times the text reached says the word.
    pub(super) times: u64,
}

/// A word of a query the index does not have, and the words it has one letter away, searched in its place.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Mended {
    pub said: String,
    pub read: Vec<String>,
}

impl Bm25 {
    /// The words the index has one letter away from `term`, which it does not have, and that some text says beside
    /// enough of the words `beside`, the query's others rarest first; none for a short word, or one with a letter no
    /// word of the index has.
    pub(super) fn near(&self, term: &str, beside: &[usize]) -> Vec<usize> {
        let typed: Vec<char> = term.chars().collect();
        let letters = self.letters_for(&typed);
        if typed.len() < MEND_FROM || !typed.iter().all(|letter| letters.contains(letter)) {
            return Vec::new();
        }
        let mut found: Vec<usize> = Vec::new();
        let mut candidate: Vec<char> = Vec::with_capacity(typed.len() + 1);
        let mut spelled = String::with_capacity(term.len() + 4);
        let mut look = |candidate: &[char]| {
            spelled.clear();
            spelled.extend(candidate);
            if let Some(word) = self.find(&spelled)
                && !found.contains(&word)
            {
                found.push(word);
            }
        };
        for at in 0..typed.len() {
            if at + 1 < typed.len() {
                candidate.clear();
                candidate.extend_from_slice(&typed);
                candidate.swap(at, at + 1);
                look(&candidate);
            }
            if put_in(&typed, at) {
                candidate.clear();
                candidate.extend_from_slice(&typed[..at]);
                candidate.extend_from_slice(&typed[at + 1..]);
                look(&candidate);
            }
            for &letter in &letters {
                if letter != typed[at] && touching(letter, typed[at]) {
                    candidate.clear();
                    candidate.extend_from_slice(&typed);
                    candidate[at] = letter;
                    look(&candidate);
                }
            }
        }
        for at in 0..=typed.len() {
            for &letter in &letters {
                candidate.clear();
                candidate.extend_from_slice(&typed[..at]);
                candidate.push(letter);
                candidate.extend_from_slice(&typed[at..]);
                look(&candidate);
            }
        }
        found.sort_by_key(|&word| (std::cmp::Reverse(self.known[word]), word));
        found
            .into_iter()
            .filter(|&word| self.witnesses(word, beside).is_some_and(|witnesses| self.together(word, &witnesses)))
            .take(MEND_MOST)
            .collect()
    }

    /// The letters a typed word is mended with: a word of the Latin alphabet with that alphabet's, as the index folds
    /// it; any other with the letters of the index's words in the stretches of Unicode of its own letters, and the
    /// digits.
    fn letters_for(&self, typed: &[char]) -> Vec<char> {
        if typed.iter().all(|letter| LETTERS.contains(*letter)) {
            return LETTERS.chars().collect();
        }
        let stretch = |letter: char| u32::from(letter) >> STRETCH_BITS;
        let index = self.letters.get_or_init(|| {
            let letters: BTreeSet<char> = self.vocabulary.chars().filter(|letter| !letter.is_ascii()).collect();
            letters.into_iter().collect()
        });
        let mut letters: Vec<char> = LETTERS.chars().filter(char::is_ascii_digit).collect();
        letters
            .extend(index.iter().copied().filter(|&letter| typed.iter().any(|&own| stretch(own) == stretch(letter))));
        letters
    }

    /// The words of the request a word one letter away must be said beside: the rarest first, as many as it takes for
    /// chance alone not to put them all in one text (the texts each says, multiplied as shares of all, under one
    /// text). In a store of a few texts every two words meet by chance, so the rarest alone, and the reading stands on
    /// the slip. None when even all of them could be together by chance: then they say nothing of the word.
    fn witnesses(&self, word: usize, beside: &[usize]) -> Option<Vec<usize>> {
        let others = beside.iter().copied().filter(|&other| other != word);
        let texts = self.lengths.len();
        if texts < CHANCE_FROM {
            return Some(others.take(1).collect());
        }
        let total = texts as f64;
        let mut expected = f64::from(self.known[word]);
        let mut witnesses = Vec::new();
        for other in others {
            if expected < 1.0 {
                break;
            }
            expected *= f64::from(self.known[other]) / total;
            witnesses.push(other);
        }
        (witnesses.is_empty() || expected < 1.0).then_some(witnesses)
    }

    /// Whether some text says the word and every one of `others`. Each word's texts are read in order, and each jumps
    /// from its last waypoint before the furthest text another has reached: two words seldom together cost a few jumps
    /// each, not all their postings.
    pub(super) fn together(&self, word: usize, others: &[usize]) -> bool {
        let mut readings: Vec<Reading<'_>> =
            std::iter::once(word).chain(others.iter().copied()).map(|one| self.reading(one)).collect();
        // the rarest first: it moves the least, and ends soonest
        readings.sort_unstable_by_key(|reading| (self.known[reading.word], reading.word));
        let mut text = 0;
        'texts: loop {
            for reading in &mut readings {
                let Some(reached) = self.seek(reading, text) else { return false };
                if reached > text {
                    text = reached;
                    continue 'texts;
                }
            }
            return true;
        }
    }

    /// A word's postings, to be read from their start.
    pub(super) fn reading(&self, word: usize) -> Reading<'_> {
        Reading { word, list: self.postings_of(word), there: 0, before: 0, reached: None, times: 0 }
    }

    /// The first text from `text` on that a word's postings say, read on from where they stand: none when they end
    /// before it.
    pub(super) fn seek(&self, reading: &mut Reading<'_>, text: usize) -> Option<usize> {
        if reading.reached.is_some_and(|read| read >= text) {
            return reading.reached;
        }
        let (point, passed) = self.start(reading.word, text);
        if point > reading.there {
            (reading.there, reading.before, reading.reached) = (point, passed as usize, None);
        }
        while reading.reached.is_none_or(|read| read < text) {
            if reading.there >= reading.list.len() {
                return None;
            }
            let head = take(reading.list, &mut reading.there);
            reading.before += place(head >> 1);
            reading.times = if head & 1 == 1 { take(reading.list, &mut reading.there) } else { 1 };
            reading.reached = Some(reading.before);
        }
        reading.reached
    }

    /// A word of the index as it is written there.
    pub(super) fn word(&self, word: usize) -> &str {
        &self.vocabulary[self.bounds[word] as usize..self.bounds[word + 1] as usize]
    }
}

#[cfg(test)]
mod tests {
    use super::Bm25;

    #[test]
    fn reads_a_word_one_letter_away() {
        let search = Bm25::new(["the type of a thing", "a tape to count", "nothing alike"]);
        let words = |term: &str| {
            search.near(term, &[]).into_iter().map(|word| search.word(word).to_owned()).collect::<Vec<_>>()
        };
        assert_eq!(words("tpye"), ["type"]);
        assert_eq!(words("typpe"), ["type"]);
        assert_eq!(words("typ"), Vec::<String>::new());
        assert_eq!(words("tyoe"), ["type"]);
        assert!(words("cuont").contains(&"count".to_owned()));
    }

    #[test]
    fn reads_a_word_only_beside_the_rest_of_the_request() {
        let search = Bm25::new(["the type of a thing", "a tape to count", "nothing alike"]);
        let words = |term: &str, beside: &str| {
            let beside: Vec<usize> = search.find(beside).into_iter().collect();
            search.near(term, &beside).into_iter().map(|word| search.word(word).to_owned()).collect::<Vec<_>>()
        };
        assert_eq!(words("tpye", "thing"), ["type"]);
        assert_eq!(words("tpye", "count"), Vec::<String>::new());
    }

    #[test]
    fn reads_only_the_slips_of_a_hurried_hand() {
        let search = Bm25::new(["a cart of the thing", "the step to walk"]);
        let words = |term: &str| {
            search.near(term, &[]).into_iter().map(|word| search.word(word).to_owned()).collect::<Vec<_>>()
        };
        // «p» and «c» are far apart: «part» is not «cart» mistyped
        assert_eq!(words("part"), Vec::<String>::new());
        // «x» is next to «c», and «ccart» presses it twice
        assert_eq!(words("xart"), ["cart"]);
        assert_eq!(words("ccart"), ["cart"]);
        // a letter left out may be any
        assert_eq!(words("thng"), ["thing"]);
        // a letter put in far from its neighbours is not a slip
        assert_eq!(words("stepq"), Vec::<String>::new());
    }

    #[test]
    fn reads_a_slip_beside_as_many_words_as_chance_cannot_explain() {
        // 2,000 texts: «parameterized» in 100, «annual» in 100 that half meet it, «growth» in 30 where both are
        let texts: Vec<String> = (0..2_000)
            .map(|at| {
                let mut text = String::from("filler");
                for (word, from, to) in [("parameterized", 0, 100), ("annual", 50, 150), ("growth", 60, 90)] {
                    if (from..to).contains(&at) {
                        text = format!("{text} {word}");
                    }
                }
                text
            })
            .collect();
        let search = Bm25::new(texts.iter().map(String::as_str));
        let words = |term: &str, beside: &[&str]| {
            let mut beside: Vec<usize> = beside.iter().filter_map(|word| search.find(word)).collect();
            beside.sort_unstable_by_key(|&word| search.known[word]);
            search.near(term, &beside).into_iter().map(|word| search.word(word).to_owned()).collect::<Vec<_>>()
        };
        // 100 texts and 100 of 2,000 meet five times by chance: together they say nothing
        assert_eq!(words("pzrameterized", &["annual"]), Vec::<String>::new());
        // with «growth» too, chance would put the three in one text a tenth of the time
        assert_eq!(words("pzrameterized", &["annual", "growth"]), ["parameterized"]);
    }

    #[test]
    fn finds_two_words_together_past_the_waypoints() {
        let texts: Vec<String> = (0..20_000)
            .map(|at| {
                let side = if at % 2 == 0 { "even" } else { "odd" };
                let rare = match at {
                    9_000 => " unique",
                    15_001 => " lonely",
                    _ => "",
                };
                format!("common {side}{rare}")
            })
            .collect();
        let search = Bm25::new(texts.iter().map(String::as_str));
        let word = |term: &str| search.find(term).expect("an indexed word");
        assert!(search.together(word("common"), &[word("unique")]));
        assert!(search.together(word("even"), &[word("unique")]));
        assert!(search.together(word("lonely"), &[word("odd")]));
        assert!(!search.together(word("lonely"), &[word("even")]));
        assert!(!search.together(word("unique"), &[word("lonely")]));
        assert!(!search.together(word("even"), &[word("odd")]));
        assert!(search.together(word("unique"), &[word("common"), word("even")]));
        assert!(!search.together(word("unique"), &[word("common"), word("odd")]));
        assert!(search.together(word("odd"), &[word("lonely"), word("common")]));
    }
}
