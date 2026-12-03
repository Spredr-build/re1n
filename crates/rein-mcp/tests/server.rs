//! The server as a client meets it, one JSON-RPC message at a time.

use rein::{Ask, AskError, Compile, File, Memory, RuleSource};
use rein_mcp::Server;
use serde_json::{Value, json};

struct Fake;

impl Ask for Fake {
    fn ask(&mut self, system: &str, _content: &str) -> Result<String, AskError> {
        Ok(if system.contains("Escribe de 5") { "¿Cuándo me devuelven la plata?" } else { "Plazos de devolución." }
            .to_owned())
    }

    fn ask_json(&mut self, _: &str, _: &str, _: &Value) -> Result<Value, AskError> {
        Ok(json!({ "rules": [{ "id": "R1", "topics": ["reembolso"] }] }))
    }
}

fn server() -> Server {
    let docs = [File::new("politicas/devoluciones.md", "# Devoluciones\n\nEl reembolso llega en 5 a 10 días hábiles.")];
    let rules = [RuleSource::new("R1", "Nunca prometas un reembolso el mismo día.")];
    Server::new(Compile::new(&docs).rules(&rules).run(&mut Fake).unwrap(), Memory::default())
}

fn call(server: &mut Server, id: u32, name: &str, arguments: &Value) -> Value {
    server
        .handle(&json!({ "jsonrpc": "2.0", "id": id, "method": "tools/call", "params": { "name": name, "arguments": arguments } }))
        .expect("a call with an id is answered")
}

#[test]
fn answers_initialize_and_lists_its_tools() {
    let mut server = server();
    let init = server.handle(
        &json!({ "jsonrpc": "2.0", "id": 1, "method": "initialize", "params": { "protocolVersion": "2025-06-18" } }),
    );
    assert_eq!(init.unwrap()["result"]["serverInfo"]["name"], "rein");
    let list = server.handle(&json!({ "jsonrpc": "2.0", "id": 2, "method": "tools/list" })).unwrap();
    let names: Vec<&str> =
        list["result"]["tools"].as_array().unwrap().iter().map(|tool| tool["name"].as_str().unwrap()).collect();
    assert_eq!(names, ["rein_context", "search_knowledge", "read_knowledge", "rein_remember", "rein_memory"]);
    assert_eq!(server.handle(&json!({ "jsonrpc": "2.0", "method": "notifications/initialized" })), None);
}

#[test]
fn the_context_recalls_rules_by_their_text() {
    let mut server = server();
    let reply = call(&mut server, 3, "rein_context", &json!({ "request": "¿cuándo me devuelven la plata?" }));
    let text = reply["result"]["content"][0]["text"].as_str().unwrap();
    assert!(text.contains("devoluciones"));
    assert!(text.contains("Nunca prometas un reembolso"), "over MCP a rule is recalled by its text: {text}");
}

#[test]
fn keeps_notes_and_reads_them_back() {
    let mut server = server();
    assert_eq!(
        call(&mut server, 4, "rein_remember", &json!({ "subject": "Ana", "note": "Se mudó a Quito." }))["result"]["content"]
            [0]["text"],
        "ok"
    );
    let memory = call(&mut server, 5, "rein_memory", &json!({ "subject": "Ana" }));
    assert!(memory["result"]["content"][0]["text"].as_str().unwrap().contains("Se mudó a Quito."));
    assert_eq!(
        call(&mut server, 6, "rein_memory", &json!({ "subject": "Nadie" }))["result"]["content"][0]["text"],
        "-"
    );
}

#[test]
fn errors_are_answered_as_json_rpc_says() {
    let mut server = server();
    assert_eq!(call(&mut server, 7, "nope", &json!({}))["error"]["code"], -32602);
    assert_eq!(call(&mut server, 8, "rein_remember", &json!({ "subject": "Ana" }))["result"]["isError"], true);
    assert_eq!(
        server.handle(&json!({ "jsonrpc": "2.0", "id": 9, "method": "nope" })).unwrap()["error"]["code"],
        -32601
    );
    let mut out = Vec::new();
    server.serve("not json\n\n".as_bytes(), &mut out).unwrap();
    let reply: Value = serde_json::from_slice(&out).unwrap();
    assert_eq!(reply["error"]["code"], -32700);
    assert_eq!(reply["id"], Value::Null);
}
