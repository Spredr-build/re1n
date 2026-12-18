//! The punishing bench: Rein against the requests that make a search fail, each with the files that should come back,
//! so every miss is told by its cause. With Rein's defaults, as spredr's server opens a store. No model; nothing leaves
//! the machine.
//!
//!   punish <folder> [--budget=N] [--around=N] [--seed=N] [--search=every|adaptive] [--alike=N] [--cover=share] [--out=results.json] [--dump=cases.jsonl]
//!         [--show=case] [--words=list.txt,other.txt] [--cases=dump.jsonl] [--meaning=near.tsv]
//!
//! The store is every Markdown and code file under <folder> (the ambiguity bench's folder left out), plus what the
//! punishments add: three copies of some files, and two dated versions of others. The real words a store may not have are
//! drawn from --words, in turns from each list (one word a line; the system's English list by default). --cases asks the
//! requests of an earlier --dump instead of drawing new ones (the store is built the same), so two builds of Rein that
//! read words differently answer the very same requests. A case passes with what the task is
//! given first; one that passes only after searching again is counted apart, since it costs the agent a turn.
//! --meaning gives the store a table of meaning, a line a word: «word<TAB>near:score near:score …», nearest first (the
//! scores are left out: Rein reads the order).

mod cases;
mod corpus;
mod judge;

use std::collections::{BTreeMap, HashSet};
use std::io::Write;
use std::path::Path;
use std::time::Instant;

use rein::{Options, Rein, Request, Store};
use serde_json::{Value, json};

use crate::cases::{Case, Kind};
use crate::judge::{Read, Verdict};

/// The share of each punishment's cases that must pass with what the task is given first.
fn target(kind: Kind) -> f64 {
    match kind {
        Kind::Control | Kind::Copies | Kind::TwoFiles | Kind::Newer | Kind::Absent => 1.0,
        Kind::Ambiguous | Kind::Typo | Kind::Number => 0.9,
        Kind::Paraphrase => 0.8,
    }
}
/// At most this share of the cases may need a second search.
const SECOND_SEARCH_MOST: f64 = 0.02;
/// At most this share of the requests that are not ambiguous may be said to be.
const FALSE_FLAGS_MOST: f64 = 0.05;
/// At most this share of the real words a store does not have may be read as others: the task is told something false.
const FALSE_READINGS_MOST: f64 = 0.05;

fn percentile(list: &[f64], share: f64) -> f64 {
    let mut sorted = list.to_vec();
    sorted.sort_by(f64::total_cmp);
    sorted.get(((share * sorted.len() as f64) as usize).min(sorted.len().saturating_sub(1))).copied().unwrap_or(0.0)
}

fn share(part: usize, whole: usize) -> f64 {
    if whole == 0 { 0.0 } else { part as f64 / whole as f64 }
}

struct Outcome<'c> {
    case: &'c Case,
    verdict: Verdict,
    first: Read,
    searched: Read,
    tokens: usize,
    ms: f64,
    near: Vec<usize>,
    /// The line saying how many files answer alike, as the task was told it.
    told: String,
    /// The real word added was read as another.
    read: bool,
}

/// How many files come close to the best one for a request, at each share of the best score: what tells a request
/// many files answer alike. Files with the very same text count once.
const NEAR: [f64; 6] = [0.5, 0.7, 0.8, 0.9, 0.95, 0.99];

fn near_best(rein: &Rein, text: &str) -> Vec<usize> {
    let found = rein.search(text, 256);
    let Some(best) = found.first().map(|found| found.score) else { return vec![0; NEAR.len()] };
    let mut files: Vec<(String, f64)> = Vec::new();
    let mut texts = HashSet::new();
    for found in &found {
        if !texts.insert(found.piece.text.trim().to_owned()) || files.iter().any(|(path, _)| *path == found.piece.path)
        {
            continue;
        }
        files.push((found.piece.path.clone(), found.score));
    }
    NEAR.iter().map(|share| files.iter().filter(|(_, score)| *score >= share * best).count()).collect()
}

fn dumped(outcome: &Outcome) -> Value {
    let case = outcome.case;
    json!({
        "kind": case.kind.name(), "text": case.text, "expect": case.expect.iter().take(20).collect::<Vec<_>>(),
        "expected": case.expect.len(), "all": case.all, "old": case.old, "alike": case.alike,
        "files": outcome.first.files, "searched": outcome.searched.files, "passed": outcome.verdict.first,
        "second": outcome.verdict.second, "flagged": outcome.verdict.flagged, "tokens": outcome.tokens,
        "repeated": outcome.first.repeated, "bytes": outcome.first.bytes, "ms": outcome.ms, "near": outcome.near,
        "told": outcome.told, "absent": case.absent, "read": outcome.read,
    })
}

fn report(outcomes: &[Outcome]) -> Value {
    let mut kinds = BTreeMap::new();
    for kind in Kind::ALL {
        let mine: Vec<&Outcome> = outcomes.iter().filter(|outcome| outcome.case.kind == kind).collect();
        let passed = mine.iter().filter(|outcome| outcome.verdict.first).count();
        let second = mine.iter().filter(|outcome| outcome.verdict.second).count();
        let bytes: usize = mine.iter().map(|outcome| outcome.first.bytes).sum();
        let repeated: usize = mine.iter().map(|outcome| outcome.first.repeated).sum();
        kinds.insert(
            kind.name(),
            json!({
                "cases": mine.len(), "passed": passed, "second": second, "share": share(passed, mine.len()),
                "target": target(kind), "met": share(passed, mine.len()) >= target(kind),
                "repeatedShare": share(repeated, bytes),
            }),
        );
    }
    let bytes: usize = outcomes.iter().map(|outcome| outcome.first.bytes).sum();
    let repeated: usize = outcomes.iter().map(|outcome| outcome.first.repeated).sum();
    let second = outcomes.iter().filter(|outcome| outcome.verdict.second).count();
    let plain: Vec<&Outcome> = outcomes.iter().filter(|outcome| outcome.case.kind != Kind::Ambiguous).collect();
    let false_flags = plain.iter().filter(|outcome| outcome.verdict.flagged).count();
    let absent: Vec<&Outcome> = outcomes.iter().filter(|outcome| outcome.case.kind == Kind::Absent).collect();
    let read = absent.iter().filter(|outcome| outcome.read).count();
    let times: Vec<f64> = outcomes.iter().map(|outcome| outcome.ms).collect();
    let tokens: Vec<f64> = outcomes.iter().map(|outcome| outcome.tokens as f64).collect();
    json!({
        "kinds": kinds,
        "repeatedShare": share(repeated, bytes), "repeatedTarget": 0.0,
        "secondShare": share(second, outcomes.len()), "secondTarget": SECOND_SEARCH_MOST,
        "falseFlagShare": share(false_flags, plain.len()), "falseFlagTarget": FALSE_FLAGS_MOST,
        "falseReadShare": share(read, absent.len()), "falseReadTarget": FALSE_READINGS_MOST,
        "tokensP50": percentile(&tokens, 0.5), "filesP50": percentile(&outcomes.iter().map(|outcome| outcome.first.files.len() as f64).collect::<Vec<_>>(), 0.5),
        "contextMs": { "p50": percentile(&times, 0.5), "p95": percentile(&times, 0.95) },
    })
}

/// A case as `dumped` wrote it.
fn asked(line: &str) -> Case {
    let case: Value = serde_json::from_str(line).expect("a dumped case");
    let text = |key: &str| case[key].as_str().map(str::to_owned);
    Case {
        kind: Kind::named(case["kind"].as_str().unwrap_or_default()).expect("a punishment"),
        text: text("text").unwrap_or_default(),
        expect: case["expect"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|path| path.as_str().map(str::to_owned))
            .collect(),
        all: case["all"].as_bool().unwrap_or(false),
        old: text("old"),
        alike: case["alike"].as_u64().and_then(|alike| usize::try_from(alike).ok()).unwrap_or(0),
        absent: text("absent"),
    }
}

/// A table of meaning from its file: «word<TAB>near:score near:score …» a line.
fn table(path: String) -> BTreeMap<String, Vec<String>> {
    let text = std::fs::read_to_string(&path).unwrap_or_else(|error| panic!("{path}: {error}"));
    text.lines()
        .filter_map(|line| line.split_once('\t'))
        .map(|(word, near)| {
            let near = near.split(' ').filter_map(|one| one.rsplit_once(':').map(|(word, _)| word.to_owned()));
            (word.to_owned(), near.collect())
        })
        .collect()
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let folder = args.get(1).expect("punish <folder> [--budget=N] [--around=N] [--seed=N] [--search=every|adaptive] [--out=…] [--dump=…]");
    let flag = |name: &str| args.iter().find_map(|arg| arg.strip_prefix(name)).map(str::to_owned);
    let number = |name: &str| flag(name).map(|value| value.parse::<usize>().expect("a number"));

    let mut files = corpus::read(Path::new(folder));
    let source_files = files.len();
    let words = flag("--words=").unwrap_or_else(|| "/usr/share/dict/american-english".to_owned());
    let pools: Vec<Vec<String>> = words
        .split(',')
        .map(|path| std::fs::read_to_string(path).expect("a list of words").lines().map(str::to_owned).collect())
        .collect();
    let mut cases = cases::build(&mut files, number("--seed=").unwrap_or(7) as u64, &pools);
    if let Some(path) = flag("--cases=") {
        cases = std::fs::read_to_string(path).expect("a dump").lines().map(asked).collect();
    }
    let known: HashSet<String> = files.iter().map(|file| file.path.clone()).collect();
    // the store is built here, from the words as this Rein reads them: cases dumped by another Rein may name files this
    // store never made (the dated versions, the copies), and then every one of them would fail without a word
    let missing: Vec<&String> =
        cases.iter().flat_map(|case| case.expect.iter().chain(&case.old)).filter(|path| !known.contains(*path)).collect();
    assert!(
        missing.is_empty(),
        "{} files the cases name are not in this store (first: {}): the cases were dumped by a Rein that reads words otherwise",
        missing.len(),
        missing[0]
    );
    let mib = files.iter().map(|file| file.text.len()).sum::<usize>() as f64 / 1_048_576.0;
    let store =
        Store::uncompiled(files, Vec::new(), "es").with_meaning(flag("--meaning=").map(table).unwrap_or_default());

    let base = Options::default();
    let options = Options {
        purpose: "Eres el agente de la empresa.".to_owned(),
        rules_by_number: false,
        budget: number("--budget=").unwrap_or(base.budget),
        around: number("--around=").unwrap_or(base.around),
        alike: number("--alike=").unwrap_or(base.alike),
        cover: flag("--cover=").map_or(base.cover, |value| value.parse().expect("a share")),
        search: flag("--search=").map_or(base.search, |name| name.parse().expect("every or adaptive")),
        ..base
    };
    let started = Instant::now();
    let rein = Rein::new(store, options);
    let index_seconds = started.elapsed().as_secs_f64();

    let mut outcomes = Vec::new();
    for case in &cases {
        let started = Instant::now();
        let mut context = rein.context(Request::new(&case.text));
        let ms = started.elapsed().as_secs_f64() * 1000.0;
        let first = judge::read(&context.first, &known);
        let tokens = rein::tokens_of(&context.first);
        let first_text = context.first.clone();
        let searched_text = context.run("knowledge", &json!({ "query": case.text })).unwrap_or_default();
        let searched = judge::read(&searched_text, &known);
        let verdict = judge::judge(case, &first, &first_text, &searched);
        if number("--show=") == Some(outcomes.len()) {
            eprintln!("{}\n---- {:?}\n{first_text}\n---- búsqueda\n{searched_text}", case.text, case.kind.name());
        }
        let near = if flag("--dump=").is_some() { near_best(&rein, &case.text) } else { Vec::new() };
        if flag("--ranks").is_some() && case.kind == Kind::TwoFiles && !verdict.first {
            let found = rein.search(&case.text, 2000);
            let best = found.first().map_or(1.0, |found| found.score);
            let places: Vec<String> = case
                .expect
                .iter()
                .map(|path| {
                    found
                        .iter()
                        .position(|found| found.piece.path == *path)
                        .map_or("-".to_owned(), |at| format!("#{} {:.2}", at + 1, found[at].score / best))
                })
                .collect();
            eprintln!("{:?} {}", places, case.text.chars().take(90).collect::<String>());
        }
        let told = first_text.lines().find(|line| judge::flags(line)).unwrap_or_default().to_owned();
        let read = judge::read_as_other(case, &first_text);
        outcomes.push(Outcome { case, verdict, first, searched, tokens, ms, near, told, read });
    }

    let mut result = report(&outcomes);
    result["sourceFiles"] = json!(source_files);
    result["storeFiles"] = json!(known.len());
    result["mib"] = json!((mib * 10.0).round() / 10.0);
    result["indexSeconds"] = json!(index_seconds);
    if let Some(path) = flag("--dump=") {
        let mut out = std::io::BufWriter::new(std::fs::File::create(path).expect("dump"));
        for outcome in &outcomes {
            writeln!(out, "{}", dumped(outcome)).expect("dump");
        }
    }
    if let Some(path) = flag("--out=") {
        std::fs::write(path, serde_json::to_string_pretty(&result).expect("json")).expect("out");
    }
    println!("{}", serde_json::to_string(&result).expect("json"));
}
