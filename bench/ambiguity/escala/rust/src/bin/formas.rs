//! Rein over other shapes of store than the tickets, so a change is measured for what Rein is for, any store of any
//! agent, and not for one bench: prose (every Markdown file under a folder: thousands of small files, sections,
//! tables, code blocks), code (`.rs`, `.ts`, `.mjs`), tables (the tickets as CSV files) and one huge file (the
//! tickets as one text without sections). Each request is a few words taken from one file, so whether the context
//! brings that file says if the search found it; a few broad ones are added. Nothing leaves the machine.
//!
//!   formas <prosa|codigo|tablas|enorme> <source> [--mib=N] [--dump=contexts.jsonl] [--repeat=N]
//!          [--around=N] [--budget=N] [--pieces=N]
//!
//! <source> is the folder to read for prosa and codigo, and the tickets for tablas and enorme (their first --mib MiB).

use rein::{File, Options, Rein, Request, Store};
use serde_json::{Value, json};
use std::collections::HashSet;
use std::io::{BufRead, Write};
use std::path::{Path, PathBuf};
use std::time::Instant;

const SKIPPED: [&str; 10] =
    ["node_modules", "target", ".git", "dist", "build", ".next", "android", "ios", "vendor", ".svelte-kit"];
const BROAD: [&str; 10] = [
    "cómo instalar y configurar",
    "error al compilar",
    "configurar el servidor",
    "pruebas que fallan",
    "precio del plan",
    "the user can",
    "import from",
    "deploy to production",
    "cliente sin respuesta",
    "Tickets con prioridad urgent",
];

/// What the program holds in the heap right now, by the allocator's own count.
fn live_mib() -> f64 {
    // SAFETY: mallinfo2 only reads glibc's counters
    let info = unsafe { libc::mallinfo2() };
    (info.uordblks + info.hblkhd) as f64 / 1_048_576.0
}

fn percentile(list: &[f64], share: f64) -> f64 {
    let mut sorted = list.to_vec();
    sorted.sort_by(f64::total_cmp);
    sorted[((share * sorted.len() as f64) as usize).min(sorted.len() - 1)]
}

fn summary(times: &[f64]) -> Value {
    json!({ "p50": (percentile(times, 0.5) * 10.0).round() / 10.0, "p95": (percentile(times, 0.95) * 10.0).round() / 10.0 })
}

fn walk(at: &Path, extensions: &[&str], out: &mut Vec<PathBuf>) {
    let Ok(entries) = std::fs::read_dir(at) else { return };
    let mut entries: Vec<PathBuf> = entries.filter_map(|entry| entry.ok().map(|entry| entry.path())).collect();
    entries.sort();
    for path in entries {
        let name = path.file_name().and_then(|name| name.to_str()).unwrap_or("");
        if path.is_symlink() {
            continue;
        }
        if path.is_dir() {
            if !SKIPPED.contains(&name) {
                walk(&path, extensions, out);
            }
        } else if path
            .extension()
            .and_then(|extension| extension.to_str())
            .is_some_and(|extension| extensions.contains(&extension))
        {
            out.push(path);
        }
    }
}

fn read_files(root: &Path, extensions: &[&str]) -> Vec<File> {
    let mut paths = Vec::new();
    walk(root, extensions, &mut paths);
    paths
        .into_iter()
        .filter_map(|path| {
            let text = String::from_utf8(std::fs::read(&path).ok()?).ok()?;
            let name = path.strip_prefix(root).ok()?.to_string_lossy().into_owned();
            Some(File::new(name, text))
        })
        .collect()
}

fn field<'a>(ticket: &'a Value, name: &str) -> &'a str {
    ticket.get(name).and_then(Value::as_str).unwrap_or("")
}

fn tickets(path: &str, mib: f64) -> Vec<Value> {
    let want = (mib * 1_048_576.0) as usize;
    let reader = std::io::BufReader::new(std::fs::File::open(path).expect("tickets"));
    let mut read = 0;
    let mut out = Vec::new();
    for line in reader.lines() {
        let line = line.expect("line");
        read += line.len() + 1;
        if read > want {
            break;
        }
        out.push(serde_json::from_str(&line).expect("json"));
    }
    out
}

fn csv(value: &str) -> String {
    if value.contains([',', '"', '\n']) { format!("\"{}\"", value.replace('"', "\"\"")) } else { value.to_owned() }
}

fn tables(path: &str, mib: f64) -> Vec<File> {
    let columns = ["id", "created", "plant", "product", "city", "status", "priority", "customer", "agent", "subject"];
    tickets(path, mib)
        .chunks(2000)
        .enumerate()
        .map(|(at, rows)| {
            let mut text = columns.join(",");
            for row in rows {
                text.push('\n');
                text.push_str(&columns.iter().map(|column| csv(field(row, column))).collect::<Vec<_>>().join(","));
            }
            File::new(format!("tablas/tickets-{at:04}.csv"), text)
        })
        .collect()
}

fn huge(path: &str, mib: f64) -> Vec<File> {
    let mut text = String::from("# Tickets de soporte\n\n");
    for ticket in tickets(path, mib) {
        text.push_str(&format!(
            "{} del {}, planta {}, {} en {}, {}. {}. Cliente: {}. Agente: {}. {}\n\n",
            field(&ticket, "id"),
            field(&ticket, "created"),
            field(&ticket, "plant"),
            field(&ticket, "product"),
            field(&ticket, "city"),
            field(&ticket, "status"),
            field(&ticket, "subject"),
            field(&ticket, "customer"),
            field(&ticket, "agent"),
            field(&ticket, "body").replace("\n\n", "\n")
        ));
    }
    vec![File::new("tickets.md", text)]
}

/// A few words from a line of a file, and the file: the request and where its answer is.
fn requests(files: &[File], count: usize) -> Vec<(String, Option<String>)> {
    let mut seed = 42u64;
    let mut next = move || {
        seed = seed.wrapping_mul(6_364_136_223_846_793_005).wrapping_add(1_442_695_040_888_963_407);
        (seed >> 33) as usize
    };
    let mut out = Vec::new();
    let mut tries = 0;
    while out.len() < count && tries < count * 200 {
        tries += 1;
        let file = &files[next() % files.len()];
        let lines: Vec<&str> = file.text.lines().filter(|line| line.split_whitespace().count() >= 6).collect();
        if lines.is_empty() {
            continue;
        }
        let line = lines[next() % lines.len()];
        let words: Vec<&str> = line.split_whitespace().filter(|word| word.chars().any(char::is_alphanumeric)).collect();
        if words.len() < 4 {
            continue;
        }
        let take = 3 + next() % 4;
        let from = next() % (words.len().saturating_sub(take) + 1);
        out.push((words[from..(from + take).min(words.len())].join(" "), Some(file.path.clone())));
    }
    out.extend(BROAD.iter().map(|text| ((*text).to_owned(), None)));
    out
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let (shape, source) = (args[1].as_str(), args[2].as_str());
    let flag = |name: &str| args.iter().find_map(|arg| arg.strip_prefix(name)).map(str::to_owned);
    let number = |name: &str| flag(name).map(|value| value.parse::<usize>().expect("a number"));
    let mib = flag("--mib=").map_or(64.0, |value| value.parse::<f64>().expect("mib"));
    let repeat = number("--repeat=").unwrap_or(1);

    let files = match shape {
        "prosa" => read_files(Path::new(source), &["md"]),
        "codigo" => read_files(Path::new(source), &["rs", "ts", "mjs"]),
        "tablas" => tables(source, mib),
        "enorme" => huge(source, mib),
        other => panic!("unknown shape {other}"),
    };
    let bytes: usize = files.iter().map(|file| file.text.len()).sum();
    let file_count = files.len();
    let asked = requests(&files, 60);
    // for a dump, what each request could also mean: the files holding its text as written, and those holding all of
    // its words as the search reads them, so a miss can be told from a request that several files answer
    let alike: Vec<(Vec<String>, usize)> = if flag("--dump=").is_some() {
        let asked_words: Vec<HashSet<String>> =
            asked.iter().map(|(text, _)| rein::words(text).into_iter().collect()).collect();
        let wanted: HashSet<&String> = asked_words.iter().flatten().collect();
        let held: Vec<HashSet<String>> = files
            .iter()
            .map(|file| rein::words(&file.text).into_iter().filter(|word| wanted.contains(word)).collect())
            .collect();
        asked
            .iter()
            .zip(&asked_words)
            .map(|((text, _), words)| {
                let copies = files
                    .iter()
                    .filter(|file| file.text.contains(text.as_str()))
                    .map(|file| file.path.clone())
                    .collect();
                let with_words =
                    held.iter().filter(|has| !words.is_empty() && words.iter().all(|word| has.contains(word))).count();
                (copies, with_words)
            })
            .collect()
    } else {
        vec![(Vec::new(), 0); asked.len()]
    };
    let store = Store::uncompiled(files, Vec::new(), "es");
    // SAFETY: malloc_trim only hands freed memory back to the system
    unsafe { libc::malloc_trim(0) };
    let store_mib = live_mib();

    let mut options = Options::default().purpose("Eres el agente de la empresa.");
    if let Some(around) = number("--around=") {
        options.around = around;
    }
    if let Some(budget) = number("--budget=") {
        options.budget = budget;
    }
    if let Some(pieces) = number("--pieces=") {
        options.pieces = Some(pieces);
    }
    let started = Instant::now();
    let rein = Rein::new(store, options);
    let index_seconds = started.elapsed().as_secs_f64();
    let live = live_mib();

    let mut out = flag("--dump=").map(|path| std::io::BufWriter::new(std::fs::File::create(path).expect("dump")));
    let (mut times, mut search_times, mut resume_times, mut found, mut with_file) =
        (Vec::new(), Vec::new(), Vec::new(), 0, 0);
    for ((text, file), (copies, with_words)) in asked.iter().zip(&alike) {
        let mut each = Vec::new();
        let mut context = None;
        for _ in 0..repeat {
            let started = Instant::now();
            let made = rein.context(Request::new(text));
            each.push(started.elapsed().as_secs_f64() * 1000.0);
            context.get_or_insert(made);
        }
        times.push(percentile(&each, 0.5));
        let mut context = context.expect("one at least");
        if let Some(file) = file {
            with_file += 1;
            if context.first.contains(&format!("[{file}]")) || context.whole {
                found += 1;
            }
        }
        let started = Instant::now();
        let searched = context.run("knowledge", &json!({ "query": text }));
        search_times.push(started.elapsed().as_secs_f64() * 1000.0);
        let started = Instant::now();
        let resumed =
            rein.resume(context.recalled()).with_shown(context.shown()).run("knowledge", &json!({ "query": text }));
        resume_times.push(started.elapsed().as_secs_f64() * 1000.0);
        if let Some(out) = out.as_mut() {
            let line = json!({ "text": text, "file": file, "copies": copies, "withWords": with_words, "prefix": context.prefix(), "first": context.first, "searched": searched, "resumed": resumed, "shown": context.shown() });
            writeln!(out, "{line}").expect("dump");
        }
    }
    let live_after = live_mib();
    let result = json!({
        "shape": shape, "files": file_count, "mib": (bytes as f64 / 1_048_576.0).round(), "indexSeconds": (index_seconds * 100.0).round() / 100.0,
        "storeMib": store_mib.round(), "liveMib": live.round(), "liveAfterMib": live_after.round(), "contextMs": summary(&times),
        "searchMs": summary(&search_times), "resumeMs": summary(&resume_times),
        "found": format!("{found} de {with_file}"),
    });
    println!("{result}");
}
