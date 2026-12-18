//! A word of a query the index does not have is read as the words it has one letter away: one left out, one put in,
//! one changed for another, or two side by side swapped. «tpye» finds «type» instead of being dropped, and the task is
//! told. Rein knows no keyboard and no alphabet: a word is mended with the letters the index's own words are written
//! with, in the same stretches of Unicode as its own (Latin, Cyrillic, Greek, Arabic alike).
//!
//! Only a word some text says beside the rarest words of the query the index has, as many of them as it takes for
//! chance alone not to put them all in one text: a mistyped word of a request is one of the files' own, said with the
//! rest of the request. A real word the files do not have is one letter from others by chance («paso» from «caso»),
//! and those are seldom said beside it; read in its place, they would tell the task something false and pull up texts
//! about something else. When the rarest word is common too («annual», for «pzrameterized»), the next rarest is
//! asked for as well, and the next, until chance could not explain them all together.

use std::borrow::Cow;
use std::collections::BTreeSet;

use super::{Bm25, place, take};

/// Words shorter than this are not mended: one letter away from a short word are too many others.
const MEND_FROM: usize = 4;
/// At most this many words are read in place of one, the ones most texts say first.
const MEND_MOST: usize = 4;
/// From this many texts on, two words said together by chance are told apart from two said together by meaning. In a
/// store of a few files every two words meet by chance, and a reading stands on the slip alone.
const CHANCE_FROM: usize = 1_000;
/// A letter is mended with the letters of the index in its stretch of Unicode: the code points that share all but the
/// last eight bits (Cyrillic is 0x400 to 0x4FF, Greek 0x370 to 0x3FF, Arabic 0x600 to 0x6FF).
const STRETCH_BITS: u32 = 8;

/// Where the reading of a word's postings stands: how far into them, and the last text read there.
pub(super) struct Reading<'a> {
    word: usize,
    list: Cow<'a, [u8]>,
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
    /// enough of the words `beside`, the query's others rarest first; none for a short word. A letter no word of the
    /// index has can still be the one put in.
    pub(super) fn near(&self, term: &str, beside: &[usize]) -> Vec<usize> {
        let typed: Vec<char> = term.chars().collect();
        if typed.len() < MEND_FROM {
            return Vec::new();
        }
        let letters = self.letters_for(&typed);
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
            candidate.clear();
            candidate.extend_from_slice(&typed[..at]);
            candidate.extend_from_slice(&typed[at + 1..]);
            look(&candidate);
            for &letter in &letters {
                if letter != typed[at] {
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
        found.sort_by_key(|&word| (std::cmp::Reverse(self.known.get(word)), word));
        found
            .into_iter()
            .filter(|&word| self.witnesses(word, beside).is_some_and(|witnesses| self.together(word, &witnesses)))
            .take(MEND_MOST)
            .collect()
    }

    /// The letters a typed word is mended with: the ones the index's words are written with, in the stretches of
    /// Unicode of its own letters.
    fn letters_for(&self, typed: &[char]) -> Vec<char> {
        let stretch = |letter: char| u32::from(letter) >> STRETCH_BITS;
        let index = self.letters.get_or_init(|| {
            let vocabulary = self.vocabulary.text(0..self.vocabulary.len());
            let letters: BTreeSet<char> = vocabulary.chars().collect();
            letters.into_iter().collect()
        });
        index.iter().copied().filter(|&letter| typed.iter().any(|&own| stretch(own) == stretch(letter))).collect()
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
        let mut expected = f64::from(self.known.get(word));
        let mut witnesses = Vec::new();
        for other in others {
            if expected < 1.0 {
                break;
            }
            expected *= f64::from(self.known.get(other)) / total;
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
        readings.sort_unstable_by_key(|reading| (self.known.get(reading.word), reading.word));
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
            let head = take(&reading.list, &mut reading.there);
            reading.before += place(head >> 1);
            reading.times = if head & 1 == 1 { take(&reading.list, &mut reading.there) } else { 1 };
            reading.reached = Some(reading.before);
        }
        reading.reached
    }
}

#[cfg(test)]
mod tests {
    use super::Bm25;

    #[test]
    fn reads_a_word_one_letter_away() {
        let search = Bm25::new(["the type of a thing", "a tape to count", "nothing alike"]);
        let words = |term: &str| {
            search.near(term, &[]).into_iter().map(|word| search.word(word).into_owned()).collect::<Vec<_>>()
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
            search.near(term, &beside).into_iter().map(|word| search.word(word).into_owned()).collect::<Vec<_>>()
        };
        assert_eq!(words("tpye", "thing"), ["type"]);
        assert_eq!(words("tpye", "count"), Vec::<String>::new());
    }

    #[test]
    fn reads_any_slip_of_one_letter_in_any_alphabet() {
        let search = Bm25::new(["a cart of the thing", "the step to walk", "ёлка и собака"]);
        let words = |term: &str| {
            search.near(term, &[]).into_iter().map(|word| search.word(word).into_owned()).collect::<Vec<_>>()
        };
        // no keyboard: any letter changed, put in or left out
        assert_eq!(words("part"), ["cart"]);
        assert_eq!(words("ccart"), ["cart"]);
        assert_eq!(words("thng"), ["thing"]);
        assert_eq!(words("stepq"), ["step"]);
        // any alphabet, and a mark is a letter of its own: «елка» is «ёлка» one letter away
        assert_eq!(words("собвка"), ["собака"]);
        assert_eq!(words("елка"), ["ёлка"]);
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
            beside.sort_unstable_by_key(|&word| search.known.get(word));
            search.near(term, &beside).into_iter().map(|word| search.word(word).into_owned()).collect::<Vec<_>>()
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
