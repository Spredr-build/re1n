//! Rein as a resident process: it loads the store and its index once, then answers over stdio, JSON-RPC 2.0, one
//! message per line. Two ways to talk to it:
//!
//! - **harness**: the code that calls the model asks Rein for the context before the model thinks (`rein/context`)
//!   and has Rein answer the model's `knowledge` calls (`rein/run`). The form Rein was measured in.
//! - **MCP**: the model calls Rein's tools itself, for clients whose loop cannot be changed.
//!
//! Memory is consolidated after a note is kept and its answer sent, never while someone waits for a context.

mod harness;
mod mcp;
mod opened;
mod rpc;

use rein::{Ask, Index, Lang, Memory, Options, Rein, Store, clock};
use serde_json::Value;
use std::collections::HashMap;
use std::io::{self, BufRead, Write};

fn mcp_options() -> Options {
    Options { rules_by_number: false, ..Options::default() }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Mode {
    Harness,
    Mcp,
}

pub struct Server {
    mode: Mode,
    rein: Rein,
    memory: Memory,
    ask: Option<Box<dyn Ask>>,
    on_memory_change: Box<dyn FnMut(&Memory)>,
    unsettled: Vec<String>,
    /// Stores the harness opened from what it holds (`rein/open`), by handle: built without a model, gone on close.
    opened: HashMap<String, Rein>,
    last_handle: u64,
}

impl Server {
    /// For the code that calls the model: Rein's own prefix goes in its system prompt, so rules are recalled by number.
    pub fn harness(store: Store, memory: Memory, options: Options) -> Self {
        Self::new(Mode::Harness, Rein::new(store, options), memory)
    }

    /// For an MCP client: its own prompt holds the instructions, not Rein's prefix, so rules are recalled by their text.
    pub fn mcp(store: Store, memory: Memory) -> Self {
        Self::new(Mode::Mcp, Rein::new(store, mcp_options()), memory)
    }

    /// [`Server::harness`] over the index written when the store was compiled, so starting does not index again.
    pub fn harness_indexed(store: Store, index: Index, memory: Memory, options: Options) -> Self {
        Self::new(Mode::Harness, Rein::with_index(store, index, options), memory)
    }

    /// [`Server::mcp`] over the index written when the store was compiled.
    pub fn mcp_indexed(store: Store, index: Index, memory: Memory) -> Self {
        Self::new(Mode::Mcp, Rein::with_index(store, index, mcp_options()), memory)
    }

    fn new(mode: Mode, rein: Rein, memory: Memory) -> Self {
        Self {
            mode,
            rein,
            memory,
            ask: None,
            on_memory_change: Box::new(|_| {}),
            unsettled: Vec::new(),
            opened: HashMap::new(),
            last_handle: 0,
        }
    }

    /// The model that consolidates memory. Without one, notes are read with their days.
    #[must_use]
    pub fn ask(mut self, ask: impl Ask + 'static) -> Self {
        self.ask = Some(Box::new(ask));
        self
    }

    /// Called with the memory each time it changes, to write it down.
    #[must_use]
    pub fn on_memory_change(mut self, save: impl FnMut(&Memory) + 'static) -> Self {
        self.on_memory_change = Box::new(save);
        self
    }

    pub fn memory(&self) -> &Memory {
        &self.memory
    }

    /// The answer to one message; `None` for a notification, which gets none.
    pub fn handle(&mut self, message: &Value) -> Option<Value> {
        let mode = self.mode;
        rpc::answer(message, |method, params| match mode {
            Mode::Harness => self.harness_call(method, params),
            Mode::Mcp => self.mcp_call(method, params),
        })
    }

    /// Does the work left for after answering: consolidating the subjects that got new notes.
    pub fn settle(&mut self) {
        let Some(ask) = self.ask.as_mut() else { return };
        let lang = self.rein.lang();
        for subject in std::mem::take(&mut self.unsettled) {
            if let Ok(Some(_)) = self.memory.consolidate(&subject, ask, &clock::today(), lang) {
                (self.on_memory_change)(&self.memory);
            }
        }
    }

    /// Answers every line of `input` on `output` until `input` ends.
    pub fn serve(&mut self, input: impl BufRead, output: impl Write) -> io::Result<()> {
        rpc::serve(self, input, output)
    }

    fn remember(&mut self, subject: &str, note: &str) {
        self.memory.remember(subject, note, &clock::today());
        (self.on_memory_change)(&self.memory);
        if self.ask.is_some() && !self.unsettled.iter().any(|one| one == subject) {
            self.unsettled.push(subject.to_owned());
        }
    }

    fn lang(&self) -> Lang {
        self.rein.lang()
    }
}
