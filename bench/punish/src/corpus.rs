//! The folder as files, and which files each word is in: what a request's look-alikes are counted with.

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};

use rein::File;

const SKIPPED: [&str; 10] =
    ["node_modules", "target", ".git", "dist", "build", ".next", "android", "ios", "vendor", ".svelte-kit"];
const EXTENSIONS: [&str; 4] = ["md", "rs", "ts", "mjs"];
/// Left out of every store: the ambiguity bench's folder, which works with a dataset that never leaves the machine.
const LEFT_OUT: &str = "bench/ambiguity";

fn walk(at: &Path, out: &mut Vec<PathBuf>) {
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
                walk(&path, out);
            }
        } else if path
            .extension()
            .and_then(|extension| extension.to_str())
            .is_some_and(|extension| EXTENSIONS.contains(&extension))
        {
            out.push(path);
        }
    }
}

/// Every Markdown and code file under the folder, by its path from there.
pub fn read(root: &Path) -> Vec<File> {
    let mut paths = Vec::new();
    walk(root, &mut paths);
    paths
        .into_iter()
        .filter_map(|path| {
            let name = path.strip_prefix(root).ok()?.to_string_lossy().into_owned();
            if name.contains(LEFT_OUT) {
                return None;
            }
            let text = String::from_utf8(std::fs::read(&path).ok()?).ok()?;
            Some(File::new(name, text))
        })
        .collect()
}

/// The words a text says as the search reads them, each once.
pub fn words_of(text: &str) -> Vec<String> {
    let mut seen = HashSet::new();
    rein::words(text).into_iter().filter(|word| seen.insert(word.clone())).collect()
}

/// How many words, as the search reads them, make one passage: about what a piece of 900 tokens says.
pub const PASSAGE: usize = 100;

/// Whether a text says all these words within one passage of [`PASSAGE`] words: together, not each in its own corner
/// of the file.
pub fn together(text: &str, words: &[String]) -> bool {
    let said = rein::words(text);
    let wanted: HashMap<&str, usize> = words.iter().enumerate().map(|(at, word)| (word.as_str(), at)).collect();
    let mut inside = vec![0usize; words.len()];
    let mut present = 0;
    for (at, word) in said.iter().enumerate() {
        if let Some(&own) = wanted.get(word.as_str()) {
            inside[own] += 1;
            if inside[own] == 1 {
                present += 1;
            }
        }
        if at >= PASSAGE
            && let Some(&own) = wanted.get(said[at - PASSAGE].as_str())
        {
            inside[own] -= 1;
            if inside[own] == 0 {
                present -= 1;
            }
        }
        if present == words.len() {
            return true;
        }
    }
    false
}

/// For each word, the files that hold it, by their place in the store.
pub struct Postings {
    files: HashMap<String, Vec<u32>>,
}

impl Postings {
    pub fn of(files: &[File]) -> Self {
        let mut postings: HashMap<String, Vec<u32>> = HashMap::new();
        for (at, file) in files.iter().enumerate() {
            let at = u32::try_from(at).expect("fewer than 4 billion files");
            for word in words_of(&file.text) {
                postings.entry(word).or_default().push(at);
            }
        }
        Self { files: postings }
    }

    pub fn count(&self, word: &str) -> usize {
        self.files.get(word).map_or(0, Vec::len)
    }

    /// The files that hold every one of these words.
    pub fn holding_all(&self, words: &[String]) -> Vec<u32> {
        let mut lists: Vec<&Vec<u32>> = Vec::new();
        for word in words {
            match self.files.get(word) {
                Some(list) => lists.push(list),
                None => return Vec::new(),
            }
        }
        lists.sort_by_key(|list| list.len());
        let Some((first, rest)) = lists.split_first() else { return Vec::new() };
        let mut kept: Vec<u32> = (*first).clone();
        for list in rest {
            let mut cursor = list.iter().peekable();
            kept.retain(|at| {
                while cursor.next_if(|other| **other < *at).is_some() {}
                cursor.peek().is_some_and(|other| **other == *at)
            });
        }
        kept
    }
}
