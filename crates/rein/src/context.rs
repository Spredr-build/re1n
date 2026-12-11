//! The context of one task: a fixed prefix (purpose and every rule) that a cache keeps between tasks; then, within a
//! budget of tokens, everything when everything fits, or else the pieces most like the request, grouped by file under
//! the file's note and in the file's own order; the rules those pieces touch; what is true today of the subject; and
//! a tool to search or read more, page by page.

use crate::chunk::{FileTexts, Piece, Pieces};
use crate::column::Column;
use crate::index::Index;
use crate::lang::{Lang, Texts};
use crate::memory::Memory;
use crate::search::{Bm25, Hit, Matches, Mended, Search};
use crate::shelf::{OnShelf, Shelf};
use crate::store::{Doc, Store};
use crate::tables::trim_rows;
use crate::text::{tokens_of, words};
use crate::tools::{self, Tool};
use serde_json::Value;
use std::borrow::Cow;
use std::cell::OnceCell;
use std::cmp::Ordering;
use std::collections::{BinaryHeap, HashMap, HashSet};
use std::io;
use std::path::Path;

/// How many of the best pieces a pick puts in order first. A budget of 2,000 tokens is spent in a few dozen; the rest
/// is read only for pieces small enough for what is left.
const FIRST: usize = 256;
/// At most this many other files are named for a piece whose very text they hold; the rest are counted.
const TWINS_NAMED: usize = 8;
/// The files that say every word of a request are counted up to this many; past it, the task is told «or more».
const ALIKE_COUNTED: usize = 100;

/// How Rein reads. The defaults are Rein 0.2's, measured in `bench/PREREGISTRO-lb2-rein2.md`.
#[derive(Clone, Debug)]
#[allow(clippy::struct_excessive_bools, reason = "each switch is one measured choice")]
pub struct Options {
    pub purpose: String,
    /// Tokens of the store a task reads before thinking, and at most per answer of a tool. `usize::MAX`: no limit.
    pub budget: usize,
    /// Read the whole store when it costs this many tokens or fewer. `None`: the budget.
    pub whole: Option<usize>,
    /// At most this many pieces. `None`: the budget decides.
    pub pieces: Option<usize>,
    /// Each piece the search finds comes with this many of its neighbours on each side, from the same file, while the
    /// budget allows: search with small pieces, read with more around them (small-to-big). 0: the piece alone.
    pub around: usize,
    pub extra_tools: Vec<Tool>,
    /// The files' paths in the prefix.
    pub list_paths: bool,
    /// Tools described in one sentence.
    pub compact_tools: bool,
    /// Markdown table pieces keep only the rows that touch the query.
    pub trim_tables: bool,
    /// One tool, `knowledge`, that searches or reads; otherwise `search_knowledge` and `read_knowledge`.
    pub one_tool: bool,
    /// Rules numbered in the prefix and recalled by number, not repeated.
    pub rules_by_number: bool,
    /// Each piece the search already took from a file multiplies that file's next pieces by this. 1 (the default) is
    /// the order of the search. 0.5 shows more files but brings the turn with the answer less often on `LongMemEval`
    /// (`bench/DIAGNOSTICO.md`, «Lo que se probó»), so it is an option, not the default.
    pub spread: f64,
    /// When this many files or more say every word of a request, the task is told they answer it alike, so it asks
    /// which one or searches with more detail instead of taking the first. 0: never.
    pub alike: usize,
    /// A piece that says a word of the request none before it says is brought ahead when it scores at least this share
    /// of the best piece: it answers another part of the request about as well, so a request with two parts gets
    /// both. Below it, a piece that only says a common word would push out better ones. 0: the order of the search.
    pub cover: f64,
    /// A piece whose very text was already taken is named under it, not shown again. Off: every piece is shown, as
    /// Rein 0.2 did.
    pub twins: bool,
    /// How a pick finds its matches: every text that says a word of the request, or only some (`search/prune.rs`).
    pub search: Search,
    /// How much a voice weighs in the ranking ([`crate::Store::voices`]), by name: a voice not named here, and text of
    /// no voice, weigh 1. A piece weighs as the heaviest voice it holds, so a short question that travels with its
    /// answer keeps its weight. A weight below 1 puts that voice's pieces after others that say the request as well,
    /// without leaving them out: they still answer what only they say. Empty: every piece weighs 1.
    pub voices: Vec<(String, f64)>,
    /// The files of a pick shown in the order they were written, oldest first: the ranking chooses the pieces, the
    /// dates order the files, so the last thing said is read last. Files with no date keep the place the ranking gave
    /// them. Off: the file with the best piece first.
    pub in_time: bool,
}

impl Default for Options {
    fn default() -> Self {
        Self {
            purpose: String::new(),
            budget: 2000,
            whole: None,
            pieces: None,
            around: 0,
            extra_tools: Vec::new(),
            list_paths: false,
            compact_tools: false,
            trim_tables: false,
            one_tool: true,
            rules_by_number: true,
            spread: 1.0,
            alike: 3,
            cover: 0.15,
            twins: true,
            search: Search::Every,
            voices: Vec::new(),
            in_time: false,
        }
    }
}

impl Options {
    /// The lean form measured on a business's files in v6 (`horse-6`): five pieces, tables trimmed, never whole.
    pub fn horse_6() -> Self {
        Self { budget: usize::MAX, whole: Some(0), pieces: Some(5), trim_tables: true, ..Self::default() }
    }

    #[must_use]
    pub fn purpose(mut self, purpose: impl Into<String>) -> Self {
        self.purpose = purpose.into();
        self
    }
}

/// What a task asks. `query` is what the search reads (the request by default); `request` is what the model reads.
#[derive(Clone, Copy, Debug, Default)]
pub struct Request<'a> {
    pub request: &'a str,
    pub query: Option<&'a str>,
    pub subject: Option<&'a str>,
    pub memory: Option<&'a Memory>,
    pub now: Option<&'a str>,
}

impl<'a> Request<'a> {
    pub fn new(request: &'a str) -> Self {
        Self { request, ..Self::default() }
    }

    #[must_use]
    pub fn query(mut self, query: &'a str) -> Self {
        self.query = Some(query);
        self
    }

    #[must_use]
    pub fn subject(mut self, subject: &'a str, memory: &'a Memory) -> Self {
        self.subject = Some(subject);
        self.memory = Some(memory);
        self
    }

    #[must_use]
    pub fn now(mut self, now: &'a str) -> Self {
        self.now = Some(now);
        self
    }
}

/// A piece found by [`Rein::search`]. Rein keeps where each piece is in its file, not a copy of it: the piece is made
/// when it is found.
#[derive(Clone, Debug)]
pub struct Found<'r> {
    pub piece: Piece,
    pub note: &'r str,
    pub score: f64,
}

/// One Rein over one compiled store. Build it once; build a [`Context`] per task.
pub struct Rein {
    /// The store, its files without their texts: those are on the shelf.
    store: Store,
    shelf: Shelf,
    options: Options,
    lang: Lang,
    pieces: Pieces,
    cost: Vec<u32>,
    by_cost: Column<u32>,
    index: Bm25,
    /// The files by number in the order of their paths, a file before a later one of the same path
    /// ([`Rein::file_named`]): four bytes a file, where a table from each path would copy every path.
    by_path: Vec<u32>,
    /// Each file's first piece: a file's pieces come one after another, so `path#n` is its first plus n - 1.
    first_of: Vec<usize>,
    /// Each piece's file, by its place in the store ([`Rein::file_of`]).
    piece_files: Vec<u32>,
    numbers: HashMap<String, usize>,
    /// Whether any file says when it was written: only then do equal scores look at it.
    dated: bool,
    /// What each piece weighs by the voices it holds, when the task weighs any voice the store names
    /// (`Options::voices`); empty, every piece weighs 1.
    piece_weights: Vec<f32>,
    everything: usize,
    prefix: String,
    tools: Vec<Tool>,
}

impl Rein {
    pub fn new(store: Store, options: Options) -> Self {
        let index = Index::build(&store);
        Self::with_index(store, index, options)
    }

    /// Rein over an index built before, when the store was compiled. An index that does not fit the store (another
    /// store, or written by another version of Rein) is built again, so the answers are the same either way.
    pub fn with_index(mut store: Store, index: Index, options: Options) -> Self {
        let index = if index.fits(&store) { index } else { Index::build(&store) };
        let shelf = Shelf::held(&mut store.docs);
        Self::assembled(store, shelf, index, options)
    }

    /// Rein over a store whose texts are on a shelf on disk ([`crate::Shelving`]): it holds the index, and reads from
    /// the shelf only the pieces it shows. The answers are the same as with the texts in memory.
    pub fn shelved(store: Store, shelf: Shelf, options: Options) -> Self {
        let index = Index::built(&store, &OnShelf { docs: &store.docs, shelf: &shelf });
        Self::assembled(store, shelf, index, options)
    }

    /// Rein over a store whose texts are on a shelf, with its index written to a file at `index` and read from there:
    /// in memory it holds only what every query reads, about 21 bytes a piece, and the system's cache keeps what the
    /// queries read often. The answers are the same as with the index in memory ([`Rein::shelved`]). The file is read
    /// while Rein answers: it can lose its name once this returns, but not be changed.
    pub fn shelved_on_disk(store: Store, shelf: Shelf, options: Options, index: impl AsRef<Path>) -> io::Result<Self> {
        let built = Index::built(&store, &OnShelf { docs: &store.docs, shelf: &shelf });
        built.write(&index)?;
        drop(built);
        Ok(Self::shelved_with(store, shelf, Index::open(&index)?, options))
    }

    /// Rein over a store whose texts are on a shelf, with an index built before: one opened from its file
    /// ([`Index::open`]) answers without building anything. An index that does not fit the store is built again, in
    /// memory, so the answers are the same either way.
    pub fn shelved_with(store: Store, shelf: Shelf, index: Index, options: Options) -> Self {
        let index = if index.fits(&store) {
            index
        } else {
            Index::built(&store, &OnShelf { docs: &store.docs, shelf: &shelf })
        };
        Self::assembled(store, shelf, index, options)
    }

    fn assembled(store: Store, shelf: Shelf, index: Index, options: Options) -> Self {
        let Index { pieces, cost, by_cost, search, everything, .. } = index;
        let lang = Lang::from_code(&store.lang);
        let say = lang.texts();
        let docs = &store.docs;
        let mut by_path: Vec<u32> = (0..u32::try_from(docs.len()).expect("fewer than 4 billion files")).collect();
        by_path.sort_unstable_by(|&a, &b| docs[a as usize].path.cmp(&docs[b as usize].path).then(a.cmp(&b)));
        // a piece's file is the one its path names: with two files of one path, the last one, as `file_named` finds it
        let mut named = vec![0u32; docs.len()];
        for same in by_path.chunk_by(|&a, &b| docs[a as usize].path == docs[b as usize].path) {
            let last = same[same.len() - 1];
            for &file in same {
                named[file as usize] = last;
            }
        }
        let files = pieces.files();
        let piece_files: Vec<u32> = files.iter().map(|&file| named[file as usize]).collect();
        // a file's pieces come one after another and are numbered from 1: its first is where the file changes
        let mut first_of = vec![usize::MAX; store.docs.len()];
        for (at, &file) in files.iter().enumerate() {
            if at == 0 || files[at - 1] != file {
                first_of[piece_files[at] as usize] = at;
            }
        }
        drop(files);
        let numbers = store.rules.iter().enumerate().map(|(at, rule)| (rule.id.clone(), at + 1)).collect();
        let dated = store.docs.iter().any(|doc| !doc.date.is_empty());
        let piece_weights = pieces.weights_by_piece(&weights_of(pieces.voices(), &options.voices));
        let prefix = prefix(&store, &options, say);
        let mut tools =
            if options.one_tool { tools::knowledge(say) } else { tools::search_and_read(say, options.compact_tools) };
        tools.extend(options.extra_tools.iter().cloned());
        Self {
            store,
            shelf,
            options,
            lang,
            pieces,
            cost,
            by_cost,
            index: search,
            by_path,
            first_of,
            piece_files,
            numbers,
            dated,
            piece_weights,
            everything,
            prefix,
            tools,
        }
    }

    /// The store, its files without their texts: [`Rein::into_store`] gives it back whole.
    pub fn store(&self) -> &Store {
        &self.store
    }

    /// The store, every file with its text.
    pub fn into_store(self) -> Store {
        let mut store = self.store;
        self.shelf.give_back(&mut store.docs);
        store
    }

    /// What the store's files hold, in tokens: what reading them whole would cost.
    pub fn held(&self) -> usize {
        (0..self.store.docs.len()).map(|file| tokens_of(&self.whole(file))).sum()
    }
    /// How picks find their matches from now on (`Options::search`); the index stays as it is.
    pub fn searching(&mut self, search: Search) {
        self.options.search = search;
    }

    pub fn options(&self) -> &Options {
        &self.options
    }
    pub fn prefix(&self) -> &str {
        &self.prefix
    }
    pub fn tools(&self) -> &[Tool] {
        &self.tools
    }
    pub fn lang(&self) -> Lang {
        self.lang
    }

    /// Every word the store's pieces say, in order, with how many pieces say each: what a harness gives its model of
    /// meaning to make the store's table ([`Store::meaning`]).
    pub fn words(&self) -> impl Iterator<Item = (Cow<'_, str>, u32)> {
        self.index.vocabulary()
    }

    /// The search alone: the pieces most like a query by their words, best first, by their place in the store.
    pub fn rank(&self, query: &str, limit: usize) -> Vec<Hit> {
        self.index.rank(query, limit)
    }

    /// The pieces most like a query, best first.
    pub fn search(&self, query: &str, limit: usize) -> Vec<Found<'_>> {
        self.index
            .rank(query, limit)
            .into_iter()
            .map(|hit| {
                let note = &self.doc(self.pieces.path(self, hit.index)).note;
                Found { piece: self.pieces.piece(self, hit.index), note, score: hit.score }
            })
            .collect()
    }

    /// A task picked up where it was left, in another call or another process: `recalled` are the rules it already
    /// recalled, as [`Context::recalled`] gave them. [`Context::with_shown`] adds the pieces it was already shown.
    pub fn resume(&self, recalled: impl IntoIterator<Item = String>) -> Context<'_> {
        Context {
            rein: self,
            recalled: recalled.into_iter().collect(),
            shown: HashSet::new(),
            first: String::new(),
            whole: false,
        }
    }

    pub fn context(&self, request: Request<'_>) -> Context<'_> {
        let mut context = self.resume([]);
        let say = self.lang.texts();
        let query = request.query.unwrap_or(request.request);
        context.whole = self.everything <= self.options.whole.unwrap_or(self.options.budget);
        let first = if context.whole {
            Picked { chosen: (0..self.pieces.len()).collect(), ..Picked::default() }
        } else {
            self.pick(query, self.options.budget, None, &context.shown)
        };
        context.shown.extend(first.all());
        let found = if context.whole { self.whole_store() } else { self.grouped(&first.chosen, &first.twins, query) };
        let mut parts = Vec::new();
        if !found.is_empty() {
            let title = if context.whole { say.everything } else { say.pieces };
            let recalled = context.recall(&found);
            parts.push(format!("{title}{}\n\n{found}{recalled}", self.told(&first)));
        }
        if let (Some(subject), Some(memory)) = (request.subject, request.memory) {
            parts.push(memory.recall(subject, self.lang));
        }
        parts.push(request.now.unwrap_or_default().to_owned());
        parts.push(request.request.to_owned());
        context.first = parts.into_iter().filter(|part| !part.is_empty()).collect::<Vec<_>>().join("\n\n");
        context
    }

    /// What a piece costs, in tokens.
    fn cost(&self, at: usize) -> usize {
        self.cost[at] as usize
    }

    /// A piece's file, by its place in the store.
    fn file_of(&self, at: usize) -> usize {
        self.piece_files[at] as usize
    }

    /// The file a path names, by its place in the store: with two files of one path, the last one.
    fn file_named(&self, path: &str) -> Option<usize> {
        let docs = &self.store.docs;
        let after = self.by_path.partition_point(|&at| docs[at as usize].path.as_str() <= path);
        let last = *self.by_path.get(after.checked_sub(1)?)? as usize;
        (docs[last].path == path).then_some(last)
    }

    fn doc(&self, path: &str) -> &Doc {
        &self.store.docs[self.file_named(path).expect("a path of the store")]
    }

    /// The piece with this id: `path#n` is the n-th piece of that file. Only one whose id is this one.
    fn piece_by_id(&self, id: &str) -> Option<usize> {
        let (path, place) = id.rsplit_once('#')?;
        let place: usize = place.parse().ok()?;
        let at = self.first_of.get(self.file_named(path)?)?.checked_add(place.checked_sub(1)?)?;
        (at < self.pieces.len() && self.pieces.id(self, at) == id).then_some(at)
    }

    /// The best pieces for a query that fit in `within` tokens, spread over the files; a piece too big for what is
    /// left is skipped, and so is one in `skip`. A piece whose very text was already taken, or is in `skip`, is not
    /// taken again: it is a twin, named where that text is. `among` limits the search to some pieces.
    fn pick(&self, query: &str, within: usize, among: Option<&[usize]>, skip: &HashSet<usize>) -> Picked {
        let cap = self.options.pieces.filter(|&most| most > 0);
        let around = if among.is_none() { self.options.around } else { 0 };
        let mut taking = Taking::new(self, within, cap, around, skip);
        if among.is_none() && self.options.spread >= 1.0 {
            // the ranking is put in order only as far as it is read: the best first; then, of the rest, only the pieces
            // that fit in what is left of the budget, since what is used only grows and a piece that does not fit now
            // never will. The pieces taken are the ones reading the whole ranking in order takes.
            let mut matches = self.index.matches_by(query, self.options.search, skip, self.options.cover);
            if !self.piece_weights.is_empty() {
                matches.weigh(|at| self.weight(at));
            }
            let alike = self.saying_all(matches.every());
            let mended = std::mem::take(&mut matches.mended);
            matches.without(skip);
            let best = self.newer_first(matches.best(FIRST));
            let all_taken = self.covering(&best, &matches).into_iter().all(|at| taking.offer(at));
            // asked before the pieces that cannot fit are left out: a piece left out says no word
            let mut copies = self.copies(&taking.twins, &matches);
            let asked = taking.twins.len();
            if all_taken && matches.len() > FIRST {
                let room = within - taking.used;
                // what fits in what is left is a run of the pieces by cost: read from there when it is shorter
                let fit = self.by_cost.partition_point(|at| self.cost(at as usize) <= room);
                let rest = if fit < matches.len() {
                    matches.among(self.by_cost.slice(0..fit).iter().map(|&at| at as usize))
                } else {
                    matches.retain(|at| self.cost(at) <= room);
                    matches.best(usize::MAX)
                };
                for hit in rest {
                    if !taking.offer(hit.index) {
                        break;
                    }
                }
            }
            copies.extend(self.copies(&taking.twins[asked..], &matches));
            let mut picked = taking.picked();
            picked.alike = (alike.len().saturating_sub(copies.len()), alike.len() == ALIKE_COUNTED);
            picked.mended = mended;
            return picked;
        }
        let ranked: Vec<Hit> = match among {
            None => self.index.rank(query, usize::MAX),
            Some(subset) => {
                let local = Bm25::new(
                    subset
                        .iter()
                        .map(|&at| format!("{} {}", self.pieces.heading(self, at), self.pieces.text(self, at))),
                );
                local.rank(query, usize::MAX).into_iter().map(|hit| Hit { index: subset[hit.index], ..hit }).collect()
            }
        };
        let ranked = self.weighed(ranked);
        for at in self.spread_out(ranked.into_iter().filter(|hit| !skip.contains(&hit.index)).collect()) {
            if !taking.offer(at) {
                break;
            }
        }
        taking.picked()
    }

    /// What a piece weighs by the voices it holds (`Options::voices`).
    fn weight(&self, at: usize) -> f64 {
        f64::from(self.piece_weights[at])
    }

    /// A ranking weighed by the voice of each piece, best first again; equal scores keep the order they were indexed
    /// in. As it is when the task weighs no voice.
    fn weighed(&self, mut hits: Vec<Hit>) -> Vec<Hit> {
        if self.piece_weights.is_empty() {
            return hits;
        }
        for hit in &mut hits {
            hit.score *= self.weight(hit.index).max(f64::MIN_POSITIVE);
        }
        hits.sort_by(|a, b| b.score.total_cmp(&a.score).then(a.index.cmp(&b.index)));
        hits
    }

    /// Equal scores, the newer file first: two versions of a file answer alike, and the one written last is the one that
    /// holds. Files of the same day, or with no day, keep the order of the ranking.
    fn newer_first(&self, mut hits: Vec<Hit>) -> Vec<Hit> {
        if self.dated {
            let date = |hit: &Hit| self.store.docs[self.file_of(hit.index)].date.as_str();
            hits.sort_by(|a, b| b.score.total_cmp(&a.score).then_with(|| date(b).cmp(date(a))));
        }
        hits
    }

    /// The best pieces in the order they are offered: the best first; then, for each word of the request none of those
    /// says, rarest first, the best piece that says it, if it scores at least `cover` of the best (past the ranking
    /// when none in it does); then the rest, in the order of the ranking.
    fn covering(&self, hits: &[Hit], matches: &Matches<'_>) -> Vec<usize> {
        let Some(best) = hits.first() else { return Vec::new() };
        let mut order = vec![best.index];
        let mut covered = matches.said(best.index);
        if self.options.cover > 0.0 {
            let bar = best.score * self.options.cover;
            let rarities = &matches.rarities;
            let mut left: Vec<usize> = (0..rarities.len()).filter(|&word| covered & (1 << word) == 0).collect();
            left.sort_by(|&a, &b| rarities[b].total_cmp(&rarities[a]).then(a.cmp(&b)));
            for word in left {
                if covered & (1 << word) != 0 {
                    continue;
                }
                let found = hits
                    .iter()
                    .find(|hit| matches.said(hit.index) & (1 << word) != 0)
                    .copied()
                    .or_else(|| matches.best_saying(word));
                if let Some(hit) = found.filter(|hit| hit.score >= bar && !order.contains(&hit.index)) {
                    order.push(hit.index);
                    covered |= matches.said(hit.index);
                }
            }
        }
        let rest: Vec<usize> = hits.iter().map(|hit| hit.index).filter(|at| !order.contains(at)).collect();
        order.extend(rest);
        order
    }

    /// The files of these twins that say every word of the request with the very text of another file: they say the
    /// words as that one does, so they are one file, not two.
    fn copies(&self, twins: &[(usize, usize)], matches: &Matches<'_>) -> HashSet<usize> {
        twins
            .iter()
            .filter(|&&(twin, original)| self.file_of(twin) != self.file_of(original) && matches.says_all(twin))
            .map(|&(twin, _)| self.file_of(twin))
            .collect()
    }

    /// The files with a piece that says every word of a request, up to [`ALIKE_COUNTED`]. A file's pieces come one after
    /// another, so the pieces in order give each file once, in order.
    fn saying_all(&self, every: impl Iterator<Item = usize>) -> Vec<usize> {
        let mut files: Vec<usize> = Vec::new();
        for at in every {
            let file = self.file_of(at);
            if files.last() != Some(&file) {
                files.push(file);
                if files.len() == ALIKE_COUNTED {
                    break;
                }
            }
        }
        files
    }

    /// What the task is told before the pieces of a pick: the words read in place of others, and that many files
    /// answer alike, each on a line of its own.
    fn told(&self, picked: &Picked) -> String {
        let say = self.lang.texts();
        let mut lines: Vec<String> =
            picked.mended.iter().map(|mended| say.mended(&mended.said, &mended.read)).collect();
        let (alike, more) = picked.alike;
        if self.options.alike > 0 && alike >= self.options.alike {
            lines.push(say.alike(alike, more));
        }
        lines.iter().fold(String::new(), |mut told, line| {
            told.push('\n');
            told.push_str(line);
            told
        })
    }

    /// A ranking in the order its pieces are taken: each piece taken from a file multiplies that file's next ones by
    /// `spread`. A file's own pieces keep their order; between two equal values, the one ranked first.
    fn spread_out(&self, ranked: Vec<Hit>) -> Vec<usize> {
        let spread = self.options.spread;
        if spread >= 1.0 {
            return ranked.into_iter().map(|hit| hit.index).collect();
        }
        let mut lanes: Vec<Lane> = Vec::new();
        let mut lane_of = vec![usize::MAX; self.store.docs.len()];
        for (at, hit) in ranked.iter().enumerate() {
            let file = self.file_of(hit.index);
            if lane_of[file] == usize::MAX {
                lane_of[file] = lanes.len();
                lanes.push(Lane { hits: Vec::new(), next: 0, factor: 1.0 });
            }
            lanes[lane_of[file]].hits.push((at, *hit));
        }
        // each file's next piece, the best on top: the whole ranking costs n · log(files), not n · files
        let mut heads: BinaryHeap<Head> = lanes
            .iter()
            .enumerate()
            .filter_map(|(lane, own)| own.hits.first().map(|&(at, hit)| Head { value: hit.score, at, lane }))
            .collect();
        let mut order = Vec::with_capacity(ranked.len());
        while let Some(Head { lane, .. }) = heads.pop() {
            let own = &mut lanes[lane];
            order.push(own.hits[own.next].1.index);
            own.next += 1;
            own.factor *= spread;
            if let Some(&(at, hit)) = own.hits.get(own.next) {
                heads.push(Head { value: hit.score * own.factor, at, lane });
            }
        }
        order
    }

    /// The pieces of the same file up to `distance` away from `at`, nearest first, the one after before the one before.
    fn neighbours(&self, at: usize, distance: usize) -> Vec<usize> {
        // the same path is the same file, as `file_named` has it
        let same = |near: usize| near < self.pieces.len() && self.file_of(near) == self.file_of(at);
        (1..=distance)
            .flat_map(|step| [at.checked_add(step), at.checked_sub(step)])
            .flatten()
            .filter(|&near| same(near))
            .collect()
    }

    /// Pieces grouped by file, the file with the best piece first, and inside each file in the file's own order. A
    /// twin is not shown again: the other files that hold a piece's very text are named under it, once under the file
    /// when they hold all of its pieces; a twin of a piece shown before says which one it is.
    fn grouped(&self, found: &[usize], twins: &[(usize, usize)], query: &str) -> String {
        let here: HashSet<usize> = found.iter().copied().collect();
        let mut others: HashMap<usize, Vec<&str>> = HashMap::new();
        let mut earlier: HashMap<usize, usize> = HashMap::new();
        for &(twin, original) in twins {
            if here.contains(&original) {
                let path = self.pieces.path(self, twin);
                let list = others.entry(original).or_default();
                if path != self.pieces.path(self, original) && !list.contains(&path) {
                    list.push(path);
                }
            } else {
                earlier.insert(twin, original);
            }
        }
        for list in others.values_mut() {
            list.sort_unstable();
        }
        let mut files: Vec<(&str, Vec<usize>)> = Vec::new();
        for &at in found.iter().chain(twins.iter().map(|(twin, _)| twin).filter(|twin| earlier.contains_key(twin))) {
            let path = self.pieces.path(self, at);
            match files.iter_mut().find(|(seen, _)| *seen == path) {
                Some((_, list)) => list.push(at),
                None => files.push((path, vec![at])),
            }
        }
        if self.options.in_time {
            self.in_time(&mut files);
        }
        let say = self.lang.texts();
        let named = |at: &usize| others.get(at).filter(|list| !list.is_empty());
        files
            .into_iter()
            .map(|(path, mut list)| {
                list.sort_by_key(|&at| self.pieces.index(at));
                // a copy of the whole file: every piece is in the same other files, named once
                let whole =
                    list.first().and_then(named).filter(|first| list.iter().all(|at| named(at) == Some(*first)));
                let mut lines = vec![header(self.doc(path))];
                lines.extend(whole.map(|paths| say.also_in(&listed(paths))));
                for at in &list {
                    if let Some(&original) = earlier.get(at) {
                        lines.push(format!("› {}", say.same_as(&self.pieces.id(self, original))));
                        continue;
                    }
                    let text = self.pieces.text(self, *at);
                    let text = if self.options.trim_tables && !query.is_empty() {
                        trim_rows(&text, query, path, say)
                    } else {
                        text.into_owned()
                    };
                    lines.push(format!("› {text}"));
                    if whole.is_none() {
                        lines.extend(named(at).map(|paths| say.also_in(&listed(paths))));
                    }
                }
                lines.join("\n")
            })
            .collect::<Vec<_>>()
            .join("\n\n")
    }

    /// The files that say when they were written put in that order, oldest first, in the places such files had: files
    /// with no date stay where the ranking put them, and files of the same day keep the ranking's order.
    fn in_time(&self, files: &mut [(&str, Vec<usize>)]) {
        let date = |path: &str| self.doc(path).date.as_str();
        let places: Vec<usize> = (0..files.len()).filter(|&at| !date(files[at].0).is_empty()).collect();
        let mut dated: Vec<(&str, Vec<usize>)> = places.iter().map(|&at| std::mem::take(&mut files[at])).collect();
        dated.sort_by(|a, b| date(a.0).cmp(date(b.0)));
        for (at, file) in places.into_iter().zip(dated) {
            files[at] = file;
        }
    }

    /// Every file whole; a file with the very text of one before it says which one, instead of saying it again.
    fn whole_store(&self) -> String {
        let say = self.lang.texts();
        let mut first_with: HashMap<&str, &str> = HashMap::new();
        self.store
            .docs
            .iter()
            .enumerate()
            .map(|(file, doc)| match first_with.get(doc.hash.as_str()) {
                Some(path) if self.options.twins && !doc.hash.is_empty() => {
                    format!("{}\n{}", header(doc), say.same_as(&format!("[{path}]")))
                }
                _ => {
                    first_with.entry(&doc.hash).or_insert(&doc.path);
                    format!("{}\n{}", header(doc), self.whole(file))
                }
            })
            .collect::<Vec<_>>()
            .join("\n\n")
    }

    /// A long file in pages, each as many of its pieces, in order, as fit in the budget.
    fn pages(&self, own: &[usize]) -> Vec<Vec<usize>> {
        let mut pages = Vec::new();
        let mut page = Vec::new();
        let mut used = 0usize;
        for &at in own {
            if !page.is_empty() && used.saturating_add(self.cost(at)) > self.options.budget {
                pages.push(std::mem::take(&mut page));
                used = 0;
            }
            page.push(at);
            used += self.cost(at);
        }
        if !page.is_empty() {
            pages.push(page);
        }
        pages
    }
}

/// A file's first line: its path, the day it was last written when that is known, and its note.
impl FileTexts for Rein {
    fn path(&self, file: usize) -> &str {
        &self.store.docs[file].path
    }
    fn whole(&self, file: usize) -> Cow<'_, str> {
        self.shelf.whole(file)
    }
    fn span(&self, file: usize, from: usize, to: usize) -> Cow<'_, str> {
        self.shelf.span(file, from, to)
    }
}

/// What each of the store's voices weighs, by its number (0: no voice, which weighs 1): the weight the task gives its
/// name, or 1. Empty when no voice weighs other than 1, so a task that weighs none reads no voice.
fn weights_of(voices: &[String], weighed: &[(String, f64)]) -> Vec<f64> {
    let weights: Vec<f64> = std::iter::once(1.0)
        .chain(
            voices
                .iter()
                .map(|voice| weighed.iter().find(|(name, _)| name == voice).map_or(1.0, |&(_, weight)| weight)),
        )
        .collect();
    if weights.iter().all(|&weight| (weight - 1.0).abs() < f64::EPSILON) { Vec::new() } else { weights }
}

fn header(doc: &Doc) -> String {
    if doc.date.is_empty() {
        format!("[{}] {}", doc.path, doc.note)
    } else {
        format!("[{}] ({}) {}", doc.path, doc.date, doc.note)
    }
}

/// `[path]`s for a line, the first [`TWINS_NAMED`] of them, and how many more.
fn listed(paths: &[&str]) -> String {
    let mut named: Vec<String> = paths.iter().take(TWINS_NAMED).map(|path| format!("[{path}]")).collect();
    if paths.len() > TWINS_NAMED {
        named.push(format!("+{}", paths.len() - TWINS_NAMED));
    }
    named.join(" ")
}

/// What a pick took: its pieces, best first, and its twins, each with the piece whose very text it is; how many files
/// say every word of the request (and whether there are more than were counted); and the words read in place of others.
#[derive(Default)]
struct Picked {
    chosen: Vec<usize>,
    twins: Vec<(usize, usize)>,
    alike: (usize, bool),
    mended: Vec<Mended>,
}

impl Picked {
    /// Every piece the task is told of: a twin was told too, by its path.
    fn all(&self) -> impl Iterator<Item = usize> + '_ {
        self.chosen.iter().copied().chain(self.twins.iter().map(|&(twin, _)| twin))
    }

    fn is_empty(&self) -> bool {
        self.chosen.is_empty() && self.twins.is_empty()
    }
}

/// What a pick has taken so far, within its budget and its most pieces.
struct Taking<'a> {
    rein: &'a Rein,
    within: usize,
    cap: Option<usize>,
    around: usize,
    skip: &'a HashSet<usize>,
    chosen: Vec<usize>,
    taken: HashSet<usize>,
    used: usize,
    /// The pieces taken, and the ones in `skip`, by what they cost: a piece's twin costs what it costs, so a piece is
    /// only read against the few of its cost. Each one's text is read the first time it is compared, and kept.
    held: HashMap<usize, Vec<(usize, OnceCell<String>)>>,
    twins: Vec<(usize, usize)>,
}

impl<'a> Taking<'a> {
    fn new(rein: &'a Rein, within: usize, cap: Option<usize>, around: usize, skip: &'a HashSet<usize>) -> Self {
        let mut held: HashMap<usize, Vec<(usize, OnceCell<String>)>> = HashMap::new();
        for &at in skip {
            held.entry(rein.cost(at)).or_default().push((at, OnceCell::new()));
        }
        // the first of equal pieces is the one a twin of them is said to be, whatever order the set is in
        for list in held.values_mut() {
            list.sort_unstable_by_key(|&(at, _)| at);
        }
        Self {
            rein,
            within,
            cap,
            around,
            skip,
            chosen: Vec::new(),
            taken: HashSet::new(),
            used: 0,
            held,
            twins: Vec::new(),
        }
    }

    fn picked(self) -> Picked {
        Picked { chosen: self.chosen, twins: self.twins, ..Picked::default() }
    }

    fn full(&self) -> bool {
        self.cap.is_some_and(|most| self.chosen.len() >= most)
    }

    /// The piece taken or in `skip` whose very text this one is, if there is one.
    fn repeats(&self, at: usize) -> Option<usize> {
        if !self.rein.options.twins {
            return None;
        }
        let held = self.held.get(&self.rein.cost(at))?;
        let (pieces, rein) = (&self.rein.pieces, self.rein);
        let text = pieces.text(rein, at);
        held.iter()
            .find(|(other, said)| said.get_or_init(|| pieces.text(rein, *other).trim().to_owned()) == text.trim())
            .map(|&(other, _)| other)
    }

    fn take(&mut self, at: usize) {
        let cost = self.rein.cost(at);
        self.chosen.push(at);
        self.taken.insert(at);
        self.used += cost;
        self.held.entry(cost).or_default().push((at, OnceCell::new()));
    }

    /// A twin is told by its path alone, for what the path costs, when that fits.
    fn twin(&mut self, at: usize, original: usize) {
        let cost = tokens_of(self.rein.pieces.path(self.rein, at)) + 2;
        if self.used.saturating_add(cost) <= self.within {
            self.taken.insert(at);
            self.twins.push((at, original));
            self.used += cost;
        }
    }

    /// The next piece of the ranking: taken if it is new and fits, with its neighbours while they fit. False once the
    /// most pieces are taken, when nothing else will be.
    fn offer(&mut self, at: usize) -> bool {
        if self.full() {
            return false;
        }
        let rein = self.rein;
        let cost = |at: usize| rein.cost(at);
        if self.taken.contains(&at) {
            return true;
        }
        if let Some(original) = self.repeats(at) {
            self.twin(at, original);
            return true;
        }
        if self.used.saturating_add(cost(at)) > self.within {
            return true;
        }
        self.take(at);
        for near in self.rein.neighbours(at, self.around) {
            if self.full() {
                break;
            }
            if self.taken.contains(&near) || self.skip.contains(&near) {
                continue;
            }
            if let Some(original) = self.repeats(near) {
                self.twin(near, original);
            } else if self.used.saturating_add(cost(near)) <= self.within {
                self.take(near);
            }
        }
        true
    }
}

/// One file's hits while a ranking is spread out: each with its place in the ranking, the next to take, and what its
/// score is multiplied by now.
struct Lane {
    hits: Vec<(usize, Hit)>,
    next: usize,
    factor: f64,
}

/// A file's next piece: its value now, and its place in the ranking, which settles a tie (the one ranked first).
struct Head {
    value: f64,
    at: usize,
    lane: usize,
}

impl Ord for Head {
    fn cmp(&self, other: &Self) -> Ordering {
        self.value.total_cmp(&other.value).then_with(|| other.at.cmp(&self.at))
    }
}

impl PartialOrd for Head {
    fn partial_cmp(&self, other: &Self) -> Option<Ordering> {
        Some(self.cmp(other))
    }
}

impl PartialEq for Head {
    fn eq(&self, other: &Self) -> bool {
        self.cmp(other) == Ordering::Equal
    }
}

impl Eq for Head {}

fn prefix(store: &Store, options: &Options, say: &Texts) -> String {
    let rules = if store.rules.is_empty() {
        String::new()
    } else {
        let lines = store.rules.iter().enumerate().map(|(at, rule)| {
            if options.rules_by_number { format!("{}. {}", at + 1, rule.text) } else { format!("- {}", rule.text) }
        });
        std::iter::once(say.rules.to_owned()).chain(lines).collect::<Vec<_>>().join("\n")
    };
    let more = if options.list_paths {
        say.paths(&store.docs.iter().map(|doc| doc.path.as_str()).collect::<Vec<_>>().join(", "))
    } else if options.one_tool {
        say.more_one.to_owned()
    } else {
        say.more.to_owned()
    };
    [options.purpose.clone(), rules, more].into_iter().filter(|part| !part.is_empty()).collect::<Vec<_>>().join("\n\n")
}

/// The context of one task. It remembers which rules it already recalled, so each is recalled once, and which pieces
/// it was shown, so that searching again brings what it does not have yet.
pub struct Context<'r> {
    rein: &'r Rein,
    recalled: HashSet<String>,
    shown: HashSet<usize>,
    pub first: String,
    /// Whether the whole store was read.
    pub whole: bool,
}

impl Context<'_> {
    pub fn prefix(&self) -> &str {
        &self.rein.prefix
    }
    pub fn tools(&self) -> &[Tool] {
        &self.rein.tools
    }

    /// The rules this task already recalled, in order, to [`Rein::resume`] it later.
    pub fn recalled(&self) -> Vec<String> {
        let mut recalled: Vec<String> = self.recalled.iter().cloned().collect();
        recalled.sort();
        recalled
    }

    /// The pieces this task was shown, by id, to [`Context::with_shown`] it later.
    pub fn shown(&self) -> Vec<String> {
        let mut shown: Vec<String> = self.shown.iter().map(|&at| self.rein.pieces.id(self.rein, at)).collect();
        shown.sort();
        shown
    }

    /// The task as it was: these pieces, by id as [`Context::shown`] gave them, were already shown. An id the store no
    /// longer has is left out.
    #[must_use]
    pub fn with_shown(mut self, shown: impl IntoIterator<Item = String>) -> Self {
        self.shown.extend(shown.into_iter().filter_map(|id| self.rein.piece_by_id(&id)));
        self
    }

    /// Answers a call to one of Rein's tools; `None` for a tool that is not Rein's.
    pub fn run(&mut self, name: &str, input: &Value) -> Option<String> {
        match name {
            "knowledge" if truthy(input.get("path")) => Some(self.read(input)),
            "knowledge" => {
                let query = text_of(input.get("query")).or_else(|| text_of(input.get("contains"))).unwrap_or_default();
                Some(self.search(&query))
            }
            "search_knowledge" => Some(self.search(&text_of(input.get("query")).unwrap_or_default())),
            "read_knowledge" => Some(self.read(input)),
            _ => None,
        }
    }

    /// Recalls the rules that a result of one of the app's own tools touches.
    pub fn with_rules(&mut self, text: &str) -> String {
        format!("{text}{}", self.recall(text))
    }

    fn search(&mut self, query: &str) -> String {
        let rein = self.rein;
        let say = rein.lang.texts();
        let hits = rein.pick(query, rein.options.budget, None, &self.shown);
        self.shown.extend(hits.all());
        let text = if !hits.is_empty() {
            let found = rein.grouped(&hits.chosen, &hits.twins, query);
            let told = rein.told(&hits);
            if told.is_empty() { found } else { format!("{}\n\n{found}", told.trim_start()) }
        } else if rein.index.matches(query).any(|at| self.shown.contains(&at)) {
            say.already.to_owned()
        } else {
            say.nothing.to_owned()
        };
        self.with_rules(&text)
    }

    fn read(&mut self, input: &Value) -> String {
        let rein = self.rein;
        let say = rein.lang.texts();
        let wanted = text_of(input.get("path")).unwrap_or_default();
        let file =
            rein.file_named(&wanted).or_else(|| rein.store.docs.iter().position(|doc| doc.path.contains(&wanted)));
        let Some(file) = file else { return say.no_file(&wanted) };
        let doc = &rein.store.docs[file];
        let own: Vec<usize> = (0..rein.pieces.len()).filter(|&at| rein.pieces.path(rein, at) == doc.path).collect();
        let nothing = HashSet::new();
        let text = if truthy(input.get("contains")) {
            let wanted = text_of(input.get("contains")).unwrap_or_default();
            let hits = rein.pick(&wanted, rein.options.budget, Some(&own), &nothing);
            self.shown.extend(hits.all());
            if hits.is_empty() { say.no_part(&doc.path) } else { rein.grouped(&hits.chosen, &hits.twins, "") }
        } else {
            // read whole only here: on disk it is the one read of every byte of the file
            let whole = rein.whole(file);
            if tokens_of(&whole) <= rein.options.budget {
                self.shown.extend(own.iter().copied());
                format!("{}\n{whole}", header(doc))
            } else {
                let pages = rein.pages(&own);
                let at = page_of(input.get("page")).clamp(1, pages.len().max(1));
                self.shown.extend(pages[at - 1].iter().copied());
                format!("{}\n{}", say.page(&doc.path, at, pages.len()), rein.grouped(&pages[at - 1], &[], ""))
            }
        };
        self.with_rules(&text)
    }

    fn recall(&mut self, text: &str) -> String {
        let rein = self.rein;
        let present: HashSet<String> = words(text).into_iter().collect();
        let due: Vec<&crate::store::Rule> = rein
            .store
            .rules
            .iter()
            .filter(|rule| {
                !rule.always
                    && !self.recalled.contains(&rule.id)
                    && rule.topics.iter().any(|topic| words(topic).iter().any(|word| present.contains(word)))
            })
            .collect();
        if due.is_empty() {
            return String::new();
        }
        for rule in &due {
            self.recalled.insert(rule.id.clone());
        }
        let say = rein.lang.texts();
        if rein.options.rules_by_number {
            format!("\n\n{}", say.recall_numbers(&due.iter().map(|rule| rein.numbers[&rule.id]).collect::<Vec<_>>()))
        } else {
            format!("\n\n{} {}", say.recall, due.iter().map(|rule| rule.text.as_str()).collect::<Vec<_>>().join(" "))
        }
    }
}

fn truthy(value: Option<&Value>) -> bool {
    match value {
        None | Some(Value::Null | Value::Bool(false)) => false,
        Some(Value::String(text)) => !text.is_empty(),
        Some(Value::Number(number)) => number.as_f64().is_some_and(|n| n != 0.0),
        Some(_) => true,
    }
}

fn text_of(value: Option<&Value>) -> Option<String> {
    match value? {
        Value::Null => None,
        Value::String(text) => Some(text.clone()),
        other => Some(other.to_string()),
    }
}

#[allow(clippy::cast_possible_truncation, clippy::cast_sign_loss, reason = "a page number, at least 1")]
fn page_of(value: Option<&Value>) -> usize {
    let number = match value {
        Some(Value::Number(number)) => number.as_f64().unwrap_or(0.0),
        Some(Value::String(text)) => text.trim().parse().unwrap_or(0.0),
        Some(Value::Bool(true)) => 1.0,
        _ => 0.0,
    };
    if number >= 1.0 { number.floor() as usize } else { 1 }
}
