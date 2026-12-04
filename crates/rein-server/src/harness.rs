//! The harness's protocol. The process keeps nothing between calls: what a task already recalled travels with it, in
//! `recalled`, so any number of tasks can share one process.
//!
//! - `rein/context` `{ request, query?, subject?, now? }` → `{ system, first, tools, whole, recalled }`
//! - `rein/run` `{ name, input, recalled }` → `{ text, recalled }`; `text` is null for a tool that is not Rein's
//! - `rein/with_rules` `{ text, recalled }` → `{ text, recalled }`, for what the harness's own tools returned
//! - `rein/remember` `{ subject, note }` → `{}` · `rein/memory` `{ subject }` → `{ text }`
//! - `rein/open` `{ docs: [{ path, text }], rules?: [text], lang?, purpose?, budget?, around? }` → `{ handle, tokens }`:
//!   a store built from what the harness holds, with no model; `rein/add` `{ handle, docs?, rules? }` adds to it and
//!   `rein/close` `{ handle }` drops it. `rein/context`, `rein/run` and `rein/with_rules` take `handle` to read it.

use crate::Server;
use crate::rpc::{self, Answer};
use rein::{Context, Request};
use serde_json::{Value, json};

impl Server {
    pub(crate) fn harness_call(&mut self, method: &str, params: &Value) -> Answer {
        match method {
            "ping" => Ok(json!({})),
            "rein/context" => self.context(params),
            "rein/open" => self.open(params),
            "rein/add" => self.add(params),
            "rein/close" => self.close(params),
            "rein/run" => {
                let mut task = self.reading(params)?.resume(recalled(params));
                let text = task.run(rpc::text(params, "name")?, &params["input"]);
                Ok(json!({ "text": text, "recalled": task.recalled() }))
            }
            "rein/with_rules" => {
                let mut task = self.reading(params)?.resume(recalled(params));
                let text = task.with_rules(rpc::text(params, "text")?);
                Ok(json!({ "text": text, "recalled": task.recalled() }))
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
    json!({ "system": task.prefix(), "first": task.first, "tools": task.tools(), "whole": task.whole, "recalled": task.recalled() })
}

fn recalled(params: &Value) -> Vec<String> {
    params["recalled"].as_array().into_iter().flatten().filter_map(Value::as_str).map(str::to_owned).collect()
}
