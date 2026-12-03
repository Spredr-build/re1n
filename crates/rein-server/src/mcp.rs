//! The MCP protocol: Rein's tools, for a model to call itself.

use crate::Server;
use crate::rpc::{self, Answer};
use rein::Request;
use serde_json::{Value, json};

const PROTOCOL_VERSION: &str = "2025-06-18";

fn tools() -> Value {
    let text = json!({ "type": "string" });
    let tool = |name: &str, description: &str, properties: Value, required: &[&str]| json!({ "name": name, "description": description, "inputSchema": { "type": "object", "properties": properties, "required": required } });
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

impl Server {
    pub(crate) fn mcp_call(&mut self, method: &str, params: &Value) -> Answer {
        match method {
            "initialize" => Ok(json!({
                "protocolVersion": params["protocolVersion"].as_str().unwrap_or(PROTOCOL_VERSION),
                "capabilities": { "tools": {} },
                "serverInfo": { "name": "rein", "version": env!("CARGO_PKG_VERSION") },
            })),
            "ping" => Ok(json!({})),
            "tools/list" => Ok(json!({ "tools": tools() })),
            "tools/call" => {
                let input = params.get("arguments").unwrap_or(&Value::Null);
                let said = match params["name"].as_str().unwrap_or_default() {
                    "rein_context" => self.tool_context(input),
                    "search_knowledge" => self.tool_run("search_knowledge", input, "query"),
                    "read_knowledge" => self.tool_run("read_knowledge", input, "path"),
                    "rein_remember" => self.tool_remember(input),
                    "rein_memory" => self.tool_memory(input),
                    other => return Err((rpc::BAD_PARAMS, format!("Unknown tool {other}"))),
                };
                Ok(match said {
                    Ok(text) => json!({ "content": [{ "type": "text", "text": text }] }),
                    Err((_, message)) => {
                        json!({ "content": [{ "type": "text", "text": format!("Error: {message}") }], "isError": true })
                    }
                })
            }
            other => rpc::unknown(other),
        }
    }

    fn tool_context(&self, input: &Value) -> Result<String, (i64, String)> {
        let mut request = Request::new(rpc::text(input, "request")?);
        if let Some(subject) = input["subject"].as_str().filter(|subject| !subject.is_empty()) {
            request = request.subject(subject, &self.memory);
        }
        Ok(self.rein.context(request).first)
    }

    fn tool_run(&self, name: &str, input: &Value, required: &str) -> Result<String, (i64, String)> {
        rpc::text(input, required)?;
        Ok(self.rein.resume([]).run(name, input).unwrap_or_default())
    }

    fn tool_remember(&mut self, input: &Value) -> Result<String, (i64, String)> {
        self.remember(rpc::text(input, "subject")?, rpc::text(input, "note")?);
        Ok("ok".to_owned())
    }

    fn tool_memory(&self, input: &Value) -> Result<String, (i64, String)> {
        let known = self.memory.recall(rpc::text(input, "subject")?, self.lang());
        Ok(if known.is_empty() { "-".to_owned() } else { known })
    }
}
