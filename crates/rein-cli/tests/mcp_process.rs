//! The `rein` binary as an agent meets it: a separate process over stdio, a compiled store on disk, memory kept on
//! disk.

use std::io::{BufRead, BufReader, Write};
use std::path::PathBuf;
use std::process::{Command, Stdio};

const STORE: &str = r##"{"version":1,"lang":"es","noteWords":12,"compiledAt":"2026-12-03T00:00:00.000Z","asked":3,
"docs":[{"path":"envios.md","hash":"","text":"# Envíos\n\nQuito: $ 41.000 COP. Lima: $ 38.000 COP.","note":"Tarifas de envío por ciudad.","questions":"¿Cuánto cuesta mandar a Quito?"}],
"rules":[{"id":"R1","text":"Para envíos fuera de Colombia, aclara los impuestos.","always":false,"hash":"","topics":["envío","impuestos"]}]}"##;

struct Scratch(PathBuf);

impl Drop for Scratch {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

#[test]
fn serves_a_store_over_stdio_and_keeps_memory_on_disk() {
    let dir = Scratch(std::env::temp_dir().join(format!("rein-test-{}", std::process::id())));
    std::fs::create_dir_all(&dir.0).unwrap();
    std::fs::write(dir.0.join("store.json"), STORE).unwrap();

    let mut child = Command::new(env!("CARGO_BIN_EXE_rein"))
        .args(["mcp", "--store"])
        .arg(&dir.0)
        .env_remove("ANTHROPIC_API_KEY")
        .env_remove("ANTHROPIC_AUTH_TOKEN")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()
        .unwrap();
    let mut input = child.stdin.take().unwrap();
    for message in [
        r#"{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18"}}"#,
        r#"{"jsonrpc":"2.0","method":"notifications/initialized"}"#,
        r#"{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"rein_context","arguments":{"request":"¿Cuánto vale mandar algo a Quito?"}}}"#,
        r#"{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"rein_remember","arguments":{"subject":"Ana","note":"Se mudó a Quito."}}}"#,
    ] {
        writeln!(input, "{message}").unwrap();
    }
    drop(input);
    let replies: Vec<serde_json::Value> = BufReader::new(child.stdout.take().unwrap())
        .lines()
        .map(|line| serde_json::from_str(&line.unwrap()).unwrap())
        .collect();
    assert!(child.wait().unwrap().success());

    assert_eq!(replies.len(), 3, "the notification gets no answer");
    assert_eq!(replies[0]["result"]["serverInfo"]["name"], "rein");
    let context = replies[1]["result"]["content"][0]["text"].as_str().unwrap();
    assert!(context.contains("[envios.md] Tarifas de envío por ciudad."));
    assert!(context.contains("aclara los impuestos"));
    assert_eq!(replies[2]["result"]["content"][0]["text"], "ok");
    let memory = std::fs::read_to_string(dir.0.join("memory.json")).unwrap();
    assert!(memory.contains("Se mudó a Quito."));
}
