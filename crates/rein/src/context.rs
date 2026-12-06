//! The context of one task: a fixed prefix (purpose and every rule) that a cache keeps between tasks; then, within a
//! budget of tokens, everything when everything fits, or else the pieces most like the request, grouped by file under
//! the file's note and in the file's own order; the rules those pieces touch; what is true today of the subject; and
//! a tool to search or read more, page by page.

use crate::chunk::Piece;
use crate::index::Index;
use crate::lang::{Lang, Texts};
use crate::memory::Memory;
use crate::search::{Bm25, Hit};
use crate::store::{Doc, Store};
use crate::tables::trim_rows;
use crate::text::{tokens_of, words};
use crate::tools::{self, Tool};
use serde_json::Value;
use std::cmp::Ordering;
use std::collections::{BinaryHeap, HashMap, HashSet};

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

/// A piece found by [`Rein::search`].
#[derive(Clone, Debug)]
pub struct Found<'r> {
    pub piece: &'r Piece,
    pub note: &'r str,
    pub score: f64,
}

/// One Rein over one compiled store. Build it once; build a [`Context`] per task.
pub struct Rein {
    store: Store,
    options: Options,
    lang: Lang,
    pieces: Vec<Piece>,
    cost: Vec<usize>,
    index: Bm25,
    by_path: HashMap<String, usize>,
    by_id: HashMap<String, usize>,
    /// Each piece's file, by its place in the store.
    file_of: Vec<usize>,
    numbers: HashMap<String, usize>,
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
    pub fn with_index(store: Store, index: Index, options: Options) -> Self {
        let index = if index.fits(&store) { index } else { Index::build(&store) };
        let Index { pieces, cost, search, everything, .. } = index;
        let lang = Lang::from_code(&store.lang);
        let say = lang.texts();
        let by_path: HashMap<String, usize> =
            store.docs.iter().enumerate().map(|(at, doc)| (doc.path.clone(), at)).collect();
        let by_id = pieces.iter().enumerate().map(|(at, piece)| (piece.id.clone(), at)).collect();
        let file_of = pieces.iter().map(|piece| by_path[&piece.path]).collect();
        let numbers = store.rules.iter().enumerate().map(|(at, rule)| (rule.id.clone(), at + 1)).collect();
        let prefix = prefix(&store, &options, say);
        let mut tools =
            if options.one_tool { tools::knowledge(say) } else { tools::search_and_read(say, options.compact_tools) };
        tools.extend(options.extra_tools.iter().cloned());
        Self {
            store,
            options,
            lang,
            pieces,
            cost,
            index: search,
            by_path,
            by_id,
            file_of,
            numbers,
            everything,
            prefix,
            tools,
        }
    }

    pub fn store(&self) -> &Store {
        &self.store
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

    /// The pieces most like a query, best first.
    pub fn search(&self, query: &str, limit: usize) -> Vec<Found<'_>> {
        self.index
            .rank(query, limit)
            .into_iter()
            .map(|hit| {
                let piece = &self.pieces[hit.index];
                Found { piece, note: &self.doc(&piece.path).note, score: hit.score }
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
        let first: Vec<usize> = if context.whole {
            (0..self.pieces.len()).collect()
        } else {
            self.pick(query, self.options.budget, None, &context.shown)
        };
        context.shown.extend(first.iter().copied());
        let found = if context.whole { self.whole_store() } else { self.grouped(&first, query) };
        let mut parts = Vec::new();
        if !found.is_empty() {
            let title = if context.whole { say.everything } else { say.pieces };
            let recalled = context.recall(&found);
            parts.push(format!("{title}\n\n{found}{recalled}"));
        }
        if let (Some(subject), Some(memory)) = (request.subject, request.memory) {
            parts.push(memory.recall(subject, self.lang));
        }
        parts.push(request.now.unwrap_or_default().to_owned());
        parts.push(request.request.to_owned());
        context.first = parts.into_iter().filter(|part| !part.is_empty()).collect::<Vec<_>>().join("\n\n");
        context
    }

    fn doc(&self, path: &str) -> &Doc {
        &self.store.docs[self.by_path[path]]
    }

    /// The best pieces for a query that fit in `within` tokens, spread over the files; a piece too big for what is
    /// left is skipped, and so is one in `skip`. `among` limits the search to some pieces.
    fn pick(&self, query: &str, within: usize, among: Option<&[usize]>, skip: &HashSet<usize>) -> Vec<usize> {
        let ranked: Vec<Hit> = match among {
            None => self.index.rank(query, usize::MAX),
            Some(subset) => {
                let local =
                    Bm25::new(subset.iter().map(|&at| format!("{} {}", self.pieces[at].heading, self.pieces[at].text)));
                local.rank(query, usize::MAX).into_iter().map(|hit| Hit { index: subset[hit.index], ..hit }).collect()
            }
        };
        let ranked = self.spread_out(ranked.into_iter().filter(|hit| !skip.contains(&hit.index)).collect());
        let cap = self.options.pieces.filter(|&most| most > 0);
        let around = if among.is_none() { self.options.around } else { 0 };
        let mut chosen = Vec::new();
        let mut taken = HashSet::new();
        let mut used = 0usize;
        for at in ranked {
            if cap.is_some_and(|most| chosen.len() >= most) {
                break;
            }
            if taken.contains(&at) || used.saturating_add(self.cost[at]) > within {
                continue;
            }
            chosen.push(at);
            taken.insert(at);
            used += self.cost[at];
            for near in self.neighbours(at, around) {
                if cap.is_some_and(|most| chosen.len() >= most) {
                    break;
                }
                if !taken.contains(&near) && !skip.contains(&near) && used.saturating_add(self.cost[near]) <= within {
                    chosen.push(near);
                    taken.insert(near);
                    used += self.cost[near];
                }
            }
        }
        chosen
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
            let file = self.file_of[hit.index];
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
        let path = &self.pieces[at].path;
        let same = |near: usize| self.pieces.get(near).is_some_and(|piece| piece.path == *path);
        (1..=distance)
            .flat_map(|step| [at.checked_add(step), at.checked_sub(step)])
            .flatten()
            .filter(|&near| same(near))
            .collect()
    }

    /// Pieces grouped by file, the file with the best piece first, and inside each file in the file's own order.
    fn grouped(&self, found: &[usize], query: &str) -> String {
        let mut files: Vec<(&str, Vec<&Piece>)> = Vec::new();
        for &at in found {
            let piece = &self.pieces[at];
            match files.iter_mut().find(|(path, _)| *path == piece.path) {
                Some((_, list)) => list.push(piece),
                None => files.push((&piece.path, vec![piece])),
            }
        }
        let say = self.lang.texts();
        files
            .into_iter()
            .map(|(path, mut list)| {
                list.sort_by_key(|piece| piece.index);
                let shown = list
                    .iter()
                    .map(|piece| {
                        let text = if self.options.trim_tables && !query.is_empty() {
                            trim_rows(&piece.text, query, path, say)
                        } else {
                            piece.text.clone()
                        };
                        format!("› {text}")
                    })
                    .collect::<Vec<_>>()
                    .join("\n");
                format!("[{path}] {}\n{shown}", self.doc(path).note)
            })
            .collect::<Vec<_>>()
            .join("\n\n")
    }

    fn whole_store(&self) -> String {
        self.store
            .docs
            .iter()
            .map(|doc| format!("[{}] {}\n{}", doc.path, doc.note, doc.text))
            .collect::<Vec<_>>()
            .join("\n\n")
    }

    /// A long file in pages, each as many of its pieces, in order, as fit in the budget.
    fn pages(&self, own: &[usize]) -> Vec<Vec<usize>> {
        let mut pages = Vec::new();
        let mut page = Vec::new();
        let mut used = 0usize;
        for &at in own {
            if !page.is_empty() && used.saturating_add(self.cost[at]) > self.options.budget {
                pages.push(std::mem::take(&mut page));
                used = 0;
            }
            page.push(at);
            used += self.cost[at];
        }
        if !page.is_empty() {
            pages.push(page);
        }
        pages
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
        let mut shown: Vec<String> = self.shown.iter().map(|&at| self.rein.pieces[at].id.clone()).collect();
        shown.sort();
        shown
    }

    /// The task as it was: these pieces, by id as [`Context::shown`] gave them, were already shown. An id the store no
    /// longer has is left out.
    #[must_use]
    pub fn with_shown(mut self, shown: impl IntoIterator<Item = String>) -> Self {
        self.shown.extend(shown.into_iter().filter_map(|id| self.rein.by_id.get(&id).copied()));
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
        self.shown.extend(hits.iter().copied());
        let text = if !hits.is_empty() {
            rein.grouped(&hits, query)
        } else if rein.index.rank(query, usize::MAX).iter().any(|hit| self.shown.contains(&hit.index)) {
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
        let doc = rein
            .by_path
            .get(&wanted)
            .map(|&at| &rein.store.docs[at])
            .or_else(|| rein.store.docs.iter().find(|doc| doc.path.contains(&wanted)));
        let Some(doc) = doc else { return say.no_file(&wanted) };
        let own: Vec<usize> =
            rein.pieces.iter().enumerate().filter(|(_, piece)| piece.path == doc.path).map(|(at, _)| at).collect();
        let nothing = HashSet::new();
        let text = if truthy(input.get("contains")) {
            let wanted = text_of(input.get("contains")).unwrap_or_default();
            let hits = rein.pick(&wanted, rein.options.budget, Some(&own), &nothing);
            self.shown.extend(hits.iter().copied());
            if hits.is_empty() { say.no_part(&doc.path) } else { rein.grouped(&hits, "") }
        } else if tokens_of(&doc.text) <= rein.options.budget {
            self.shown.extend(own.iter().copied());
            format!("[{}] {}\n{}", doc.path, doc.note, doc.text)
        } else {
            let pages = rein.pages(&own);
            let at = page_of(input.get("page")).clamp(1, pages.len().max(1));
            self.shown.extend(pages[at - 1].iter().copied());
            format!("{}\n{}", say.page(&doc.path, at, pages.len()), rein.grouped(&pages[at - 1], ""))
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
