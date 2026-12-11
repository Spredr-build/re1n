//! A compiled store: the files with what the compiler wrote about them, and the rules with their subjects. Its JSON is
//! the same one every version of Rein has written.

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;
use std::fmt::Write;

pub const STORE_VERSION: u32 = 1;

/// Anything with a path and a text: a file to compile, or a compiled one.
pub trait Source {
    fn path(&self) -> &str;
    fn text(&self) -> &str;
}

/// A file as it is written, and when it last was (`YYYY-MM-DD`, or empty when it is not known): of two that answer
/// alike, the newer comes first.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct File {
    pub path: String,
    pub text: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub date: String,
}

impl File {
    pub fn new(path: impl Into<String>, text: impl Into<String>) -> Self {
        Self { path: path.into(), text: text.into(), date: String::new() }
    }

    /// The file as it was last written on `date` (`YYYY-MM-DD`; anything longer is cut to the day).
    #[must_use]
    pub fn written(mut self, date: &str) -> Self {
        self.date = date.chars().take(10).collect();
        self
    }
}

/// A rule the owner gave the agent. An `always` rule is loaded and never recalled, like a signature.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct RuleSource {
    pub id: String,
    pub text: String,
    #[serde(default)]
    pub always: bool,
}

impl RuleSource {
    pub fn new(id: impl Into<String>, text: impl Into<String>) -> Self {
        Self { id: id.into(), text: text.into(), always: false }
    }

    #[must_use]
    pub fn always(mut self) -> Self {
        self.always = true;
        self
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Doc {
    pub path: String,
    #[serde(default)]
    pub hash: String,
    pub text: String,
    #[serde(default)]
    pub note: String,
    #[serde(default)]
    pub questions: String,
    /// When the file was last written, as [`File::date`].
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub date: String,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Rule {
    pub id: String,
    pub text: String,
    #[serde(default)]
    pub always: bool,
    #[serde(default)]
    pub hash: String,
    #[serde(default)]
    pub topics: Vec<String>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Store {
    pub version: u32,
    pub lang: String,
    pub note_words: usize,
    pub compiled_at: String,
    pub asked: usize,
    pub docs: Vec<Doc>,
    pub rules: Vec<Rule>,
    /// Words near each word in meaning, nearest first: «enfermedad» → «disease», «illness». Made by whoever indexes the
    /// store, with any model of meaning; Rein knows no language and only reads it (`search/meaning.rs`). Empty, the
    /// search reads every word as itself.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub meaning: BTreeMap<String, Vec<String>>,
    /// Who speaks in the store's files, when they hold conversations: a line that starts with one of these and «: »
    /// starts that voice's turn, each turn starts a piece, and a piece says whose it is (`voice.rs`). Named
    /// by whoever makes the store, who knows how its files write who speaks; Rein reads no name as a voice by itself.
    /// Empty: no file is read as a conversation.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub voices: Vec<String>,
}

impl Store {
    /// A store made without a model: each file as it is, with no note and no questions, and every rule always loaded
    /// (rules with no subjects are never recalled, so they go in the prefix). What an agent builds from its files when
    /// it holds no key, in the time it takes to index them.
    pub fn uncompiled(files: Vec<File>, rules: Vec<RuleSource>, lang: &str) -> Self {
        Self {
            version: STORE_VERSION,
            lang: lang.to_owned(),
            note_words: 0,
            compiled_at: String::new(),
            asked: 0,
            docs: files
                .into_iter()
                .map(|file| Doc {
                    hash: digest(&file.text),
                    path: file.path,
                    text: file.text,
                    note: String::new(),
                    questions: String::new(),
                    date: file.date,
                })
                .collect(),
            rules: rules
                .into_iter()
                .map(|rule| Rule {
                    hash: digest(&rule.text),
                    id: rule.id,
                    text: rule.text,
                    always: true,
                    topics: Vec::new(),
                })
                .collect(),
            meaning: BTreeMap::new(),
            voices: Vec::new(),
        }
    }

    /// The store with this table of words near each word in meaning, as [`Store::meaning`].
    #[must_use]
    pub fn with_meaning(mut self, meaning: BTreeMap<String, Vec<String>>) -> Self {
        self.meaning = meaning;
        self
    }

    /// The store with the voices its files are written in, as [`Store::voices`].
    #[must_use]
    pub fn with_voices(mut self, voices: Vec<String>) -> Self {
        self.voices = voices;
        self
    }
}

impl Source for File {
    fn path(&self) -> &str {
        &self.path
    }
    fn text(&self) -> &str {
        &self.text
    }
}

impl Source for Doc {
    fn path(&self) -> &str {
        &self.path
    }
    fn text(&self) -> &str {
        &self.text
    }
}

/// The first 16 hex digits of a text's SHA-256: how a store knows what changed.
pub fn digest(text: &str) -> String {
    Sha256::digest(text.as_bytes()).iter().take(8).fold(String::with_capacity(16), |mut out, byte| {
        let _ = write!(out, "{byte:02x}");
        out
    })
}
