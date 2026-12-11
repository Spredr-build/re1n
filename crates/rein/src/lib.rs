//! Rein: context for agents as an index, not a deposit.
//!
//! Compile what an agent knows once, when it is written ([`Compile`]); read it in pieces, when a task needs it
//! ([`Rein::context`]). Rein holds no keys and opens no connection: the model that compiles comes in through [`Ask`].
//! The only files it reads are the texts a store keeps on disk ([`Shelving`]).

mod ask;
mod chunk;
pub mod clock;
mod column;
mod compile;
mod context;
mod index;
mod lang;
mod log;
mod memory;
mod search;
mod shelf;
mod store;
mod tables;
mod text;
mod tools;
mod voice;

pub use ask::{Ask, AskError};
pub use chunk::{PIECE_MOST, Piece, chunk};
pub use compile::{Compile, FileAsks, NOTE_WORDS, kept_note, kept_questions};
pub use context::{Context, Found, Options, Rein, Request};
pub use index::Index;
pub use lang::{ALSO_IN_EN, ALSO_IN_ES, Lang, Texts};
pub use memory::{Consolidated, Memory, Note, Subject};
pub use search::{Bm25, Effort, Hit, Search, effort};
pub use shelf::{Shelf, Shelving};
pub use store::{Doc, File, Rule, RuleSource, STORE_VERSION, Source, Store, digest};
pub use text::{plain, tokens, tokens_of, words};
pub use tools::Tool;
