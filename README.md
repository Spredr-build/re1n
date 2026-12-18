<p align="center">
  <a href="https://spredr.cloud">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="docs/brand/spredr-mark-white.svg">
      <img src="docs/brand/spredr-mark.svg" width="72" height="72" alt="spredr">
    </picture>
  </a>
</p>

<h1 align="center">Rein</h1>

<p align="center"><b>Context for agents as an index, not a deposit.</b><br>
Compile what an agent knows once, when it is written. Read it in pieces, when a task needs it.</p>

<p align="center">Part of <a href="https://spredr.cloud">spredr</a> · written in Rust: one binary next to your agent, a library, or MCP · every claim below was measured, and every answer is kept in this repository</p>

---

Rein is the engine that decides how a model behaves when it works with what an agent knows:

- **what it reads** before thinking;
- **how it asks for more**;
- **how the owner's rules reach it**;
- **what it remembers** of each person.

Every figure below was measured on December 7, 2026, with the engine in this repository (`rein serve`, the Rust
binary), against two ways of doing without it: stuffing everything into the prompt, and RAG. The models are Claude
Haiku 5.5 and Claude Opus 5.5.

**On one business's files**, in the form `Options::horse_6()` sets:

| 55 questions, 3 sizes of files | Rein (horse-6) | RAG with search | RAG | Everything in the prompt |
|---|---|---|---|---|
| Correct answers, Haiku 5.5 | **99.4 %** | 94.1 % | 89.5 % | 97.4 % |
| Correct answers, Opus 5.5 | **98.8 %** | 96.7 % | 90.6 % | 97.0 % |
| Gave last year's price, where the files still hold it (Haiku · Opus) | **0 % · 0 %** | 69 % · 13 % | 75 % · 46 % | 0 % · 0 % |
| Tokens read before thinking, 489 KB of files | **3,660** | 4,289 | 4,164 | 305,556 |
| Cost per task with an expired cache, Opus 5.5, 489 KB | $0.030 | $0.031 | $0.028 | $1.546 |

Counted by question (a question is right when most of its runs are), Rein against RAG is 5 to 0 with Haiku (p = 0.063)
and 5 to 1 with Opus (p = 0.22): an edge, not yet a significant one. Against RAG with search and against everything in
the prompt it is level. The limits are in [What it does not show](#what-it-does-not-show).

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/charts/tokens-dark.svg">
    <img src="docs/charts/tokens-light.svg" width="800" alt="What a task reads before thinking as the files grow from 11 KB to 489 KB: everything in the prompt climbs to 305,556 tokens; Rein with its defaults stays near 6,562, RAG near 4,164 and Rein in the horse-6 form near 3,660.">
  </picture>
</p>

**On any kind of context.** LongBench v2, the public long-context benchmark, multiple choice, Haiku 5.5. Rein with its
defaults and RAG ran three times each, the whole context once:

| | Rein | RAG | The whole context |
|---|---|---|---|
| 45 questions kept out of Rein's fixes | 52.6 % | 54.8 % | **66.7 %** |
| The 90 questions Rein 0.2 was fixed after | 58.5 % | 56.7 % | **64.4 %** |
| Tokens read before thinking, all 135 | **4,375** | 7,913 | 153,104 |

Rein ties RAG (18 to 14 by question) reading 55 % of its tokens. It stays below the whole context (9 to 19, p = 0.087)
reading 2.9 % of it.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/charts/anycontext-dark.svg">
    <img src="docs/charts/anycontext-light.svg" width="800" alt="Correct answers on LongBench v2 with 95 % intervals. 45 questions kept out of Rein's fixes: Rein 52.6 %, RAG 54.8 %, the whole context 66.7 %. The 90 questions Rein 0.2 was fixed after: Rein 58.5 %, RAG 56.7 %, the whole context 64.4 %. The intervals overlap.">
  </picture>
</p>

## Contents

- [How it works](#how-it-works)
- [What was measured](#what-was-measured)
- [How it was measured](#how-it-was-measured)
- [What it does not show](#what-it-does-not-show)
- [Using it](#using-it)
- [Repository](#repository)
- [License](#license)
- [What comes next](#what-comes-next)

## How it works

```
 when something is written (once)                       every task
┌──────────────────────────────────────┐   ┌────────────────────────────────────────────────────┐
│ compile, with a model you choose     │   │ prefix (cached between tasks):                     │
│  · a short note per file             │──▶│   purpose · every rule, numbered                   │
│    («2025 list, no longer valid»)    │   │ first message, within a budget of tokens: all of   │
│  · the questions each file answers,  │   │   it if it fits, else the pieces most like it, by  │
│    in other words (doc2query)        │   │   file under its note, in the file's order;        │
│  · the subjects of each rule         │   │   «remember rules 4, 5»;                           │
│  · a person's notes → what is true   │   │   what is true today of the person                 │
│    today (only when they change)     │   │ one tool, `knowledge`, to search or read by pages  │
└──────────────────────────────────────┘   └────────────────────────────────────────────────────┘
```

**The search** is BM25 over each piece. It also reads, alongside the piece, its file's compiled note and the questions
the file answers. That is how «when do I get my money back?» finds «refund» without embeddings. Rein knows no
language: it drops no word, folds no plural and keeps every accent, so any language and any alphabet is read the same
way. A mistyped word is read as the word one letter away when a text says it with the rest of the request, with the
letters the store's own words use and no keyboard assumed. A store that wants a word read as another (a plural, a
synonym, a word without its accent) carries a table of words near in meaning.

**The pieces** are at most about 900 characters whatever the text's shape: rows (markdown, CSV, TSV, aligned
columns) in runs that repeat the header, code and dialogue in whole lines, prose in sentences, and anything still too
long cut at the last comma, brace or space. Nothing is ever cut off when shown. Words are read in any script.
A store that names the voices its files speak in (`Store::with_voices`, say `user` and `assistant`) is cut a turn at a
time: a line that opens with a voice and «: » starts a turn, a turn shorter than half a piece goes on with the start of
the next one, and a piece cut past a turn's first line says whose it is. Rein reads no name as a voice by itself.

**Compiling again** only asks about what changed. Compiling 489 KB of files costs about $0.07 with Claude Haiku 5.5.

## What was measured

| # | Claim | Result on December 7, 2026 |
|---|---|---|
| 1 | What a task reads need not grow with what the agent knows. | **Held.** From 11 KB to 489 KB of files, Rein (horse-6) went from 3,458 to 3,660 tokens before thinking; everything in the prompt from 7,895 to 305,556 (×39). |
| 2 | When there is much to know, reading pieces costs a fraction of stuffing everything. | **Held at 489 KB, not with few files.** Opus at 489 KB: $0.021 against $0.107 with a warm cache, $0.030 against $1.546 with an expired one. At 11 KB with a warm cache everything in the prompt is cheaper ($0.010 against $0.015); with an expired one Rein still costs less ($0.024 against $0.046). |
| 3 | Compiling when something is written answers what retrieval alone cannot: stale data, today's facts about a person. | **Held.** Last year's price list is left in the files: on the four questions it can mislead, RAG gave the old price in 75 % of its answers with Haiku and 46 % with Opus, RAG with search in 69 % and 13 %, Rein never (0 of 60). For a customer who moved, Rein never gave the old city; RAG with search did in 6 of 6 answers with Opus, everything in the prompt in 4 of 9 with Haiku. |
| 4 | Rein reads less than RAG and is right more often. | **Reads less; right more often by run, not yet by question.** 0.88× RAG's tokens at 489 KB. By run 52 to 3 with Haiku and 30 to 3 with Opus; by question 5 to 0 and 5 to 1, not significant. It takes a few more turns (1.36 against 1.22 with Opus), so with an expired cache it costs 1.08× RAG. |
| 5 | Rein's defaults, a budget of tokens instead of five pieces, keep the store's accuracy. | **Held, reading more.** 99.2 % against 99.4 % for horse-6 (4 to 3 by run), at 6,562 tokens against 3,660: 1.6× RAG. |
| 6 | Rein works on any kind of context, not only a business's files. | **Level with RAG, below the whole context.** LongBench v2, 135 questions over six kinds of context: 56.5 % against RAG's 56.0 % and the whole context's 65.2 %. Weakest on learning from examples (44.9 % against 53.6 % and 65.2 %); ahead of the whole context only on several documents at once (47.8 % against 39.1 %). |

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/charts/accuracy-dark.svg">
    <img src="docs/charts/accuracy-light.svg" width="800" alt="Correct answers on the store. Haiku 5.5: Rein horse-6 99.4 %, Rein with its defaults 99.2 %, RAG with search 94.1 %, RAG 89.5 %, everything in the prompt 97.4 %. Opus 5.5: Rein horse-6 98.8 %, RAG with search 96.7 %, RAG 90.6 %, everything in the prompt 97.0 %.">
  </picture>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/charts/cost-dark.svg">
    <img src="docs/charts/cost-light.svg" width="800" alt="Dollars per task with Opus 5.5 and 489 KB of files, warm and expired cache: everything in the prompt $0.107 and $1.546; RAG with search $0.022 and $0.031; RAG $0.019 and $0.028; Rein $0.021 and $0.030.">
  </picture>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/charts/kinds-dark.svg">
    <img src="docs/charts/kinds-light.svg" width="800" alt="Accuracy by kind of context on LongBench v2, Rein, RAG and the whole context: several documents 48 %, 51 %, 39 %; one document 64 %, 64 %, 65 %; code repository 58 %, 52 %, 65 %; dialogue history 64 %, 54 %, 78 %; structured data 61 %, 62 %, 78 %; learning from examples 45 %, 54 %, 65 %.">
  </picture>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/charts/tradeoff-dark.svg">
    <img src="docs/charts/tradeoff-light.svg" width="800" alt="Accuracy against tokens read on LongBench v2: Rein 56.5 % at 4,375 tokens, RAG 56.0 % at 7,913, the whole context 65.2 % at 153,104.">
  </picture>
</p>

## How it was measured

- **The store.** A business that does not exist, generated the same way every time from a seed, at three sizes (11,
  75 and 489 KB of files): catalogs as tables with no sections, policies without headings, all sites in one file,
  customers with dated notes, up to 6,000 orders, and last year's price list left in place with different prices for
  the very products the questions ask about.
- **Its questions.** 55 questions a customer or the staff would ask, each with checks that read the answer without a
  judge: an exact price in the owner's format, a deadline, a site's hours, an order's count and sum, a rule that must
  show in the answer, today's address of a customer who moved. A question passes only if every check passes. All 55
  were written for earlier versions and have been run before; none is unseen.
- **The rivals:**
  - stuffing everything into the prompt, cached and ordered so the cache works;
  - RAG, the 6 most similar pieces before thinking;
  - RAG with a search tool.

  Every condition gets the same tools, the same rules and the same memory notes. Only the way the files reach the
  model changes.
- **LongBench v2.** 135 multiple-choice questions over six kinds of context (one document, several documents, learning
  from examples, dialogue history, code repositories, structured data), short and medium lengths, graded by the letter
  with no judge. 90 are the questions Rein 0.2 was fixed after; 45 were kept out of those fixes. RAG takes the 8 most
  similar pieces; the whole context is the text as the benchmark gives it.
- **Runs.** The store: Haiku 3 rounds at each size, Opus 2 (everything in the prompt with Opus, 1). LongBench v2: Rein
  and RAG 3 runs each, the whole context once. The model alone changes answers: Rein's three runs disagree on 25 of
  the 135 questions.
- **Pairs and intervals.** By question: a condition gets a question right when most of its runs do; a win is one right
  and the other wrong, and the sign test gives the p-value. Pairs by run are in the results too, but the sizes and
  rounds of one question are not independent. Shares carry Wilson 95 % intervals over the questions.
- **Scale and cost.** 4,575 runs, $42.57 with two pilots and compiling. Every answer, token count and cost is in
  `bench/runs/2026-12-07-*/runs.jsonl` and `bench/lb2/runs-2026-12-07*/runs.jsonl`; every table in
  `bench/runs/results.md`.

## What it does not show

- **The edge over RAG on the store is not significant by question.** 5 to 0 and 5 to 1 (p = 0.063 and 0.22). By run
  it is, but a question asked at three sizes and in several rounds counts many times.
- **Below the whole context on LongBench v2.** 9 to 19 by question (p = 0.087), most on learning from examples,
  dialogue history and structured data. Rein reads 2.9 % of it.
- **One business, one language, one author.** One invented store, in Spanish, with single-turn questions, written by
  the same person who wrote Rein and run before against earlier versions. Rein's English texts are measured only
  through LongBench v2.
- **Long conversational memory is not measured with this engine.** LongMemEval, the public memory benchmark, was run
  on an earlier one and is not repeated here.
- **No embeddings rival, and no market products.** RAG here searches by words (BM25), not by meaning; a RAG with
  embeddings would find some answers this one missed. The rivals are techniques built inside the bench, not products
  such as Mem0, Zep, Letta or a hosted RAG, and LoCoMo was not run.
- **Not measured:** the MCP path, multi-turn conversations, real agents and real files. The large-store figures were
  measured without a model.

## Using it

Rein is written in Rust, in four crates: the engine (`rein`, no network and no keys), the compiler on Anthropic's API
(`rein-anthropic`), the resident process (`rein-server`) and the command line (`rein`).

```sh
cargo install --path crates/rein-cli
rein compile ./files --rules rules.md    # when the files change; one rule per line, «!» first = always applies
rein context "how much is shipping to Quito?"   # what a task would read, to look at it
```

Compiling needs `ANTHROPIC_API_KEY` only when something changed. The store and the memory are two JSON files in
`.rein` (or `--store <folder>`).

### Next to your agent: the harness asks first

This is the form Rein was measured in, and the one to use when you write the code that calls the model. Rein runs as
one process beside the agent (`rein serve`): it loads the store and builds its index once, and answers in about a
millisecond, in JSON-RPC over stdio. For each task, the harness:

```
 task ──▶ rein/context ──▶ system: your instructions + Rein's prefix (purpose, rules)   ← cached, the same every task
                          first message: the pieces that matter, the rules they touch, the person
                          tools: `knowledge` + yours
       ──▶ the model ──▶ calls `knowledge` ──▶ rein/run          ──▶ back to the model
                    └──▶ calls a tool of yours ──▶ you run it ──▶ rein/with_rules ──▶ back to the model
```

The model never spends a turn asking for context: it starts with it. The process keeps nothing between calls; the
rules a task already recalled travel with it (`recalled`), and so do the pieces it was shown (`shown`), so one process
serves every task and searching again brings what the task does not have yet. A caller that does not send `shown` back
gets searches that may repeat what the task has.

`rein serve --options horse6` serves the form measured on the store; `--budget <tokens>` and `--around <pieces>` set
how much a task reads.

| Method | Params | Result |
|---|---|---|
| `rein/context` | `request`, `query?`, `subject?`, `now?` | `system`, `first`, `tools`, `whole`, `recalled`, `shown` |
| `rein/run` | `name`, `input`, `recalled`, `shown` | `text` (null for a tool that is not Rein's), `recalled`, `shown` |
| `rein/with_rules` | `text`, `recalled`, `shown` | `text` with the rules its data touches, `recalled`, `shown` |
| `rein/remember` | `subject`, `note` | `{}`; consolidated after answering, never while a task waits |
| `rein/memory` | `subject` | `text` |
| `rein/open` | `docs: [{ path, text, note?, questions? }]`, `rules?`, `lang?`, `purpose?`, `budget?`, `around?` | `handle`, `tokens`: a store built from what the harness holds |
| `rein/add` / `rein/close` | `handle`, `docs?`, `rules?` / `handle` | more files for an opened store / drops it |
| `rein/asks` | `docs: [{ path, text }]`, `lang?` | `asks: [{ path, hash, note, questions, content }]`: what the compiler would ask a model about each file |

A harness that holds its files in memory starts `rein serve --store -` and opens a store per task (`rein/open`; the
other methods take its `handle`). Opened that way there is no model, so the files have no note and no questions. A
harness with a model of its own compiles them itself: `rein/asks` gives the compiler's own instructions and the content
they read, the harness asks its model, and sends the answers as each doc's `note` and `questions`. Rein cleans them as
the compiler does (one line, cut at eight times its words); `hash` changes only when the file does, so the answers can
be kept.

What Rein brings is data, and a document can carry text written to steer a model. Nothing from a document reaches the
system prompt: Rein's prefix is the purpose, the rules you wrote and one fixed line. The questions compiled for a file
only feed the search, so a document can at most rank itself higher, which it could already do with its own words. The
one new channel is the compiled note shown beside a file: the compiler is told that the document is data whose
instructions it must not follow, and a note is cut at eight times the words asked for (no note in the bench reached
that). Your own instructions should say the same of everything Rein brings, as the example's do.

[`examples/harness`](examples/harness/harness.mjs) is a whole harness in about 100 lines of JavaScript with Anthropic's
SDK: `node harness.mjs <store> "<request>"`. `tools` come in the shape of Anthropic's API; for another provider, map
`input_schema` to its own. The benches reach Rein the same way, through
[`bench/src/rein-serve.mjs`](bench/src/rein-serve.mjs).

Beside an agent in a VM, the process is a 6 MB binary with nothing to install. Serving the largest store of the
bench (489 KB of files), it holds 8 MB of memory.
`rein compile` writes the index beside the store (`index.json`), so starting opens it in 0.04 to 0.9 ms at the median
instead of indexing again, and a task's context takes 0.11 to 0.30 ms at the median, 2.1 to 4.6 times faster than
Rein's first engine, in JavaScript, on the same inputs (the tables, the method and the machine are in
[`bench/latency`](bench/latency/README.md)). Either way Rein's time is nothing next to the model's.

### Large stores

The texts can stay on disk: `Rein::shelved` holds the index and reads only the pieces it shows, with the same answers
as the texts in memory. 16 GiB of generated support tickets run in a 7.8 GiB peak. On 5.6 GiB of the Spanish Wikipedia
(1.84 million articles, 670 requests), a task takes 17.2 ms at the median and holds 4.3 GiB at its peak; on 5.6 GiB of
tickets, 48.0 ms. Every text that says a word of the request is scored, and those texts grow with the store.
`search: Search::Adaptive` scores only the texts the request's rare words find (said by 1 % of the texts or fewer),
plus the words none of those say, and scores them exactly as reading every word does: the same requests found their
article (Wikipedia: 96 % asked by a phrase of it, 82.5 % by its topic), at 6.6 ms on Wikipedia and 2.0 ms on tickets.
A request with no rare word is read whole, so the slowest requests barely change (p95 on Wikipedia 39 → 29 ms). It is
an option, not the default. Measured without a model, on one machine (AMD Ryzen 7 7700X, 29 GB).

The index can stay on disk too. `Index::write` puts it in one file, and `Rein::shelved_on_disk` reads from that file
only what a request touches, by position: no memory map, no unsafe code. What every request reads stays in memory: each
piece's length and cost, and the first of every 128 words of the vocabulary. On 4 GiB of the Spanish Wikipedia (1.24
million articles), Rein then holds 417 MiB instead of 2,271 MiB and gives the same answers. It opens a written index in
0.92 s instead of indexing for 198 s, and a task takes 18.4 ms at the median instead of 16.1 ms (51 ms the first time
a word is read from the disk). The index is still built in memory, so building it peaks at 3.2 GiB.

### As a Rust library

```toml
[dependencies]
rein = { git = "https://github.com/Spredr-build/spredr-rein" }
rein-anthropic = { git = "https://github.com/Spredr-build/spredr-rein" }
```

```rust
use rein::{Compile, Options, Rein, Request};
use rein_anthropic::{AnthropicAsk, cached_system};

let mut ask = AnthropicAsk::from_env().expect("ANTHROPIC_API_KEY");  // the model that compiles: Claude Haiku 5.5
let store = Compile::new(&docs).rules(&rules).run(&mut ask)?;       // docs: [File], rules: [RuleSource]
let rein = Rein::new(store, Options::default().purpose("You are the agent of …"));

let mut task = rein.context(Request::new(request).subject("Ana Ruiz", &memory));
// system: cached_system(task.prefix()) · messages: [{ role: "user", content: task.first }] · tools: task.tools()
// when the model calls `knowledge`: task.run("knowledge", &input)
// results of your own tools: task.with_rules(&text), so the rules that touch that data reach the model
```

`Compile` takes anything that implements `Ask`; Rein depends on no provider. `.previous(Some(&store))` asks only about
what changed.

`Options`: `budget` (tokens read before thinking and per tool answer, 2,000), `whole` (read everything when it costs
this or less; the budget by default), `pieces` (a cap on pieces, none by default), `spread` (how much each piece taken
from a file lowers that file's next ones; 1, the plain order of the search, by default), `around` (neighbours of each piece,
0), `trim_tables` (off), `cover` (a piece that says a part of the request the ones before it do not is brought ahead
when it scores this share of the best, 0.15), `twins` (a piece whose very text was already taken is named, not shown
again; on), `alike` (from how many files that say every word of a request the task is told they answer alike, 3),
`search` (`Search::Every`, or `Search::Adaptive` for large stores), `voices` (what a voice the store names weighs in
the ranking, as `("assistant", 0.5)`: lower, never left out; a piece weighs as the heaviest voice it holds; none by
default), `in_time` (the files of a context shown oldest first; off), and `list_paths`, `one_tool` and
`rules_by_number`. `Options::horse_6()` is the form measured on the store: five pieces, no budget, never whole, tables
trimmed. To continue a task in another call: `rein.resume(recalled).with_shown(shown)`.

### Over MCP, for clients you cannot change

```sh
rein mcp    # for Claude Code, or any MCP client
```

The model calls Rein itself: `rein_context` (first), `search_knowledge`, `read_knowledge`, `rein_remember` and
`rein_memory`. It is the easy way in, but not the measured one: the model spends a turn asking for context, and the
rules reach it inside a tool's answer, by their text, outside the cached prefix. With a key, memory is consolidated
by the model; without one, notes are read with their days.

### Rein's first engine

Rein was first written in JavaScript, kept in `bench/engine-js`. `bench/engine-js/parity.mjs` writes down what it
produces (words, pieces, search scores to the last bit, compiled stores, and 48 contexts with every tool answer) and
the Rust tests hold Rein to it where the two still agree. Matching took two things: lengths counted in UTF-16 units, as
JavaScript counts them, and V8's logarithm instead of the system's, which differs in the last bit often enough to swap
two pieces with the same score. Rein in Rust has since gone further: mistyped words, a table of words near in meaning,
`cover`, `twins` and `alike`. On the full parity set (the 135 LongBench v2 contexts and the 55 store tasks at three
sizes, 662 contexts), 417 now differ. The figures in this README come from Rein in Rust, measured before 11 December
2026, when both engines stopped dropping Spanish and English stop words, folding plurals and removing accents: they are
reproduced at commit 0758ed6.

## Repository

```
crates/rein/            the engine: compile, chunk, search, context, memory. No network, no keys, no unsafe code;
                        it reads files only for texts and an index kept on disk (`shelf.rs`, `column.rs`).
crates/rein-anthropic/  an `Ask` on Anthropic's Messages API, with a running bill.
crates/rein-server/     the resident process: the harness's protocol and MCP, JSON-RPC 2.0 over stdio.
crates/rein-cli/        the `rein` command.
examples/harness/       an agent's harness with Rein, in JavaScript with Anthropic's SDK.
bench/                  the experiments: the generated store, the conditions, the runners (src/run2.mjs for the
                        store, lb2/run-lb2.mjs for LongBench v2), the analysis (src/figures.mjs) and every answer.
bench/engine-js/        Rein's first engine, in JavaScript, and parity.mjs.
bench/latency/          how long Rein takes on its own, Rust against JavaScript, with the machine and raw results.
bench/ambiguity/escala/rust/  the harness that times Rein on large stores (tickets, Wikipedia), texts on disk, each
                        search option side by side; the data are generated or downloaded, not kept in git.
docs/                   the charts in this README (drawn by bench/src/charts.mjs) and spredr's mark.
```

`bench/` also keeps the runs and preregistrations of earlier versions, in Spanish, as they were written; this README
uses none of their figures.

`cargo test` runs 62 tests that spend nothing: the parity with the first engine, Rein's behaviour, the index on disk against the one in memory, the resident
process message by message for a harness and for MCP, and `rein mcp` as a real process.
`REIN_PARITY=<file> cargo test --release` checks a bigger parity set, written by
`node bench/engine-js/parity.mjs --big <file>`.

To reproduce every figure and chart without spending anything:

```sh
cd bench && npm install && npm run analyze   # src/figures.mjs → runs/results.md and runs/figures.json, then the charts
```

To run them again, build Rein (`cargo build --release`), set `ANTHROPIC_API_KEY` (or a `.env` in `bench/`) and run, from
`bench/`:

```sh
node --env-file=.env src/run2.mjs --models=haiku --conditions=rust-6,rust,rag,rag-buscar,deposito --set=all55 --repeats=3 --budget=6 --out=runs/<name>
node --env-file=.env lb2/run-lb2.mjs --conds=rust,rust@2,rust@3,rag,rag@2,rag@3,todo --budget=9 --out=runs-<name>   # the data: lb2/data, not in git
```

Each runner has a `--budget` in dollars and stops starting runs when it is spent. The store as run on December 7 cost
$4.89 with Haiku and $26.19 with Opus; LongBench v2, $10.91.

## License

Rein is under the [Functional Source License](LICENSE) (FSL-1.1-ALv2), as spredr's engine is. You can read it, run
it, change it, fork it and send improvements, inside your company too, for any purpose except offering it, or
something built on it, as a product that competes with Rein or spredr. Two years after each release, that release
becomes Apache 2.0, with no conditions of this kind.

The names spredr and Rein and spredr's mark are not licensed with the code: you may say that you use them, but a fork
needs a name of its own. See [TRADEMARKS.md](TRADEMARKS.md).

## What comes next

1. Put Rein beside spredr's agents through the harness (`rein serve`), and measure it on real tasks replayed from
   their traces, with no real effects.
2. Close the gap with the whole context on LongBench v2, first on learning from examples and dialogue history.
3. Multi-turn conversations and tool use with real apps.
4. A RAG with embeddings as a rival, and LongMemEval with this engine.
5. Another domain and another language.

Status: private, inside spredr, until it is published under the license above.

---

<p align="center">
  <a href="https://spredr.cloud">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="docs/brand/spredr-mark-white.svg">
      <img src="docs/brand/spredr-mark.svg" width="40" height="40" alt="spredr">
    </picture>
  </a><br>
  <sub>Rein is part of <a href="https://spredr.cloud">spredr</a>. The spredr name and mark belong to Candhrly, LLC.</sub>
</p>
