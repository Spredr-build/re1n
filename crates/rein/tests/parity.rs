//! The Rust engine against the JavaScript one the numbers were measured with: the same words, pieces, scores, stores
//! and contexts. `parity.json` comes from `bench/engine-js/parity.mjs`; `REIN_PARITY=<file>` checks a bigger one.

use rein::{
    Ask, AskError, Bm25, Compile, File, Index, Lang, Memory, Options, Piece, Rein, Request, RuleSource, Store, chunk,
    digest, tokens, tokens_of, words,
};
use serde::Deserialize;
use serde_json::{Value, json};

#[derive(Deserialize)]
struct Fixture {
    words: Vec<WordCase>,
    chunks: Vec<ChunkCase>,
    bm25: Vec<RankCase>,
    memory: Vec<MemoryCase>,
    stores: Vec<StoreCase>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct WordCase {
    text: String,
    words: Vec<String>,
    tokens: Vec<String>,
    tokens_of: usize,
}

#[derive(Deserialize)]
struct ChunkCase {
    docs: Vec<File>,
    pieces: Vec<Piece>,
}

#[derive(Deserialize)]
struct RankCase {
    query: String,
    hits: Vec<RankHit>,
}

#[derive(Deserialize)]
struct RankHit {
    index: usize,
    score: f64,
}

#[derive(Deserialize)]
struct MemoryCase {
    memory: Memory,
    recall: Recall,
}

#[derive(Deserialize)]
struct Recall {
    es: String,
    en: String,
}

#[derive(Deserialize)]
struct StoreCase {
    lang: String,
    #[serde(default)]
    source: Option<String>,
    store: Store,
    cases: Vec<ContextCase>,
}

#[derive(Deserialize)]
struct ContextCase {
    options: String,
    request: String,
    query: Option<String>,
    prefix: String,
    first: String,
    whole: bool,
    tools: Value,
    calls: Vec<Call>,
}

#[derive(Deserialize)]
struct Call {
    tool: String,
    input: Value,
    output: Option<String>,
}

/// The compiler `parity.mjs` uses: the same answer for the same question, in both engines.
struct Echo;

impl Ask for Echo {
    fn ask(&mut self, system: &str, content: &str) -> Result<String, AskError> {
        let head = content.split('\n').next().unwrap_or_default();
        Ok(if system.contains("preguntas") || system.contains("questions") {
            format!("¿Qué dice {head}?\nWhat is in {head}?")
        } else {
            format!("Nota de {head}, con   espacios\n y saltos.")
        })
    }

    fn ask_json(&mut self, _system: &str, content: &str, _schema: &Value) -> Result<Value, AskError> {
        let rules: Vec<Value> = content
            .split('\n')
            .map(|line| json!({ "id": line.split(':').next().unwrap_or_default(), "topics": words(line).into_iter().skip(1).take(3).collect::<Vec<_>>() }))
            .collect();
        Ok(json!({ "rules": rules }))
    }
}

/// The frozen engine showed a piece again when another file held its very text; Rein names it instead (`twins`). Every
/// other answer must be the same one, to the byte.
fn options(name: &str) -> Options {
    let base = Options { twins: false, ..Options::default() };
    let options = match name {
        "defaults" => base,
        "horse6" => Options { twins: false, ..Options::horse_6() },
        "eight" => Options { pieces: Some(8), ..base },
        "tight" => Options { budget: 300, ..base },
        "wide" => Options { budget: 100_000, ..base },
        "spread7" => Options { spread: 0.7, ..base },
        "twoTools" => {
            Options { one_tool: false, rules_by_number: false, list_paths: true, compact_tools: true, ..base }
        }
        other => panic!("no options named {other}"),
    };
    options.purpose("You are the agent.")
}

/// A long text the way `parity.mjs` wrote it: sealed to its digest, or whole with `--full`.
fn same(ours: &str, theirs: &str) -> bool {
    if theirs.len() == 16 && theirs.bytes().all(|byte| byte.is_ascii_hexdigit()) {
        digest(ours) == theirs
    } else {
        ours == theirs
    }
}

fn check(fixture: &Fixture) -> Vec<String> {
    let mut wrong = Vec::new();
    for case in &fixture.words {
        if words(&case.text) != case.words
            || tokens(&case.text) != case.tokens
            || tokens_of(&case.text) != case.tokens_of
        {
            wrong.push(format!("words of {:?}: {:?}", case.text, words(&case.text)));
        }
    }
    for case in &fixture.chunks {
        let pieces = chunk(&case.docs);
        if pieces != case.pieces {
            let at = pieces
                .iter()
                .zip(&case.pieces)
                .position(|(ours, theirs)| ours != theirs)
                .unwrap_or(pieces.len().min(case.pieces.len()));
            wrong.push(format!(
                "chunk: {} pieces against {}, first different at {at}",
                pieces.len(),
                case.pieces.len()
            ));
        }
        let index = Bm25::new(pieces.iter().map(|piece| piece.text.as_str()));
        for rank in &fixture.bm25 {
            let hits = index.rank(&rank.query, 12);
            let matches = hits.len() == rank.hits.len()
                && hits
                    .iter()
                    .zip(&rank.hits)
                    .all(|(ours, theirs)| ours.index == theirs.index && ours.score.to_bits() == theirs.score.to_bits());
            if !matches {
                wrong.push(format!(
                    "bm25 {:?}: {:?}",
                    rank.query,
                    hits.iter().map(|hit| (hit.index, hit.score)).collect::<Vec<_>>()
                ));
            }
        }
    }
    for case in &fixture.memory {
        let mut memory = Memory::default();
        memory.remember("Ana", "  Lives in Lima.  ", "2025-03-02");
        memory.remember("Ana", "Moved to Quito.", "2026-09-15");
        if memory != case.memory
            || memory.recall("Ana", Lang::Es) != case.recall.es
            || memory.recall("Ana", Lang::En) != case.recall.en
        {
            wrong.push("memory".to_owned());
        }
    }
    for case in &fixture.stores {
        wrong.extend(check_store(case));
    }
    wrong
}

/// A store compiled by both engines, and every context built on it.
fn check_store(case: &StoreCase) -> Vec<String> {
    let mut wrong = Vec::new();
    let label = case.source.clone().unwrap_or_else(|| case.lang.clone());
    let docs: Vec<File> = case.store.docs.iter().map(|doc| File::new(&doc.path, &doc.text)).collect();
    let rules: Vec<RuleSource> = case
        .store
        .rules
        .iter()
        .map(|rule| RuleSource { id: rule.id.clone(), text: rule.text.clone(), always: rule.always })
        .collect();
    let store =
        Compile::new(&docs).rules(&rules).lang(Lang::from_code(&case.lang)).run(&mut Echo).expect("Echo never fails");
    if (Store { compiled_at: case.store.compiled_at.clone(), ..store.clone() }) != case.store {
        wrong.push(format!("{label}: the compiled store"));
    }
    let mut reins: Vec<(String, Rein)> = Vec::new();
    let mut memory = Memory::default();
    memory.remember("Ana", "Lives in Lima.", "2025-03-02");
    memory.remember("Ana", "Moved to Quito.", "2026-09-15");
    // every context twice: with the index in memory, and with it written to a file and read from there
    for (one, kept) in case.cases.iter().flat_map(|one| [(one, "memory"), (one, "disk")]) {
        let name = format!("{} · {kept}", one.options);
        if !reins.iter().any(|(named, _)| *named == name) {
            let rein = if kept == "disk" {
                Rein::with_index(store.clone(), on_disk(&Index::build(&store)), options(&one.options))
            } else {
                Rein::new(store.clone(), options(&one.options))
            };
            reins.push((name.clone(), rein));
        }
        let rein = &reins.iter().find(|(named, _)| *named == name).expect("just added").1;
        let mut request = Request::new(&one.request).subject("Ana", &memory).now("Now: 2026-12-03 10:00");
        if let Some(query) = &one.query {
            request = request.query(query);
        }
        let mut built = rein.context(request);
        let at = format!("{label} · {name} · {:?}", one.request);
        if built.prefix() != one.prefix {
            wrong.push(format!("{at}: prefix"));
        }
        if serde_json::to_value(built.tools()).expect("tools are JSON") != one.tools {
            wrong.push(format!("{at}: tools"));
        }
        if built.whole != one.whole || !same(&built.first, &one.first) {
            wrong.push(format!("{at}: first message (whole {} against {})", built.whole, one.whole));
        }
        for call in &one.calls {
            let output = built.run(&call.tool, &call.input);
            let matches = match (&output, &call.output) {
                (Some(ours), Some(theirs)) => same(ours, theirs),
                (None, None) => true,
                _ => false,
            };
            if !matches {
                wrong.push(format!("{at}: {} {}", call.tool, call.input));
            }
        }
    }
    wrong
}

/// The index written to a file and opened from there, the file gone from its folder once it is open.
fn on_disk(index: &Index) -> Index {
    static WRITTEN: std::sync::atomic::AtomicUsize = std::sync::atomic::AtomicUsize::new(0);
    let at = WRITTEN.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    let path = std::env::temp_dir().join(format!("rein-parity-{}-{at}.index", std::process::id()));
    index.write(&path).expect("the index is written");
    let opened = Index::open(&path).expect("the index is opened");
    let _ = std::fs::remove_file(&path);
    opened
}

fn run(path: &str) {
    let text = std::fs::read_to_string(path).unwrap_or_else(|error| panic!("{path}: {error}"));
    let fixture: Fixture = serde_json::from_str(&text).expect("a parity file from parity.mjs");
    let wrong = check(&fixture);
    let contexts: usize = fixture.stores.iter().map(|store| store.cases.len()).sum();
    assert!(wrong.is_empty(), "{} of the checks differ from the JavaScript engine:\n{}", wrong.len(), wrong.join("\n"));
    eprintln!("{path}: {contexts} contexts, the same as the JavaScript engine");
}

#[test]
fn the_same_as_the_measured_engine() {
    run(concat!(env!("CARGO_MANIFEST_DIR"), "/tests/parity.json"));
}

#[test]
fn the_same_on_a_bigger_set_when_given() {
    if let Ok(path) = std::env::var("REIN_PARITY") {
        run(&path);
    }
}
