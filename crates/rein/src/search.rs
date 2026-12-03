//! BM25 over any texts. Rein reads each piece alongside its file's compiled note and questions, so «the money back»
//! finds «refund».

use crate::log::ln;
use crate::text::words;
use std::collections::HashMap;

const K1: f64 = 1.2;
const B: f64 = 0.75;

#[derive(serde::Serialize, serde::Deserialize)]
pub struct Bm25 {
    /// Each word once, by the number the index knows it by.
    ids: HashMap<String, usize>,
    lengths: Vec<usize>,
    /// Per text, the words it says and how often, by number and in order of number.
    counts: Vec<Vec<(usize, usize)>>,
    document_frequency: Vec<usize>,
    average: f64,
}

/// A position in the indexed list and how well it matched.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Hit {
    pub index: usize,
    pub score: f64,
}

impl Bm25 {
    pub fn new<T: AsRef<str>>(texts: impl IntoIterator<Item = T>) -> Self {
        let mut ids: HashMap<String, usize> = HashMap::new();
        let mut lengths = Vec::new();
        let mut counts = Vec::new();
        let mut document_frequency = Vec::new();
        for text in texts {
            let terms = words(text.as_ref());
            lengths.push(terms.len());
            let mut said: Vec<usize> = terms
                .into_iter()
                .map(|term| {
                    let next = ids.len();
                    *ids.entry(term).or_insert(next)
                })
                .collect();
            said.sort_unstable();
            let mut count: Vec<(usize, usize)> = Vec::new();
            for id in said {
                match count.last_mut() {
                    Some((last, times)) if *last == id => *times += 1,
                    _ => count.push((id, 1)),
                }
            }
            document_frequency.resize(ids.len(), 0);
            for &(id, _) in &count {
                document_frequency[id] += 1;
            }
            counts.push(count);
        }
        let average = lengths.iter().sum::<usize>() as f64 / lengths.len().max(1) as f64;
        Self { ids, lengths, counts, document_frequency, average }
    }

    /// The best matches for a query, best first; equal scores keep the order they were indexed in.
    pub fn rank(&self, query: &str, limit: usize) -> Vec<Hit> {
        let terms: Vec<Option<usize>> = words(query).iter().map(|term| self.ids.get(term).copied()).collect();
        let total = self.lengths.len() as f64;
        let mut hits: Vec<Hit> = self
            .counts
            .iter()
            .enumerate()
            .map(|(index, count)| {
                let mut score = 0.0;
                for &term in &terms {
                    let Some(id) = term else { continue };
                    let Ok(at) = count.binary_search_by_key(&id, |&(said, _)| said) else { continue };
                    let frequency = count[at].1;
                    let known = self.document_frequency[id] as f64;
                    let frequency = frequency as f64;
                    let rarity = ln(1.0 + (total - known + 0.5) / (known + 0.5));
                    let length = B * self.lengths[index] as f64 / self.average;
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
}
