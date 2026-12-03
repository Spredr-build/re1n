//! Files cut in pieces a model can read one at a time, whatever their shape, no piece longer than about 900
//! characters, so that nothing is ever cut off when it is shown.
//!
//! A file with `## ` sections is cut by them first. Inside, a block of rows (a markdown table, CSV, TSV, columns lined
//! up with spaces) goes in runs of rows that repeat its header; a block of many lines (code, a dialogue, a log) goes in
//! runs of whole lines; prose goes in sentences. Anything still too long is cut at the last comma, brace or space.

use crate::store::Source;
use crate::text::{SPACE_CLASS, is_space, length, trim};
use regex::Regex;
use serde::{Deserialize, Serialize};
use std::sync::LazyLock;

pub const PIECE_MOST: usize = 900;
const STOPS: &[&str] = &["\n", ". ", "。", "? ", "! ", "}, ", "], ", "; ", "，", ", ", " "];
const DELIMITERS: &[char] = &['|', ',', '\t', ';'];

static TITLE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?mR)^# (.+)$").expect("valid"));
static TITLE_LINE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?R)\A# .+\n+").expect("valid"));
static HAS_SECTIONS: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?mR)^## ").expect("valid"));
static HEADING: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?mR)^## (.+)$").expect("valid"));
static HEADING_LINE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?R)\A## .+\n*").expect("valid"));
static BLANK_LINE: LazyLock<Regex> = LazyLock::new(|| Regex::new(&format!(r"\n[{SPACE_CLASS}]*\n")).expect("valid"));
static RULE_ROW: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(&format!(r"\A\|?[{SPACE_CLASS}]*:?-{{2,}}")).expect("valid"));

/// One piece of one file.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Piece {
    pub id: String,
    pub path: String,
    pub title: String,
    pub heading: String,
    pub text: String,
    /// Its place in the file, from 1.
    pub index: usize,
}

struct Section {
    heading: String,
    mark: String,
    text: String,
}

/// Pieces of every file, in order.
pub fn chunk<S: Source>(docs: &[S]) -> Vec<Piece> {
    let mut pieces = Vec::new();
    for doc in docs {
        let (path, text) = (doc.path(), doc.text());
        let title = TITLE.captures(text).map_or_else(|| path.to_owned(), |found| found[1].to_owned());
        let body = TITLE_LINE.replace(text, "");
        let mut index = 0;
        for section in sections(&body, &title) {
            if trim(&section.text).is_empty() && section.mark.is_empty() {
                continue;
            }
            let parts =
                if length(&section.text) <= PIECE_MOST { vec![section.text.clone()] } else { by_blocks(&section.text) };
            for part in parts {
                index += 1;
                pieces.push(Piece {
                    id: format!("{path}#{index}"),
                    path: path.to_owned(),
                    title: title.clone(),
                    heading: section.heading.clone(),
                    text: format!("{}{part}", section.mark),
                    index,
                });
            }
        }
    }
    pieces
}

fn sections(body: &str, title: &str) -> Vec<Section> {
    if !HAS_SECTIONS.is_match(body) {
        return vec![Section { heading: title.to_owned(), mark: String::new(), text: body.to_owned() }];
    }
    split_before_headings(body)
        .into_iter()
        .map(|part| match HEADING.captures(part) {
            Some(found) => Section {
                heading: found[1].to_owned(),
                mark: format!("## {}\n", &found[1]),
                text: trim(&HEADING_LINE.replace(part, "")).to_owned(),
            },
            None => Section { heading: title.to_owned(), mark: String::new(), text: trim(part).to_owned() },
        })
        .collect()
}

fn split_before_headings(body: &str) -> Vec<&str> {
    let mut parts = Vec::new();
    let mut start = 0;
    for (at, _) in body.match_indices("\n## ") {
        parts.push(&body[start..at]);
        start = at + 1;
    }
    parts.push(&body[start..]);
    parts
}

fn by_blocks(text: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut buffer = String::new();
    for block in BLANK_LINE.split(text) {
        let block = block.trim_start_matches('\n').trim_end_matches(is_space);
        if trim(block).is_empty() {
            continue;
        }
        let size = length(block);
        if size <= PIECE_MOST {
            if !buffer.is_empty() && length(&buffer) + size + 2 > PIECE_MOST {
                out.push(std::mem::take(&mut buffer));
            }
            if !buffer.is_empty() {
                buffer.push_str("\n\n");
            }
            buffer.push_str(block);
            continue;
        }
        if !buffer.is_empty() {
            out.push(std::mem::take(&mut buffer));
        }
        let lines: Vec<&str> = block.split('\n').collect();
        if is_rows(&lines) {
            let rule = lines.get(1).is_some_and(|line| !line.is_empty() && RULE_ROW.is_match(line));
            let header_lines = if rule { 2 } else { 1 };
            let header = lines[..header_lines].join("\n");
            let header = if length(&header) * 3 < PIECE_MOST { header } else { String::new() };
            out.extend(runs_of(&lines[header_lines..], &header));
        } else if lines.len() > 2 {
            out.extend(runs_of(&lines, ""));
        } else {
            let sentences = sentences(block);
            out.extend(runs_of(&sentences, "").into_iter().map(|piece| piece.replace('\n', " ")));
        }
    }
    if !buffer.is_empty() {
        out.push(buffer);
    }
    out
}

/// Whether the lines of a block are rows: the same delimiter the same number of times in most of them, or columns
/// lined up by runs of spaces.
fn is_rows(lines: &[&str]) -> bool {
    if lines.len() < 3 {
        return false;
    }
    let sample = &lines[..lines.len().min(12)];
    let most = |hits: usize| hits as f64 >= sample.len() as f64 * 0.7;
    let delimited = DELIMITERS.iter().any(|&mark| {
        let count = |line: &str| without_trailing_separator(line).matches(mark).count();
        let first = count(sample[0]);
        first > 0 && most(sample.iter().filter(|line| count(line) == first).count())
    });
    delimited || most(sample.iter().filter(|line| lined_up(trim(line))).count())
}

fn without_trailing_separator(line: &str) -> &str {
    let end = line.trim_end_matches(is_space);
    match end.chars().last() {
        Some(';' | ',') => &end[..end.len() - 1],
        _ => line,
    }
}

/// Two spaces or more, then something that is not a space.
fn lined_up(line: &str) -> bool {
    let chars: Vec<char> = line.chars().collect();
    let mut at = 0;
    while at < chars.len() {
        if chars[at] != ' ' {
            at += 1;
            continue;
        }
        let start = at;
        while at < chars.len() && chars[at] == ' ' {
            at += 1;
        }
        if at - start >= 2 && at < chars.len() && !is_space(chars[at]) {
            return true;
        }
    }
    false
}

/// Prose split after a stop, where a run of spaces begins.
fn sentences(block: &str) -> Vec<&str> {
    let mut out = Vec::new();
    let mut start = 0;
    let mut previous: Option<char> = None;
    let mut iter = block.char_indices().peekable();
    while let Some((at, c)) = iter.next() {
        if is_space(c) && previous.is_some_and(|before| matches!(before, '.' | '?' | '!' | '。')) {
            let mut end = at + c.len_utf8();
            while let Some(&(next, space)) = iter.peek() {
                if !is_space(space) {
                    break;
                }
                end = next + space.len_utf8();
                iter.next();
            }
            out.push(&block[start..at]);
            start = end;
            previous = None;
            continue;
        }
        previous = Some(c);
    }
    out.push(&block[start..]);
    out
}

/// Lines in runs of at most [`PIECE_MOST`] units, each run starting with `header` when there is one.
fn runs_of<L: AsRef<str>>(lines: &[L], header: &str) -> Vec<String> {
    let room = PIECE_MOST - length(header);
    let mut out = Vec::new();
    let mut run: Vec<String> = Vec::new();
    let mut run_length = 0;
    let mut flush = |run: &mut Vec<String>, run_length: &mut usize| {
        if run.is_empty() {
            return;
        }
        let body = run.join("\n");
        out.push(if header.is_empty() { body } else { format!("{header}\n{body}") });
        run.clear();
        *run_length = 0;
    };
    for line in lines {
        let line = line.as_ref();
        let parts = if length(line) > room { cut(line, room.max(200)) } else { vec![line.to_owned()] };
        for part in parts {
            let size = length(&part);
            let joined = if run.is_empty() { 0 } else { run_length + run.len() - 1 };
            if !run.is_empty() && joined + size + 1 > room {
                flush(&mut run, &mut run_length);
            }
            run_length += size;
            run.push(part);
        }
    }
    flush(&mut run, &mut run_length);
    out
}

/// A text cut where it can be read: at the last line, stop, comma or space before the limit; anywhere only if none.
/// Measured in UTF-16 units, as the measured engine did; a cut anywhere never splits a character in two.
fn cut(text: &str, most: usize) -> Vec<String> {
    let units: Vec<u16> = text.encode_utf16().collect();
    let stops: Vec<Vec<u16>> = STOPS.iter().map(|stop| stop.encode_utf16().collect()).collect();
    let mut out = Vec::new();
    let mut start = 0;
    while units.len() - start > most {
        let window = &units[start..start + most];
        let mut at = stops
            .iter()
            .find_map(|stop| {
                last_index_of(window, stop).filter(|&found| found * 2 >= most).map(|found| found + stop.len())
            })
            .unwrap_or(most);
        if (0xDC00..=0xDFFF).contains(&units[start + at]) {
            at -= 1;
        }
        out.push(trim(&String::from_utf16_lossy(&units[start..start + at])).to_owned());
        start += at;
    }
    out.push(trim(&String::from_utf16_lossy(&units[start..])).to_owned());
    out.retain(|piece| !piece.is_empty());
    out
}

fn last_index_of<T: PartialEq>(window: &[T], needle: &[T]) -> Option<usize> {
    if needle.len() > window.len() {
        return None;
    }
    (0..=window.len() - needle.len()).rev().find(|&at| window[at..at + needle.len()] == *needle)
}
