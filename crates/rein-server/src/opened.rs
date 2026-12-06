//! Stores the harness opens from what it holds: an agent's files, a conversation's answers. Built with no model (every
//! rule always loaded), so opening one costs only the time to index it. A file comes with no note and no questions,
//! unless the harness asked its own model what the compiler would (`rein/asks`) and sends the answers with it. Each
//! store lives until the harness closes it; nothing is written to disk.

use crate::Server;
use crate::rpc::{self, Answer, BAD_PARAMS};
use rein::{
    File, FileAsks, Lang, NOTE_WORDS, Options, Rein, RuleSource, Store, digest, kept_note, kept_questions, tokens_of,
};
use serde_json::{Value, json};

impl Server {
    /// The store a call reads: the one it names by `handle`, else the one the process was started with.
    pub(crate) fn reading(&self, params: &Value) -> Result<&Rein, (i64, String)> {
        match params["handle"].as_str() {
            Some(handle) => self.opened.get(handle).ok_or_else(|| (BAD_PARAMS, format!("No store opened as {handle}"))),
            None => Ok(&self.rein),
        }
    }

    pub(crate) fn open(&mut self, params: &Value) -> Answer {
        let base = self.rein.options();
        let number =
            |key: &str, default: usize| params[key].as_u64().and_then(|n| usize::try_from(n).ok()).unwrap_or(default);
        let options = Options {
            purpose: params["purpose"].as_str().unwrap_or_default().to_owned(),
            budget: number("budget", base.budget),
            around: number("around", base.around),
            ..base.clone()
        };
        let lang = params["lang"].as_str().unwrap_or("es");
        let store = stored(files(&params["docs"])?, rules(&params["rules"], 0), lang);
        let rein = Rein::new(store, options);
        let tokens = held(&rein);
        self.last_handle += 1;
        let handle = format!("h{}", self.last_handle);
        self.opened.insert(handle.clone(), rein);
        Ok(json!({ "handle": handle, "tokens": tokens }))
    }

    /// More files or rules for an opened store: a file with a path it already holds replaces it.
    pub(crate) fn add(&mut self, params: &Value) -> Answer {
        let handle = rpc::text(params, "handle")?;
        let Some(rein) = self.opened.remove(handle) else {
            return Err((BAD_PARAMS, format!("No store opened as {handle}")));
        };
        let options = rein.options().clone();
        let before = rein.store().clone();
        let added = match files(&params["docs"]) {
            Ok(added) => added,
            Err(error) => {
                self.opened.insert(handle.to_owned(), rein);
                return Err(error);
            }
        };
        let mut kept: Vec<Given> = before
            .docs
            .into_iter()
            .filter(|doc| !added.iter().any(|one| one.file.path == doc.path))
            .map(|doc| Given { file: File::new(doc.path, doc.text), note: doc.note, questions: doc.questions })
            .collect();
        kept.extend(added);
        let mut all_rules: Vec<RuleSource> =
            before.rules.into_iter().map(|rule| RuleSource { id: rule.id, text: rule.text, always: true }).collect();
        let more = rules(&params["rules"], all_rules.len());
        for rule in more {
            if !all_rules.iter().any(|one| one.text == rule.text) {
                all_rules.push(rule);
            }
        }
        let rein = Rein::new(stored(kept, all_rules, &before.lang), options);
        let tokens = held(&rein);
        self.opened.insert(handle.to_owned(), rein);
        Ok(json!({ "handle": handle, "tokens": tokens }))
    }

    pub(crate) fn close(&mut self, params: &Value) -> Answer {
        self.opened.remove(rpc::text(params, "handle")?);
        Ok(json!({}))
    }
}

/// What the compiler would ask a model about each file, for a harness that compiles with its own: the hash says when
/// an answer it kept still holds.
pub(crate) fn asks(params: &Value) -> Answer {
    let lang = Lang::from_code(params["lang"].as_str().unwrap_or("es"));
    let asks: Vec<Value> = files(&params["docs"])?
        .iter()
        .map(|one| {
            let FileAsks { note, questions, content } = FileAsks::of(&one.file, lang, NOTE_WORDS);
            json!({ "path": one.file.path, "hash": digest(&one.file.text), "note": note, "questions": questions, "content": content })
        })
        .collect();
    Ok(json!({ "asks": asks }))
}

/// A file as the harness hands it over, with what its model wrote about it, if anything.
struct Given {
    file: File,
    note: String,
    questions: String,
}

fn files(docs: &Value) -> Result<Vec<Given>, (i64, String)> {
    let Some(list) = docs.as_array() else { return Ok(Vec::new()) };
    list.iter()
        .map(|doc| match (doc["path"].as_str(), doc["text"].as_str()) {
            (Some(path), Some(text)) if !path.is_empty() => Ok(Given {
                file: File::new(path, text),
                note: doc["note"].as_str().map(|note| kept_note(note, NOTE_WORDS)).unwrap_or_default(),
                questions: doc["questions"].as_str().map(kept_questions).unwrap_or_default(),
            }),
            _ => Err((BAD_PARAMS, "each doc needs a path and a text".to_owned())),
        })
        .collect()
}

/// The store of what was given: each file with its note and questions, every rule always loaded.
fn stored(given: Vec<Given>, rules: Vec<RuleSource>, lang: &str) -> Store {
    let written: Vec<(String, String)> = given.iter().map(|one| (one.note.clone(), one.questions.clone())).collect();
    let mut store = Store::uncompiled(given.into_iter().map(|one| one.file).collect(), rules, lang);
    for (doc, (note, questions)) in store.docs.iter_mut().zip(written) {
        doc.note = note;
        doc.questions = questions;
    }
    store
}

/// Rules given as texts, numbered on from `after`.
fn rules(given: &Value, after: usize) -> Vec<RuleSource> {
    given
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(Value::as_str)
        .map(str::trim)
        .filter(|text| !text.is_empty())
        .enumerate()
        .map(|(at, text)| RuleSource::new(format!("r{}", after + at + 1), text).always())
        .collect()
}

/// What the opened store holds, in tokens: what reading it whole would cost.
fn held(rein: &Rein) -> usize {
    rein.store().docs.iter().map(|doc| tokens_of(&doc.text)).sum()
}
