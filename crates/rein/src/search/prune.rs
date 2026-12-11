//! Scoring only some of the matches. Every text that says a word of a query is scored, and the texts that say one
//! grow with the store: at 5.6 GiB of Wikipedia a query scored 376,000 pieces to show a few dozen. `Search::Adaptive`
//! reads whole the words at most 1 % of the texts say, then, whole as well, every other word none of the texts found
//! says and that alone can bring a text up to `cover` of the best one found: the part of a request only common words
//! say still finds the texts that say it, as a pick's coverage asks (`Options::cover`), and a word like «with» does not
//! bring every text. The texts found are scored as reading every word scores them, to the last bit. A query with no
//! rare word, or with a word read by meaning, is read whole as `Every` reads it.

use super::{Bm25, Hit, Matches, Query, Term, WORDS_TOLD, order, part, place, small, take};
use std::borrow::Cow;
use std::collections::HashSet;
use std::sync::atomic::{AtomicU64, Ordering};

/// The words at most this share of the texts say are read whole.
const RARE_SHARE: f64 = 0.01;
/// A word is read whole for the texts found when it has at most this many postings for each of them; past it, it skips
/// to each by its waypoints.
const SEEK_FROM: usize = 32;

/// How a pick searches.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Search {
    /// Every text that says a word of the query is scored.
    #[default]
    Every,
    /// Only the texts the rare words find, and the ones the words they leave unsaid find.
    Adaptive,
}

impl std::str::FromStr for Search {
    type Err = String;

    fn from_str(name: &str) -> Result<Self, String> {
        [("every", Self::Every), ("adaptive", Self::Adaptive)]
            .into_iter()
            .find_map(|(known, search)| (known == name).then_some(search))
            .ok_or_else(|| format!("no search «{name}»: every or adaptive"))
    }
}

/// What the searches since the last call cost: the texts given a score, the postings read, and the searches asked to
/// find only some matches that read every word in the end.
#[derive(Clone, Copy, Debug, Default)]
pub struct Effort {
    pub scored: u64,
    pub postings: u64,
    pub fallbacks: u64,
}

static SCORED: AtomicU64 = AtomicU64::new(0);
static POSTINGS: AtomicU64 = AtomicU64::new(0);
static FALLBACKS: AtomicU64 = AtomicU64::new(0);

/// What the searches cost since the last call, for a harness that measures them.
pub fn effort() -> Effort {
    Effort {
        scored: SCORED.swap(0, Ordering::Relaxed),
        postings: POSTINGS.swap(0, Ordering::Relaxed),
        fallbacks: FALLBACKS.swap(0, Ordering::Relaxed),
    }
}

fn wide(value: usize) -> u64 {
    u64::try_from(value).unwrap_or(u64::MAX)
}

pub(super) fn count(scored: usize, postings: usize) {
    SCORED.fetch_add(wide(scored), Ordering::Relaxed);
    POSTINGS.fetch_add(wide(postings), Ordering::Relaxed);
}

/// A word of the query, by its place, with the words of the index read for it.
struct Asked {
    place: usize,
    terms: Vec<usize>,
    texts: usize,
    /// The most it adds to a text.
    bound: f64,
}

/// A word's postings read forward to the texts asked, skipping by its waypoints.
struct Cursor<'a> {
    list: Cow<'a, [u8]>,
    points: Cow<'a, [(u32, u32)]>,
    /// The first waypoint not passed.
    point: usize,
    at: usize,
    text: usize,
    times: u64,
    /// Whether `text` is a posting read, not the text before a waypoint.
    on: bool,
    read: usize,
}

impl Cursor<'_> {
    /// How many times the text says the word, if it does. The texts asked go up.
    fn seek(&mut self, wanted: usize) -> Option<u64> {
        if self.on && self.text >= wanted {
            return (self.text == wanted).then_some(self.times);
        }
        let ahead = self.points[self.point..].partition_point(|&(_, before)| (before as usize) < wanted);
        if ahead > 0 {
            self.point += ahead;
            let (offset, before) = self.points[self.point - 1];
            if offset as usize > self.at {
                (self.at, self.text, self.on) = (offset as usize, before as usize, false);
            }
        }
        while self.at < self.list.len() {
            let head = take(&self.list, &mut self.at);
            self.text += place(head >> 1);
            self.times = if head & 1 == 1 { take(&self.list, &mut self.at) } else { 1 };
            (self.on, self.read) = (true, self.read + 1);
            if self.text >= wanted {
                return (self.text == wanted).then_some(self.times);
            }
        }
        (self.text, self.on) = (usize::MAX, true);
        None
    }
}

impl Bm25 {
    /// The matches a pick reads, found the way `search` says. `skip` is the texts it leaves out, and `cover` the share
    /// of the best a text must score to cover a word.
    pub(crate) fn matches_by(&self, query: &str, search: Search, skip: &HashSet<usize>, cover: f64) -> Matches<'_> {
        if search == Search::Every {
            return self.matches(query);
        }
        self.adaptive(query, skip, cover).unwrap_or_else(|| {
            FALLBACKS.fetch_add(1, Ordering::Relaxed);
            self.matches(query)
        })
    }

    /// The words of the query by how many texts say them, fewest first, each with the most it adds to a text.
    fn places(&self, query: &Query) -> Vec<Asked> {
        let mut places: Vec<Asked> = Vec::new();
        // the words read for one word of the query come one after another
        for (at, term) in query.terms.iter().enumerate() {
            if places.last().is_none_or(|last| last.place != term.place) {
                places.push(Asked { place: term.place, terms: Vec::new(), texts: 0, bound: 0.0 });
            }
            if let Some(last) = places.last_mut() {
                last.terms.push(at);
                last.texts += self.known.get(term.word) as usize;
                last.bound += term.rarity * self.peak(term.word);
            }
        }
        places.sort_by_key(|one| (one.texts, one.place));
        places
    }

    /// The matches found from the rarest words, or `None` when the query has no rare word or a word read by meaning.
    fn adaptive(&self, query: &str, skip: &HashSet<usize>, cover: f64) -> Option<Matches<'_>> {
        let query = self.terms(query);
        if !query.open.is_empty() {
            return None;
        }
        let places = self.places(&query);
        let rare = |one: &&Asked| one.texts as f64 <= RARE_SHARE * self.lengths.len() as f64;
        if places.first().is_none_or(|first| !rare(&first)) {
            return None;
        }
        let (mut scores, mut said) = self.tables();
        let mut touched: Vec<u32> = Vec::new();
        let (mut reading, mut walked) = (Vec::new(), 0);
        for one in places.iter().take_while(rare) {
            self.read(one, &query.terms, &mut scores, &mut said, &mut touched);
            walked += one.texts;
            reading.push(one.place);
        }
        touched.sort_unstable();
        // the words none of the texts found says, read whole as well when they alone can reach the share of the best
        // text found (at least what it scores so far) that covering a word asks
        let best = touched
            .iter()
            .map(|&text| text as usize)
            .filter(|text| !skip.contains(text))
            .map(|text| scores[text])
            .fold(0.0, f64::max);
        let unsaid: Vec<&Asked> = places
            .iter()
            .filter(|one| !reading.contains(&one.place) && one.bound >= cover * best)
            .filter(|one| {
                let (says, read) = self.says_any(one, &query.terms, &touched);
                walked += read;
                !says
            })
            .collect();
        for one in unsaid {
            self.read(one, &query.terms, &mut scores, &mut said, &mut touched);
            walked += one.texts;
            reading.push(one.place);
        }
        touched.sort_unstable();
        let mut read_whole = vec![false; places.iter().map(|one| one.place + 1).max().unwrap_or(0)];
        for &place in &reading {
            read_whole[place] = true;
        }
        // the words read in the query's order already added up each text as reading every word does
        let decoded = if reading.len() == places.len() && reading.is_sorted() {
            0
        } else {
            self.exact(&query.terms, &read_whole, &touched, &mut scores, &mut said)
        };
        count(touched.len(), walked + decoded);
        let read = query
            .terms
            .iter()
            .filter(|term| read_whole[term.place])
            .filter_map(|term| term.told)
            .fold(0, |read, bit| read | 1 << bit);
        let Query { words, rarities, read_as, mended, .. } = query;
        Some(Matches { search: self, texts: touched, scores, said, words, rarities, read_as, mended, read: Some(read) })
    }

    /// Reads a word of the query whole: each text that says it gets its part, and its bit when it is told apart.
    fn read(&self, one: &Asked, terms: &[Term], scores: &mut [f64], said: &mut [u64], touched: &mut Vec<u32>) {
        let runs = said.len() / WORDS_TOLD;
        for &term in &one.terms {
            let Term { word, rarity, told, .. } = terms[term];
            for (text, times) in self.postings(word) {
                if scores[text] <= 0.0 {
                    touched.push(small(text));
                }
                scores[text] += rarity * part(times as f64, self.lengths[text], self.average);
                if let Some(bit) = told {
                    said[usize::from(bit) * runs + text / 64] |= 1 << (text % 64);
                }
            }
        }
    }

    /// Whether one of these texts, in order, says a word of the query, asked of each in turn until one does; and how
    /// many postings that took.
    fn says_any(&self, one: &Asked, terms: &[Term], texts: &[u32]) -> (bool, usize) {
        let mut read = 0;
        for &term in &one.terms {
            let mut cursor = self.cursor(terms[term].word);
            let says = texts.iter().any(|&text| cursor.seek(text as usize).is_some());
            read += cursor.read;
            if says {
                return (true, read);
            }
        }
        (false, read)
    }

    fn cursor(&self, word: usize) -> Cursor<'_> {
        Cursor {
            list: self.postings_of(word),
            points: self.points_of(word),
            point: 0,
            at: 0,
            text: 0,
            times: 0,
            on: false,
            read: 0,
        }
    }

    /// The scores of the texts found, added word by word in the order of the query as reading every word adds them, and
    /// the rows of the words told apart they say. Gives how many postings it read.
    fn exact(&self, terms: &[Term], read_whole: &[bool], texts: &[u32], scores: &mut [f64], said: &mut [u64]) -> usize {
        let runs = said.len() / WORDS_TOLD;
        let mut exact = vec![0.0f64; texts.len()];
        let mut decoded = 0;
        for &Term { word, rarity, told, place } in terms {
            let mut add = |at: usize, text: usize, times: u64| {
                exact[at] += rarity * part(times as f64, self.lengths[text], self.average);
                if let Some(bit) = told {
                    said[usize::from(bit) * runs + text / 64] |= 1 << (text % 64);
                }
            };
            if read_whole[place] || self.known.get(word) as usize <= SEEK_FROM * texts.len() {
                let mut at = 0;
                for (text, times) in self.postings(word) {
                    decoded += 1;
                    while at < texts.len() && (texts[at] as usize) < text {
                        at += 1;
                    }
                    if at == texts.len() {
                        break;
                    }
                    if texts[at] as usize == text {
                        add(at, text, times);
                    }
                }
            } else {
                let mut cursor = self.cursor(word);
                for (at, &text) in texts.iter().enumerate() {
                    if let Some(times) = cursor.seek(text as usize) {
                        add(at, text as usize, times);
                    }
                }
                decoded += cursor.read;
            }
        }
        for (at, &text) in texts.iter().enumerate() {
            scores[text as usize] = exact[at];
        }
        decoded
    }
}

impl Matches<'_> {
    /// Whether a word told apart may be said by matches the search did not find: not every match was found, and the
    /// word was not read whole.
    pub(super) fn found_only(&self, told: usize) -> bool {
        self.read.is_some_and(|read| read & (1 << told) == 0)
    }

    /// The best of the matches found that says a word.
    pub(super) fn best_found_saying(&self, told: usize) -> Option<Hit> {
        let runs = self.said.len() / WORDS_TOLD;
        self.texts
            .iter()
            .map(|&text| text as usize)
            .filter(|&text| self.said[told * runs + text / 64] >> (text % 64) & 1 == 1)
            .map(|text| Hit { index: text, score: self.scores[text] })
            .min_by(order)
    }
}

#[cfg(test)]
mod tests {
    use super::{Bm25, Search};
    use std::collections::HashSet;

    /// Ten thousand texts of common words, each with a word of its own and one in a hundred with a rare one; some say a
    /// word few texts say but that none of the rare ones finds.
    fn texts() -> Vec<String> {
        let common = ["bomba", "fuga", "sensor", "planta", "cliente", "guía", "reinicio", "voltaje"];
        let mut seed = 5u64;
        let mut next = move || {
            seed = seed.wrapping_mul(6_364_136_223_846_793_005).wrapping_add(1_442_695_040_888_963_407);
            usize::try_from(seed >> 33).expect("fits")
        };
        (0..10_000)
            .map(|at| {
                let mut text: Vec<String> =
                    (0..3 + next() % 40).map(|_| common[next() % common.len()].to_owned()).collect();
                text.push(format!("serie{at}"));
                if at % 100 == 0 {
                    text.push(format!("rara{}", at / 1000));
                }
                if at % 37 == 0 {
                    text.push("aparte".to_owned());
                }
                text.join(" ")
            })
            .collect()
    }

    /// The texts found are a part of every match, scored the same to the last bit and saying the same words told
    /// apart; a word none of them says is read whole as well.
    #[test]
    fn scores_what_it_finds_as_reading_every_word() {
        let index = Bm25::new(texts());
        let skip = HashSet::new();
        for query in
            ["rara3 bomba", "serie42 fuga sensor", "rara1 aparte planta", "rara2 rara7 cliente guía", "serie9000 bomba"]
        {
            let every = index.matches(query);
            let found = index.matches_by(query, Search::Adaptive, &skip, 0.15);
            assert!(found.read.is_some_and(|read| read != 0), "«{query}» has a rare word, read whole");
            assert!(found.len() < every.len(), "«{query}»: {} of {}", found.len(), every.len());
            let all: HashSet<u32> = every.texts.iter().copied().collect();
            for &text in &found.texts {
                let at = text as usize;
                assert!(all.contains(&text), "«{query}»: {text} is a match");
                assert_eq!(found.scores[at].to_bits(), every.scores[at].to_bits(), "«{query}»: the score of {text}");
                assert_eq!(found.said(at), every.said(at), "«{query}»: the words {text} says");
            }
        }
        let unsaid = index.matches_by("rara1 aparte", Search::Adaptive, &skip, 0.15);
        assert_eq!(unsaid.len(), index.matches("rara1 aparte").len(), "no text of «rara1» says «aparte»: read whole");
    }

    /// A query with no rare word is read whole.
    #[test]
    fn reads_whole_a_query_with_no_rare_word() {
        let index = Bm25::new(texts());
        let found = index.matches_by("bomba fuga", Search::Adaptive, &HashSet::new(), 0.15);
        assert!(found.read.is_none());
        assert_eq!(found.len(), index.matches("bomba fuga").len());
    }
}
