//! What came back for a request: the files in order (named under a piece too, when they hold its very text), the bytes
//! of pieces already shown in the same text, and whether its punishment passed.

use std::collections::HashSet;

use crate::cases::{Case, Kind};

/// What Rein says when a request fits many files alike.
const AMBIGUITY_MARKS: [&str; 2] = ["responden igual", "answer alike"];
/// What Rein says after a word it read as others, in each language.
const MENDED_MARKS: [&str; 2] = ["» no está en tus archivos", "» is in none of your files"];

/// A context or a search's answer read back: its files in the order they come, and how many of its bytes repeat a
/// piece it already holds.
pub struct Read {
    pub files: Vec<String>,
    pub bytes: usize,
    pub repeated: usize,
}

/// Each file starts with `[path] note` on a line of its own, and each of its pieces with `› `.
pub fn read(text: &str, known: &HashSet<String>) -> Read {
    let mut files = Vec::new();
    let mut pieces: Vec<String> = Vec::new();
    for line in text.lines() {
        let header = line
            .strip_prefix('[')
            .and_then(|rest| rest.split_once("] ").or_else(|| rest.strip_suffix(']').map(|path| (path, ""))));
        if let Some((path, _)) = header.filter(|(path, _)| known.contains(*path)) {
            if !files.iter().any(|seen| seen == path) {
                files.push(path.to_owned());
            }
            pieces.push(String::new());
        } else if let Some(rest) = [rein::ALSO_IN_ES, rein::ALSO_IN_EN].iter().find_map(|mark| line.strip_prefix(mark))
        {
            // the other files that hold a piece's very text: named, so the task knows of them
            for path in rest.split('[').filter_map(|part| part.split_once(']').map(|(path, _)| path)) {
                if known.contains(path) && !files.iter().any(|seen| seen == path) {
                    files.push(path.to_owned());
                }
            }
        } else if let Some(piece) = line.strip_prefix("› ") {
            pieces.push(piece.to_owned());
        } else if let Some(last) = pieces.last_mut() {
            last.push('\n');
            last.push_str(line);
        }
    }
    let mut seen = HashSet::new();
    let (mut bytes, mut repeated) = (0, 0);
    for piece in pieces.iter().filter(|piece| !piece.trim().is_empty()) {
        bytes += piece.len();
        if !seen.insert(piece.trim()) {
            repeated += piece.len();
        }
    }
    Read { files, bytes, repeated }
}

pub struct Verdict {
    /// The punishment passed with what the task was given first.
    pub first: bool,
    /// It passed only once the agent searched again.
    pub second: bool,
    pub flagged: bool,
}

fn place(files: &[String], path: &str) -> Option<usize> {
    files.iter().position(|seen| seen == path)
}

fn passes(case: &Case, files: &[String]) -> bool {
    match case.kind {
        Kind::Newer => {
            let new = case.expect.iter().filter_map(|path| place(files, path)).min();
            let old = case.old.as_deref().and_then(|path| place(files, path));
            new.is_some_and(|new| old.is_none_or(|old| new < old))
        }
        _ if case.all => case.expect.iter().all(|path| place(files, path).is_some()),
        _ => case.expect.iter().any(|path| place(files, path).is_some()),
    }
}

/// Whether the task was told the real word added to a request was read as another: it was not mistyped.
pub fn read_as_other(case: &Case, text: &str) -> bool {
    case.absent.as_ref().is_some_and(|word| MENDED_MARKS.iter().any(|mark| text.contains(&format!("«{word}{mark}"))))
}

/// Whether a text says that many files answer alike.
pub fn flags(text: &str) -> bool {
    AMBIGUITY_MARKS.iter().any(|mark| text.contains(mark))
}

pub fn judge(case: &Case, first: &Read, first_text: &str, searched: &Read) -> Verdict {
    let flagged = flags(first_text);
    let at_first = passes(case, &first.files);
    let mut both = first.files.clone();
    both.extend(searched.files.iter().filter(|path| !first.files.contains(path)).cloned());
    let passed = if case.kind == Kind::Ambiguous { flagged } else { at_first };
    let later = case.kind != Kind::Ambiguous && !at_first && passes(case, &both);
    Verdict { first: passed, second: later, flagged }
}
