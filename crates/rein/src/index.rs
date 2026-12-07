//! What Rein builds from a store before it can answer: the pieces, what each costs, and the search over them. It
//! depends only on the store's files, compiled notes and table of meaning, so it is built once, when the store is compiled, and read back
//! when Rein starts, the way search engines keep the segments they wrote instead of indexing again on every open.

use crate::chunk::{FileTexts, InHand, Pieces};
use crate::search::Bm25;
use crate::store::{Store, digest};
use crate::text::tokens_of;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fmt::Write;

/// Raised when the way an index is built changes, so an index written before is built again instead of trusted.
const INDEX_VERSION: u32 = 8;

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
    pub fn build(store: &Store) -> Self {
        Self::built(store, store.docs.as_slice())
    }

    /// The index of a store whose texts are read from `texts`: a file at a time, each read whole once, so only one
    /// is held at a time.
    ///
    /// # Panics
    ///
    /// Only with 4 billion pieces or more.
    pub(crate) fn built<T: FileTexts + ?Sized>(store: &Store, texts: &T) -> Self {
        let docs = &store.docs;
        let by_path: HashMap<&str, usize> = docs.iter().enumerate().map(|(at, doc)| (doc.path.as_str(), at)).collect();
        let (mut pieces, mut cost, mut everything) = (Pieces::default(), Vec::new(), 0);
        // each piece's text is put together once, for what it costs and for the search
        let search = Bm25::new((0..docs.len()).flat_map(|file| {
            let (path, whole) = (texts.path(file), texts.whole(file));
            everything += tokens_of(&whole) + tokens_of(&docs[file].note);
            let made = pieces.push(path, &whole);
            let (doc, hand) = (&docs[by_path[path]], InHand { path, text: &whole });
            made.map(|at| {
                let (title, heading, text) =
                    (pieces.title(&hand, at), pieces.heading(&hand, at), pieces.text(&hand, at));
                cost.push(tokens_of(&text));
                format!("{title} {heading} {} {text} {}", doc.note, doc.questions)
            })
            .collect::<Vec<_>>()
        }))
        .with_meaning(&store.meaning);
        let mut by_cost: Vec<u32> =
            (0..pieces.len()).map(|at| u32::try_from(at).expect("fewer than 4 billion pieces")).collect();
        by_cost.sort_unstable_by_key(|&at| (cost[at as usize], at));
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
    // the table of meaning is part of what the index is built from: another table, another index
    for (word, near) in &store.meaning {
        let _ = write!(all, "{word}\u{1}{}\u{1}", near.join("\u{2}"));
    }
    digest(&all)
}
