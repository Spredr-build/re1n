//! Where Rein keeps the texts of a store's files while it answers: in memory, as the store brought them, or in one file
//! on disk, where a store of any size is written a file at a time and read a piece at a time. The texts are most of
//! what a store weighs (two thirds at a gigabyte of tickets), and a task reads only the few pieces it shows, so on disk
//! Rein holds only the index; the system's cache keeps the pieces read often, and gives the memory back when another
//! program needs it.

use crate::chunk::FileTexts;
use crate::store::{Doc, File, RuleSource, Store, digest};
use std::borrow::Cow;
use std::fs;
use std::io::{self, BufWriter, Write};
use std::path::Path;

/// The texts of a store's files, in the store's order.
pub struct Shelf(Kept);

enum Kept {
    Held(Vec<String>),
    /// One file with every text, one after another, and where each one starts and ends in it.
    Disk {
        file: fs::File,
        spans: Vec<(u64, u64)>,
    },
}

/// A store written to disk a file at a time: each text goes to the shelf's file as it comes, and only what the store
/// says about it (its path, hash and date) stays in memory.
pub struct Shelving {
    out: BufWriter<fs::File>,
    file: fs::File,
    spans: Vec<(u64, u64)>,
    docs: Vec<Doc>,
    written: u64,
}

impl Shelving {
    /// A shelf at this path, empty: a file already there is written over.
    pub fn create(path: impl AsRef<Path>) -> io::Result<Self> {
        let file = fs::OpenOptions::new().read(true).write(true).create(true).truncate(true).open(path)?;
        Ok(Self {
            out: BufWriter::with_capacity(1 << 20, file.try_clone()?),
            file,
            spans: Vec::new(),
            docs: Vec::new(),
            written: 0,
        })
    }

    pub fn add(&mut self, file: File) -> io::Result<()> {
        self.out.write_all(file.text.as_bytes())?;
        let end = self.written + file.text.len() as u64;
        self.spans.push((self.written, end));
        self.written = end;
        self.docs.push(Doc {
            hash: digest(&file.text),
            path: file.path,
            text: String::new(),
            note: String::new(),
            questions: String::new(),
            date: file.date,
        });
        Ok(())
    }

    /// The store of the files added, as [`Store::uncompiled`] makes it, and the shelf that holds their texts: the
    /// store's own files carry none, and are read through the [`crate::Rein`] made with both.
    pub fn store(mut self, rules: Vec<RuleSource>, lang: &str) -> io::Result<(Store, Shelf)> {
        self.out.flush()?;
        let mut store = Store::uncompiled(Vec::new(), rules, lang);
        store.docs = self.docs;
        Ok((store, Shelf(Kept::Disk { file: self.file, spans: self.spans })))
    }
}

impl Shelf {
    /// The texts of these files, taken out of them.
    pub(crate) fn held(docs: &mut [Doc]) -> Self {
        Self(Kept::Held(docs.iter_mut().map(|doc| std::mem::take(&mut doc.text)).collect()))
    }

    /// Gives each file its text back.
    pub(crate) fn give_back(self, docs: &mut [Doc]) {
        match self.0 {
            Kept::Held(texts) => {
                for (doc, text) in docs.iter_mut().zip(texts) {
                    doc.text = text;
                }
            }
            Kept::Disk { file, spans } => {
                for (doc, (from, to)) in docs.iter_mut().zip(spans) {
                    doc.text = read(&file, from, to).into_owned();
                }
            }
        }
    }

    /// A file's whole text.
    pub(crate) fn whole(&self, file: usize) -> Cow<'_, str> {
        match &self.0 {
            Kept::Held(texts) => Cow::Borrowed(&texts[file]),
            Kept::Disk { file: disk, spans } => {
                let (from, to) = spans[file];
                read(disk, from, to)
            }
        }
    }

    /// The bytes `from..to` of a file's text.
    pub(crate) fn span(&self, file: usize, from: usize, to: usize) -> Cow<'_, str> {
        match &self.0 {
            Kept::Held(texts) => Cow::Borrowed(&texts[file][from..to]),
            Kept::Disk { file: disk, spans } => {
                let start = spans[file].0;
                read(disk, start + from as u64, start + to as u64)
            }
        }
    }
}

/// The bytes `from..to` of a shelf's file, as text.
///
/// # Panics
///
/// When the shelf's file can no longer be read as it was written: removed, cut short, or written over by another
/// program while Rein reads it.
fn read(file: &fs::File, from: u64, to: u64) -> Cow<'static, str> {
    let mut bytes = vec![0; usize::try_from(to - from).expect("a span that fits in memory")];
    read_at(file, &mut bytes, from).expect("the shelf's file, as it was written");
    Cow::Owned(String::from_utf8(bytes).expect("the shelf's file holds the texts as they were written"))
}

/// A store's files and the shelf with their texts, read as one.
pub(crate) struct OnShelf<'a> {
    pub(crate) docs: &'a [Doc],
    pub(crate) shelf: &'a Shelf,
}

impl FileTexts for OnShelf<'_> {
    fn path(&self, file: usize) -> &str {
        &self.docs[file].path
    }
    fn whole(&self, file: usize) -> Cow<'_, str> {
        self.shelf.whole(file)
    }
    fn span(&self, file: usize, from: usize, to: usize) -> Cow<'_, str> {
        self.shelf.span(file, from, to)
    }
}

#[cfg(unix)]
pub(crate) fn read_at(file: &fs::File, bytes: &mut [u8], at: u64) -> io::Result<()> {
    std::os::unix::fs::FileExt::read_exact_at(file, bytes, at)
}

#[cfg(windows)]
pub(crate) fn read_at(file: &fs::File, mut bytes: &mut [u8], mut at: u64) -> io::Result<()> {
    while !bytes.is_empty() {
        match std::os::windows::fs::FileExt::seek_read(file, bytes, at)? {
            0 => return Err(io::ErrorKind::UnexpectedEof.into()),
            read => {
                bytes = &mut bytes[read..];
                at += read as u64;
            }
        }
    }
    Ok(())
}
