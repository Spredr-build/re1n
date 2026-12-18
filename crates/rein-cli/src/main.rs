//! Rein's command line.
//!
//! ```text
//! rein compile <folder> [--store .rein] [--rules rules.md] [--lang en|es] [--model claude-haiku-5-5]
//! rein context "<request>" [--subject name] [--store .rein]
//! rein serve [--store .rein]       for the harness that calls the model (--store -: no store, only what it opens)
//! rein mcp [--store .rein]         for an MCP client
//!   serve takes --budget <tokens> (2000) and --around <pieces> (0): how much a task reads, and how many
//!   neighbours come with each piece found; --options horse6 starts from `Options::horse_6()` (five pieces, whole
//!   rules, trimmed tables) instead of the defaults
//! ```

mod args;
mod files;

use args::Args;
use rein::{Ask, AskError, Compile, Index, Lang, Memory, Options, Rein, Request, Store};
use rein_anthropic::{AnthropicAsk, DEFAULT_MODEL};
use rein_server::Server;
use serde_json::Value;
use std::path::{Path, PathBuf};
use std::process::ExitCode;

const USAGE: &str = "rein compile <folder> | rein context \"<request>\" | rein serve | rein mcp   (--store .rein)";

fn main() -> ExitCode {
    let args = Args::parse(std::env::args().skip(1));
    let dir = PathBuf::from(args.flag("store").unwrap_or(".rein"));
    let reading = match reading(&args) {
        Ok(options) => options,
        Err(message) => {
            eprintln!("{message}");
            return ExitCode::FAILURE;
        }
    };
    let done = match args.command.as_str() {
        "compile" => compile(&args, &dir),
        "context" => context(&args, &dir),
        "serve" => serve(&dir, |store, index, memory| match index {
            Some(index) => Server::harness_indexed(store, index, memory, reading.clone()),
            None => Server::harness(store, memory, reading.clone()),
        }),
        "mcp" => serve(&dir, |store, index, memory| match index {
            Some(index) => Server::mcp_indexed(store, index, memory),
            None => Server::mcp(store, memory),
        }),
        _ => {
            println!("{USAGE}");
            Ok(())
        }
    };
    match done {
        Ok(()) => ExitCode::SUCCESS,
        Err(message) => {
            eprintln!("{message}");
            ExitCode::FAILURE
        }
    }
}

fn compile(args: &Args, dir: &Path) -> Result<(), String> {
    let root = args.words.first().ok_or("rein compile <folder>")?;
    let docs = files::files_under(Path::new(root)).map_err(|error| format!("{root}: {error}"))?;
    let rules = match args.flag("rules") {
        Some(path) => files::rules_in(&std::fs::read_to_string(path).map_err(|error| format!("{path}: {error}"))?),
        None => Vec::new(),
    };
    let mut model = AnthropicAsk::from_env().map(|ask| ask.model(args.flag("model").unwrap_or(DEFAULT_MODEL)));
    let previous = files::load_store(dir).map_err(|error| error.to_string())?;
    let compile = Compile::new(&docs)
        .rules(&rules)
        .lang(Lang::from_code(args.flag("lang").unwrap_or("en")))
        .previous(previous.as_ref());
    let store = match model.as_mut() {
        Some(ask) => compile.run(ask),
        None => compile.run(&mut NoModel),
    }
    .map_err(|error| error.to_string())?;
    files::save_store(dir, &store).map_err(|error| error.to_string())?;
    files::save_index(dir, &Index::build(&store)).map_err(|error| error.to_string())?;
    let bill = model.map(|ask| ask.bill).unwrap_or_default();
    println!(
        "{} files, {} rules → {}/store.json · {} calls to the model · ${:.4}",
        docs.len(),
        rules.len(),
        dir.display(),
        bill.calls,
        bill.dollars
    );
    Ok(())
}

fn context(args: &Args, dir: &Path) -> Result<(), String> {
    let store = stored(dir)?;
    let rein = match files::load_index(dir) {
        Some(index) => Rein::with_index(store, index, Options::default()),
        None => Rein::new(store, Options::default()),
    };
    let memory = files::load_memory(dir).map_err(|error| error.to_string())?;
    let request = args.words.join(" ");
    let mut asked = Request::new(&request);
    if let Some(subject) = args.flag("subject") {
        asked = asked.subject(subject, &memory);
    }
    let built = rein.context(asked);
    println!("--- prefix (cached) ---\n{}\n\n--- first message ---\n{}", built.prefix(), built.first);
    Ok(())
}

/// A resident Rein over stdio: the store and its index loaded once, memory kept on disk as it changes.
fn serve(dir: &Path, start: impl FnOnce(Store, Option<Index>, Memory) -> Server) -> Result<(), String> {
    if dir == Path::new("-") {
        // nothing on disk: the harness opens what it holds (rein/open), and memory is the harness's own
        let mut server = start(Store::uncompiled(Vec::new(), Vec::new(), "en"), None, Memory::default());
        return server.serve(std::io::stdin().lock(), std::io::stdout().lock()).map_err(|error| error.to_string());
    }
    let memory = files::load_memory(dir).map_err(|error| error.to_string())?;
    let saved_in = dir.to_owned();
    let mut server = start(stored(dir)?, files::load_index(dir), memory).on_memory_change(move |memory| {
        if let Err(error) = files::save_memory(&saved_in, memory) {
            eprintln!("rein: memory not saved: {error}");
        }
    });
    if let Some(ask) = AnthropicAsk::from_env() {
        server = server.ask(ask);
    }
    server.serve(std::io::stdin().lock(), std::io::stdout().lock()).map_err(|error| error.to_string())
}

/// How much a task reads, from `--options`, `--budget` and `--around`.
fn reading(args: &Args) -> Result<Options, String> {
    let number = |name: &str, default: usize| {
        args.flag(name).map_or(Ok(default), |text| text.parse().map_err(|_| format!("--{name} takes a number")))
    };
    let base = match args.flag("options") {
        None | Some("defaults") => Options::default(),
        Some("horse6") => Options::horse_6(),
        Some(other) => return Err(format!("--options takes defaults or horse6, not {other}")),
    };
    Ok(Options { budget: number("budget", base.budget)?, around: number("around", base.around)?, ..base })
}

/// Without a key, compiling still works when nothing changed; it fails only when there is something to ask.
struct NoModel;

impl Ask for NoModel {
    fn ask(&mut self, _: &str, _: &str) -> Result<String, AskError> {
        Err(AskError(
            "something changed and compiling it asks a model: set ANTHROPIC_API_KEY (or ANTHROPIC_AUTH_TOKEN)."
                .to_owned(),
        ))
    }

    fn ask_json(&mut self, system: &str, content: &str, _: &Value) -> Result<Value, AskError> {
        self.ask(system, content).map(Value::String)
    }
}

fn stored(dir: &Path) -> Result<Store, String> {
    files::load_store(dir)
        .map_err(|error| error.to_string())?
        .ok_or_else(|| format!("No store in {}: run rein compile first.", dir.display()))
}
