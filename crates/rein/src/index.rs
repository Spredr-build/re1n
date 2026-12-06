//! What Rein builds from a store before it can answer: the pieces, what each costs, and the search over them. It
//! depends only on the store's files and compiled notes, so it is built once, when the store is compiled, and read back
//! when Rein starts, the way search engines keep the segments they wrote instead of indexing again on every open.

use crate::chunk::Pieces;
use crate::search::Bm25;
use crate::store::{Store, digest};
use crate::text::tokens_of;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fmt::Write;

/// Raised when the way an index is built changes, so an index written before is built again instead of trusted.
const INDEX_VERSION: u32 = 4;

#[derive(Serialize, Deserialize)]
pub struct Index {
    version: String,
    /// The store it was built from: its files, notes and questions, as one digest.
    of: String,
    pub(crate) pieces: Pieces,
    pub(crate) cost: Vec<usize>,
    /// The pieces from the cheapest up (by place between equal costs): the ones that fit in a few tokens are a run at
    /// the start, found by halving.
    pub(crate) by_cost: Vec<u32>,
    pub(crate) search: Bm25,
    pub(crate) everything: usize,
}

impl Index {
    /// # Panics
    ///
    /// Only with 4 billion pieces or more.
    pub fn build(store: &Store) -> Self {
        let by_path: HashMap<&str, usize> =
            store.docs.iter().enumerate().map(|(at, doc)| (doc.path.as_str(), at)).collect();
        let pieces = Pieces::of(&store.docs);
        let docs = &store.docs;
        // each piece's text is put together once, for what it costs and for the search
        let mut cost = Vec::with_capacity(pieces.len());
        let search = Bm25::new((0..pieces.len()).map(|at| {
            let doc = &docs[by_path[pieces.path(docs, at)]];
            let (title, heading, text) = (pieces.title(docs, at), pieces.heading(docs, at), pieces.text(docs, at));
            cost.push(tokens_of(&text));
            format!("{title} {heading} {} {text} {}", doc.note, doc.questions)
        }));
        let mut by_cost: Vec<u32> =
            (0..pieces.len()).map(|at| u32::try_from(at).expect("fewer than 4 billion pieces")).collect();
        by_cost.sort_unstable_by_key(|&at| (cost[at as usize], at));
        let everything = store.docs.iter().map(|doc| tokens_of(&doc.text) + tokens_of(&doc.note)).sum();
        Self { version: version(), of: source(store), pieces, cost, by_cost, search, everything }
    }

    /// Whether this index was built from this store, by this version of Rein.
    pub fn fits(&self, store: &Store) -> bool {
        self.version == version() && self.of == source(store)
    }
}

fn version() -> String {
    format!("{}.{INDEX_VERSION}", env!("CARGO_PKG_VERSION"))
}

fn source(store: &Store) -> String {
    let mut all = String::new();
    for doc in &store.docs {
        let _ = write!(all, "{}\u{0}{}\u{0}{}\u{0}{}\u{0}", doc.path, doc.hash, doc.note, doc.questions);
    }
    digest(&all)
}
