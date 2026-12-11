//! Words read in place of a query's own by what they mean: a table «word → words near it in meaning», made by whoever
//! indexes the store with any model of meaning (`Store::meaning`). Rein knows no language: it reads the table, and takes
//! a near word only where the word itself is out of place and the near one is not: no text says the word beside the rest
//! of the request, and some text says the near word beside all of it. «enfermedad Control. Select agents» is read with
//! «disease» because one text says «disease Control. Select agents»; «at my gasto I added» is not read with «añadí»,
//! since no text says «added» with the rest, and «climate» in a request a text says whole is read as itself.
//!
//! The rule is the strict one: a looser one (the near word beside only as many of the request's rarest words as chance
//! needs) read «added» as «añadí» and «today» as «dan», and lost more than it found in the punish bench.
//!
//! It is asked after the scoring, of the rows of bits it leaves: which texts say every word but one is an AND of the
//! rows, a word for 64 texts, and a near word is read, and scored, only at those texts. Asked before, by walking the
//! words' postings together, it nearly doubled the broad searches' slowest at 5 GiB (p95 70 → 121 ms); scored at
//! every text that says it, a common near word cost up to 47 ms.
//!
//! The index keeps the table by the numbers of its words, with only the near words it has: a near word no text says
//! could never be read. A word of the table the index does not have («iglesia» in a store in English) is kept by its
//! letters, for a request that says it.

use std::collections::BTreeMap;

use super::{Bm25, Matches, Mended, WORDS_TOLD, part, small};
use crate::text::words;

/// At most this many words are read in place of one, in the table's order (nearest first).
const MEANING_MOST: usize = 4;
/// At most this many near words are kept for a word: twice the ones read, for those no text beside the rest says.
const NEAR_KEPT: usize = 2 * MEANING_MOST;

/// The table of meaning as the index keeps it.
#[derive(Clone, Default, serde::Serialize, serde::Deserialize)]
pub(crate) struct Meaning {
    /// The words of the index the table has, by number and in order, each with where its near words start in `near`;
    /// the next one says where they end.
    words: Vec<(u32, u32)>,
    near: Vec<u32>,
    /// The words of the table the index does not have, in order, with their near words.
    others: Vec<(String, Vec<u32>)>,
}

impl Meaning {
    /// The table for this index: each word and near word as the search reads it, the near words the index has, at most
    /// [`NEAR_KEPT`] of them.
    pub(super) fn of(search: &Bm25, table: &BTreeMap<String, Vec<String>>) -> Self {
        let one_word = |text: &str| <[String; 1]>::try_from(words(text)).ok().map(|[word]| word);
        let mut known: Vec<(u32, Vec<u32>)> = Vec::new();
        let mut others: Vec<(String, Vec<u32>)> = Vec::new();
        for (key, near) in table {
            let Some(key) = one_word(key) else { continue };
            let own = search.find(&key);
            let mut kept: Vec<u32> = Vec::new();
            for word in near.iter().filter_map(|near| one_word(near)).filter_map(|near| search.find(&near)) {
                if Some(word) != own && !kept.contains(&small(word)) && kept.len() < NEAR_KEPT {
                    kept.push(small(word));
                }
            }
            if kept.is_empty() {
                continue;
            }
            match own {
                Some(word) => known.push((small(word), kept)),
                None => others.push((key, kept)),
            }
        }
        // two keys of the table can read as one word: the first keeps it
        known.sort_by_key(|(word, _)| *word);
        known.dedup_by_key(|(word, _)| *word);
        others.sort_by(|a, b| a.0.cmp(&b.0));
        others.dedup_by(|a, b| a.0 == b.0);
        let (mut indexed, mut near) = (Vec::with_capacity(known.len()), Vec::new());
        for (word, kept) in known {
            indexed.push((word, small(near.len())));
            near.extend(kept);
        }
        Self { words: indexed, near, others }
    }

    /// The near words of a query's word: by its number when the index has it, else by its letters.
    pub(super) fn near(&self, own: Option<usize>, term: &str) -> &[u32] {
        match own {
            Some(word) => {
                let Ok(at) = self.words.binary_search_by_key(&small(word), |&(one, _)| one) else { return &[] };
                let end = self.words.get(at + 1).map_or(self.near.len(), |&(_, start)| start as usize);
                &self.near[self.words[at].1 as usize..end]
            }
            None => self
                .others
                .binary_search_by(|(other, _)| other.as_str().cmp(term))
                .map_or(&[], |at| self.others[at].1.as_slice()),
        }
    }
}

/// A word of a query the table has: as it was said, its row of bits when the index has it, and its own word then.
pub(super) struct Open {
    pub(super) term: String,
    pub(super) row: Option<usize>,
    pub(super) own: Option<usize>,
}

/// The texts, by runs of 64, that say every word of `rows` but `but`, among these runs.
fn saying(said: &[u64], runs: usize, rows: usize, but: Option<usize>, among: &[usize]) -> Vec<usize> {
    let mut texts = Vec::new();
    // the rarest row the texts must say, to pass over at once the runs that have none of its texts
    let Some(first) = (0..rows).find(|&row| Some(row) != but) else { return texts };
    for &run in among {
        if said[first * runs + run] == 0 {
            continue;
        }
        let mut all = (0..rows).filter(|&row| Some(row) != but).fold(u64::MAX, |all, row| all & said[row * runs + run]);
        while all != 0 {
            texts.push(run * 64 + all.trailing_zeros() as usize);
            all &= all - 1;
        }
    }
    texts
}

impl Bm25 {
    /// Which of these texts, in order, a word's postings say, and how many times each: each jumps to the next text the
    /// other reached.
    fn said_at(&self, word: usize, texts: &[usize]) -> Vec<(usize, u64)> {
        let (mut reading, mut at, mut said) = (self.reading(word), 0, Vec::new());
        while let Some(&text) = texts.get(at) {
            let Some(reached) = self.seek(&mut reading, text) else { break };
            if reached == text {
                said.push((text, reading.times));
                at += 1;
            } else {
                at += texts[at..].partition_point(|&other| other < reached);
            }
        }
        said
    }

    fn rarity(&self, word: usize) -> f64 {
        let (total, known) = (self.lengths.len() as f64, f64::from(self.known.get(word)));
        crate::log::ln(1.0 + (total - known + 0.5) / (known + 0.5))
    }
}

impl Matches<'_> {
    /// Reads by meaning the open words that are out of place: a word the index has, when no text says every word of the
    /// query and some says every one but it; a word it has not, when some text says every other. `unread` is how many
    /// words the index has not and no slip explains, open or not.
    pub(super) fn read_by_meaning(&mut self, open: Vec<Open>, mut unread: usize) {
        let (rows, runs) = (self.rarities.len(), self.said.len() / WORDS_TOLD);
        if rows == 0 {
            return;
        }
        // a text that says every row but one says the first or the second, the rarest two: only their runs are read
        let among = self.runs_of_rarest(runs, rows);
        // which rows can be left out and still leave a text that says the rest; all of them, when none is left out
        let (mut whole, mut but) = (false, [false; WORDS_TOLD]);
        for &run in &among {
            let mut before = [u64::MAX; WORDS_TOLD + 1];
            for row in 0..rows {
                before[row + 1] = before[row] & self.said[row * runs + run];
            }
            whole |= before[rows] != 0;
            let mut after = u64::MAX;
            for row in (0..rows).rev() {
                but[row] |= before[row] & after != 0;
                after &= self.said[row * runs + run];
            }
        }
        for Open { term, row, own } in open {
            let out_of_place = match row {
                Some(row) => !whole && rows > 1 && but[row],
                None => whole,
            };
            let near = self.search.meaning.near(own, &term);
            if !out_of_place || near.is_empty() {
                continue;
            }
            let texts = saying(&self.said, runs, rows, row, &among);
            let mut read: Vec<(usize, Vec<(usize, u64)>)> = Vec::new();
            for word in near.iter().map(|&word| word as usize) {
                if read.len() == MEANING_MOST {
                    break;
                }
                if Some(word) != own && read.iter().all(|(other, _)| *other != word) {
                    let said = self.search.said_at(word, &texts);
                    if !said.is_empty() {
                        read.push((word, said));
                    }
                }
            }
            if read.is_empty() {
                continue;
            }
            // a word the index has not takes a row of its own, when one is left
            let row = match row {
                Some(row) => row,
                None if self.rarities.len() < WORDS_TOLD => {
                    self.rarities.push(0.0);
                    self.read_as.push(Vec::new());
                    unread -= 1;
                    let words = read.iter().map(|&(word, _)| self.search.word(word).into_owned()).collect();
                    self.mended.push(Mended { said: term, read: words });
                    self.rarities.len() - 1
                }
                None => continue,
            };
            for (word, said) in read {
                self.add(word, row, &said);
            }
        }
        if unread == 0 && self.rarities.len() <= WORDS_TOLD {
            self.words = u8::try_from(self.rarities.len()).unwrap_or(0);
        }
    }

    /// The runs of 64 texts where the two rarest rows have any: read from those words' postings when they are fewer
    /// than the runs, else every run.
    fn runs_of_rarest(&self, runs: usize, rows: usize) -> Vec<usize> {
        let words = self.read_as.iter().take(rows.min(2)).flatten().copied();
        let postings: usize = words.clone().map(|word| self.search.known.get(word) as usize).sum();
        if postings >= runs {
            return (0..runs).filter(|&run| self.said[run] | self.said[(rows - 1).min(1) * runs + run] != 0).collect();
        }
        let mut among: Vec<usize> = Vec::with_capacity(postings);
        for word in words {
            let mut reading = self.search.reading(word);
            let mut from = 0;
            while let Some(text) = self.search.seek(&mut reading, from) {
                among.push(text / 64);
                from = text + 1;
            }
        }
        among.sort_unstable();
        among.dedup();
        among
    }

    /// Scores a word read in place of the query's word at `row` at the texts it completes, and marks it there: those
    /// texts match already, by the rest of the query, and elsewhere it would not make a text say the query.
    fn add(&mut self, word: usize, row: usize, said: &[(usize, u64)]) {
        let search = self.search;
        let (rarity, runs) = (search.rarity(word), self.said.len() / WORDS_TOLD);
        for &(text, times) in said {
            self.scores[text] += rarity * part(times as f64, search.lengths[text], search.average);
            self.said[row * runs + text / 64] |= 1 << (text % 64);
        }
        self.rarities[row] = self.rarities[row].max(rarity);
        self.read_as[row].push(word);
    }
}
