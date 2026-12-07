//! The harness's protocol. The process keeps nothing between calls: what a task already recalled travels with it, in
//! `recalled`, and the pieces it was already shown, in `shown` (so that searching again brings what it does not have
//! yet), so any number of tasks can share one process. A caller that does not send `shown` back gets searches that
//! may repeat what the task already has.
//!
//! - `rein/context` `{ request, query?, subject?, now? }` → `{ system, first, tools, whole, recalled, shown }`
//! - `rein/run` `{ name, input, recalled, shown }` → `{ text, recalled, shown }`; `text` is null for a tool that is
//!   not Rein's
//! - `rein/with_rules` `{ text, recalled, shown }` → `{ text, recalled, shown }`, for what the harness's own tools
//!   returned
//! - `rein/remember` `{ subject, note }` → `{}` · `rein/memory` `{ subject }` → `{ text }`
//! - `rein/open` `{ docs: [{ path, text, note?, questions? }], rules?: [text], meaning?, lang?, purpose?, budget?, around? }` →
//!   `{ handle, tokens }`: a store built from what the harness holds, with no model; `rein/add` `{ handle, docs?,
//!   rules?, meaning? }` adds to it and `rein/close` `{ handle }` drops it. `rein/context`, `rein/run` and `rein/with_rules` take
//!   `handle` to read it.
//! - `rein/asks` `{ docs: [{ path, text }], lang? }` → `{ asks: [{ path, hash, note, questions, content }] }`: what the
//!   compiler would ask a model about each file. A harness with a model of its own asks it (`note` and `questions` are
//!   the instructions, `content` what they read) and sends the answers as each doc's `note` and `questions` in
//!   `rein/open` or `rein/add`; it may keep them by `hash`, which changes only when the file does.
//! - `rein/words` `{ handle?, least? }` → `{ words: [[word, pieces]] }`: the words a store says, from those `least`
//!   pieces say (2 by default). A harness with a model of meaning asks it for the words near each, and sends them as
//!   `meaning: { word: [near, …] }` in `rein/open` or `rein/add`; Rein reads a near word only where the word itself is
//!   out of place (`rein/src/search/meaning.rs`).

use crate::rpc::{self, Answer};
use crate::{Server, opened};
use rein::{Context, Rein, Request};
use serde_json::{Value, json};

impl Server {
    pub(crate) fn harness_call(&mut self, method: &str, params: &Value) -> Answer {
        match method {
            "ping" => Ok(json!({})),
            "rein/context" => self.context(params),
            "rein/open" => self.open(params),
            "rein/asks" => opened::asks(params),
            "rein/add" => self.add(params),
            "rein/words" => self.words(params),
            "rein/close" => self.close(params),
            "rein/run" => {
                let mut task = resumed(self.reading(params)?, params);
                let text = task.run(rpc::text(params, "name")?, &params["input"]);
                Ok(json!({ "text": text, "recalled": task.recalled(), "shown": task.shown() }))
            }
            "rein/with_rules" => {
                let mut task = resumed(self.reading(params)?, params);
                let text = task.with_rules(rpc::text(params, "text")?);
                Ok(json!({ "text": text, "recalled": task.recalled(), "shown": task.shown() }))
            }
            "rein/remember" => {
                self.remember(rpc::text(params, "subject")?, rpc::text(params, "note")?);
                Ok(json!({}))
            }
            "rein/memory" => Ok(json!({ "text": self.memory.recall(rpc::text(params, "subject")?, self.lang()) })),
            other => rpc::unknown(other),
        }
    }

    fn context(&self, params: &Value) -> Answer {
        let rein = self.reading(params)?;
        let mut request = Request::new(rpc::text(params, "request")?);
        if let Some(query) = params["query"].as_str() {
            request = request.query(query);
        }
        if let Some(subject) = params["subject"].as_str().filter(|subject| !subject.is_empty()) {
            request = request.subject(subject, &self.memory);
        }
        if let Some(now) = params["now"].as_str() {
            request = request.now(now);
        }
        Ok(described(&rein.context(request)))
    }
}

fn described(task: &Context<'_>) -> Value {
    json!({
        "system": task.prefix(),
        "first": task.first,
        "tools": task.tools(),
        "whole": task.whole,
        "recalled": task.recalled(),
        "shown": task.shown(),
    })
}

/// The task a call continues, from the `recalled` and `shown` it sends back.
fn resumed<'r>(rein: &'r Rein, params: &Value) -> Context<'r> {
    rein.resume(texts(&params["recalled"])).with_shown(texts(&params["shown"]))
}

fn texts(value: &Value) -> Vec<String> {
    value.as_array().into_iter().flatten().filter_map(Value::as_str).map(str::to_owned).collect()
}
