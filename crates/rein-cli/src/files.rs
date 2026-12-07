//! What the command line reads and writes: a folder of `.md` and `.txt` files, a rules file, and the store folder
//! (`.rein` by default) holding `store.json`, its `index.json` and `memory.json`.

use rein::{File, Index, Memory, RuleSource, Store};
use serde::Serialize;
use serde::de::DeserializeOwned;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};

const STORE: &str = "store.json";
const MEMORY: &str = "memory.json";
const INDEX: &str = "index.json";

/// Every `.md` and `.txt` file under `root`, in name order, with its path relative to `root` and the day it was last
/// written. Hidden entries and `node_modules` are skipped.
pub fn files_under(root: &Path) -> io::Result<Vec<File>> {
    let mut out = Vec::new();
    walk(root, root, &mut out)?;
    Ok(out)
}

fn walk(root: &Path, dir: &Path, out: &mut Vec<File>) -> io::Result<()> {
    let mut entries: Vec<PathBuf> =
        fs::read_dir(dir)?.map(|entry| entry.map(|entry| entry.path())).collect::<io::Result<_>>()?;
    entries.sort();
    for path in entries {
        let name = path.file_name().and_then(|name| name.to_str()).unwrap_or_default();
        if name.starts_with('.') || name == "node_modules" {
            continue;
        }
        if path.is_dir() {
            walk(root, &path, out)?;
        } else if path
            .extension()
            .and_then(|extension| extension.to_str())
            .is_some_and(|extension| extension.eq_ignore_ascii_case("md") || extension.eq_ignore_ascii_case("txt"))
        {
            let relative = path.strip_prefix(root).unwrap_or(&path).to_string_lossy().into_owned();
            let written = fs::metadata(&path)?.modified().map(rein::clock::day_of).unwrap_or_default();
            out.push(File::new(relative, fs::read_to_string(&path)?).written(&written));
        }
    }
    Ok(())
}

/// One rule per line; a line that starts with `!` is always loaded.
pub fn rules_in(text: &str) -> Vec<RuleSource> {
    text.lines()
        .map(str::trim)
        .filter(|line| !line.is_empty())
        .enumerate()
        .map(|(at, line)| {
            let rule = RuleSource::new(format!("R{}", at + 1), line.strip_prefix('!').unwrap_or(line).trim_start());
            if line.starts_with('!') { rule.always() } else { rule }
        })
        .collect()
}

pub fn load_store(dir: &Path) -> io::Result<Option<Store>> {
    load(&dir.join(STORE))
}

pub fn save_store(dir: &Path, store: &Store) -> io::Result<()> {
    save(dir, STORE, store)
}

/// The index written with the store. A missing or unreadable one is not an error: Rein builds it again.
pub fn load_index(dir: &Path) -> Option<Index> {
    load(&dir.join(INDEX)).ok().flatten()
}

pub fn save_index(dir: &Path, index: &Index) -> io::Result<()> {
    save(dir, INDEX, index)
}

pub fn load_memory(dir: &Path) -> io::Result<Memory> {
    Ok(load(&dir.join(MEMORY))?.unwrap_or_default())
}

pub fn save_memory(dir: &Path, memory: &Memory) -> io::Result<()> {
    save(dir, MEMORY, memory)
}

fn load<T: DeserializeOwned>(path: &Path) -> io::Result<Option<T>> {
    match fs::read_to_string(path) {
        Ok(text) => serde_json::from_str(&text)
            .map(Some)
            .map_err(|error| io::Error::new(io::ErrorKind::InvalidData, format!("{}: {error}", path.display()))),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(error),
    }
}

fn save<T: Serialize>(dir: &Path, name: &str, value: &T) -> io::Result<()> {
    fs::create_dir_all(dir)?;
    fs::write(dir.join(name), serde_json::to_string(value)?)
}
