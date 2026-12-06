//! Rein (the Rust crate) over the first N MiB of the tickets, the same files and requests as escala/rein-text.mjs:
//! indexing, the memory it holds, a task's context, and whether the context holds the ticket the request is about.
//! Two kinds of request: the 60 «detail» ones of rein-text.mjs (a serial, a tracking number, an error code: words a
//! few tickets have) and 20 «broad» ones written here (words most tickets have: reboots, calibration, DHL), which are
//! the hard case for a search. Run the JavaScript side first at the same size: it writes the detail requests.
//!
//!   escala-rein <tickets.jsonl> <mib> <requests.json> [--dump=contexts.jsonl] [--rank] [--repeat=N]
//!               [--around=N] [--budget=N] [--pieces=N]
//!
//! --dump writes each request's whole context, and what the search tool brings next, to compare two builds of Rein
//! byte for byte. --around, --budget and --pieces change Rein's options of the same name.
//! --rank also times the search alone (Bm25::rank over the same texts the index uses), apart from the rest of a task.
//! --repeat=N times each request N times and keeps the middle one, so a busy machine moves the numbers less.

use rein::{Bm25, File, Options, Rein, Request, Store, chunk};
use serde_json::{Value, json};
use std::io::{Read, Write};
use std::time::Instant;

const PER_FILE: usize = 500;
const BROAD: [&str; 20] = [
    "¿Qué equipos se reinician muchas veces?",
    "Tickets donde se revisó el cableado y la alimentación",
    "¿Qué repuestos se enviaron por DHL?",
    "Casos resueltos con un ajuste de calibración",
    "¿Qué clientes preguntan por el firmware?",
    "Problemas que empeoran con temperaturas altas",
    "¿Qué envíos quedaron pendientes en la bodega de Bogotá?",
    "Sensores con lecturas lejos del valor esperado",
    "¿Qué tickets se escalaron al equipo de Engineering?",
    "Llamadas de seguimiento acordadas con el cliente",
    "Clientes sin respuesta después de dos intentos",
    "Notas para el turno de la noche",
    "Equipos que el técnico dejó en observación en la planta B",
    "Se pidió una foto de la placa",
    "Voltaje medido en el cableado",
    "El cliente confirma que el equipo funciona otra vez",
    "Repuestos enviados por Coordinadora con guía",
    "Tickets con prioridad urgent",
    "Fallas en el Compresor",
    "¿Qué pasa con las bombas en Monterrey?",
];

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

fn section(ticket: &Value) -> String {
    format!(
        "## {} · {} · planta {} · {} · {} · {}\n{}. Cliente: {}. Agente: {}.\n{}",
        field(ticket, "id"), field(ticket, "created"), field(ticket, "plant"), field(ticket, "product"),
        field(ticket, "city"), field(ticket, "status"), field(ticket, "subject"), field(ticket, "customer"),
        field(ticket, "agent"), field(ticket, "body")
    )
}

fn percentile(list: &[f64], share: f64) -> f64 {
    let mut sorted = list.to_vec();
    sorted.sort_by(f64::total_cmp);
    sorted[((share * sorted.len() as f64) as usize).min(sorted.len() - 1)]
}

fn summary(times: &[f64]) -> Value {
    json!({ "p50": (percentile(times, 0.5) * 10.0).round() / 10.0, "p95": (percentile(times, 0.95) * 10.0).round() / 10.0 })
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let (path, mib, requests_path) = (&args[1], args[2].parse::<f64>().expect("mib"), &args[3]);
    let dump = args.iter().find_map(|arg| arg.strip_prefix("--dump=")).map(str::to_owned);
    let rank_alone = args.iter().any(|arg| arg == "--rank");
    let repeat = args.iter().find_map(|arg| arg.strip_prefix("--repeat=")).map_or(1, |count| count.parse::<usize>().expect("repeat"));
    let baseline = status_mib("VmRSS:");
    let started = Instant::now();
    let want = (mib * 1_048_576.0) as usize;
    let mut buffer = vec![0u8; want];
    let mut file = std::fs::File::open(path).expect("tickets");
    let mut filled = 0;
    while filled < want {
        let read = file.read(&mut buffer[filled..]).expect("read");
        if read == 0 {
            break;
        }
        filled += read;
    }
    let last = buffer[..filled].iter().rposition(|&byte| byte == b'\n').unwrap_or(0);
    let text = std::str::from_utf8(&buffer[..last]).expect("utf8");
    // ticket by ticket, so the harness never holds every ticket parsed at once: what is measured is Rein's
    let lines: Vec<&str> = text.lines().collect();
    let files: Vec<File> = lines
        .chunks(PER_FILE)
        .map(|group| {
            let parsed = |line: &&str| -> Value { serde_json::from_str(line).expect("json") };
            let first = field(&parsed(&group[0]), "id").to_owned();
            let last = field(&parsed(&group[group.len() - 1]), "id").to_owned();
            let body: Vec<String> = group.iter().map(|line| section(&parsed(line))).collect();
            File::new(format!("tickets/{first}-{last}.md"), format!("# Tickets {first} a {last}\n\n{}", body.join("\n\n")))
        })
        .collect();
    let file_count = files.len();
    drop(lines);
    drop(buffer);
    let store = Store::uncompiled(files, Vec::new(), "es");
    let read_ms = started.elapsed().as_secs_f64() * 1000.0;
    // SAFETY: malloc_trim only hands freed memory back to the system
    unsafe { libc::malloc_trim(0) };
    let store_mib = live_mib();

    let started = Instant::now();
    let number = |name: &str| args.iter().find_map(|arg| arg.strip_prefix(name)).map(|value| value.parse::<usize>().expect("a number"));
    let mut options = Options::default().purpose("Eres el agente de soporte de la empresa.");
    if let Some(around) = number("--around=") {
        options.around = around;
    }
    if let Some(budget) = number("--budget=") {
        options.budget = budget;
    }
    if let Some(pieces) = number("--pieces=") {
        options.pieces = Some(pieces);
    }
    let rein = Rein::new(store, options);
    let index_seconds = started.elapsed().as_secs_f64();
    let held = status_mib("VmRSS:") - baseline;
    let live = live_mib();
    // SAFETY: malloc_trim only hands freed memory back to the system
    unsafe { libc::malloc_trim(0) };
    let trimmed = status_mib("VmRSS:") - baseline;
    let peak = status_mib("VmHWM:");

    let detail: Vec<Value> = serde_json::from_str(&std::fs::read_to_string(requests_path).expect("requests")).expect("json");
    let mut requests: Vec<(String, String, Option<String>)> =
        detail.iter().map(|request| ("detail".to_owned(), field(request, "text").to_owned(), Some(field(request, "id").to_owned()))).collect();
    requests.extend(BROAD.iter().map(|text| ("broad".to_owned(), (*text).to_owned(), None)));

    let mut out = dump.as_ref().map(|path| std::io::BufWriter::new(std::fs::File::create(path).expect("dump")));
    let (mut detail_times, mut broad_times, mut search_times, mut resume_times) = (Vec::new(), Vec::new(), Vec::new(), Vec::new());
    let mut found = 0;
    for (kind, text, id) in &requests {
        let mut times = Vec::new();
        let mut context = None;
        for _ in 0..repeat {
            let started = Instant::now();
            let made = rein.context(Request::new(text));
            times.push(started.elapsed().as_secs_f64() * 1000.0);
            context.get_or_insert(made);
        }
        let mut context = context.expect("one at least");
        let took = percentile(&times, 0.5);
        if kind == "detail" { detail_times.push(took) } else { broad_times.push(took) }
        if let Some(id) = id
            && (context.prefix().contains(id.as_str()) || context.first.contains(id.as_str()))
        {
            found += 1;
        }
        // the search tool afterwards: the next pieces, without the ones already shown
        let started = Instant::now();
        let searched = context.run("knowledge", &json!({ "query": text }));
        search_times.push(started.elapsed().as_secs_f64() * 1000.0);
        // the same task picked up later, by the ids it was shown: what a third search brings
        let started = Instant::now();
        let resumed = rein.resume(context.recalled()).with_shown(context.shown()).run("knowledge", &json!({ "query": text }));
        resume_times.push(started.elapsed().as_secs_f64() * 1000.0);
        if let Some(out) = out.as_mut() {
            let line = json!({ "kind": kind, "text": text, "prefix": context.prefix(), "first": context.first, "searched": searched, "resumed": resumed, "shown": context.shown() });
            writeln!(out, "{line}").expect("dump");
        }
    }

    // what Rein holds once it has answered: the score table it keeps between requests included
    let live_after = live_mib();

    // the search alone, over the same texts the index searches
    let rank = rank_alone.then(|| {
        let docs = &rein.store().docs;
        let by_path: std::collections::HashMap<&str, usize> = docs.iter().enumerate().map(|(at, doc)| (doc.path.as_str(), at)).collect();
        let before_pieces = live_mib();
        let pieces = chunk(docs);
        let pieces_mib = live_mib() - before_pieces;
        let before_search = live_mib();
        let search = Bm25::new(pieces.iter().map(|piece| {
            let doc = &docs[by_path[piece.path.as_str()]];
            format!("{} {} {} {} {}", piece.title, piece.heading, doc.note, piece.text, doc.questions)
        }));
        let search_mib = live_mib() - before_search;
        let (mut detail_rank, mut broad_rank, mut hits, mut distinct) = (Vec::new(), Vec::new(), Vec::new(), Vec::new());
        for (kind, text, _) in &requests {
            let mut times = Vec::new();
            let mut ranked = Vec::new();
            for _ in 0..repeat {
                let started = Instant::now();
                ranked = search.rank(text, usize::MAX);
                times.push(started.elapsed().as_secs_f64() * 1000.0);
            }
            let took = percentile(&times, 0.5);
            if kind == "detail" { detail_rank.push(took) } else { broad_rank.push(took) }
            hits.push(ranked.len() as f64);
            distinct.push(ranked.iter().map(|hit| hit.score.to_bits()).collect::<std::collections::HashSet<u64>>().len() as f64);
        }
        json!({ "detailMs": summary(&detail_rank), "broadMs": summary(&broad_rank), "hitsP50": percentile(&hits, 0.5), "hitsMax": percentile(&hits, 1.0), "distinctScoresP50": percentile(&distinct, 0.5), "distinctScoresMax": percentile(&distinct, 1.0), "pieces": pieces.len(), "piecesMib": pieces_mib.round(), "searchMib": search_mib.round() })
    });

    let result = json!({
        "engine": "rust", "mib": mib, "files": file_count, "readMs": read_ms.round(), "indexSeconds": (index_seconds * 100.0).round() / 100.0,
        "heldMib": held.round(), "storeMib": store_mib.round(), "liveMib": live.round(), "trimmedMib": trimmed.round(), "peakMib": peak.round(),
        "liveAfterMib": live_after.round(), "contextMs": summary(&detail_times), "broadMs": summary(&broad_times),
        "searchMs": summary(&search_times), "resumeMs": summary(&resume_times),
        "found": format!("{found} de {}", detail.len()), "rank": rank,
    });
    println!("{result}");
}
