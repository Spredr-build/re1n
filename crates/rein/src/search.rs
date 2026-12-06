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

use crate::log::ln;
use crate::text::words;
use std::collections::{HashMap, HashSet};
use std::hash::{BuildHasherDefault, Hasher};
use std::sync::Mutex;

const K1: f64 = 1.2;
const B: f64 = 0.75;
/// From how many matches equal scores are grouped instead of sorting every match.
const GROUPED_FROM: usize = 4096;
/// A long word gets a waypoint every this many postings, so a thread can start reading its postings at its own texts.
const WAYPOINT_EVERY: usize = 4096;
/// From how many bytes of postings a query is scored by several threads, each over its own part of the texts. Below
/// it a query takes about a millisecond on one thread, which starting threads would not save.
const THREADS_FROM: usize = 1 << 20;
/// At most this many threads score one query: past a few, they wait for the memory more than they work.
const MOST_THREADS: usize = 8;
/// When the matches are this many times the ones wanted or more, only those few are kept while reading them: putting
/// them in order then costs less than grouping every match. Either way the ranking is the same.
const FEW_FROM: usize = 16;

#[derive(serde::Serialize, serde::Deserialize)]
pub struct Bm25 {
    /// Every word once, in order, one after another.
    vocabulary: String,
    /// Where each word starts in `vocabulary`; the word after it says where it ends.
    bounds: Vec<u32>,
    /// How many texts say each word.
    known: Vec<u32>,
    /// Where each word's postings start in `postings`; the word after it says where they end.
    starts: Vec<u64>,
    /// Every word's postings, one word after another. Each is the jump from the word's text before (from 0 for the
    /// first), doubled and plus one when the text says the word more than once, and then how many times it does.
    postings: Vec<u8>,
    lengths: Vec<u32>,
    average: f64,
    waypoints: Waypoints,
    /// A table of every text's score, all 0, kept from one query to the next: making one costs as much as a query.
    #[serde(skip)]
    spare: Mutex<Option<Vec<f64>>>,
}

/// Waypoints into the postings of the words many texts say, so a thread can start reading them at its own texts.
#[derive(serde::Serialize, serde::Deserialize)]
struct Waypoints {
    /// The words with waypoints, in order, each with where its own start in `points`.
    words: Vec<(u32, u32)>,
    /// Every `WAYPOINT_EVERY` postings of such a word: where the next posting starts in the word's postings, and the
    /// text before it, from which that posting's jump counts.
    points: Vec<(u64, u32)>,
}

/// The texts that match a query, in the order they were indexed, with their scores; what [`Matches::best`] puts in
/// order, all or only as far as it is needed. Its table of scores goes back to the index when it is dropped.
pub(crate) struct Matches<'a> {
    search: &'a Bm25,
    texts: Vec<u32>,
    scores: Vec<f64>,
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

/// The waypoints of the words said by at least twice `WAYPOINT_EVERY` texts.
fn waypoints(known: &[u32], starts: &[u64], postings: &[u8]) -> Waypoints {
    let (mut long, mut waypoints) = (Vec::new(), Vec::new());
    for (word, &texts) in known.iter().enumerate() {
        if (texts as usize) < 2 * WAYPOINT_EVERY {
            continue;
        }
        long.push((small(word), small(waypoints.len())));
        let list = &postings[place(starts[word])..place(starts[word + 1])];
        let (mut at, mut text, mut read) = (0, 0u32, 0usize);
        while at < list.len() {
            if read > 0 && read % WAYPOINT_EVERY == 0 {
                waypoints.push((at as u64, text));
            }
            let head = take(list, &mut at);
            text += u32::try_from(head >> 1).expect("a jump between two texts");
            if head & 1 == 1 {
                take(list, &mut at);
            }
            read += 1;
        }
    }
    Waypoints { words: long, points: waypoints }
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

/// Writes a number at `at`, 7 bits a byte, the lowest first; the top bit says another byte follows.
fn put(bytes: &mut [u8], at: &mut usize, mut value: u64) {
    while value >= 0x80 {
        bytes[*at] = value.to_le_bytes()[0] | 0x80;
        value >>= 7;
        *at += 1;
    }
    bytes[*at] = value.to_le_bytes()[0];
    *at += 1;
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

/// Every text's words, text by text, by their number in order.
fn each_posting(distinct: &[u32], said: &[(u32, u32)], renumber: &[u32], mut visit: impl FnMut(u32, usize, u32)) {
    let mut from = 0;
    for (text, &many) in distinct.iter().enumerate() {
        let to = from + many as usize;
        for &(met, times) in &said[from..to] {
            visit(small(text), renumber[met as usize] as usize, times);
        }
        from = to;
    }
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
        // another; how many each text has in `distinct`
        let mut said: Vec<(u32, u32)> = Vec::new();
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
            let before = said.len();
            for &id in &numbers {
                if said.len() > before
                    && let Some((last, times)) = said.last_mut()
                    && *last == id
                {
                    *times += 1;
                } else {
                    said.push((id, 1));
                }
            }
            distinct.push(small(said.len() - before));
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
        let waypoints = waypoints(&known, &starts, &postings);
        Self { vocabulary, bounds, known, starts, postings, lengths, average, waypoints, spare: Mutex::default() }
    }

    /// Where to start reading a word's postings to score the texts from `from` on: its last waypoint before them, or
    /// the start.
    fn start(&self, word: usize, from: usize) -> (usize, u32) {
        let Waypoints { words, points } = &self.waypoints;
        let Ok(long) = words.binary_search_by_key(&small(word), |&(long, _)| long) else { return (0, 0) };
        let first = words[long].1 as usize;
        let end = words.get(long + 1).map_or(points.len(), |&(_, start)| start as usize);
        let own = &points[first..end];
        let passed = own.partition_point(|&(_, before)| (before as usize) < from);
        passed.checked_sub(1).map_or((0, 0), |at| (place(own[at].0), own[at].1))
    }

    /// The number of a word, found by halving the words in order.
    fn find(&self, term: &str) -> Option<usize> {
        let (mut low, mut high) = (0, self.known.len());
        while low < high {
            let middle = low + (high - low) / 2;
            let word = &self.vocabulary[self.bounds[middle] as usize..self.bounds[middle + 1] as usize];
            match word.cmp(term) {
                std::cmp::Ordering::Less => low = middle + 1,
                std::cmp::Ordering::Greater => high = middle,
                std::cmp::Ordering::Equal => return Some(middle),
            }
        }
        None
    }

    fn postings_of(&self, word: usize) -> &[u8] {
        &self.postings[place(self.starts[word])..place(self.starts[word + 1])]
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
        let terms = self.terms(query);
        let bytes: usize = terms.iter().map(|&(word, _)| self.postings_of(word).len()).sum();
        let threads = if bytes < THREADS_FROM {
            1
        } else {
            std::thread::available_parallelism().map_or(1, |cores| cores.get() / 2).clamp(1, MOST_THREADS)
        };
        self.matches_on(&terms, threads)
    }

    /// The query's words that were indexed, in its order and as many times as it says them, each with its rarity.
    fn terms(&self, query: &str) -> Vec<(usize, f64)> {
        let total = self.lengths.len() as f64;
        words(query)
            .iter()
            .filter_map(|term| {
                let word = self.find(term)?;
                let known = f64::from(self.known[word]);
                Some((word, ln(1.0 + (total - known + 0.5) / (known + 0.5))))
            })
            .collect()
    }

    /// The matches, with the texts cut in `threads` parts of whole runs of 64 scored side by side. Each text is scored
    /// by one thread, adding its words in the order of the query, so its score is the same however many there are.
    fn matches_on(&self, terms: &[(usize, f64)], threads: usize) -> Matches<'_> {
        let count = self.lengths.len();
        let mut scores = self
            .spare
            .try_lock()
            .ok()
            .and_then(|mut spare| spare.take())
            .filter(|spare| spare.len() == count)
            .unwrap_or_else(|| vec![0.0f64; count]);
        let step = count.div_ceil(threads.max(1)).next_multiple_of(64).max(64);
        let texts = if step >= count {
            self.score(terms, 0, &mut scores)
        } else {
            std::thread::scope(|scope| {
                let mut parts = Vec::new();
                let (mut rest, mut from) = (&mut scores[..], 0);
                while !rest.is_empty() {
                    let (own, after) = rest.split_at_mut(step.min(rest.len()));
                    parts.push(scope.spawn(move || self.score(terms, from, own)));
                    (rest, from) = (after, from + step);
                }
                parts.into_iter().flat_map(|part| part.join().expect("a thread scoring texts")).collect()
            })
        };
        Matches { search: self, texts, scores }
    }

    /// Scores the texts from `from` on, as many as `scores` has, and gives the ones that match, in order. A bit per
    /// text marks the ones touched, so they come out in order without sorting them.
    fn score(&self, terms: &[(usize, f64)], from: usize, scores: &mut [f64]) -> Vec<u32> {
        let to = from + scores.len();
        let mut marks = vec![0u64; scores.len().div_ceil(64)];
        for &(word, rarity) in terms {
            let list = self.postings_of(word);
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
        let scores = &mut self.scores;
        self.texts.retain(|&text| {
            let kept = keep(text as usize);
            if !kept {
                scores[text as usize] = 0.0;
            }
            kept
        });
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
        for &text in &self.texts {
            self.scores[text as usize] = 0.0;
        }
        if let Ok(mut spare) = self.search.spare.try_lock()
            && spare.is_none()
        {
            *spare = Some(std::mem::take(&mut self.scores));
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

    /// The ranking as Rein computed it before the index was inverted: every text, its words looked up one by one.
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
        let terms = words(query);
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
                let matches = index.matches_on(&index.terms(query), threads);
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
