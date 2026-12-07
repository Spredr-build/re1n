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
use std::borrow::Cow;
use std::ops::Range;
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

/// How far past where the words before ended a piece's words are looked for in its file.
const NEAR: usize = 4096;

/// Pieces of every file, in order.
pub fn chunk<S: Source>(docs: &[S]) -> Vec<Piece> {
    let pieces = Pieces::of(docs);
    (0..pieces.len()).map(|at| pieces.piece(docs, at)).collect()
}

/// Where the files a store's pieces were cut from are read: each one's path, and its text whole or a span of it. In
/// memory every read is a borrow; on disk ([`crate::Shelf`]) a span reads only its own bytes.
pub(crate) trait FileTexts {
    fn path(&self, file: usize) -> &str;
    fn whole(&self, file: usize) -> Cow<'_, str>;
    fn span(&self, file: usize, from: usize, to: usize) -> Cow<'_, str>;
}

impl<S: Source> FileTexts for [S] {
    fn path(&self, file: usize) -> &str {
        self[file].path()
    }
    fn whole(&self, file: usize) -> Cow<'_, str> {
        Cow::Borrowed(self[file].text())
    }
    fn span(&self, file: usize, from: usize, to: usize) -> Cow<'_, str> {
        Cow::Borrowed(&self[file].text()[from..to])
    }
}

/// One file in hand, while its pieces are cut and indexed: every file number reads this one.
pub(crate) struct InHand<'a> {
    pub(crate) path: &'a str,
    pub(crate) text: &'a str,
}

impl FileTexts for InHand<'_> {
    fn path(&self, _: usize) -> &str {
        self.path
    }
    fn whole(&self, _: usize) -> Cow<'_, str> {
        Cow::Borrowed(self.text)
    }
    fn span(&self, _: usize, from: usize, to: usize) -> Cow<'_, str> {
        Cow::Borrowed(&self.text[from..to])
    }
}

/// Words of a file: where they are written in it, or a copy of them when they are not written there as they are
/// (rows under a repeated header, lines joined, a file past 4 GiB).
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
enum Text {
    Span(u32, u32),
    Own(Box<str>),
}

impl Text {
    fn read<'a, T: FileTexts + ?Sized>(&'a self, texts: &'a T, file: usize) -> Cow<'a, str> {
        match self {
            Self::Span(from, to) => texts.span(file, *from as usize, *to as usize),
            Self::Own(text) => Cow::Borrowed(text),
        }
    }

    fn span(from: usize, to: usize, text: &str) -> Self {
        match (u32::try_from(from), u32::try_from(to)) {
            (Ok(from), Ok(to)) => Self::Span(from, to),
            _ => Self::Own(text.into()),
        }
    }
}

/// One piece as Rein keeps it: where its words are in its file instead of a copy of them.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
struct Part {
    /// Its file, by its place among the files.
    file: u32,
    /// Its place in the file, from 1.
    index: u32,
    /// Its section's heading; `None`: the file's title.
    heading: Option<Text>,
    /// Whether its text starts with its heading, as the line «## heading».
    marked: bool,
    body: Text,
}

/// Every file's pieces, in order, kept as spans of the files: each [`Piece`] when it is asked for, from the same files
/// they were cut from.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub(crate) struct Pieces {
    parts: Vec<Part>,
    /// Each file's title; `None`: it has none, and its path stands for it.
    titles: Vec<Option<Text>>,
}

impl Pieces {
    /// The pieces of these files. Asking for them later takes the same files, in the same order.
    pub(crate) fn of<S: Source>(docs: &[S]) -> Self {
        let mut pieces = Self::default();
        for doc in docs {
            pieces.push(doc.path(), doc.text());
        }
        pieces
    }

    /// Cuts the next file and adds its pieces: their places, one after another.
    ///
    /// # Panics
    ///
    /// Only with 4 billion files or more.
    pub(crate) fn push(&mut self, path: &str, text: &str) -> Range<usize> {
        let first = self.parts.len();
        let file = u32::try_from(self.titles.len()).expect("fewer than 4 billion files");
        let found = TITLE.captures(text).and_then(|found| found.get(1));
        self.titles.push(found.map(|title| Text::span(title.start(), title.end(), title.as_str())));
        let title = found.map_or_else(|| path.to_owned(), |title| title.as_str().to_owned());
        let body = TITLE_LINE.replace(text, "");
        let mut cursor = 0;
        let mut index = 0u32;
        for section in sections(&body, &title) {
            if trim(&section.text).is_empty() && section.mark.is_empty() {
                continue;
            }
            let marked = !section.mark.is_empty();
            let heading = marked.then(|| locate(text, &mut cursor, &section.heading));
            let bodies =
                if length(&section.text) <= PIECE_MOST { vec![section.text.clone()] } else { by_blocks(&section.text) };
            for part in bodies {
                index += 1;
                let body = locate(text, &mut cursor, &part);
                self.parts.push(Part { file, index, heading: heading.clone(), marked, body });
            }
        }
        first..self.parts.len()
    }

    pub(crate) fn len(&self) -> usize {
        self.parts.len()
    }

    /// The file of a piece, by its place among the files.
    pub(crate) fn file(&self, at: usize) -> usize {
        self.parts[at].file as usize
    }

    /// A piece's place in its file, from 1.
    pub(crate) fn index(&self, at: usize) -> usize {
        self.parts[at].index as usize
    }

    pub(crate) fn path<'a, T: FileTexts + ?Sized>(&self, texts: &'a T, at: usize) -> &'a str {
        texts.path(self.file(at))
    }

    pub(crate) fn id<T: FileTexts + ?Sized>(&self, texts: &T, at: usize) -> String {
        format!("{}#{}", self.path(texts, at), self.index(at))
    }

    pub(crate) fn title<'a, T: FileTexts + ?Sized>(&'a self, texts: &'a T, at: usize) -> Cow<'a, str> {
        let file = self.file(at);
        self.titles[file].as_ref().map_or(Cow::Borrowed(texts.path(file)), |title| title.read(texts, file))
    }

    pub(crate) fn heading<'a, T: FileTexts + ?Sized>(&'a self, texts: &'a T, at: usize) -> Cow<'a, str> {
        let part = &self.parts[at];
        part.heading.as_ref().map_or_else(|| self.title(texts, at), |heading| heading.read(texts, self.file(at)))
    }

    pub(crate) fn text<'a, T: FileTexts + ?Sized>(&'a self, texts: &'a T, at: usize) -> Cow<'a, str> {
        let (part, file) = (&self.parts[at], self.file(at));
        if part.marked
            && let Some(heading) = &part.heading
        {
            // a heading written before its body is read with it, in one read: on disk, one instead of two
            if let (&Text::Span(head_from, head_to), &Text::Span(from, to)) = (heading, &part.body)
                && head_to <= from
            {
                let both = texts.span(file, head_from as usize, to as usize);
                let (heading, body) = (&both[..(head_to - head_from) as usize], &both[(from - head_from) as usize..]);
                return Cow::Owned(format!("## {heading}\n{body}"));
            }
            return Cow::Owned(format!("## {}\n{}", heading.read(texts, file), part.body.read(texts, file)));
        }
        part.body.read(texts, file)
    }

    pub(crate) fn piece<T: FileTexts + ?Sized>(&self, texts: &T, at: usize) -> Piece {
        Piece {
            id: self.id(texts, at),
            path: self.path(texts, at).to_owned(),
            title: self.title(texts, at).into_owned(),
            heading: self.heading(texts, at).into_owned(),
            text: self.text(texts, at).into_owned(),
            index: self.index(at),
        }
    }
}

/// Where these words are written in the file, from the cursor on and near it, and the cursor past them. When they are
/// not written there as they are, a copy of them, and the cursor past where their end is written, if it is.
fn locate(file: &str, cursor: &mut usize, wanted: &str) -> Text {
    let mut end = (*cursor + wanted.len() + NEAR).min(file.len());
    while !file.is_char_boundary(end) {
        end -= 1;
    }
    let window = &file[*cursor..end];
    // most often they start where the spaces after the cursor end: if they do not start with a space themselves,
    // nowhere before is possible, so comparing there is enough to know it is the first place
    let spaces = window.len() - window.trim_start().len();
    let found = if wanted.starts_with(|first: char| !first.is_whitespace()) && window[spaces..].starts_with(wanted) {
        Some(spaces)
    } else {
        window.find(wanted)
    };
    if let Some(at) = found {
        let from = *cursor + at;
        let text = Text::span(from, from + wanted.len(), wanted);
        if matches!(text, Text::Span(..)) {
            *cursor = from + wanted.len();
        }
        return text;
    }
    let mut tail = wanted.len().saturating_sub(64);
    while !wanted.is_char_boundary(tail) {
        tail += 1;
    }
    let tail = &wanted[tail..];
    if !tail.is_empty()
        && let Some(at) = window.find(tail)
    {
        *cursor += at + tail.len();
    }
    Text::Own(wanted.into())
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
