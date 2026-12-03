//! How long Rein takes on its own, with no network and no model: indexing a store, or opening the index written when
//! it was compiled; building a task's context; and answering the tool. It reads a parity file
//! (`node bench/engine-js/parity.mjs --big <file>`), so the JavaScript engine can time the very same work with
//! `bench/engine-js/latency.mjs`.
//!
//!   cargo run --release --example latency -- <parity file> [repetitions] > latency-rust.json

use rein::{Index, Options, Rein, Request, Store};
use serde::Deserialize;
use serde_json::{Value, json};
use std::hint::black_box;
use std::time::Instant;

const WARMUP: usize = 3;

#[derive(Deserialize)]
struct Fixture {
    stores: Vec<StoreCase>,
}

#[derive(Deserialize)]
struct StoreCase {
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
    calls: Vec<Call>,
}

#[derive(Deserialize)]
struct Call {
    tool: String,
    input: Value,
}

#[derive(Default)]
struct Samples {
    index: Vec<f64>,
    open: Vec<f64>,
    context: Vec<f64>,
    tool: Vec<f64>,
}

/// Microseconds `work` takes, once warmed up, `repetitions` times.
fn time<T>(repetitions: usize, mut work: impl FnMut() -> T) -> Vec<f64> {
    for _ in 0..WARMUP {
        black_box(work());
    }
    (0..repetitions)
        .map(|_| {
            let start = Instant::now();
            black_box(work());
            start.elapsed().as_secs_f64() * 1e6
        })
        .collect()
}

/// The group a store is reported in: the bench's own stores by size, the `LongBench` v2 contexts by how big they are.
fn group(case: &StoreCase, bytes: usize) -> Option<String> {
    let source = case.source.as_deref()?;
    Some(match source.strip_prefix("store ") {
        Some(size) => format!("store {size}"),
        None if bytes < 150_000 => "LongBench v2, under 150 KB".to_owned(),
        None if bytes < 400_000 => "LongBench v2, 150 to 400 KB".to_owned(),
        None => "LongBench v2, over 400 KB".to_owned(),
    })
}

fn measure(case: &StoreCase, repetitions: usize, samples: &mut Samples) {
    let options = || Options::default().purpose("You are the agent.");
    samples.index.extend(time(repetitions, || Rein::new(case.store.clone(), options())));
    let written = serde_json::to_string(&Index::build(&case.store)).expect("an index is JSON");
    samples.open.extend(time(repetitions, || {
        let index: Index = serde_json::from_str(&written).expect("the index just written");
        Rein::with_index(case.store.clone(), index, options())
    }));
    let rein = Rein::new(case.store.clone(), options());
    for one in case.cases.iter().filter(|one| one.options == "defaults") {
        let request = || {
            let request = Request::new(&one.request);
            one.query.as_deref().map_or(request, |query| request.query(query))
        };
        samples.context.extend(time(repetitions, || rein.context(request()).first));
        for call in &one.calls {
            let mut built = rein.context(request());
            samples.tool.extend(time(repetitions, || built.run(&call.tool, &call.input)));
        }
    }
}

fn summary(mut values: Vec<f64>) -> Value {
    values.sort_by(f64::total_cmp);
    let at = |percent: usize| values[(percent * values.len()).div_ceil(100).clamp(1, values.len()) - 1];
    json!({ "n": values.len(), "p50": at(50), "p95": at(95), "p99": at(99), "max": at(100) })
}

fn main() {
    let mut args = std::env::args().skip(1);
    let path = args.next().expect("usage: latency <parity file> [repetitions]");
    let repetitions: usize = args.next().map_or(30, |text| text.parse().expect("repetitions is a number"));
    let fixture: Fixture =
        serde_json::from_str(&std::fs::read_to_string(&path).expect("the parity file")).expect("a parity file");

    let mut groups: Vec<(String, Vec<usize>, Samples)> = Vec::new();
    for case in &fixture.stores {
        let bytes: usize = case.store.docs.iter().map(|doc| doc.text.len()).sum();
        let Some(name) = group(case, bytes) else { continue };
        if !groups.iter().any(|(known, ..)| *known == name) {
            groups.push((name.clone(), Vec::new(), Samples::default()));
        }
        let (_, sizes, samples) = groups.iter_mut().find(|(known, ..)| *known == name).expect("just added");
        sizes.push(bytes);
        measure(case, repetitions, samples);
    }
    let report: Vec<Value> = groups
        .into_iter()
        .map(|(name, sizes, samples)| {
            json!({
                "group": name, "stores": sizes.len(), "kilobytes": sizes.iter().sum::<usize>() / sizes.len() / 1000,
                "index": summary(samples.index), "open": summary(samples.open), "context": summary(samples.context), "tool": summary(samples.tool),
            })
        })
        .collect();
    println!("{}", json!({ "engine": "rust", "repetitions": repetitions, "groups": report }));
}
