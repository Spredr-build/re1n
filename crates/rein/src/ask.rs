//! The model that compiles, injected: Rein holds no keys and depends on no provider.

use serde_json::Value;
use std::fmt;

/// Asks a model. `ask_json` must return an object that follows `schema`.
pub trait Ask {
    fn ask(&mut self, system: &str, content: &str) -> Result<String, AskError>;
    fn ask_json(&mut self, system: &str, content: &str, schema: &Value) -> Result<Value, AskError>;
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AskError(pub String);

impl fmt::Display for AskError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.write_str(&self.0)
    }
}

impl std::error::Error for AskError {}

impl<A: Ask + ?Sized> Ask for &mut A {
    fn ask(&mut self, system: &str, content: &str) -> Result<String, AskError> {
        (**self).ask(system, content)
    }

    fn ask_json(&mut self, system: &str, content: &str, schema: &Value) -> Result<Value, AskError> {
        (**self).ask_json(system, content, schema)
    }
}

impl<T: Ask + ?Sized> Ask for Box<T> {
    fn ask(&mut self, system: &str, content: &str) -> Result<String, AskError> {
        (**self).ask(system, content)
    }

    fn ask_json(&mut self, system: &str, content: &str, schema: &Value) -> Result<Value, AskError> {
        (**self).ask_json(system, content, schema)
    }
}
