//! Stores the harness opens from what it holds: an agent's files, a conversation's answers. Built with no model (no
//! notes, no questions, every rule always loaded), so opening one costs only the time to index it. Each lives until
//! the harness closes it; nothing is written to disk.

use crate::Server;
use crate::rpc::{self, Answer, BAD_PARAMS};
use rein::{File, Options, Rein, RuleSource, Store, tokens_of};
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
        let store = Store::uncompiled(files(&params["docs"])?, rules(&params["rules"], 0), lang);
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
        let mut kept: Vec<File> = before
            .docs
            .into_iter()
            .filter(|doc| !added.iter().any(|file| file.path == doc.path))
            .map(|doc| File::new(doc.path, doc.text))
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
        let rein = Rein::new(Store::uncompiled(kept, all_rules, &before.lang), options);
        let tokens = held(&rein);
        self.opened.insert(handle.to_owned(), rein);
        Ok(json!({ "handle": handle, "tokens": tokens }))
    }

    pub(crate) fn close(&mut self, params: &Value) -> Answer {
        self.opened.remove(rpc::text(params, "handle")?);
        Ok(json!({}))
    }
}

fn files(docs: &Value) -> Result<Vec<File>, (i64, String)> {
    let Some(list) = docs.as_array() else { return Ok(Vec::new()) };
    list.iter()
        .map(|doc| match (doc["path"].as_str(), doc["text"].as_str()) {
            (Some(path), Some(text)) if !path.is_empty() => Ok(File::new(path, text)),
            _ => Err((BAD_PARAMS, "each doc needs a path and a text".to_owned())),
        })
        .collect()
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
