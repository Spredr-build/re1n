//! Rein as an MCP server over stdio, with no SDK: any agent that speaks MCP can ask for the context of a request,
//! search and read the compiled files, and keep and read memory. JSON-RPC 2.0, one message per line.

use rein::{Ask, Memory, Options, Rein, Request, Store, clock};
use serde_json::{Value, json};
use std::io::{self, BufRead, Write};

const PROTOCOL_VERSION: &str = "2025-06-18";
const PARSE_ERROR: i64 = -32700;
const UNKNOWN_METHOD: i64 = -32601;
const BAD_PARAMS: i64 = -32602;

fn tools() -> Value {
    let tool = |name: &str, description: &str, properties: Value, required: &[&str]| json!({ "name": name, "description": description, "inputSchema": { "type": "object", "properties": properties, "required": required } });
    let text = json!({ "type": "string" });
    json!([
        tool(
            "rein_context",
            "The context for a request: the pieces of the compiled files most like it, grouped by file with what is known of each, the rules that touch them, and what is true today of the subject if one is given. Call it first.",
            json!({ "request": text, "subject": text }),
            &["request"]
        ),
        tool(
            "search_knowledge",
            "Searches the compiled files and returns the most similar pieces, grouped by file.",
            json!({ "query": text }),
            &["query"]
        ),
        tool(
            "read_knowledge",
            "Reads a compiled file by its path, or only the part that contains some words.",
            json!({ "path": text, "contains": text }),
            &["path"]
        ),
        tool(
            "rein_remember",
            "Keeps a note about a subject (a customer, a thread), dated today.",
            json!({ "subject": text, "note": text }),
            &["subject", "note"]
        ),
        tool(
            "rein_memory",
            "What is true today about a subject, from its notes.",
            json!({ "subject": text }),
            &["subject"]
        ),
    ])
}

/// A server over one store and one memory. With an [`Ask`], memory is consolidated before it is read; without one, the
/// notes are read with their days.
pub struct Server {
    rein: Rein,
    memory: Memory,
    ask: Option<Box<dyn Ask>>,
    on_memory_change: Box<dyn FnMut(&Memory)>,
}

impl Server {
    pub fn new(store: Store, memory: Memory) -> Self {
        // over MCP the client's own prompt holds the instructions, not Rein's prefix: rules are recalled by their
        // text, never by a number the client never saw
        let rein = Rein::new(store, Options { rules_by_number: false, ..Options::default() });
        Self { rein, memory, ask: None, on_memory_change: Box::new(|_| {}) }
    }

    #[must_use]
    pub fn ask(mut self, ask: impl Ask + 'static) -> Self {
        self.ask = Some(Box::new(ask));
        self
    }

    /// Called with the memory each time a note is kept, to write it down.
    #[must_use]
    pub fn on_memory_change(mut self, save: impl FnMut(&Memory) + 'static) -> Self {
        self.on_memory_change = Box::new(save);
        self
    }

    pub fn memory(&self) -> &Memory {
        &self.memory
    }

    /// The answer to one message; `None` for a notification, which gets none.
    pub fn handle(&mut self, message: &Value) -> Option<Value> {
        let id = message.get("id").cloned();
        let method = message["method"].as_str().unwrap_or_default();
        let params = &message["params"];
        if method.starts_with("notifications/") {
            return None;
        }
        let answer = match method {
            "initialize" => Ok(json!({
                "protocolVersion": params["protocolVersion"].as_str().unwrap_or(PROTOCOL_VERSION),
                "capabilities": { "tools": {} },
                "serverInfo": { "name": "rein", "version": env!("CARGO_PKG_VERSION") },
            })),
            "ping" => Ok(json!({})),
            "tools/list" => Ok(json!({ "tools": tools() })),
            "tools/call" => {
                self.call(params["name"].as_str().unwrap_or_default(), params.get("arguments").unwrap_or(&Value::Null))
            }
            other => Err((UNKNOWN_METHOD, format!("Unknown method {other}"))),
        };
        let id = id?;
        Some(match answer {
            Ok(result) => json!({ "jsonrpc": "2.0", "id": id, "result": result }),
            Err((code, message)) => {
                json!({ "jsonrpc": "2.0", "id": id, "error": { "code": code, "message": message } })
            }
        })
    }

    /// Answers every line of `input` on `output` until `input` ends.
    pub fn serve(&mut self, input: impl BufRead, mut output: impl Write) -> io::Result<()> {
        for line in input.lines() {
            let line = line?;
            if line.trim().is_empty() {
                continue;
            }
            let answer = match serde_json::from_str::<Value>(&line) {
                Ok(message) => self.handle(&message),
                Err(_) => Some(
                    json!({ "jsonrpc": "2.0", "id": null, "error": { "code": PARSE_ERROR, "message": "Parse error" } }),
                ),
            };
            if let Some(answer) = answer {
                writeln!(output, "{answer}")?;
                output.flush()?;
            }
        }
        Ok(())
    }

    fn call(&mut self, name: &str, input: &Value) -> Result<Value, (i64, String)> {
        let text = |value: &str| json!({ "content": [{ "type": "text", "text": value }] });
        let failed = |message: String| json!({ "content": [{ "type": "text", "text": format!("Error: {message}") }], "isError": true });
        let field = |key: &str| input[key].as_str().ok_or_else(|| format!("{key} is required"));
        let result = match name {
            "rein_context" => field("request").map(|request| {
                let subject = input["subject"].as_str().filter(|subject| !subject.is_empty());
                if let Some(subject) = subject {
                    self.consolidate(subject);
                }
                let mut built = Request::new(request);
                if let Some(subject) = subject {
                    built = built.subject(subject, &self.memory);
                }
                self.rein.context(built).first
            }),
            "search_knowledge" => field("query").map(|query| {
                self.rein
                    .context(Request::new(query))
                    .run("search_knowledge", &json!({ "query": query }))
                    .unwrap_or_default()
            }),
            "read_knowledge" => field("path")
                .map(|_| self.rein.context(Request::new("")).run("read_knowledge", input).unwrap_or_default()),
            "rein_remember" => {
                field("subject").and_then(|subject| Ok((subject, field("note")?))).map(|(subject, note)| {
                    self.memory.remember(subject, note, &clock::today());
                    (self.on_memory_change)(&self.memory);
                    "ok".to_owned()
                })
            }
            "rein_memory" => field("subject").map(|subject| {
                self.consolidate(subject);
                let known = self.memory.recall(subject, self.rein.lang());
                if known.is_empty() { "-".to_owned() } else { known }
            }),
            other => return Err((BAD_PARAMS, format!("Unknown tool {other}"))),
        };
        Ok(result.map_or_else(failed, |value| text(&value)))
    }

    /// Consolidates a subject's notes when there is a model to do it; a failure leaves the notes as they are.
    fn consolidate(&mut self, subject: &str) {
        if let Some(ask) = self.ask.as_mut() {
            let _ = self.memory.consolidate(subject, ask, &clock::today(), self.rein.lang());
        }
    }
}
