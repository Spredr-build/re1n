//! BM25 over any texts. Rein reads each piece alongside its file's compiled note and questions, so «the money back»
//! finds «refund».

use crate::log::ln;
use crate::text::words;
use std::collections::HashMap;

const K1: f64 = 1.2;
const B: f64 = 0.75;

pub struct Bm25 {
    lengths: Vec<usize>,
    counts: Vec<HashMap<String, usize>>,
    document_frequency: HashMap<String, usize>,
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
        let mut lengths = Vec::new();
        let mut counts = Vec::new();
        let mut document_frequency: HashMap<String, usize> = HashMap::new();
        for text in texts {
            let terms = words(text.as_ref());
            let mut count: HashMap<String, usize> = HashMap::new();
            for term in &terms {
                *count.entry(term.clone()).or_default() += 1;
            }
            for term in count.keys() {
                *document_frequency.entry(term.clone()).or_default() += 1;
            }
            lengths.push(terms.len());
            counts.push(count);
        }
        let average = lengths.iter().sum::<usize>() as f64 / lengths.len().max(1) as f64;
        Self { lengths, counts, document_frequency, average }
    }

    /// The best matches for a query, best first; equal scores keep the order they were indexed in.
    pub fn rank(&self, query: &str, limit: usize) -> Vec<Hit> {
        let terms = words(query);
        let total = self.lengths.len() as f64;
        let mut hits: Vec<Hit> = self
            .counts
            .iter()
            .enumerate()
            .map(|(index, count)| {
                let mut score = 0.0;
                for term in &terms {
                    let Some(&frequency) = count.get(term) else { continue };
                    let known = *self.document_frequency.get(term).unwrap_or(&0) as f64;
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
