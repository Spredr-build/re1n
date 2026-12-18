//! What Rein builds from a store before it can answer: the pieces, what each costs, and the search over them. It
//! depends only on the store's files, compiled notes and table of meaning, so it is built once, when the store is compiled, and read back
//! when Rein starts, the way search engines keep the segments they wrote instead of indexing again on every open.
//!
//! An index can be written to one file ([`Index::write`]) and opened from it ([`Index::open`]): then it holds in memory
//! only what every query reads (how many words each piece has, and what it costs), and reads the rest from the file by
//! position when a query asks for it. It answers the same either way.

use crate::chunk::{FileTexts, InHand, Pieces, PiecesPlaces};
use crate::column::{Column, Place, write_slice};
use crate::search::{Bm25, Bm25Head};
use crate::shelf::read_at;
use crate::store::{Store, digest};
use crate::text::tokens_of;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fmt::Write as _;
use std::fs;
use std::io::{self, BufWriter, Seek, SeekFrom, Write};
use std::path::Path;
use std::sync::Arc;

/// Raised when the way an index is built changes, so an index written before is built again instead of trusted.
const INDEX_VERSION: u32 = 10;
/// How an index's file starts: these bytes, then where its head is (its first byte and its length, 8 bytes each).
const MAGIC: &[u8; 8] = b"REINIDX1";
const START: usize = 24;

#[derive(Serialize, Deserialize)]
pub struct Index {
    version: String,
    /// The store it was built from: its files, notes and questions, as one digest.
    of: String,
    pub(crate) pieces: Pieces,
    /// What each piece costs, in tokens: read for every match a pick weighs, so always in memory.
    pub(crate) cost: Vec<u32>,
    /// The pieces from the cheapest up (by place between equal costs): the ones that fit in a few tokens are a run at
    /// the start, found by halving.
    pub(crate) by_cost: Column<u32>,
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
        let (mut pieces, mut cost, mut everything) = (Pieces::speaking(&store.voices), Vec::new(), 0);
        // each piece's text is put together once, for what it costs and for the search
        let search = Bm25::new((0..docs.len()).flat_map(|file| {
            let (path, whole) = (texts.path(file), texts.whole(file));
            everything += tokens_of(&whole) + tokens_of(&docs[file].note);
            let made = pieces.push(path, &whole);
            let (doc, hand) = (&docs[by_path[path]], InHand { path, text: &whole });
            made.map(|at| {
                let (title, heading, text) =
                    (pieces.title(&hand, at), pieces.heading(&hand, at), pieces.text(&hand, at));
                cost.push(u32::try_from(tokens_of(&text)).expect("fewer than 4 billion tokens a piece"));
                format!("{title} {heading} {} {text} {}", doc.note, doc.questions)
            })
            .collect::<Vec<_>>()
        }))
        .with_meaning(&store.meaning);
        let mut by_cost: Vec<u32> =
            (0..pieces.len()).map(|at| u32::try_from(at).expect("fewer than 4 billion pieces")).collect();
        by_cost.sort_unstable_by_key(|&at| (cost[at as usize], at));
        Self { version: version(), of: source(store), pieces, cost, by_cost: Column::from(by_cost), search, everything }
    }

    /// Writes the index to a file at `path`, to be opened with [`Index::open`].
    pub fn write(&self, path: impl AsRef<Path>) -> io::Result<()> {
        let mut out = BufWriter::new(fs::File::create(path)?);
        out.write_all(MAGIC)?;
        out.write_all(&[0; 16])?;
        let mut at = START as u64;
        let pieces = self.pieces.write_to(&mut out, &mut at)?;
        let cost = write_slice(&self.cost, &mut out, &mut at)?;
        let by_cost = self.by_cost.write_to(&mut out, &mut at)?;
        let search = self.search.write_to(&mut out, &mut at)?;
        let head = Head {
            version: self.version.clone(),
            of: self.of.clone(),
            everything: self.everything,
            pieces,
            cost,
            by_cost,
            search,
        };
        let head = serde_json::to_vec(&head).map_err(io::Error::other)?;
        out.write_all(&head)?;
        let mut file = out.into_inner().map_err(io::IntoInnerError::into_error)?;
        file.seek(SeekFrom::Start(MAGIC.len() as u64))?;
        file.write_all(&at.to_le_bytes())?;
        file.write_all(&(head.len() as u64).to_le_bytes())?;
        file.flush()
    }

    /// The index written to `path` by [`Index::write`]. It keeps the file open and reads from it while it answers, so
    /// the file can lose its name once it is open, but not be changed.
    pub fn open(path: impl AsRef<Path>) -> io::Result<Self> {
        let file = Arc::new(fs::File::open(path)?);
        let mut start = [0; START];
        read_at(&file, &mut start, 0)?;
        if &start[..MAGIC.len()] != MAGIC {
            return Err(io::Error::new(io::ErrorKind::InvalidData, "not an index Rein wrote"));
        }
        let number = |from: usize| u64::from_le_bytes(start[from..from + 8].try_into().unwrap_or_default());
        let mut head = vec![0; usize::try_from(number(16)).map_err(io::Error::other)?];
        read_at(&file, &mut head, number(8))?;
        let head: Head =
            serde_json::from_slice(&head).map_err(|error| io::Error::new(io::ErrorKind::InvalidData, error))?;
        Ok(Self {
            version: head.version,
            of: head.of,
            pieces: Pieces::open(&file, head.pieces),
            cost: Column::read_whole(&file, head.cost)?,
            by_cost: Column::on_disk(&file, head.by_cost),
            search: Bm25::open(&file, head.search)?,
            everything: head.everything,
        })
    }

    /// Whether this index was built from this store, by this version of Rein.
    pub fn fits(&self, store: &Store) -> bool {
        self.version == version() && self.of == source(store)
    }
}

/// What an index's file says of it beside its columns: written last, as JSON.
#[derive(Serialize, Deserialize)]
struct Head {
    version: String,
    of: String,
    everything: usize,
    pieces: PiecesPlaces,
    cost: Place,
    by_cost: Place,
    search: Bm25Head,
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
    // so are the voices, which cut the files otherwise; a store with none keeps the digest it always had
    for voice in &store.voices {
        let _ = write!(all, "{voice}\u{3}");
    }
    digest(&all)
}
