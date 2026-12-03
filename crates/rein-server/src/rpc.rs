//! JSON-RPC 2.0 over stdio, one message per line.

use crate::Server;
use serde_json::{Value, json};
use std::io::{self, BufRead, Write};

pub(crate) const PARSE_ERROR: i64 = -32700;
pub(crate) const UNKNOWN_METHOD: i64 = -32601;
pub(crate) const BAD_PARAMS: i64 = -32602;

pub(crate) type Answer = Result<Value, (i64, String)>;

/// The reply to a message, given what its method answers; `None` for a notification.
pub(crate) fn answer(message: &Value, call: impl FnOnce(&str, &Value) -> Answer) -> Option<Value> {
    let method = message["method"].as_str().unwrap_or_default();
    if method.starts_with("notifications/") {
        return None;
    }
    let result = call(method, &message["params"]);
    let id = message.get("id")?.clone();
    Some(match result {
        Ok(result) => json!({ "jsonrpc": "2.0", "id": id, "result": result }),
        Err((code, message)) => json!({ "jsonrpc": "2.0", "id": id, "error": { "code": code, "message": message } }),
    })
}

pub(crate) fn unknown(method: &str) -> Answer {
    Err((UNKNOWN_METHOD, format!("Unknown method {method}")))
}

/// A string parameter that must be there.
pub(crate) fn text<'v>(params: &'v Value, key: &str) -> Result<&'v str, (i64, String)> {
    params[key].as_str().ok_or_else(|| (BAD_PARAMS, format!("{key} is required")))
}

pub(crate) fn serve(server: &mut Server, input: impl BufRead, mut output: impl Write) -> io::Result<()> {
    for line in input.lines() {
        let line = line?;
        if line.trim().is_empty() {
            continue;
        }
        let reply = match serde_json::from_str::<Value>(&line) {
            Ok(message) => server.handle(&message),
            Err(_) => Some(
                json!({ "jsonrpc": "2.0", "id": null, "error": { "code": PARSE_ERROR, "message": "Parse error" } }),
            ),
        };
        if let Some(reply) = reply {
            writeln!(output, "{reply}")?;
            output.flush()?;
        }
        server.settle();
    }
    Ok(())
}
