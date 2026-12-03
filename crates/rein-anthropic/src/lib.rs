//! Rein's compiler on Anthropic's Messages API. It keeps the bill, so a store can say what it cost to build.

use rein::{Ask, AskError};
use serde_json::{Value, json};
use std::time::Duration;

const ENDPOINT: &str = "https://api.anthropic.com/v1/messages";
const API_VERSION: &str = "2026-10-21";
const MAX_TOKENS: u32 = 4000;
pub const DEFAULT_MODEL: &str = "claude-haiku-5-5";

/// Dollars per million tokens, in and out.
const PRICES: &[(&str, f64, f64)] =
    &[("claude-haiku-5-5", 0.10, 0.50), ("claude-sonnet-5-5", 2.0, 10.0), ("claude-opus-5-5", 4.0, 20.0)];

/// Rein's prefix as the `system` of a Messages request, marked for the prompt cache: it is the same in every task.
pub fn cached_system(prefix: &str) -> Value {
    json!([{ "type": "text", "text": prefix, "cache_control": { "type": "ephemeral" } }])
}

/// What compiling has cost so far. `dollars` stays at zero for a model with no known price.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Bill {
    pub calls: u32,
    pub input_tokens: u64,
    pub output_tokens: u64,
    pub dollars: f64,
}

enum Credential {
    Key(String),
    Token(String),
}

pub struct AnthropicAsk {
    agent: ureq::Agent,
    credential: Credential,
    model: String,
    effort: String,
    pub bill: Bill,
}

impl AnthropicAsk {
    /// From `ANTHROPIC_API_KEY`, or else `ANTHROPIC_AUTH_TOKEN`; `None` when neither is set.
    pub fn from_env() -> Option<Self> {
        let read = |name| std::env::var(name).ok().filter(|value: &String| !value.trim().is_empty());
        let credential = read("ANTHROPIC_API_KEY")
            .map(Credential::Key)
            .or_else(|| read("ANTHROPIC_AUTH_TOKEN").map(Credential::Token))?;
        let agent = ureq::Agent::config_builder()
            .timeout_global(Some(Duration::from_secs(300)))
            .http_status_as_error(false)
            .build()
            .into();
        Some(Self {
            agent,
            credential,
            model: DEFAULT_MODEL.to_owned(),
            effort: "low".to_owned(),
            bill: Bill::default(),
        })
    }

    #[must_use]
    pub fn model(mut self, model: impl Into<String>) -> Self {
        self.model = model.into();
        self
    }

    #[must_use]
    pub fn effort(mut self, effort: impl Into<String>) -> Self {
        self.effort = effort.into();
        self
    }

    fn send(&mut self, system: &str, content: &str, schema: Option<&Value>) -> Result<String, AskError> {
        let mut output = json!({ "effort": self.effort });
        if let Some(schema) = schema {
            output["format"] = json!({ "type": "json_schema", "schema": schema });
        }
        let body = json!({
            "model": self.model, "max_tokens": MAX_TOKENS, "system": system,
            "messages": [{ "role": "user", "content": content }], "output_config": output,
        });
        let request = self.agent.post(ENDPOINT).header("anthropic-version", API_VERSION);
        let request = match &self.credential {
            Credential::Key(key) => request.header("x-api-key", key),
            Credential::Token(token) => request.header("authorization", &format!("Bearer {token}")),
        };
        let mut response = request.send_json(&body).map_err(|error| AskError(format!("Anthropic: {error}")))?;
        let status = response.status();
        let answer: Value = response.body_mut().read_json().map_err(|error| AskError(format!("Anthropic: {error}")))?;
        if !status.is_success() {
            let message = answer["error"]["message"].as_str().unwrap_or("no message");
            return Err(AskError(format!("Anthropic {status}: {message}")));
        }
        self.charge(&answer["usage"]);
        if answer["stop_reason"] == "refusal" {
            return Err(AskError("Anthropic: the model declined to answer".to_owned()));
        }
        let text: String = answer["content"]
            .as_array()
            .into_iter()
            .flatten()
            .filter(|block| block["type"] == "text")
            .filter_map(|block| block["text"].as_str())
            .collect();
        Ok(text.trim().to_owned())
    }

    fn charge(&mut self, usage: &Value) {
        let input = usage["input_tokens"].as_u64().unwrap_or(0);
        let output = usage["output_tokens"].as_u64().unwrap_or(0);
        self.bill.calls += 1;
        self.bill.input_tokens += input;
        self.bill.output_tokens += output;
        if let Some(&(_, per_input, per_output)) = PRICES.iter().find(|(model, ..)| *model == self.model) {
            self.bill.dollars += (input as f64 * per_input + output as f64 * per_output) / 1e6;
        }
    }
}

impl Ask for AnthropicAsk {
    fn ask(&mut self, system: &str, content: &str) -> Result<String, AskError> {
        self.send(system, content, None)
    }

    fn ask_json(&mut self, system: &str, content: &str, schema: &Value) -> Result<Value, AskError> {
        let text = self.send(system, content, Some(schema))?;
        serde_json::from_str(&text).map_err(|error| AskError(format!("Anthropic: the answer is not JSON: {error}")))
    }
}
