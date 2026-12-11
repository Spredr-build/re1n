//! BM25 over any texts. Rein reads each piece alongside its file's compiled note and questions, so «the money back»
//! finds «refund».
//!
//! The index is inverted: for each word, the texts that say it and how often, in the order they were indexed. A query
//! touches only the texts that have one of its words, instead of looking for its words in every text, so what it
//! costs follows how common its words are, not how much was indexed. The scores are the same ones, to the last bit:
//! each text adds its words' parts in the order of the query, as before.
//!
//! It is kept small, the way search engines keep theirs. The words are one text in order, found by halving, instead of
//! one string and one table entry each. A word's texts go up, so each is kept as the jump from the one before, 7 bits
//! a byte: most take one or two bytes instead of eight.

mod meaning;
mod mend;
mod prune;

use meaning::{Meaning, Open};

pub use mend::Mended;
pub use prune::{Effort, Search, effort};

use crate::column::{Column, Place, as_text, write_slice};
use crate::log::ln;
use crate::text::words;
use serde::{Deserialize, Serialize};
use std::borrow::Cow;
use std::collections::{HashMap, HashSet};
use std::fs;
use std::hash::{BuildHasherDefault, Hasher};
use std::io::{self, Write};
use std::sync::{Arc, Mutex, OnceLock};

const K1: f64 = 1.2;
const B: f64 = 0.75;
/// From how many matches equal scores are grouped instead of sorting every match.
const GROUPED_FROM: usize = 4096;
/// A long word gets a waypoint every this many postings, so a thread can start reading its postings at its own texts,
/// and a search that finds only some matches can skip to the texts it asks about, reading at most this many postings to
/// reach one.
const WAYPOINT_EVERY: usize = 128;
/// From how many bytes of postings a query is scored by several threads, each over its own part of the texts. Below
/// it a query takes about a millisecond on one thread, which starting threads would not save.
const THREADS_FROM: usize = 1 << 20;
/// At most this many threads score one query: past a few, they wait for the memory more than they work.
const MOST_THREADS: usize = 8;
/// When the matches are this many times the ones wanted or more, only those few are kept while reading them: putting
/// them in order then costs less than grouping every match. Either way the ranking is the same.
const FEW_FROM: usize = 16;
/// The words are found in blocks of this many: the first word of each is kept at hand, and a word is looked for in its
/// block alone, so on disk a word is found reading one block.
const BLOCK: usize = 128;

#[derive(Serialize, Deserialize)]
pub struct Bm25 {
    /// Every word once, in order, one after another.
    #[serde(with = "as_text")]
    vocabulary: Column<u8>,
    /// Where each word starts in `vocabulary`; the word after it says where it ends.
    bounds: Column<u32>,
    /// How many texts say each word.
    known: Column<u32>,
    /// Where each word's postings start in `postings`; the word after it says where they end.
    starts: Column<u64>,
    /// Every word's postings, one word after another. Each is the jump from the word's text before (from 0 for the
    /// first), doubled and plus one when the text says the word more than once, and then how many times it does.
    postings: Column<u8>,
    /// How many words each text has: read for every posting a query reads, so always in memory.
    lengths: Vec<u32>,
    average: f64,
    waypoints: Waypoints,
    /// The words near each word in meaning, as the store gave them (`search/meaning.rs`).
    #[serde(default)]
    meaning: Meaning,
    /// The first word of every [`BLOCK`] words, in order: made the first time a word is looked for.
    #[serde(skip)]
    every: OnceLock<Vec<String>>,
    /// A table of every text's score, all 0, and of how many of a query's words each says, kept from one query to the
    /// next: making them costs as much as a query.
    #[serde(skip)]
    spare: Mutex<Option<Tables>>,
    /// Every letter outside ASCII the index's words are written with, in order: made the first time a word in them is
    /// mended.
    #[serde(skip)]
    letters: OnceLock<Vec<char>>,
}

/// Every text's score, and which of the query's rarest words it says: a row of bits for each word, a bit a text.
type Tables = (Vec<f64>, Vec<u64>);

/// The rarest words of a query are told apart, each by its own row of bits. A word's postings mark only its row, an
/// eighth of a byte a text, so it stays in the cache while they are read: a byte a text, every word marking the same
/// table, made the broad searches at 5 GiB a fifth slower, and four bytes a text a quarter. The others still score.
pub(crate) const WORDS_TOLD: usize = 8;

/// How many runs of 64 texts each row of bits has.
fn runs_of(texts: usize) -> usize {
    texts.div_ceil(64).max(1)
}

/// Takes the texts marked in `gone`, of one run of 64, off the rows of the first `words` words of `said`.
fn forget(said: &mut [u64], words: usize, run: usize, gone: u64) {
    if gone != 0 {
        let runs = said.len() / WORDS_TOLD;
        for row in 0..words {
            said[row * runs + run] &= !gone;
        }
    }
}

/// A word of a query as it is searched: the word of the index, how rare it is, and the bit of the query word it is (the
/// same for the words read in place of one), when it is one of the [`WORDS_TOLD`] rarest.
#[derive(Clone, Copy)]
struct Term {
    word: usize,
    rarity: f64,
    told: Option<u8>,
    /// The place of the query word it is read for.
    place: usize,
}

/// A query as it is searched: its terms in its order; how many words it says, each once (0 when no text can say them
/// all: one is not in the index, or there are more than can be told apart); how rare each word told apart is, and the
/// words of the index read for it, by its bit; and the words read in place of others.
struct Query {
    terms: Vec<Term>,
    words: u8,
    rarities: Vec<f64>,
    read_as: Vec<Vec<usize>>,
    mended: Vec<Mended>,
    /// The words the table of meaning has, and how many words no text says and no slip explains.
    open: Vec<Open>,
    unread: usize,
}

/// Waypoints into the postings of the words many texts say, so a thread can start reading them at its own texts.
#[derive(Serialize, Deserialize)]
struct Waypoints {
    /// The words with waypoints, in order, each with where its own start in `points`.
    words: Vec<(u32, u32)>,
    /// Every `WAYPOINT_EVERY` postings of such a word: where the next posting starts in the word's postings, and the
    /// text before it, from which that posting's jump counts.
    points: Column<(u32, u32)>,
    /// The highest part any text has for each of those words, before its rarity: what it can add to a text at most.
    peaks: Vec<f64>,
}

/// The texts that match a query, in the order they were indexed, with their scores; what [`Matches::best`] puts in
/// order, all or only as far as it is needed. Its table of scores goes back to the index when it is dropped.
pub(crate) struct Matches<'a> {
    search: &'a Bm25,
    texts: Vec<u32>,
    scores: Vec<f64>,
    /// [`WORDS_TOLD`] rows of [`runs_of`] the texts: which of the words told apart each text says.
    said: Vec<u64>,
    /// How many words the query has, when they can all be told apart: 0 when they cannot.
    words: u8,
    /// How rare each word of the query the texts are told apart by is, by its bit: the rarest of the words read for it.
    pub(crate) rarities: Vec<f64>,
    /// The words of the index read for each of those.
    read_as: Vec<Vec<usize>>,
    pub(crate) mended: Vec<Mended>,
    /// When only some of the matches were found (`search/prune.rs`): the words told apart that were read whole, a
    /// bit each. A word not among them may be said by matches not found.
    read: Option<u32>,
}

/// A position in the indexed list and how well it matched.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Hit {
    pub index: usize,
    pub score: f64,
}

/// A score's bits spread over a table: enough for the few thousand scores a ranking has.
#[derive(Default)]
struct Spread(u64);

impl Hasher for Spread {
    fn finish(&self) -> u64 {
        self.0
    }

    fn write(&mut self, bytes: &[u8]) {
        for &byte in bytes {
            self.0 = (self.0 ^ u64::from(byte)).wrapping_mul(0x0100_0000_01b3);
        }
    }

    fn write_u64(&mut self, value: u64) {
        self.0 = (value ^ (value >> 29)).wrapping_mul(0x9e37_79b9_7f4a_7c15);
    }
}

/// Best first; between equal scores, the one indexed first, as a stable sort of the texts in order would give.
fn order(a: &Hit, b: &Hit) -> std::cmp::Ordering {
    b.score.total_cmp(&a.score).then(a.index.cmp(&b.index))
}

fn small(value: usize) -> u32 {
    u32::try_from(value).expect("fewer than 4 billion texts, words, repeats and letters of words")
}

fn place(value: u64) -> usize {
    usize::try_from(value).expect("the postings fit in memory")
}

/// A text's part for a word it says `frequency` times, before the word's rarity.
fn part(frequency: f64, length: u32, average: f64) -> f64 {
    let length = B * f64::from(length) / average;
    (frequency * (K1 + 1.0)) / (frequency + K1 * (1.0 - B + length))
}

/// The waypoints of the words said by at least twice `WAYPOINT_EVERY` texts, and the highest part each has.
fn waypoints(known: &[u32], starts: &[u64], postings: &[u8], lengths: &[u32], average: f64) -> Waypoints {
    let (mut long, mut waypoints, mut peaks) = (Vec::new(), Vec::new(), Vec::new());
    for (word, &texts) in known.iter().enumerate() {
        if (texts as usize) < 2 * WAYPOINT_EVERY {
            continue;
        }
        long.push((small(word), small(waypoints.len())));
        let list = &postings[place(starts[word])..place(starts[word + 1])];
        let (mut at, mut text, mut read, mut peak) = (0, 0u32, 0usize, 0.0f64);
        while at < list.len() {
            if read > 0 && read % WAYPOINT_EVERY == 0 {
                waypoints.push((small(at), text));
            }
            let head = take(list, &mut at);
            text += u32::try_from(head >> 1).expect("a jump between two texts");
            let times = if head & 1 == 1 { take(list, &mut at) } else { 1 };
            peak = peak.max(part(times as f64, lengths[text as usize], average));
            read += 1;
        }
        peaks.push(peak);
    }
    Waypoints { words: long, points: Column::from(waypoints), peaks }
}

/// A word's postings in order, each as its text and how many times the text says the word.
struct Postings<'a> {
    list: Cow<'a, [u8]>,
    at: usize,
    text: usize,
}

impl Iterator for Postings<'_> {
    type Item = (usize, u64);

    fn next(&mut self) -> Option<(usize, u64)> {
        (self.at < self.list.len()).then(|| {
            let head = take(&self.list, &mut self.at);
            self.text += place(head >> 1);
            (self.text, if head & 1 == 1 { take(&self.list, &mut self.at) } else { 1 })
        })
    }
}

/// How many bytes a number takes, 7 bits a byte.
fn size(value: u64) -> u64 {
    1 + u64::from((value | 1).ilog2() / 7)
}

/// A posting: the jump from the word's text before, doubled, plus one when the text says it more than once.
fn head(jump: u32, times: u32) -> u64 {
    (u64::from(jump) << 1) | u64::from(times > 1)
}

fn posting_size(jump: u32, times: u32) -> u64 {
    size(head(jump, times)) + if times > 1 { size(u64::from(times)) } else { 0 }
}

/// A number's bytes, 7 bits a byte, the lowest first; the top bit says another byte follows.
fn bytes_of(mut value: u64, mut each: impl FnMut(u8)) {
    while value >= 0x80 {
        each(value.to_le_bytes()[0] | 0x80);
        value >>= 7;
    }
    each(value.to_le_bytes()[0]);
}

/// Writes a number at `at`.
fn put(bytes: &mut [u8], at: &mut usize, value: u64) {
    bytes_of(value, |byte| {
        bytes[*at] = byte;
        *at += 1;
    });
}

/// Writes a number at the end.
fn push(bytes: &mut Vec<u8>, value: u64) {
    bytes_of(value, |byte| bytes.push(byte));
}

/// Reads the number at `at`, as `put` wrote it.
fn take(bytes: &[u8], at: &mut usize) -> u64 {
    let mut value = 0;
    let mut shift = 0;
    loop {
        let byte = bytes[*at];
        *at += 1;
        value |= u64::from(byte & 0x7f) << shift;
        if byte < 0x80 {
            return value;
        }
        shift += 7;
    }
}

/// Every text's words, text by text, by their number in order, as [`Bm25::new`] wrote them.
fn each_posting(distinct: &[u32], said: &[u8], renumber: &[u32], mut visit: impl FnMut(u32, usize, u32)) {
    let mut at = 0;
    for (text, &many) in distinct.iter().enumerate() {
        let mut met = 0u32;
        for _ in 0..many {
            let head = take(said, &mut at);
            met += u32::try_from(head >> 1).expect("a jump between two numbers");
            let times = if head & 1 == 1 { u32::try_from(take(said, &mut at)).expect("a count of repeats") } else { 1 };
            visit(small(text), renumber[met as usize] as usize, times);
        }
    }
}

/// Where an index's large parts were written in its file.
#[derive(Clone, Copy, Debug, Serialize, Deserialize)]
pub(crate) struct Bm25Places {
    vocabulary: Place,
    bounds: Place,
    known: Place,
    starts: Place,
    postings: Place,
    lengths: Place,
    points: Place,
}

/// What an index written to a file keeps in memory, beside where its large parts went.
#[derive(Serialize, Deserialize)]
pub(crate) struct Bm25Head {
    places: Bm25Places,
    average: f64,
    long: Vec<(u32, u32)>,
    peaks: Vec<f64>,
    meaning: Meaning,
    every: Vec<String>,
}

impl Bm25 {
    /// The index of these texts, in this order.
    ///
    /// # Panics
    ///
    /// With 4 billion texts, words, repeats of one word or letters of every word once, more than the numbers it keeps
    /// them by can count.
    pub fn new<T: AsRef<str>>(texts: impl IntoIterator<Item = T>) -> Self {
        let mut ids: HashMap<String, u32> = HashMap::new();
        let mut lengths = Vec::new();
        // each text's words by the number they were met in, in order of number and with how often, one text after
        // another, written as postings are (the jump from the number before, and how often when more than once): a
        // few bytes a word instead of eight, the most this index needs while it is built; how many each text has in
        // `distinct`
        let mut said: Vec<u8> = Vec::new();
        let mut distinct: Vec<u32> = Vec::new();
        let mut numbers: Vec<u32> = Vec::new();
        for text in texts {
            let terms = words(text.as_ref());
            lengths.push(small(terms.len()));
            numbers.clear();
            numbers.extend(terms.into_iter().map(|term| {
                let next = small(ids.len());
                *ids.entry(term).or_insert(next)
            }));
            numbers.sort_unstable();
            let (mut many, mut last) = (0, 0);
            for run in numbers.chunk_by(|one, next| one == next) {
                let (id, times) = (run[0], small(run.len()));
                push(&mut said, head(id - last, times));
                if times > 1 {
                    push(&mut said, u64::from(times));
                }
                (many, last) = (many + 1, id);
            }
            distinct.push(many);
        }
        let average = lengths.iter().map(|&length| length as usize).sum::<usize>() as f64 / lengths.len().max(1) as f64;

        // the words in order, each renumbered by its place
        let mut sorted: Vec<(String, u32)> = ids.into_iter().collect();
        sorted.sort_unstable_by(|a, b| a.0.cmp(&b.0));
        let count = sorted.len();
        let mut renumber = vec![0u32; count];
        let mut vocabulary = String::with_capacity(sorted.iter().map(|(word, _)| word.len()).sum());
        let mut bounds = Vec::with_capacity(count + 1);
        bounds.push(0);
        for (at, (word, met)) in sorted.into_iter().enumerate() {
            renumber[met as usize] = small(at);
            vocabulary.push_str(&word);
            bounds.push(small(vocabulary.len()));
        }

        // each word's postings in one run, texts in the order they were indexed: measured first, then written
        let mut known = vec![0u32; count];
        let mut sizes = vec![0u64; count];
        let mut last = vec![0u32; count];
        each_posting(&distinct, &said, &renumber, |text, word, times| {
            sizes[word] += posting_size(text - last[word], times);
            known[word] += 1;
            last[word] = text;
        });
        let mut starts = Vec::with_capacity(count + 1);
        let mut total = 0u64;
        for &bytes in &sizes {
            starts.push(total);
            total += bytes;
        }
        starts.push(total);
        drop(sizes);
        let mut next: Vec<usize> = starts[..count].iter().map(|&start| place(start)).collect();
        last.fill(0);
        let mut postings = vec![0u8; place(total)];
        each_posting(&distinct, &said, &renumber, |text, word, times| {
            put(&mut postings, &mut next[word], head(text - last[word], times));
            if times > 1 {
                put(&mut postings, &mut next[word], u64::from(times));
            }
            last[word] = text;
        });
        let waypoints = waypoints(&known, &starts, &postings, &lengths, average);
        Self {
            vocabulary: Column::from(vocabulary.into_bytes()),
            bounds: Column::from(bounds),
            known: Column::from(known),
            starts: Column::from(starts),
            postings: Column::from(postings),
            lengths,
            average,
            waypoints,
            meaning: Meaning::default(),
            every: OnceLock::new(),
            spare: Mutex::default(),
            letters: OnceLock::new(),
        }
    }

    /// Writes the index to `out` from byte `at` on: its large parts, and where they went with what is kept in memory.
    pub(crate) fn write_to(&self, out: &mut impl Write, at: &mut u64) -> io::Result<Bm25Head> {
        let places = Bm25Places {
            vocabulary: self.vocabulary.write_to(out, at)?,
            bounds: self.bounds.write_to(out, at)?,
            known: self.known.write_to(out, at)?,
            starts: self.starts.write_to(out, at)?,
            postings: self.postings.write_to(out, at)?,
            lengths: write_slice(&self.lengths, out, at)?,
            points: self.waypoints.points.write_to(out, at)?,
        };
        Ok(Bm25Head {
            places,
            average: self.average,
            long: self.waypoints.words.clone(),
            peaks: self.waypoints.peaks.clone(),
            meaning: self.meaning.clone(),
            every: self.every().to_vec(),
        })
    }

    /// The index written in `file` as `head` says: how many words each text has in memory, the rest read from the
    /// file when a query asks for it.
    pub(crate) fn open(file: &Arc<fs::File>, head: Bm25Head) -> io::Result<Self> {
        let Bm25Head { places, average, long, peaks, meaning, every } = head;
        Ok(Self {
            vocabulary: Column::on_disk(file, places.vocabulary),
            bounds: Column::on_disk(file, places.bounds),
            known: Column::on_disk(file, places.known),
            starts: Column::on_disk(file, places.starts),
            postings: Column::on_disk(file, places.postings),
            lengths: Column::read_whole(file, places.lengths)?,
            average,
            waypoints: Waypoints { words: long, points: Column::on_disk(file, places.points), peaks },
            meaning,
            every: OnceLock::from(every),
            spare: Mutex::default(),
            letters: OnceLock::new(),
        })
    }

    /// The index with this table of words near each word in meaning (`Store::meaning`).
    #[must_use]
    pub fn with_meaning(mut self, table: &std::collections::BTreeMap<String, Vec<String>>) -> Self {
        self.meaning = Meaning::of(&self, table);
        self
    }

    /// Every word of the index, in order, with how many texts say it: what a harness gives its model of meaning to
    /// make the table of a store.
    pub fn vocabulary(&self) -> impl Iterator<Item = (Cow<'_, str>, u32)> {
        (0..self.known.len()).map(|word| (self.word(word), self.known.get(word)))
    }

    /// Where to start reading a word's postings to score the texts from `from` on: its last waypoint before them, or
    /// the start.
    fn start(&self, word: usize, from: usize) -> (usize, u32) {
        let own = self.points_of(word);
        let own = &own[..];
        let passed = own.partition_point(|&(_, before)| (before as usize) < from);
        passed.checked_sub(1).map_or((0, 0), |at| (place(u64::from(own[at].0)), own[at].1))
    }

    /// A long word's place among the words with waypoints.
    fn long(&self, word: usize) -> Option<usize> {
        self.waypoints.words.binary_search_by_key(&small(word), |&(long, _)| long).ok()
    }

    /// A word's waypoints: none when few texts say it.
    fn points_of(&self, word: usize) -> Cow<'_, [(u32, u32)]> {
        let Waypoints { words, points, .. } = &self.waypoints;
        self.long(word).map_or(Cow::Borrowed(&[]), |long| {
            let end = words.get(long + 1).map_or(points.len(), |&(_, start)| start as usize);
            points.slice(words[long].1 as usize..end)
        })
    }

    /// The most a word adds to a text, before its rarity: its highest part when many texts say it, otherwise the most
    /// any part can be.
    fn peak(&self, word: usize) -> f64 {
        self.long(word).map_or(K1 + 1.0, |long| self.waypoints.peaks[long])
    }

    fn postings(&self, word: usize) -> Postings<'_> {
        Postings { list: self.postings_of(word), at: 0, text: 0 }
    }

    /// The first word of every [`BLOCK`] words.
    fn every(&self) -> &[String] {
        self.every
            .get_or_init(|| (0..self.known.len()).step_by(BLOCK).map(|word| self.word(word).into_owned()).collect())
    }

    /// The number of a word: its block found by halving the first words of the blocks, and it by halving its block.
    fn find(&self, term: &str) -> Option<usize> {
        let block = self.every().partition_point(|first| first.as_str() <= term).checked_sub(1)?;
        let first = block * BLOCK;
        let bounds = self.bounds.slice(first..(first + BLOCK).min(self.known.len()) + 1);
        let base = bounds[0] as usize;
        let words = self.vocabulary.run(base..bounds[bounds.len() - 1] as usize);
        let (mut low, mut high) = (0, bounds.len() - 1);
        while low < high {
            let middle = low + (high - low) / 2;
            let word = &words[bounds[middle] as usize - base..bounds[middle + 1] as usize - base];
            match word.cmp(term.as_bytes()) {
                std::cmp::Ordering::Less => low = middle + 1,
                std::cmp::Ordering::Greater => high = middle,
                std::cmp::Ordering::Equal => return Some(first + middle),
            }
        }
        None
    }

    /// A word of the index as it is written there.
    pub(super) fn word(&self, word: usize) -> Cow<'_, str> {
        let bounds = self.bounds.slice(word..word + 2);
        self.vocabulary.text(bounds[0] as usize..bounds[1] as usize)
    }

    /// Where a word's postings are in `postings`.
    fn postings_place(&self, word: usize) -> std::ops::Range<usize> {
        let starts = self.starts.slice(word..word + 2);
        place(starts[0])..place(starts[1])
    }

    fn postings_of(&self, word: usize) -> Cow<'_, [u8]> {
        self.postings.run(self.postings_place(word))
    }

    /// The best matches for a query, best first; equal scores keep the order they were indexed in.
    ///
    /// # Panics
    ///
    /// Only with an index `new` did not write, such as one read back from a damaged file.
    pub fn rank(&self, query: &str, limit: usize) -> Vec<Hit> {
        self.matches(query).best(limit)
    }

    /// Every text that matches a query, with its score. Each word adds its part to the texts that say it, in the order
    /// of the query; a bit per text marks the ones touched, so they come out in order without sorting them.
    pub(crate) fn matches(&self, query: &str) -> Matches<'_> {
        let mut terms = self.terms(query);
        let (open, unread) = (std::mem::take(&mut terms.open), terms.unread);
        let bytes: usize = terms.terms.iter().map(|term| self.postings_place(term.word).len()).sum();
        let postings: usize = terms.terms.iter().map(|term| self.known.get(term.word) as usize).sum();
        let threads = if bytes < THREADS_FROM {
            1
        } else {
            std::thread::available_parallelism().map_or(1, |cores| cores.get() / 2).clamp(1, MOST_THREADS)
        };
        let mut matches = self.matches_on(terms, threads);
        prune::count(matches.texts.len(), postings);
        if !open.is_empty() {
            matches.read_by_meaning(open, unread);
        }
        matches
    }

    /// The query's words that were indexed, in its order, each once and with its rarity. A word that was not is read as
    /// the ones one letter away, if there are any. Once: a log or a code pasted in a request repeats its numbers and
    /// names, and each time added again to the pieces that say them, so the rest of the request fell under the share
    /// of the best piece that coverage asks for.
    fn terms(&self, query: &str) -> Query {
        let total = self.lengths.len() as f64;
        let rarity = |word: usize| {
            let known = f64::from(self.known.get(word));
            ln(1.0 + (total - known + 0.5) / (known + 0.5))
        };
        let mut whole = true;
        // each word of the index the query reads, in its order, with the place of the query word it stands for
        let mut placed: Vec<(usize, usize)> = Vec::new();
        let mut rarities: Vec<f64> = Vec::new();
        let mut read_as: Vec<Vec<usize>> = Vec::new();
        let mut mended = Vec::new();
        let mut seen = HashSet::new();
        let terms: Vec<String> = words(query).into_iter().filter(|term| seen.insert(term.clone())).collect();
        // a word one letter away from a missing one is read in its place only beside the rarest words the index has
        let mut beside: Vec<usize> = terms.iter().filter_map(|term| self.find(term)).collect();
        beside.sort_unstable_by_key(|&word| (self.known.get(word), word));
        // the words the table has, to be read by meaning after the scoring if they are out of place
        let mut open = Vec::new();
        let mut unread = 0;
        for term in terms {
            let found = self.find(&term);
            let own = found.map_or_else(
                || {
                    let near = self.near(&term, &beside);
                    if !near.is_empty() {
                        let read = near.iter().map(|&word| self.word(word).into_owned()).collect();
                        mended.push(Mended { said: term.clone(), read });
                    }
                    near
                },
                |word| vec![word],
            );
            // a slip explains a missing word: it is not read by meaning as well
            if (found.is_some() || own.is_empty()) && !self.meaning.near(found, &term).is_empty() {
                let row = found.map(|_| rarities.len());
                open.push(Open { term, row, own: found });
            }
            // the words the index has none of take no place: no text says them
            if own.is_empty() {
                whole = false;
                unread += 1;
                continue;
            }
            let place = rarities.len();
            rarities.push(own.iter().map(|&word| rarity(word)).fold(0.0, f64::max));
            placed.extend(own.iter().map(|&word| (word, place)));
            read_as.push(own);
        }
        // the rarest words are told apart: they have the fewest texts to mark, and they are what tells a text apart
        let mut rarest: Vec<usize> = (0..rarities.len()).collect();
        rarest.sort_by(|&a, &b| rarities[b].total_cmp(&rarities[a]).then(a.cmp(&b)));
        rarest.truncate(WORDS_TOLD);
        let mut bit_of = vec![None; rarities.len()];
        for (bit, &place) in rarest.iter().enumerate() {
            bit_of[place] = u8::try_from(bit).ok();
        }
        let terms = placed
            .into_iter()
            .map(|(word, place)| Term { word, rarity: rarity(word), told: bit_of[place], place })
            .collect();
        let words = if whole && rarities.len() <= WORDS_TOLD { u8::try_from(rarities.len()).unwrap_or(0) } else { 0 };
        // a word is out of place only beside all the others: with more than can be told apart, none is asked
        let open = if rarities.len() <= WORDS_TOLD {
            open.into_iter()
                .map(|one| Open { row: one.row.and_then(|place| bit_of[place]).map(usize::from), ..one })
                .collect()
        } else {
            Vec::new()
        };
        let read_as = rarest.iter().map(|&place| std::mem::take(&mut read_as[place])).collect();
        let rarities = rarest.iter().map(|&place| rarities[place]).collect();
        Query { terms, words, rarities, read_as, mended, open, unread }
    }

    /// The table of scores and the rows of words said, all 0: the ones the last query gave back, or new ones.
    fn tables(&self) -> Tables {
        let count = self.lengths.len();
        self.spare
            .try_lock()
            .ok()
            .and_then(|mut spare| spare.take())
            .filter(|(scores, _)| scores.len() == count)
            .unwrap_or_else(|| (vec![0.0f64; count], vec![0u64; WORDS_TOLD * runs_of(count)]))
    }

    /// The matches, with the texts cut in `threads` parts of whole runs of 64 scored side by side. Each text is scored
    /// by one thread, adding its words in the order of the query, so its score is the same however many there are.
    fn matches_on(&self, query: Query, threads: usize) -> Matches<'_> {
        let count = self.lengths.len();
        let (mut scores, mut said) = self.tables();
        let step = count.div_ceil(threads.max(1)).next_multiple_of(64).max(64);
        let (terms, words) = (&query.terms[..], query.words);
        // each word's postings are read once, and every thread reads its own part of them
        let lists: Vec<Cow<'_, [u8]>> = terms.iter().map(|term| self.postings_of(term.word)).collect();
        let lists = &lists[..];
        let mut rows: Vec<&mut [u64]> = said.chunks_mut(runs_of(count)).collect();
        let texts = if step >= count {
            self.score(terms, lists, 0, &mut scores, &mut rows)
        } else {
            std::thread::scope(|scope| {
                let mut parts = Vec::new();
                let (mut rest, mut from) = (&mut scores[..], 0);
                while !rest.is_empty() {
                    let (own, after) = rest.split_at_mut(step.min(rest.len()));
                    let mut own_rows: Vec<&mut [u64]> = rows
                        .iter_mut()
                        .map(|row| {
                            let whole = std::mem::take(row);
                            let (own_row, after_row) = whole.split_at_mut((step / 64).min(whole.len()));
                            *row = after_row;
                            own_row
                        })
                        .collect();
                    parts.push(scope.spawn(move || self.score(terms, lists, from, own, &mut own_rows)));
                    (rest, from) = (after, from + step);
                }
                let mut texts = Vec::new();
                for part in parts {
                    texts.extend(part.join().expect("a thread scoring texts"));
                }
                texts
            })
        };
        let Query { rarities, read_as, mended, .. } = query;
        Matches { search: self, texts, scores, said, words, rarities, read_as, mended, read: None }
    }

    /// Scores the texts from `from` on, as many as `scores` has, marks in each word's row of `said` the texts that say
    /// it, and gives the ones that match, in order. A bit per text marks the ones touched, so they come out in order
    /// without sorting them.
    fn score(
        &self,
        terms: &[Term],
        lists: &[Cow<'_, [u8]>],
        from: usize,
        scores: &mut [f64],
        said: &mut [&mut [u64]],
    ) -> Vec<u32> {
        let to = from + scores.len();
        let mut marks = vec![0u64; scores.len().div_ceil(64)];
        for (&Term { word, rarity, told, .. }, list) in terms.iter().zip(lists) {
            let mut row = told.and_then(|place| said.get_mut(usize::from(place)));
            let list = &list[..];
            let (mut at, mut text) = self.start(word, from);
            while at < list.len() {
                let head = take(list, &mut at);
                text += u32::try_from(head >> 1).expect("a jump between two texts");
                let times = if head & 1 == 1 { take(list, &mut at) } else { 1 };
                let index = text as usize;
                if index >= to {
                    break;
                }
                if index < from {
                    continue;
                }
                let own = index - from;
                marks[own / 64] |= 1 << (own % 64);
                scores[own] += rarity * part(times as f64, self.lengths[index], self.average);
                if let Some(row) = &mut row {
                    row[own / 64] |= 1 << (own % 64);
                }
            }
        }
        let mut texts = Vec::with_capacity(marks.iter().map(|word| word.count_ones() as usize).sum());
        for (at, &word) in marks.iter().enumerate() {
            let mut bits = word;
            while bits != 0 {
                let own = at * 64 + bits.trailing_zeros() as usize;
                if scores[own] > 0.0 {
                    texts.push(small(from + own));
                }
                bits &= bits - 1;
            }
        }
        texts
    }
}

impl Matches<'_> {
    pub(crate) fn len(&self) -> usize {
        self.texts.len()
    }

    /// Keeps only the matches whose text `keep` says. It is asked about each text once, in ascending order.
    pub(crate) fn retain(&mut self, mut keep: impl FnMut(usize) -> bool) {
        let (scores, said, words) = (&mut self.scores, &mut self.said, self.rarities.len());
        // the texts left out come off the rows a run of 64 at a time: a write a word for each run, not for each text
        let (mut run, mut gone) = (0, 0u64);
        self.texts.retain(|&text| {
            let text = text as usize;
            let kept = keep(text);
            if !kept {
                scores[text] = 0.0;
                if text / 64 != run {
                    forget(said, words, run, gone);
                    (run, gone) = (text / 64, 0);
                }
                gone |= 1 << (text % 64);
            }
            kept
        });
        forget(said, words, run, gone);
    }

    /// The best match that says one of the query's words (by its place among them), read from the postings of the
    /// words read for it: it costs as many texts as say the word, not every match. Equal scores, the first indexed.
    /// When only some matches were found and the word was not read whole, the best of the ones found.
    pub(crate) fn best_saying(&self, told: usize) -> Option<Hit> {
        if self.found_only(told) {
            return self.best_found_saying(told);
        }
        let mut best: Option<Hit> = None;
        for &word in self.read_as.get(told)? {
            let list = self.search.postings_of(word);
            let list = &list[..];
            let (mut at, mut text) = (0, 0usize);
            while at < list.len() {
                let head = take(list, &mut at);
                text += place(head >> 1);
                if head & 1 == 1 {
                    take(list, &mut at);
                }
                let score = self.scores[text];
                if score > 0.0
                    && best.is_none_or(|best| score.total_cmp(&best.score).then(best.index.cmp(&text)).is_gt())
                {
                    best = Some(Hit { index: text, score });
                }
            }
        }
        best
    }

    /// Which of the query's rarest words a text says, a bit each, the rarest first.
    pub(crate) fn said(&self, text: usize) -> u32 {
        let runs = self.said.len() / WORDS_TOLD;
        (0..self.rarities.len())
            .filter(|row| self.said[row * runs + text / 64] >> (text % 64) & 1 == 1)
            .fold(0, |said, row| said | 1 << row)
    }

    /// Whether a match says every word of the query: none does when one of its words is in no text, or there are more
    /// than can be told apart. A text left out says none.
    pub(crate) fn says_all(&self, text: usize) -> bool {
        self.words > 0 && self.said(text) == u32::MAX >> (32 - u32::from(self.words))
    }

    /// The matches that say every word of the query, in order. Read only as far as it is needed: with a few common
    /// words nearly every match says them all, and collecting them all only to count a hundred files slowed the broad
    /// searches. The rows are read a run of 64 texts at a time, the rarest word's first: most runs have none of its
    /// texts, and one read says so.
    pub(crate) fn every(&self) -> impl Iterator<Item = usize> + '_ {
        let (runs, words) = (self.said.len() / WORDS_TOLD, usize::from(self.words));
        let texts = if words > 0 { &self.texts[..] } else { &[] };
        let mut last = None;
        texts.iter().map(|&text| text as usize / 64).filter(move |&run| last.replace(run) != Some(run)).flat_map(
            move |run| {
                let mut all = (0..words)
                    .try_fold(u64::MAX, |all, row| Some(all & self.said[row * runs + run]).filter(|&all| all != 0))
                    .unwrap_or(0);
                std::iter::from_fn(move || {
                    let text = run * 64 + all.trailing_zeros() as usize;
                    (all != 0).then(|| {
                        all &= all - 1;
                        text
                    })
                })
            },
        )
    }

    /// Leaves these texts out. The matches are in ascending order, so the texts left out are walked once beside them,
    /// sorted, instead of looked up for every match.
    pub(crate) fn without(&mut self, texts: &HashSet<usize>) {
        if texts.is_empty() {
            return;
        }
        let mut left_out: Vec<usize> = texts.iter().copied().collect();
        left_out.sort_unstable();
        let mut next = left_out.into_iter().peekable();
        self.retain(|text| {
            while next.next_if(|&out| out < text).is_some() {}
            next.peek() != Some(&text)
        });
    }

    /// Those of these texts that match, best first; equal scores keep the order they were indexed in. A text matches
    /// when its score in the table is not 0: the ones that do not, and the ones left out, are 0 there.
    pub(crate) fn among(&self, texts: impl IntoIterator<Item = usize>) -> Vec<Hit> {
        let mut hits: Vec<Hit> = texts
            .into_iter()
            .filter(|&text| self.scores[text] > 0.0)
            .map(|text| Hit { index: text, score: self.scores[text] })
            .collect();
        hits.sort_unstable_by(order);
        hits
    }

    /// Every match's score times its weight, what the task weighs its text by beside its words: every way of reading the
    /// matches reads the weighed scores. A weight is above 0, so a match weighed down still matches.
    pub(crate) fn weigh(&mut self, weight: impl Fn(usize) -> f64) {
        for &text in &self.texts {
            let text = text as usize;
            self.scores[text] *= weight(text).max(f64::MIN_POSITIVE);
        }
    }

    pub(crate) fn any(&self, mut found: impl FnMut(usize) -> bool) -> bool {
        self.texts.iter().any(|&text| found(text as usize))
    }

    /// The best of them, best first; equal scores keep the order they were indexed in.
    pub(crate) fn best(&self, limit: usize) -> Vec<Hit> {
        if limit.saturating_mul(FEW_FROM) <= self.texts.len() {
            return self.few(limit);
        }
        if self.texts.len() >= GROUPED_FROM
            && let Some(ranked) = grouped(&self.texts, &self.scores, limit)
        {
            return ranked;
        }
        let mut hits: Vec<Hit> =
            self.texts.iter().map(|&text| Hit { index: text as usize, score: self.scores[text as usize] }).collect();
        if limit < hits.len() {
            hits.select_nth_unstable_by(limit, order);
            hits.truncate(limit);
        }
        hits.sort_unstable_by(order);
        hits
    }
}

impl Matches<'_> {
    /// The best `limit`, read in one pass: up to twice as many are kept, and when there are that many they are cut to
    /// the best `limit`, whose worst score is then the bar a text must pass. The texts come in the order they were
    /// indexed, so one that only ties the bar ranks after a text already kept, as in the whole ranking, and is left
    /// out. However the scores fall, each text is one comparison and each cut pays for the `limit` texts before it.
    fn few(&self, limit: usize) -> Vec<Hit> {
        if limit == 0 {
            return Vec::new();
        }
        let mut kept: Vec<Hit> = Vec::with_capacity(2 * limit);
        let mut bar = None;
        for &text in &self.texts {
            let score = self.scores[text as usize];
            if bar.is_some_and(|bar| score <= bar) {
                continue;
            }
            kept.push(Hit { index: text as usize, score });
            if kept.len() == 2 * limit {
                kept.select_nth_unstable_by(limit - 1, order);
                kept.truncate(limit);
                bar = Some(kept[limit - 1].score);
            }
        }
        if limit < kept.len() {
            kept.select_nth_unstable_by(limit - 1, order);
            kept.truncate(limit);
        }
        kept.sort_unstable_by(order);
        kept
    }
}

impl Drop for Matches<'_> {
    /// The table of scores back to 0 and to the index, unless another query already gave one back.
    fn drop(&mut self) {
        let (runs, words) = (self.said.len() / WORDS_TOLD, self.rarities.len());
        let mut last = usize::MAX;
        for &text in &self.texts {
            let text = text as usize;
            self.scores[text] = 0.0;
            // the texts left out were taken off their rows already, so the runs of the rest can go back to 0 whole
            if text / 64 != last {
                last = text / 64;
                for row in 0..words {
                    self.said[row * runs + last] = 0;
                }
            }
        }
        if let Ok(mut spare) = self.search.spare.try_lock()
            && spare.is_none()
        {
            *spare = Some((std::mem::take(&mut self.scores), std::mem::take(&mut self.said)));
        }
    }
}

/// The same ranking as sorting every match, when many matches share a score, as they do: a query of a few words gives
/// a few thousand scores to hundreds of thousands of texts. Each score becomes a group, the groups are sorted best
/// first, and each text, in order, goes to the next place of its group. None when the scores are too many to be worth
/// it.
fn grouped(texts: &[u32], scores: &[f64], limit: usize) -> Option<Vec<Hit>> {
    let most_groups = texts.len() / 8;
    let mut group_of: HashMap<u64, u32, BuildHasherDefault<Spread>> = HashMap::default();
    let mut values: Vec<f64> = Vec::new();
    let mut sizes: Vec<usize> = Vec::new();
    let mut groups: Vec<u32> = Vec::with_capacity(texts.len());
    for &text in texts {
        let score = scores[text as usize];
        let next = small(values.len());
        let group = *group_of.entry(score.to_bits()).or_insert(next);
        if group == next {
            if values.len() == most_groups {
                return None;
            }
            values.push(score);
            sizes.push(0);
        }
        sizes[group as usize] += 1;
        groups.push(group);
    }
    let mut best: Vec<u32> = (0..small(values.len())).collect();
    best.sort_unstable_by(|&a, &b| values[b as usize].total_cmp(&values[a as usize]));
    let mut place = vec![0usize; values.len()];
    let mut at = 0;
    for &group in &best {
        place[group as usize] = at;
        at += sizes[group as usize];
    }
    let wanted = limit.min(texts.len());
    let mut ranked = vec![Hit { index: 0, score: 0.0 }; wanted];
    for (&text, &group) in texts.iter().zip(&groups) {
        let here = place[group as usize];
        place[group as usize] += 1;
        if here < wanted {
            ranked[here] = Hit { index: text as usize, score: values[group as usize] };
        }
    }
    Some(ranked)
}

#[cfg(test)]
mod tests {
    use super::{B, Bm25, Hit, K1, put, size, take};
    use crate::log::ln;
    use crate::text::words;
    use std::collections::{HashMap, HashSet};

    /// The ranking as Rein computed it before the index was inverted: every text, its words looked up one by one, each
    /// word of the query once.
    fn every_text(texts: &[String], query: &str, limit: usize) -> Vec<Hit> {
        let said: Vec<Vec<String>> = texts.iter().map(|text| words(text)).collect();
        let total = said.len() as f64;
        let average = said.iter().map(Vec::len).sum::<usize>() as f64 / said.len().max(1) as f64;
        let mut known: HashMap<&str, usize> = HashMap::new();
        for text in &said {
            let mut once: Vec<&str> = text.iter().map(String::as_str).collect();
            once.sort_unstable();
            once.dedup();
            for word in once {
                *known.entry(word).or_insert(0) += 1;
            }
        }
        let mut terms = words(query);
        let mut seen = HashSet::new();
        terms.retain(|term| seen.insert(term.clone()));
        let mut hits: Vec<Hit> = said
            .iter()
            .enumerate()
            .map(|(index, text)| {
                let mut score = 0.0;
                for term in &terms {
                    let frequency = text.iter().filter(|word| *word == term).count();
                    if frequency == 0 {
                        continue;
                    }
                    let known = known[term.as_str()] as f64;
                    let frequency = frequency as f64;
                    let rarity = ln(1.0 + (total - known + 0.5) / (known + 0.5));
                    let length = B * text.len() as f64 / average;
                    score += rarity * ((frequency * (K1 + 1.0)) / (frequency + K1 * (1.0 - B + length)));
                }
                Hit { index, score }
            })
            .filter(|hit| hit.score > 0.0)
            .collect();
        hits.sort_by(|a, b| b.score.total_cmp(&a.score));
        hits.truncate(limit);
        hits
    }

    fn same(left: &[Hit], right: &[Hit]) -> bool {
        left.len() == right.len()
            && left.iter().zip(right).all(|(a, b)| a.index == b.index && a.score.to_bits() == b.score.to_bits())
    }

    /// Texts from a few words, so most matches share a score (the grouped way), or with one word of their own each and
    /// lengths all different, so scores are mostly different (the sorting way).
    fn texts(count: usize, varied: bool) -> Vec<String> {
        let vocabulary =
            ["bomba", "fuga", "sensor", "planta", "cliente", "guía", "reinicio", "calibración", "DHL", "voltaje"];
        let mut seed = 7u64;
        let mut next = move || {
            seed = seed.wrapping_mul(6_364_136_223_846_793_005).wrapping_add(1_442_695_040_888_963_407);
            usize::try_from(seed >> 33).expect("fits")
        };
        (0..count)
            .map(|at| {
                let length = if varied { 3 + at % 997 } else { 3 + next() % 6 };
                let mut text: Vec<String> =
                    (0..length).map(|_| vocabulary[next() % vocabulary.len()].to_owned()).collect();
                if varied {
                    text.push(format!("serie{at}"));
                }
                text.join(" ")
            })
            .collect()
    }

    #[test]
    fn numbers_come_back() {
        let numbers = [0, 1, 127, 128, 255, 16_383, 16_384, u64::from(u32::MAX), u64::from(u32::MAX) * 2 + 1, u64::MAX];
        let mut bytes = vec![0u8; numbers.iter().map(|&number| usize::try_from(size(number)).expect("fits")).sum()];
        let mut at = 0;
        for &number in &numbers {
            put(&mut bytes, &mut at, number);
        }
        assert_eq!(at, bytes.len());
        let mut at = 0;
        for &number in &numbers {
            assert_eq!(take(&bytes, &mut at), number);
        }
    }

    /// A word a twentieth of the texts say, among 100,000.
    #[test]
    fn ranks_few_of_many_as_every_text() {
        let mut texts = texts(100_000, false);
        for text in texts.iter_mut().step_by(20) {
            text.push_str(" rara");
        }
        let index = Bm25::new(&texts);
        for query in ["rara", "rara rara fuga"] {
            let all = every_text(&texts, query, usize::MAX);
            for limit in [usize::MAX, 1, 100] {
                assert!(same(&index.rank(query, limit), &all[..limit.min(all.len())]), "«{query}», {limit}");
            }
        }
    }

    /// Scored by several threads, each from its own texts on: from a waypoint for the words many texts say, from the
    /// start for «rara», which has none. The same scores, to the last bit, however many threads.
    #[test]
    fn scores_the_same_on_several_threads() {
        let mut texts = texts(100_000, false);
        for text in texts.iter_mut().step_by(20) {
            text.push_str(" rara");
        }
        let index = Bm25::new(&texts);
        assert!(index.waypoints.points.len() > 10, "the common words have waypoints");
        for query in ["bomba", "rara rara fuga", "sensor sensor calibración", "nada de esto"] {
            let all = every_text(&texts, query, usize::MAX);
            for threads in [1, 2, 3, 5, 8] {
                let matches = index.matches_on(index.terms(query), threads);
                assert!(same(&matches.best(usize::MAX), &all), "«{query}», {threads} threads");
            }
        }
    }

    /// Texts that get shorter as they go, twenty of each length: the scores only rise, so every text passes the bar of
    /// the few kept and ties are everywhere, the hardest case for keeping only the best.
    #[test]
    fn ranks_rising_scores_as_every_text() {
        let texts: Vec<String> = (0..6000).map(|at| format!("bomba{}", " relleno".repeat(300 - at / 20))).collect();
        let index = Bm25::new(&texts);
        let all = every_text(&texts, "bomba", usize::MAX);
        for limit in [1, 7, 20, 21, 256, 375, 376, usize::MAX] {
            assert!(same(&index.rank("bomba", limit), &all[..limit.min(all.len())]), "{limit}");
        }
    }

    /// Some matches dropped, then the rest put in order: the order of every text, without them. Run twice, so the
    /// second query reads the table of scores the first one gave back.
    #[test]
    fn keeps_some_matches_in_order() {
        let texts = texts(9000, false);
        let index = Bm25::new(&texts);
        for _ in 0..2 {
            for query in ["bomba", "fuga en la planta", "sensor sensor calibración"] {
                let mut matches = index.matches(query);
                matches.retain(|text| text % 3 != 0);
                let all: Vec<Hit> =
                    every_text(&texts, query, usize::MAX).into_iter().filter(|hit| hit.index % 3 != 0).collect();
                assert_eq!(matches.len(), all.len());
                assert!(same(&matches.best(usize::MAX), &all), "«{query}»");
                assert!(same(&matches.best(7), &all[..7]), "«{query}», 7");
                // a few texts asked by number: some left out above, some that never matched
                let fifth: Vec<Hit> = all.iter().copied().filter(|hit| hit.index % 5 == 0).collect();
                assert!(same(&matches.among((0..9000).step_by(5)), &fifth), "«{query}», among");
            }
        }
    }

    #[test]
    fn leaves_out_the_texts_it_is_given() {
        let texts = texts(9000, false);
        let index = Bm25::new(&texts);
        // texts that match and texts that do not, some past the last text, and none at all
        let some: HashSet<usize> = (0..9100).filter(|text| text % 7 == 0 || text % 11 == 0).collect();
        for left_out in [some, HashSet::new()] {
            for query in ["bomba", "fuga en la planta", "nada de esto"] {
                let mut matches = index.matches(query);
                matches.without(&left_out);
                let all: Vec<Hit> = every_text(&texts, query, usize::MAX)
                    .into_iter()
                    .filter(|hit| !left_out.contains(&hit.index))
                    .collect();
                assert_eq!(matches.len(), all.len());
                assert!(same(&matches.best(usize::MAX), &all), "«{query}»");
            }
        }
    }

    #[test]
    fn ranks_as_looking_at_every_text() {
        for varied in [false, true] {
            let texts = texts(9000, varied);
            let index = Bm25::new(&texts);
            for query in [
                "bomba",
                "fuga en la planta",
                "sensor sensor calibración",
                "DHL guía voltaje reinicio",
                "serie42 bomba",
                "nada de esto",
                "",
            ] {
                let all = every_text(&texts, query, usize::MAX);
                for limit in [usize::MAX, 0, 1, 7, 100, 5000] {
                    assert!(
                        same(&index.rank(query, limit), &all[..limit.min(all.len())]),
                        "«{query}», {limit}, varied {varied}"
                    );
                }
            }
        }
    }
}
