//! Rein (the Rust crate) over the first N MiB of the tickets, the same files and requests as escala/rein-text.mjs:
//! indexing, the memory it holds, a task's context, and whether the context holds the ticket the request is about.
//! The requests are a JSON list, each {text, kind?, id? | ids?}: one with an id asks for that ticket or article, one
//! with ids for each of them, and one with neither is broad (words most texts say), the hard case for a search. No
//! request, purpose or word of a language is written here: they all come from the files given.
//!
//!   escala-rein <tickets.jsonl> <mib> <requests.json> [--dump=contexts.jsonl] [--rank] [--repeat=N] [--purpose=text]
//!               [--around=N] [--budget=N] [--pieces=N] [--twins=0] [--meaning=near.tsv] [--shelf=texts.bin] [--docs]
//!
//! --dump writes each request's whole context, and what the search tool brings next, to compare two builds of Rein
//! byte for byte. --around, --budget, --pieces and --twins change Rein's options of the same name.
//! --rank also times the search alone (Rein::rank, over Rein's own index), apart from the rest of a task.
//! --repeat=N times each request N times and keeps the middle one, so a busy machine moves the numbers less.
//! --meaning gives the store a table of meaning, a line a word: «word<TAB>near:score …» (as bench/punish reads it).
//! --shelf writes the texts to that file as the tickets are read (rein::Shelving), and Rein holds only its index.
//! --depth=N adds to each dumped context where its pieces stand among the first N of the ranking.
//! --docs reads articles instead of tickets, one JSON object a line ({id, title, text}), each one file; a request's id
//! is the path its article must show up at.
//! --purpose is the task's purpose, as Options::purpose (none by default).
//! --ticket=template.json says how tickets become files: {file, title, ticket}, each a text whose {name} is filled with
//! a field of the ticket (for ticket) or with the first and the last ticket's ids (for file and title).
//! --search=every|adaptive is how a pick finds its matches (Options::search).
//! --each=requests.jsonl writes a line a request: its kind, the task's time, the tokens of its context, whether it
//! found its id (or how many of its "ids"), and what the search cost (pieces scored, postings read, fallbacks).
//!
//! The tickets are read a line at a time, so the harness never holds them raw (at 16 GiB they would not fit beside
//! Rein), and the high-water mark is reset once the store is made: peakMib is Rein's own, while it builds its index.

use rein::{File, Options, Rein, Request, Search, Shelving, Store, tokens_of};
use serde_json::{Value, json};
use std::collections::BTreeMap;
use std::io::{BufRead, BufReader, Write};
use std::time::Instant;

const PER_FILE: usize = 500;

fn status_mib(key: &str) -> f64 {
    let status = std::fs::read_to_string("/proc/self/status").unwrap_or_default();
    status
        .lines()
        .find(|line| line.starts_with(key))
        .and_then(|line| line.split_whitespace().nth(1))
        .and_then(|kib| kib.parse::<f64>().ok())
        .map_or(0.0, |kib| kib / 1024.0)
}

/// What the program holds in the heap right now, by the allocator's own count: unlike the RSS, it does not include
/// memory freed after building that the allocator keeps for later.
fn live_mib() -> f64 {
    // SAFETY: mallinfo2 only reads glibc's counters
    let info = unsafe { libc::mallinfo2() };
    (info.uordblks + info.hblkhd) as f64 / 1_048_576.0
}

fn field<'a>(ticket: &'a Value, name: &str) -> &'a str {
    ticket.get(name).and_then(Value::as_str).unwrap_or("")
}

/// A template with each `{name}` filled with the field of that name.
fn filled(template: &str, row: &Value) -> String {
    let (mut out, mut rest) = (String::new(), template);
    while let Some(open) = rest.find('{') {
        out.push_str(&rest[..open]);
        let after = &rest[open + 1..];
        let Some(close) = after.find('}') else {
            out.push_str(&rest[open..]);
            return out;
        };
        out.push_str(field(row, &after[..close]));
        rest = &after[close + 1..];
    }
    out.push_str(rest);
    out
}

/// One of Rein's files from a run of tickets, as the template says: its path and title from the first ticket's id and
/// the last's, and each ticket from its fields.
fn file_of(group: &[Value], template: &Value) -> File {
    let ends = json!({ "first": field(&group[0], "id"), "last": field(&group[group.len() - 1], "id") });
    let body: Vec<String> = group.iter().map(|ticket| filled(field(template, "ticket"), ticket)).collect();
    File::new(
        filled(field(template, "file"), &ends),
        format!("{}\n\n{}", filled(field(template, "title"), &ends), body.join("\n\n")),
    )
}

/// The tickets in the first `want` bytes, every line that ends within them, as files of PER_FILE tickets each, handed
/// to `each` one at a time.
fn files(path: &str, want: usize, template: &Value, mut each: impl FnMut(File)) {
    let reader = BufReader::with_capacity(1 << 20, std::fs::File::open(path).expect("tickets"));
    let (mut taken, mut group) = (0, Vec::with_capacity(PER_FILE));
    for line in reader.lines() {
        let line = line.expect("read");
        taken += line.len() + 1;
        if taken > want {
            break;
        }
        group.push(serde_json::from_str::<Value>(&line).expect("json"));
        if group.len() == PER_FILE {
            each(file_of(&group, template));
            group.clear();
        }
    }
    if !group.is_empty() {
        each(file_of(&group, template));
    }
}

/// The articles in the first `want` bytes, one JSON object a line ({id, title, text}), each as one of Rein's files,
/// handed to `each` one at a time.
fn docs(path: &str, want: usize, mut each: impl FnMut(File)) {
    let reader = BufReader::with_capacity(1 << 20, std::fs::File::open(path).expect("articles"));
    let mut taken = 0;
    for line in reader.lines() {
        let line = line.expect("read");
        taken += line.len() + 1;
        if taken > want {
            break;
        }
        let doc = serde_json::from_str::<Value>(&line).expect("json");
        let (id, title, text) = (field(&doc, "id"), field(&doc, "title"), field(&doc, "text"));
        each(File::new(format!("wiki/{id}.md"), format!("# {title}\n\n{text}")));
    }
}

/// A table of meaning from its file: «word<TAB>near:score near:score …» a line, nearest first.
fn table(path: &str) -> BTreeMap<String, Vec<String>> {
    let text = std::fs::read_to_string(path).unwrap_or_else(|error| panic!("{path}: {error}"));
    text.lines()
        .filter_map(|line| line.split_once('\t'))
        .map(|(word, near)| {
            let near = near.split(' ').filter_map(|one| one.rsplit_once(':').map(|(word, _)| word.to_owned()));
            (word.to_owned(), near.collect())
        })
        .collect()
}

fn percentile(list: &[f64], share: f64) -> f64 {
    let mut sorted = list.to_vec();
    sorted.sort_by(f64::total_cmp);
    sorted[((share * sorted.len() as f64) as usize).min(sorted.len() - 1)]
}

fn summary(times: &[f64]) -> Value {
    let at = |share: f64| (percentile(times, share) * 10.0).round() / 10.0;
    json!({ "p50": at(0.5), "p95": at(0.95), "p99": at(0.99) })
}

/// What one search gave over the requests: the task's time with and without an id, the search tool's and a resumed
/// task's, and how many ids it found.
#[derive(Default)]
struct Tally {
    detail: Vec<f64>,
    broad: Vec<f64>,
    search: Vec<f64>,
    resume: Vec<f64>,
    found: usize,
}

/// What a request's context showed, kept to be written once every search has been timed.
struct Seen {
    prefix: String,
    first: String,
    shown: Vec<String>,
    searched: Option<String>,
    resumed: Option<String>,
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let (path, mib, requests_path) = (&args[1], args[2].parse::<f64>().expect("mib"), &args[3]);
    let dump = args.iter().find_map(|arg| arg.strip_prefix("--dump=")).map(str::to_owned);
    let rank_alone = args.iter().any(|arg| arg == "--rank");
    let repeat = args
        .iter()
        .find_map(|arg| arg.strip_prefix("--repeat="))
        .map_or(1, |count| count.parse::<usize>().expect("repeat"));
    let baseline = status_mib("VmRSS:");
    let started = Instant::now();
    let want = (mib * 1_048_576.0) as usize;
    let meaning = args.iter().find_map(|arg| arg.strip_prefix("--meaning=")).map(table).unwrap_or_default();
    let as_docs = args.iter().any(|arg| arg == "--docs");
    let template: Value = args
        .iter()
        .find_map(|arg| arg.strip_prefix("--ticket="))
        .map(|path| serde_json::from_str(&std::fs::read_to_string(path).expect("template")).expect("json"))
        .unwrap_or_default();
    let read = |each: &mut dyn FnMut(File)| {
        if as_docs { docs(path, want, each) } else { files(path, want, &template, each) }
    };
    let (store, shelf) = match args.iter().find_map(|arg| arg.strip_prefix("--shelf=")) {
        Some(shelf) => {
            let mut shelving = Shelving::create(shelf).expect("shelf");
            read(&mut |file| shelving.add(file).expect("shelf"));
            let (store, shelf) = shelving.store(Vec::new(), "es").expect("shelf");
            (store, Some(shelf))
        }
        None => {
            let mut all = Vec::new();
            read(&mut |file| all.push(file));
            (Store::uncompiled(all, Vec::new(), "es"), None)
        }
    };
    let store = store.with_meaning(meaning);
    let file_count = store.docs.len();
    let read_ms = started.elapsed().as_secs_f64() * 1000.0;
    // SAFETY: malloc_trim only hands freed memory back to the system
    unsafe { libc::malloc_trim(0) };
    let store_mib = live_mib();
    // from here the high-water mark is Rein's: 5 resets it (proc(5), clear_refs)
    std::fs::write("/proc/self/clear_refs", "5").expect("reset the high-water mark");

    let started = Instant::now();
    let number = |name: &str| {
        args.iter().find_map(|arg| arg.strip_prefix(name)).map(|value| value.parse::<usize>().expect("a number"))
    };
    let mut options =
        Options::default().purpose(args.iter().find_map(|arg| arg.strip_prefix("--purpose=")).unwrap_or_default());
    if let Some(around) = number("--around=") {
        options.around = around;
    }
    if let Some(budget) = number("--budget=") {
        options.budget = budget;
    }
    if let Some(pieces) = number("--pieces=") {
        options.pieces = Some(pieces);
    }
    if let Some(twins) = number("--twins=") {
        options.twins = twins != 0;
    }
    // one search or several, a comma between them: each request is asked with each, on the same index
    let searches: Vec<(String, Search)> = args
        .iter()
        .find_map(|arg| arg.strip_prefix("--search="))
        .unwrap_or("every")
        .split(',')
        .map(|name| (name.to_owned(), name.parse::<Search>().expect("a search")))
        .collect();
    let mut rein = match shelf {
        Some(shelf) => Rein::shelved(store, shelf, options),
        None => Rein::new(store, options),
    };
    let index_seconds = started.elapsed().as_secs_f64();
    let held = status_mib("VmRSS:") - baseline;
    let live = live_mib();
    // SAFETY: malloc_trim only hands freed memory back to the system
    unsafe { libc::malloc_trim(0) };
    let trimmed = status_mib("VmRSS:") - baseline;
    let peak = status_mib("VmHWM:");

    let detail: Vec<Value> =
        serde_json::from_str(&std::fs::read_to_string(requests_path).expect("requests")).expect("json");
    // a request with an id asks for that one ticket or article, one with ids for each of them; one without is broad
    let requests: Vec<(String, String, Vec<String>)> = detail
        .iter()
        .map(|request| {
            let ids: Vec<String> = match (request.get("id"), request.get("ids")) {
                (Some(Value::String(id)), _) => vec![id.clone()],
                (_, Some(Value::Array(ids))) => ids.iter().filter_map(Value::as_str).map(str::to_owned).collect(),
                _ => Vec::new(),
            };
            let kind = request.get("kind").and_then(Value::as_str).map(str::to_owned);
            let kind = kind.unwrap_or_else(|| if ids.is_empty() { "broad" } else { "detail" }.to_owned());
            (kind, field(request, "text").to_owned(), ids)
        })
        .collect();
    let asked = requests.iter().filter(|(_, _, ids)| ids.len() == 1).count();
    let mut each = args
        .iter()
        .find_map(|arg| arg.strip_prefix("--each="))
        .map(|path| std::io::BufWriter::new(std::fs::File::create(path).expect("each")));

    let mut out = dump.as_ref().map(|path| std::io::BufWriter::new(std::fs::File::create(path).expect("dump")));
    // every search asked is timed on each request in turn, a round at a time, starting from another each round, so a
    // machine that gets busier slows them alike
    let mut tallies: Vec<Tally> = searches.iter().map(|_| Tally::default()).collect();
    for (kind, text, ids) in &requests {
        let mut times = vec![Vec::new(); searches.len()];
        let mut efforts = vec![[0u64; 3]; searches.len()];
        let mut seen: Vec<Option<Seen>> = searches.iter().map(|_| None).collect();
        for round in 0..repeat {
            for step in 0..searches.len() {
                let at = (step + round) % searches.len();
                rein.searching(searches[at].1);
                let _ = rein::effort();
                let started = Instant::now();
                let mut context = rein.context(Request::new(text));
                times[at].push(started.elapsed().as_secs_f64() * 1000.0);
                let effort = rein::effort();
                for (total, count) in efforts[at].iter_mut().zip([effort.scored, effort.postings, effort.fallbacks]) {
                    *total += count;
                }
                if round > 0 {
                    continue;
                }
                // the search tool afterwards: the next pieces, without the ones already shown
                let started = Instant::now();
                let searched = context.run("knowledge", &json!({ "query": text }));
                tallies[at].search.push(started.elapsed().as_secs_f64() * 1000.0);
                // the same task picked up later, by the ids it was shown: what a third search brings
                let started = Instant::now();
                let resumed = rein
                    .resume(context.recalled())
                    .with_shown(context.shown())
                    .run("knowledge", &json!({ "query": text }));
                tallies[at].resume.push(started.elapsed().as_secs_f64() * 1000.0);
                seen[at] = Some(Seen {
                    prefix: context.prefix().to_owned(),
                    first: context.first.clone(),
                    shown: context.shown(),
                    searched,
                    resumed,
                });
            }
        }
        for (at, (name, _)) in searches.iter().enumerate() {
            let context = seen[at].take().expect("round 0 ran");
            let took = percentile(&times[at], 0.5);
            let tally = &mut tallies[at];
            if ids.is_empty() {
                tally.broad.push(took)
            } else {
                tally.detail.push(took)
            }
            let shown = ids
                .iter()
                .filter(|id| context.prefix.contains(id.as_str()) || context.first.contains(id.as_str()))
                .count();
            if ids.len() == 1 && shown == 1 {
                tally.found += 1;
            }
            if let Some(each) = each.as_mut() {
                let per = |count: u64| count as f64 / repeat as f64;
                let line = json!({ "search": name, "kind": kind, "ms": took, "tokens": tokens_of(&context.first), "ids": ids.len(), "shown": shown,
                    "scored": per(efforts[at][0]), "postings": per(efforts[at][1]), "fallbacks": per(efforts[at][2]) });
                writeln!(each, "{line}").expect("each");
            }
            if let Some(out) = out.as_mut() {
                let mut line = json!({ "search": name, "kind": kind, "text": text, "prefix": context.prefix, "first": context.first, "searched": context.searched, "resumed": context.resumed, "shown": context.shown });
                // where each piece shown stands in the whole ranking, and its score as a share of the best: null when it
                // is past the depth asked, or was shown only beside another (it says none of the request's words)
                if let Some(deep) = number("--depth=") {
                    let ranked = rein.search(text, deep);
                    let best = ranked.first().map_or(1.0, |found| found.score);
                    let place: BTreeMap<&str, (usize, f64)> = ranked
                        .iter()
                        .enumerate()
                        .map(|(at, found)| (found.piece.id.as_str(), (at + 1, found.score / best)))
                        .collect();
                    line["depth"] = context
                        .shown
                        .iter()
                        .map(|id| place.get(id.as_str()).map_or(Value::Null, |&(at, share)| json!([at, share])))
                        .collect();
                }
                writeln!(out, "{line}").expect("dump");
            }
        }
    }

    // what Rein holds once it has answered: the score table it keeps between requests included
    let live_after = live_mib();

    // the search alone, over Rein's own index
    let rank = rank_alone.then(|| {
        let (mut detail_rank, mut broad_rank, mut hits, mut distinct) = (Vec::new(), Vec::new(), Vec::new(), Vec::new());
        // the scoring alone: a ranking of none scores every match and puts none in order
        let (mut detail_score, mut broad_score) = (Vec::new(), Vec::new());
        for (_, text, ids) in &requests {
            let (mut times, mut scoring) = (Vec::new(), Vec::new());
            let mut ranked = Vec::new();
            for _ in 0..repeat {
                let started = Instant::now();
                ranked = rein.rank(text, usize::MAX);
                times.push(started.elapsed().as_secs_f64() * 1000.0);
                let started = Instant::now();
                rein.rank(text, 0);
                scoring.push(started.elapsed().as_secs_f64() * 1000.0);
            }
            let (took, scored) = (percentile(&times, 0.5), percentile(&scoring, 0.5));
            if !ids.is_empty() {
                detail_rank.push(took);
                detail_score.push(scored);
            } else {
                broad_rank.push(took);
                broad_score.push(scored);
            }
            hits.push(ranked.len() as f64);
            distinct.push(ranked.iter().map(|hit| hit.score.to_bits()).collect::<std::collections::HashSet<u64>>().len() as f64);
        }
        json!({ "detailMs": summary(&detail_rank), "broadMs": summary(&broad_rank), "scoreDetailMs": summary(&detail_score), "scoreBroadMs": summary(&broad_score), "hitsP50": percentile(&hits, 0.5), "hitsMax": percentile(&hits, 1.0), "distinctScoresP50": percentile(&distinct, 0.5), "distinctScoresMax": percentile(&distinct, 1.0) })
    });

    let result = json!({
        "engine": "rust", "mib": mib, "files": file_count, "readMs": read_ms.round(), "indexSeconds": (index_seconds * 100.0).round() / 100.0,
        "heldMib": held.round(), "storeMib": store_mib.round(), "liveMib": live.round(), "trimmedMib": trimmed.round(), "peakMib": peak.round(),
        "liveAfterMib": live_after.round(), "rank": rank,
        "searches": searches.iter().zip(&tallies).map(|((name, _), tally)| json!({
            "search": name, "contextMs": summary(&tally.detail), "broadMs": summary(&tally.broad),
            "searchMs": summary(&tally.search), "resumeMs": summary(&tally.resume), "found": format!("{} de {asked}", tally.found),
        })).collect::<Vec<_>>(),
    });
    println!("{result}");
}
