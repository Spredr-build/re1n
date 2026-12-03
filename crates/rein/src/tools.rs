//! The tools a model gets to ask for more, as plain JSON Schema.

use crate::lang::Texts;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Tool {
    pub name: String,
    pub description: String,
    pub input_schema: Value,
}

impl Tool {
    pub fn new(name: impl Into<String>, description: impl Into<String>, input_schema: Value) -> Self {
        Self { name: name.into(), description: description.into(), input_schema }
    }
}

pub(crate) fn knowledge(say: &Texts) -> Vec<Tool> {
    vec![Tool::new(
        "knowledge",
        say.one_tool,
        json!({ "type": "object", "properties": { "query": { "type": "string" }, "path": { "type": "string" }, "contains": { "type": "string" }, "page": { "type": "integer" } } }),
    )]
}

pub(crate) fn search_and_read(say: &Texts, compact: bool) -> Vec<Tool> {
    vec![
        Tool::new(
            "search_knowledge",
            if compact { say.search_short } else { say.search_tool },
            json!({ "type": "object", "properties": { "query": { "type": "string" } }, "required": ["query"] }),
        ),
        Tool::new(
            "read_knowledge",
            if compact { say.read_short } else { say.read_tool },
            json!({ "type": "object", "properties": { "path": { "type": "string" }, "contains": { "type": "string" }, "page": { "type": "integer" } }, "required": ["path"] }),
        ),
    ]
}
