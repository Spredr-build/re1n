//! Files cut in pieces a model can read one at a time, whatever their shape, no piece longer than about 900
//! characters, so that nothing is ever cut off when it is shown.
//!
//! A file with `## ` sections is cut by them first. Inside, a block of rows (a markdown table, CSV, TSV, columns lined
//! up with spaces) goes in runs of rows that repeat its header; a block of many lines (code, a dialogue, a log) goes in
//! runs of whole lines; prose goes in sentences. Anything still too long is cut at the last comma, brace or space.
//!
//! In a store that names its voices (`voice.rs`), each turn starts a piece, and a piece that starts past the first line
//! of a turn says whose it is.

use crate::column::{Column, Fixed, Place, as_text, write_slice};
use crate::store::Source;
use crate::text::{SPACE_CLASS, is_space, length, trim};
use crate::voice;
use regex::Regex;
use serde::{Deserialize, Serialize};
use std::borrow::Cow;
use std::fs;
use std::io::{self, Write};
use std::ops::Range;
use std::sync::{Arc, LazyLock};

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

/// Words of a file: where they are written in it, or the number of a copy of them when they are not written there as
/// they are (rows under a repeated header, lines joined, a file past 4 GiB).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
enum Text {
    Span(u32, u32),
    Own(u32),
}

/// Where words were found in their file, or the words themselves when they are not written there as they are.
#[derive(Clone, Copy)]
enum Spot<'a> {
    Span(u32, u32),
    Own(&'a str),
}

impl<'a> Spot<'a> {
    fn of(from: usize, to: usize, text: &'a str) -> Self {
        match (u32::try_from(from), u32::try_from(to)) {
            (Ok(from), Ok(to)) => Self::Span(from, to),
            _ => Self::Own(text),
        }
    }
}

/// How a text is written in a record: its kind (none, a span, a copy) and its two numbers.
fn text_fields(text: Option<Text>) -> (u32, u32, u32) {
    match text {
        None => (0, 0, 0),
        Some(Text::Span(from, to)) => (1, from, to),
        Some(Text::Own(copy)) => (2, copy, 0),
    }
}

fn text_from(kind: u32, first: u32, second: u32) -> Option<Text> {
    match kind {
        1 => Some(Text::Span(first, second)),
        2 => Some(Text::Own(first)),
        _ => None,
    }
}

/// A file's title, or none: its kind and its two numbers.
impl Fixed for Option<Text> {
    const SIZE: usize = 12;
    fn read(bytes: &[u8]) -> Self {
        text_from(u32::read(bytes), u32::read(&bytes[4..]), u32::read(&bytes[8..]))
    }
    fn write(self, out: &mut Vec<u8>) {
        let (kind, first, second) = text_fields(self);
        for value in [kind, first, second] {
            value.write(out);
        }
    }
}

/// One piece as Rein keeps it: where its words are in its file instead of a copy of them.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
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
    /// The voice that says it, by its place among the store's voices plus 1; 0: none (`voice.rs`).
    voice: u8,
    /// Whether it was cut from its voice's turn past the turn's first line: its text is then said to be that voice's.
    carried: bool,
    /// The voices it holds, a bit each by their place among the store's voices, for the first
    /// [`voice::HELD_VOICES`].
    held: u16,
}

/// A piece as a record of seven numbers: its file, its place, which kinds its heading and body are, whether it is
/// marked and carries its voice, and its voice, then the heading's two numbers and the body's.
impl Fixed for Part {
    const SIZE: usize = 28;
    fn read(bytes: &[u8]) -> Self {
        let number = |at: usize| u32::read(&bytes[at * 4..]);
        let flags = number(2);
        let body = text_from((flags >> 2) & 3, number(5), number(6)).unwrap_or(Text::Span(0, 0));
        Self {
            file: number(0),
            index: number(1),
            heading: text_from(flags & 3, number(3), number(4)),
            marked: flags & 16 != 0,
            body,
            voice: (flags >> 8 & 0xFF) as u8,
            carried: flags & 32 != 0,
            held: (flags >> 16) as u16,
        }
    }
    fn write(self, out: &mut Vec<u8>) {
        let (heading_kind, heading_first, heading_second) = text_fields(self.heading);
        let (body_kind, body_first, body_second) = text_fields(Some(self.body));
        let flags = heading_kind
            | body_kind << 2
            | u32::from(self.marked) << 4
            | u32::from(self.carried) << 5
            | u32::from(self.voice) << 8
            | u32::from(self.held) << 16;
        for value in [self.file, self.index, flags, heading_first, heading_second, body_first, body_second] {
            value.write(out);
        }
    }
}

/// Every file's pieces, in order, kept as spans of the files: each [`Piece`] when it is asked for, from the same files
/// they were cut from. Held in memory while they are cut, or read from an index's file ([`Pieces::open`]).
#[derive(Default, Serialize, Deserialize)]
pub(crate) struct Pieces {
    parts: Column<Part>,
    /// Each file's title; `None`: it has none, and its path stands for it.
    titles: Column<Option<Text>>,
    /// The copies of words not written in their file as they are, one after another, and where each starts: the
    /// copy `n` is from `own_starts[n]` to `own_starts[n + 1]`.
    #[serde(with = "as_text")]
    own: Column<u8>,
    own_starts: Column<u64>,
    /// Each piece's file, when the pieces are on disk: read in one go instead of a record at a time.
    #[serde(skip)]
    files: Option<Column<u32>>,
    /// The voices the files are written in ([`crate::Store::voices`]): a piece keeps its voice by its place here.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    voices: Vec<String>,
}

/// Where a store's pieces were written in an index's file, and the voices they keep by number.
#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub(crate) struct PiecesPlaces {
    parts: Place,
    titles: Place,
    own: Place,
    own_starts: Place,
    files: Place,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    voices: Vec<String>,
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

    /// No pieces yet, of files written in these voices ([`crate::Store::voices`]).
    pub(crate) fn speaking(voices: &[String]) -> Self {
        Self { voices: voice::kept(voices), ..Self::default() }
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
        let title_text = found.map(|title| self.keep(Spot::of(title.start(), title.end(), title.as_str())));
        self.titles.held().push(title_text);
        let title = found.map_or_else(|| path.to_owned(), |title| title.as_str().to_owned());
        let body = TITLE_LINE.replace(text, "");
        let turns = voice::turns(text, &self.voices);
        let mut cursor = 0;
        let mut index = 0u32;
        for section in sections(&body, &title) {
            if trim(&section.text).is_empty() && section.mark.is_empty() {
                continue;
            }
            let marked = !section.mark.is_empty();
            let heading = marked.then(|| locate(text, &mut cursor, &section.heading)).map(|spot| self.keep(spot));
            let runs = if turns.is_empty() {
                vec![section.text.as_str()]
            } else {
                let section_turns = voice::turns(&section.text, &self.voices);
                voice::runs(&section.text, &section_turns, PIECE_MOST / 2).into_iter().map(str::trim_end).collect()
            };
            for run in runs {
                let bodies = if length(run) <= PIECE_MOST { vec![run.to_owned()] } else { by_blocks(run) };
                for part in bodies {
                    index += 1;
                    let before = cursor;
                    let spot = locate(text, &mut cursor, &part);
                    // the turns a piece holds are where its words are; a copy of them starts past the words before
                    let start = match spot {
                        Spot::Span(from, _) => from as usize,
                        Spot::Own(_) => before,
                    };
                    let (voice, carried) = voice::at(&turns, start).map_or((0, false), |at| {
                        (u8::try_from(at + 1).unwrap_or(0), !voice::opens(&part, &self.voices[at]))
                    });
                    let held = voice::held(&turns, start, start + part.len());
                    let body = self.keep(spot);
                    self.parts.held().push(Part { file, index, heading, marked, body, voice, carried, held });
                }
            }
        }
        first..self.parts.len()
    }

    pub(crate) fn len(&self) -> usize {
        self.parts.len()
    }

    /// The file of a piece, by its place among the files.
    pub(crate) fn file(&self, at: usize) -> usize {
        self.parts.get(at).file as usize
    }

    /// Each piece's file, by its place among the files, in one read.
    pub(crate) fn files(&self) -> Vec<u32> {
        match &self.files {
            Some(files) => files.slice(0..files.len()).into_owned(),
            None => self.parts.slice(0..self.parts.len()).iter().map(|part| part.file).collect(),
        }
    }

    /// A piece's place in its file, from 1.
    pub(crate) fn index(&self, at: usize) -> usize {
        self.parts.get(at).index as usize
    }

    pub(crate) fn path<'a, T: FileTexts + ?Sized>(&self, texts: &'a T, at: usize) -> &'a str {
        texts.path(self.file(at))
    }

    pub(crate) fn id<T: FileTexts + ?Sized>(&self, texts: &T, at: usize) -> String {
        format!("{}#{}", self.path(texts, at), self.index(at))
    }

    pub(crate) fn title<'a, T: FileTexts + ?Sized>(&'a self, texts: &'a T, at: usize) -> Cow<'a, str> {
        self.title_of(texts, self.file(at))
    }

    fn title_of<'a, T: FileTexts + ?Sized>(&'a self, texts: &'a T, file: usize) -> Cow<'a, str> {
        self.titles.get(file).map_or(Cow::Borrowed(texts.path(file)), |title| self.read(title, texts, file))
    }

    pub(crate) fn heading<'a, T: FileTexts + ?Sized>(&'a self, texts: &'a T, at: usize) -> Cow<'a, str> {
        let part = self.parts.get(at);
        let file = part.file as usize;
        part.heading.map_or_else(|| self.title_of(texts, file), |heading| self.read(heading, texts, file))
    }

    pub(crate) fn text<'a, T: FileTexts + ?Sized>(&'a self, texts: &'a T, at: usize) -> Cow<'a, str> {
        let part = self.parts.get(at);
        let file = part.file as usize;
        // a piece cut from a turn past its first line says whose words they are, as the turn's first line does
        let said = self.carried(part).map(|voice| format!("{voice}: ")).unwrap_or_default();
        if part.marked
            && let Some(heading) = part.heading
        {
            // a heading written before its body is read with it, in one read: on disk, one instead of two
            if let (Text::Span(head_from, head_to), Text::Span(from, to)) = (heading, part.body)
                && head_to <= from
            {
                let both = texts.span(file, head_from as usize, to as usize);
                let (heading, body) = (&both[..(head_to - head_from) as usize], &both[(from - head_from) as usize..]);
                return Cow::Owned(format!("## {heading}\n{said}{body}"));
            }
            return Cow::Owned(format!(
                "## {}\n{said}{}",
                self.read(heading, texts, file),
                self.read(part.body, texts, file)
            ));
        }
        let body = self.read(part.body, texts, file);
        if said.is_empty() { body } else { Cow::Owned(format!("{said}{body}")) }
    }

    /// The voice a piece carries: the one whose turn it was cut from past the turn's first line.
    fn carried(&self, part: Part) -> Option<&str> {
        part.carried.then(|| self.voices.get(usize::from(part.voice).checked_sub(1)?)).flatten().map(String::as_str)
    }

    /// What each piece weighs, in one read, by what each voice weighs (`weights`, by voice number, 0: none): the
    /// heaviest voice it holds. Empty when the store names no voices or no voice is weighed.
    pub(crate) fn weights_by_piece(&self, weights: &[f64]) -> Vec<f32> {
        if self.voices.is_empty() || weights.is_empty() {
            return Vec::new();
        }
        let weight = |part: &Part| {
            let start = weights[usize::from(part.voice)];
            (0..voice::HELD_VOICES)
                .filter(|&at| part.held >> at & 1 == 1)
                .filter_map(|at| weights.get(at + 1))
                .fold(start, |heaviest, &weight| heaviest.max(weight))
        };
        #[expect(clippy::cast_possible_truncation, reason = "a weight is a factor near 1; a float keeps it")]
        self.parts.slice(0..self.parts.len()).iter().map(|part| weight(part) as f32).collect()
    }

    /// The voices the pieces keep by number, as [`crate::Store::voices`] named them.
    pub(crate) fn voices(&self) -> &[String] {
        &self.voices
    }

    /// The words of a text of a file: from the file, or their copy.
    fn read<'a, T: FileTexts + ?Sized>(&'a self, text: Text, texts: &'a T, file: usize) -> Cow<'a, str> {
        match text {
            Text::Span(from, to) => texts.span(file, from as usize, to as usize),
            Text::Own(copy) => {
                let copy = copy as usize;
                let (from, to) = (self.own_starts.get(copy), self.own_starts.get(copy + 1));
                self.own.text(
                    usize::try_from(from).expect("copies that fit in memory")
                        ..usize::try_from(to).expect("copies that fit in memory"),
                )
            }
        }
    }

    /// Keeps where words were found, or a copy of them.
    fn keep(&mut self, spot: Spot<'_>) -> Text {
        match spot {
            Spot::Span(from, to) => Text::Span(from, to),
            Spot::Own(words) => {
                let starts = self.own_starts.held();
                if starts.is_empty() {
                    starts.push(0);
                }
                let copy = u32::try_from(starts.len() - 1).expect("fewer than 4 billion copies");
                let own = self.own.held();
                own.extend_from_slice(words.as_bytes());
                self.own_starts.held().push(own.len() as u64);
                Text::Own(copy)
            }
        }
    }

    /// Writes the pieces to `out` from byte `at` on, and where they went.
    pub(crate) fn write_to(&self, out: &mut impl Write, at: &mut u64) -> io::Result<PiecesPlaces> {
        Ok(PiecesPlaces {
            parts: self.parts.write_to(out, at)?,
            titles: self.titles.write_to(out, at)?,
            own: self.own.write_to(out, at)?,
            own_starts: self.own_starts.write_to(out, at)?,
            files: write_slice(&self.files(), out, at)?,
            voices: self.voices.clone(),
        })
    }

    /// The pieces written at `places` in `file`, read from there when they are asked for.
    pub(crate) fn open(file: &Arc<fs::File>, places: PiecesPlaces) -> Self {
        Self {
            parts: Column::on_disk(file, places.parts),
            titles: Column::on_disk(file, places.titles),
            own: Column::on_disk(file, places.own),
            own_starts: Column::on_disk(file, places.own_starts),
            files: Some(Column::on_disk(file, places.files)),
            voices: places.voices,
        }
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
fn locate<'a>(file: &str, cursor: &mut usize, wanted: &'a str) -> Spot<'a> {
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
        let spot = Spot::of(from, from + wanted.len(), wanted);
        if matches!(spot, Spot::Span(..)) {
            *cursor = from + wanted.len();
        }
        return spot;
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
    Spot::Own(wanted)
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
