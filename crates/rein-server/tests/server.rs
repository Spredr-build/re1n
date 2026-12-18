//! The resident process as its callers meet it, one JSON-RPC message at a time: an MCP client, and a harness.

use rein::{Ask, AskError, Compile, File, Lang, Memory, Options, RuleSource, Store};
use rein_server::Server;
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

fn store() -> Store {
    let docs = [File::new("politicas/devoluciones.md", "# Devoluciones\n\nEl reembolso llega en 5 a 10 días hábiles.")];
    let rules = [RuleSource::new("R1", "Nunca prometas un reembolso el mismo día.")];
    Compile::new(&docs).rules(&rules).lang(Lang::Es).run(&mut Fake).unwrap()
}

fn server() -> Server {
    Server::mcp(store(), Memory::default())
}

fn harness() -> Server {
    Server::harness(store(), Memory::default(), Options::default())
}

fn request(server: &mut Server, id: u32, method: &str, params: &Value) -> Value {
    let reply = server.handle(&json!({ "jsonrpc": "2.0", "id": id, "method": method, "params": params })).unwrap();
    reply.get("result").cloned().unwrap_or_else(|| panic!("{method}: {reply}"))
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

#[test]
fn the_harness_gets_the_context_before_the_model_thinks() {
    let mut server = harness();
    let context = request(&mut server, 1, "rein/context", &json!({ "request": "¿cuándo me devuelven la plata?" }));
    assert!(
        context["system"].as_str().unwrap().contains("1. Nunca prometas un reembolso"),
        "rules go in the cached system"
    );
    assert!(context["first"].as_str().unwrap().contains("devoluciones"));
    assert!(context["first"].as_str().unwrap().contains("Recuerda tu regla 1"));
    assert_eq!(context["tools"][0]["name"], "knowledge");
    assert!(context["tools"][0]["input_schema"].is_object(), "tools come in the shape of Anthropic's API");
    assert_eq!(context["recalled"], json!(["R1"]));
}

#[test]
fn what_a_task_recalled_travels_with_it() {
    let mut server = harness();
    let search = json!({ "query": "reembolso" });
    let fresh = request(&mut server, 1, "rein/run", &json!({ "name": "knowledge", "input": search }));
    assert!(fresh["text"].as_str().unwrap().contains("Recuerda tu regla 1"));
    assert_eq!(fresh["recalled"], json!(["R1"]));
    let again =
        request(&mut server, 2, "rein/run", &json!({ "name": "knowledge", "input": search, "recalled": ["R1"] }));
    assert!(!again["text"].as_str().unwrap().contains("Recuerda"), "a rule is recalled once per task");
    assert!(fresh["shown"].as_array().is_some_and(|ids| !ids.is_empty()), "what it was shown travels too");
    let shown = json!({ "name": "knowledge", "input": search, "recalled": ["R1"], "shown": fresh["shown"] });
    let skipped = request(&mut server, 5, "rein/run", &shown);
    assert_ne!(skipped["text"], again["text"], "what the task was shown is not brought again");
    let own = request(
        &mut server,
        3,
        "rein/with_rules",
        &json!({ "text": "Pedido P-1: reembolso pendiente.", "recalled": [] }),
    );
    assert!(own["text"].as_str().unwrap().contains("Recuerda tu regla 1"));
    assert_eq!(request(&mut server, 4, "rein/run", &json!({ "name": "send_mail", "input": {} }))["text"], Value::Null);
}

#[test]
fn memory_is_consolidated_after_answering_not_before() {
    let mut server = harness().ask(Fake);
    request(&mut server, 1, "rein/remember", &json!({ "subject": "Ana", "note": "Se mudó a Quito." }));
    let before = request(&mut server, 2, "rein/memory", &json!({ "subject": "Ana" }));
    assert!(
        before["text"].as_str().unwrap().contains("Se mudó a Quito."),
        "until it is settled, the notes are read with their days"
    );
    server.settle();
    let after = request(&mut server, 3, "rein/memory", &json!({ "subject": "Ana" }));
    assert!(after["text"].as_str().unwrap().contains("compilado de tus notas"));
    let context = request(&mut server, 4, "rein/context", &json!({ "request": "hola", "subject": "Ana" }));
    assert!(context["first"].as_str().unwrap().contains("compilado de tus notas"));
}

#[test]
fn the_harness_is_told_when_it_asks_wrong() {
    let mut server = harness();
    let reply = server.handle(&json!({ "jsonrpc": "2.0", "id": 1, "method": "rein/context", "params": {} })).unwrap();
    assert_eq!(reply["error"]["code"], -32602);
    let reply = server.handle(&json!({ "jsonrpc": "2.0", "id": 2, "method": "tools/list" })).unwrap();
    assert_eq!(reply["error"]["code"], -32601, "a harness process is not an MCP server");
}

#[test]
fn the_harness_opens_a_store_from_what_it_holds_with_no_model() {
    let mut server =
        Server::harness(Store::uncompiled(Vec::new(), Vec::new(), "es"), Memory::default(), Options::default());
    let docs = json!([
        { "path": "precios.md", "text": "# Precios\nEl corte cuesta 20 dólares." },
        { "path": "horario.md", "text": "# Horario\nAbrimos de lunes a sábado." }
    ]);
    let opened = request(
        &mut server,
        1,
        "rein/open",
        &json!({ "docs": docs, "purpose": "Eres una barbería.", "rules": ["Nunca prometas descuentos."] }),
    );
    let handle = opened["handle"].as_str().unwrap().to_owned();
    let context =
        request(&mut server, 2, "rein/context", &json!({ "handle": handle, "request": "¿cuánto cuesta el corte?" }));
    assert!(context["system"].as_str().unwrap().starts_with("Eres una barbería."));
    assert!(context["system"].as_str().unwrap().contains("Nunca prometas descuentos."));
    assert!(context["first"].as_str().unwrap().contains("20 dólares"));

    // an answer from another agent comes in while the task goes on, and the same path replaces what it held
    let part = json!([{ "path": "parts/1.md", "text": "El revisor pide el precio de la barba: 10 dólares." }]);
    request(&mut server, 3, "rein/add", &json!({ "handle": handle, "docs": part, "rules": ["Incluye la barba."] }));
    let found = request(
        &mut server,
        4,
        "rein/run",
        &json!({ "handle": handle, "name": "knowledge", "input": { "path": "parts/1.md" }, "recalled": [] }),
    );
    assert!(found["text"].as_str().unwrap().contains("10 dólares"));
    let again = request(&mut server, 5, "rein/context", &json!({ "handle": handle, "request": "x" }));
    assert!(again["system"].as_str().unwrap().contains("2. Incluye la barba."));

    // the store the process started with is untouched, and a closed handle is gone
    let own = request(&mut server, 6, "rein/context", &json!({ "request": "corte" }));
    assert!(!own["first"].as_str().unwrap().contains("dólares"));
    request(&mut server, 7, "rein/close", &json!({ "handle": handle }));
    let reply = server.handle(&json!({ "jsonrpc": "2.0", "id": 8, "method": "rein/context", "params": { "handle": handle, "request": "x" } })).unwrap();
    assert!(reply["error"]["message"].as_str().unwrap().contains("No store opened"));
}

#[test]
fn a_harness_compiles_with_its_own_model_and_the_store_reads_its_notes() {
    let mut server =
        Server::harness(Store::uncompiled(Vec::new(), Vec::new(), "es"), Memory::default(), Options::default());
    let docs = json!([
        { "path": "precios-2025.md", "text": "# Lista de precios\nEl sofá Lino cuesta 900 dólares." },
        { "path": "precios-2026.md", "text": "# Lista de precios\nEl sofá Lino cuesta 1.100 dólares." }
    ]);
    let asked = request(&mut server, 1, "rein/asks", &json!({ "docs": docs, "lang": "es" }));
    let asks = asked["asks"].as_array().unwrap();
    assert_eq!(asks.len(), 2);
    assert!(asks[0]["note"].as_str().unwrap().contains("12 palabras"), "the compiler's own instructions");
    assert!(asks[0]["content"].as_str().unwrap().starts_with("Archivo: precios-2025.md"));
    assert_eq!(asks[0]["hash"], rein::digest("# Lista de precios\nEl sofá Lino cuesta 900 dólares."));

    // the harness's model answered; a note that runs away is cut as the compiler cuts it
    let long = "palabra ".repeat(200);
    let mut given = docs.clone();
    given[0]["note"] = json!(format!("Lista de 2025, ya no vale. {long}"));
    given[0]["questions"] = json!("¿Cuánto costaba antes el sofá?\n");
    given[1]["note"] = json!("Lista vigente desde 2026.");
    let opened = request(&mut server, 2, "rein/open", &json!({ "docs": given }));
    let handle = opened["handle"].as_str().unwrap().to_owned();
    let context = request(
        &mut server,
        3,
        "rein/context",
        &json!({ "handle": handle, "request": "¿cuánto cuesta el sofá Lino?" }),
    );
    let first = context["first"].as_str().unwrap();
    assert!(first.contains("[precios-2025.md] Lista de 2025, ya no vale."), "{first}");
    assert!(first.contains("[precios-2026.md] Lista vigente desde 2026."), "{first}");
    assert!(first.split_whitespace().filter(|word| *word == "palabra").count() < 100, "cut at 8 times its words");

    // adding a file keeps what the others had
    request(
        &mut server,
        4,
        "rein/add",
        &json!({ "handle": handle, "docs": [{ "path": "nuevo.md", "text": "Otra cosa." }] }),
    );
    let again = request(&mut server, 5, "rein/context", &json!({ "handle": handle, "request": "sofá Lino precio" }));
    assert!(again["first"].as_str().unwrap().contains("Lista vigente desde 2026."));
}

#[test]
fn the_harness_gets_the_words_and_sends_back_what_they_mean() {
    let options = Options { whole: Some(0), ..Options::default() };
    let mut server = Server::harness(Store::uncompiled(Vec::new(), Vec::new(), "en"), Memory::default(), options);
    let docs = json!([
        { "path": "cdc.md", "text": "The Centers for Disease Control keep the list of select agents and toxins." },
        { "path": "desk.md", "text": "Control desk: select agents by shift." }
    ]);
    let opened = request(&mut server, 1, "rein/open", &json!({ "docs": docs, "lang": "en" }));
    let handle = opened["handle"].as_str().unwrap().to_owned();
    let words = request(&mut server, 2, "rein/words", &json!({ "handle": handle }));
    let said: Vec<&str> = words["words"].as_array().unwrap().iter().filter_map(|word| word[0].as_str()).collect();
    assert!(said.contains(&"select") && !said.contains(&"toxins"), "the words two pieces say: {words}");

    let wrong = json!({ "jsonrpc": "2.0", "id": 3, "method": "rein/add", "params": { "handle": handle, "meaning": ["disease"] } });
    assert!(server.handle(&wrong).unwrap()["error"]["message"].as_str().unwrap().contains("meaning"));
    let asked = json!({ "handle": handle, "request": "enfermedad control select agents" });
    let before = request(&mut server, 4, "rein/context", &asked);
    assert!(!before["first"].as_str().unwrap().contains("searched as"), "a call given wrong changed nothing");

    request(&mut server, 5, "rein/add", &json!({ "handle": handle, "meaning": { "enfermedad": ["disease"] } }));
    let after = request(&mut server, 6, "rein/context", &asked);
    assert!(after["first"].as_str().unwrap().contains("«enfermedad» is in none of your files"), "{after}");
}
