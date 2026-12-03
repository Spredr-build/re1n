//! Memory as an agent writes it: notes about a subject (a customer, a thread), each with the day it was noted.
//! Nothing says when a note stopped being true; consolidating, with a model and only when the notes change, turns
//! them into what is true today. Until then the notes are read with their days.

use crate::ask::{Ask, AskError};
use crate::lang::Lang;
use crate::store::digest;
use crate::text::trim;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Memory {
    pub subjects: BTreeMap<String, Subject>,
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Subject {
    pub notes: Vec<Note>,
    pub compiled: Option<Consolidated>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Note {
    pub text: String,
    pub noted: String,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Consolidated {
    pub text: String,
    pub from: String,
    pub today: String,
}

impl Subject {
    fn digest(&self) -> String {
        digest(&serde_json::to_string(&self.notes).unwrap_or_default())
    }

    fn newest_first(&self) -> Vec<String> {
        let mut notes: Vec<&Note> = self.notes.iter().collect();
        notes.sort_by(|a, b| b.noted.cmp(&a.noted));
        notes.into_iter().map(|note| format!("- ({}) {}", note.noted, note.text)).collect()
    }
}

impl Memory {
    pub fn remember(&mut self, subject: &str, text: &str, day: &str) {
        let entry = self.subjects.entry(subject.to_owned()).or_default();
        entry.notes.push(Note { text: trim(text).to_owned(), noted: day.to_owned() });
    }

    /// Makes a subject's notes into what is true today, unless they did not change since the last time.
    pub fn consolidate(
        &mut self,
        subject: &str,
        ask: &mut impl Ask,
        today: &str,
        lang: Lang,
    ) -> Result<Option<String>, AskError> {
        let Some(entry) = self.subjects.get_mut(subject).filter(|entry| !entry.notes.is_empty()) else {
            return Ok(None);
        };
        let from = entry.digest();
        if let Some(done) = entry.compiled.as_ref().filter(|done| done.from == from && done.today == today) {
            return Ok(Some(done.text.clone()));
        }
        let content = format!("{subject}\n{}", entry.newest_first().join("\n"));
        let text = trim(&ask.ask(&lang.texts().consolidate(today), &content)?).to_owned();
        entry.compiled = Some(Consolidated { text: text.clone(), from, today: today.to_owned() });
        Ok(Some(text))
    }

    /// What to tell the model about a subject: the consolidated text when it is current, else the notes with days.
    pub fn recall(&self, subject: &str, lang: Lang) -> String {
        let Some(entry) = self.subjects.get(subject).filter(|entry| !entry.notes.is_empty()) else {
            return String::new();
        };
        let say = lang.texts();
        match &entry.compiled {
            Some(done) if done.from == entry.digest() => format!("{}\n{}", say.memory, done.text),
            _ => std::iter::once(say.notes.to_owned()).chain(entry.newest_first()).collect::<Vec<_>>().join("\n"),
        }
    }
}
