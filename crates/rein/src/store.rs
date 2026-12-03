//! A compiled store: the files with what the compiler wrote about them, and the rules with their subjects. Its JSON is
//! the same one every version of Rein has written.

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::fmt::Write;

pub const STORE_VERSION: u32 = 1;

/// Anything with a path and a text: a file to compile, or a compiled one.
pub trait Source {
    fn path(&self) -> &str;
    fn text(&self) -> &str;
}

/// A file as it is written.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct File {
    pub path: String,
    pub text: String,
}

impl File {
    pub fn new(path: impl Into<String>, text: impl Into<String>) -> Self {
        Self { path: path.into(), text: text.into() }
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
