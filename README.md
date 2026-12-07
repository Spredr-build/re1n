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

It was built and measured over six preregistered versions on one business's files (once under the working name
*horse*), then against public benchmarks, where version 0.1 lost and 0.2 was written to fix what they showed. Rivals:
stuffing everything into the prompt and RAG, with Claude Haiku 5.5 and Claude Opus 5.5.

**On any kind of context.** LongBench v2, the public long-context benchmark, multiple choice, Haiku 5.5:

| | Rein 0.2 | RAG | The whole context | Rein 0.1 |
|---|---|---|---|---|
| 45 questions never run before | **55.6 %** | 53.3 % | not run | not run |
| The 90 questions that showed 0.1's flaws (not independent) | **64.4 %** | 56.7 % | 61.1 % | 47.8 % |
| Tokens read before thinking, on those 90 | 4,165 | 7,534 | 147,373 | 3,494 |

On unseen questions Rein 0.2 ties RAG (8 wins, 7 losses) reading half its tokens. On the 90 it is level with the whole
context (7–4, p = 0.55) reading 2.8 % of it. It still loses on several documents at once. See thesis 9.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/charts/anycontext-dark.svg">
    <img src="docs/charts/anycontext-light.svg" width="800" alt="Correct answers on LongBench v2 with 95 % intervals. 45 unseen questions: Rein 0.2 55.6 %, RAG 53.3 %. The 90 questions: Rein 0.2 64.4 %, the whole context 61.1 %, RAG 56.7 %, Rein 0.1 47.8 %. The intervals overlap.">
  </picture>
</p>


**On one business's files**, the form measured in v6 (*horse-6*, available as options):

| On 55 questions, 10 of them written before any run | Rein (horse-6) | RAG | Everything in the prompt |
|---|---|---|---|
| Correct answers, Haiku 5.5 | **99.2 %** | 89.7 % | not run in v6 (97–99 % in v2) |
| Correct answers, Opus 5.5 | **99.7 %** | 90.3 % | not run in v6 (97–99 % in v2) |
| Tokens read before thinking, 489 KB of files | **3,624** | 4,164 | 305,556 |
| Cost per task with an expired cache, Opus 5.5, 489 KB | **$0.026** | $0.028 | $1.547 |

Rein against RAG, the same question, size and round, in pairs: Haiku **51 wins, 4 losses**; Opus **32 wins, 1 loss**
(sign test, p < 0.001). The table's limits are in [What it does not show](#what-it-does-not-show).

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/charts/tokens-dark.svg">
    <img src="docs/charts/tokens-light.svg" width="800" alt="What a task reads before thinking as the files grow from 11 KB to 489 KB: everything in the prompt climbs to 305,556 tokens; RAG stays near 4,164, Rein in the horse-6 form near 3,624, and Rein 0.2 with its defaults near 6,527.">
  </picture>
</p>

## Contents

- [How it works](#how-it-works)
- [The theses and how they were tested](#the-theses-and-how-they-were-tested)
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
the file answers. That is how «when do I get my money back?» finds «refund» without embeddings. A mistyped word is
read as the word one letter away when a text says it with the rest of the request, and a store can carry a table of
words near in meaning.

**The pieces** are at most about 900 characters whatever the text's shape: rows (markdown, CSV, TSV, aligned
columns) in runs that repeat the header, code and dialogue in whole lines, prose in sentences, and anything still too
long cut at the last comma, brace or space. Nothing is ever cut off when shown. Words are read in any script.

**Compiling again** only asks about what changed. Compiling 489 KB of files costs about $0.07 with Claude Haiku 5.5.

## The theses and how they were tested

Each thesis was written before the runs that tested it (`bench/PREREGISTRO-v*.md`). A thesis that failed or was
retracted stays here.

| # | Thesis | Status | How it was tested | Result |
|---|---|---|---|---|
| 1 | What a task reads before thinking need not grow with what the agent knows. | **Held** | Six sizes of the same business, 6 KB to 705 KB (v1); three sizes of a messy version, 11 KB to 489 KB (v2–v6). | Stuffing everything grew ×85 (4,938 → 418,591 tokens). Rein: 3,453 → 3,624 from 11 KB to 489 KB (v6). |
| 2 | When there is much to know, reading pieces costs a fraction of stuffing everything. | **Held, against that rival only** | The same tasks under both, cost from the API's usage, with a warm and an expired cache. | 489 KB, Opus: $0.017 vs $0.102 warm, $0.026 vs $1.547 cold. **With few files and a warm cache there is no saving:** at 11 KB, $0.015 vs $0.010. |
| 3 | Stuffing everything makes a cheap model worse as the files grow. | **Retracted** | v1 showed Haiku falling from 91 % to 81 %. v2 gave every condition the same tools and the same memory. | With equal tools and memory, stuffing scored 97–99 % even at 489 KB. The v1 drop came from those differences, not from the context's size. |
| 4 | Compiling when something is written answers what retrieval alone cannot: stale data, today's facts about a person, rules tied to data. | **Held** | RAG and RAG-with-search as rivals, the same tools and notes for all, a 2025 price list left in the files as a trap, 10 questions unseen by any version (v2, v3). | Opus on unseen questions: 100 % vs 90 %. The 6–0 (p = 0.031) first reported here counts runs: it is one question, missed by RAG in all six (`bench/DIAGNOSTICO.md` §5). On the stale price, RAG was right 13 % of the time; Rein 100 %. |
| 5 | Rein can read less than RAG and still be right more often. | **Held, in the horse-6 form** (Rein 0.2's defaults read 1.6× RAG on the store, see thesis 9) | Four cuts measured one by one (v5, v6), with 10 more unseen questions built to break the table trim. | v6: 0.85–0.95× RAG's tokens, 0.93–0.97× its cold cost. Against RAG, 51–4 and 32–1 counted by run; counted by question, 12–2 with Haiku (p = 0.013) and 9–0 with Opus (p = 0.004). Against RAG with a search tool, 7–2 (p = 0.18) and 5–0 (p = 0.063): not significant (`bench/DIAGNOSTICO.md` §5). |
| 6 | Writing table rows in TOON instead of JSON saves meaningfully. | **Not supported** | The same condition with TOON and with JSON rows (v1, v2). | No change in accuracy, under 5 % fewer input tokens: Rein already brings few rows. |
| 7 | Reading in pieces is enough for an agent's memory of long conversations. | **Not supported** | LongMemEval (ICLR 2025), the public memory benchmark: 120 questions sampled by type from `longmemeval_s_cleaned`, about 167,000 tokens of chat history each, Haiku 5.5, graded with the benchmark's own prompts (by Claude Opus 5.5, not GPT-4o). Preregistered in `bench/PREREGISTRO-lme.md`. | The whole history: 85.8 %. Rein: 72.5 %, losing 5–21 in pairs (p = 0.0025), level with RAG (70.8 %). Rein fails where answers gather many sessions: 35 % vs 70 % on multi-session questions. It reads 1.6 % of the tokens and costs $0.052 vs $0.084 per question, compile included. |
| 8 | Rein works for any kind of context, not only a business's files. | **Not supported** | LongBench v2, the public long-context benchmark: 90 multiple-choice questions, 15 from each of its 6 kinds of context (one document, several documents, long in-context learning, dialogue history, code repositories, structured data), short and medium lengths, Haiku 5.5, graded by the letter with no judge. Preregistered in `bench/PREREGISTRO-lb2.md`. | The whole context 61.1 %, RAG 56.7 %, Rein 47.8 % (7–19 against the whole context, p = 0.029). Rein wins only on single documents (86.7 % vs 66.7 %, 15 questions; on 127 new ones in the confirmation Rein 0.2 scored 47.5 %) and loses hardest on structured data (26.7 % vs 73.3 %). The cause was in the code, not in the idea: Rein 0.1's chunker assumed markdown, so a one-line JSON or a CSV became one piece cut at 900 characters when shown, and the model never saw 74 % of the structured-data text (23 % of code). Rein 0.2 is the fix, preregistered in `bench/PREREGISTRO-lb2-rein2.md`. |
| 9 | Rein 0.2, with a budget of tokens instead of a count of pieces, reading everything when it fits, and a chunker that hides nothing, works on any kind of context without losing the store. | **Held against RAG; level with the whole context only on questions already seen** | Preregistered in `bench/PREREGISTRO-lb2-rein2.md` after reading 0.1's code, committed before running. 45 LongBench v2 questions never run before (Rein 0.2 and RAG), the same 90 as thesis 8, and the 55 store tasks against horse-6 (Haiku, 495 runs). RAG was then run again on 0.2's chunker, with 8 pieces and with Rein's budget (`bench/PREREGISTRO-lb2-rag2.md`), so the chunker is no longer a difference. | Unseen: 55.6 % vs RAG 53.3 % (8–7), 0.52× its tokens; vs RAG on the same chunker and budget 42.2 % (10–4, p = 0.18). A second run of the same Rein 0.2 gave 51.1 %: the model alone moves about 6 of 45 answers between runs, so the edge over RAG is within its noise. Reading 4,000 tokens with each piece's neighbours (`around: 1`) was then tried with 3 runs per question: +4.9 points on these 135 (p = 0.061) and +3.4 on 254 questions never run before (p = 0.082, `bench/PREREGISTRO-lb2-confirmar.md`), mostly on several documents. Not confirmed by the preregistered rule, so it stays an option, not the default. The old chunker helped RAG, not Rein: its whole-JSON pieces made RAG read twice as much, and that RAG is the stronger baseline. The 90: 64.4 % vs the whole context 61.1 % (7–4, p = 0.55) and Rein 0.1 47.8 % (19–4, p = 0.003); structured data 26.7 % → 73.3 %. Store: 99.4 % vs horse-6 99.2 % (4–3), but 1.6× RAG's tokens instead of 0.9×. |

### Rein 0.2: from one business's files to any kind of context

Rein 0.1 lost on LongBench v2 (thesis 8). The cause was in its code: it assumed markdown, so text in any other shape
was cut where the model could never see it.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/charts/hidden-dark.svg">
    <img src="docs/charts/hidden-light.svg" width="800" alt="Share of each kind of context Rein 0.1 could never show: structured data 74 %, code repository 23 %, dialogue history 14 %, learning from examples 4 %, several documents 3 %, one document 1 %. Rein 0.2 shows all of it.">
  </picture>
</p>

Fixing that, and reading by a budget of tokens instead of a count of pieces, moved every kind but one:

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/charts/kinds-dark.svg">
    <img src="docs/charts/kinds-light.svg" width="800" alt="Accuracy by kind of context on the 90 questions, Rein 0.1 to Rein 0.2 against the whole context: structured data 27 % to 73 % (whole 73 %), dialogue 53 % to 80 % (whole 73 %), code 33 % to 47 % (whole 47 %), learning from examples 60 % to 67 % (whole 67 %), several documents 27 % to 33 % (whole 40 %), one document 87 % both (whole 67 %).">
  </picture>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/charts/tradeoff-dark.svg">
    <img src="docs/charts/tradeoff-light.svg" width="800" alt="Accuracy against tokens read on the 90 questions: Rein 0.2 64.4 % at 4,165 tokens, the whole context 61.1 % at 147,373, RAG 56.7 % at 7,534, Rein 0.1 47.8 % at 3,494.">
  </picture>
</p>

The 90 are not independent: the fixes were written after seeing them. On 45 questions never run before, Rein 0.2 ties
RAG (55.6 % and 53.3 %) reading half its tokens.

What did not reach its preregistered goal, and was reported as such:

- **A 12-word index (v2.1):** cut 27 % of the start against a 30 % goal. Dropped.
- **horse-3 (v3):** read 1.45× RAG against a 1.2× goal.
- **horse-5a (v5):** 1.18× at the smallest size against 1.1×.
- **horse-4 (v4):** 1.28× against 1.2×. It was packaged anyway, by the rule written before the run: no worse than the version before it on any measure.

How the gap with RAG closed, one preregistered step at a time:

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/charts/gap-dark.svg">
    <img src="docs/charts/gap-light.svg" width="800" alt="Tokens read before thinking as a multiple of RAG, at 489 KB: 2.32 in v2, 1.45 in v3, 1.29 in v4, 1.06 in v5a, 0.97 in v5b, 0.87 in v6.">
  </picture>
</p>

And what it is worth:

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/charts/accuracy-dark.svg">
    <img src="docs/charts/accuracy-light.svg" width="800" alt="Correct answers on 55 questions. Haiku 5.5: Rein 99.2 %, RAG with search 94.3 %, RAG 89.7 %. Opus 5.5: Rein 99.7 %, RAG with search 97.0 %, RAG 90.3 %.">
  </picture>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/charts/cost-dark.svg">
    <img src="docs/charts/cost-light.svg" width="800" alt="Dollars per task with Opus 5.5 and 489 KB of files, warm and expired cache: everything in the prompt $0.102 and $1.546; RAG $0.019 and $0.028; Rein $0.017 and $0.026.">
  </picture>
</p>

## How it was measured

- **The world.** A business that does not exist, generated the same way every time from a seed: catalogs, policies, sites, procedures, customers with dated notes, and up to 6,000 orders. From v2 on it is «messy»: catalogs as tables with no sections, policies without headings, all sites in one file, and last year's price list left in place with different prices for the very products the questions ask about.
- **The questions.** Questions a customer or the staff would ask, each with checks that read the answer without a judge: an exact price in the owner's format, a deadline, a site's hours, an order's count and sum, a rule that must show in the answer, today's address of a customer who moved. A question passes only if every check passes.
- **The rivals:**
  - stuffing everything into the prompt, cached and ordered so the cache works;
  - RAG, the 6 most similar pieces before thinking;
  - RAG with a search tool.

  From v2 on, every condition gets the same tools, the same rules and the same memory notes. Only the way the files reach the model changes.
- **Pairs and intervals.** The same question, size and round under two conditions: a win is one right and the other wrong. The sign test gives the p-value. Shares carry Wilson 95 % intervals. The sizes and rounds of one question are not independent, so a question that one side always misses counts 6 or 9 times; counted by question, the store's edges are smaller (thesis 5, `bench/DIAGNOSTICO.md` §5).
- **Unseen questions.** Three sets of 10, each written and frozen before the version it judges was run. Pilots ran only on older questions.
- **Fixing the checks.** When reading answers showed a check wrong (for example «1:00 p. m.» for 13:00, or penalising an answer that rightly mentions a twin product), the fix was applied to every condition at once, all stored answers were graded again, and the fix was logged in the preregistration with its date. For the main result of v2, the numbers are reported with the original check and with the fixed one.
- **Scale and cost.** About 10,700 runs from v1 to v6, about $125 in API costs. Every answer, token count and cost is in `bench/runs/*/runs.jsonl` and `bench/v1/results/`.

## The reports read again, and what changed in the search

Every report was read again, one by one, without calling a model (`bench/DIAGNOSTICO.md`, in Spanish). Two findings
about the search, and what came of them:

- **Each piece is indexed with its whole file's note,** so a file whose note looks like the question pushes all its
  pieces up together. Counted by session, Rein saw fewer different sessions than RAG on LongMemEval (2.77 against
  3.95). A fix that spreads the pieces over the files (`spread` 0.5: each piece taken from a file halves that file's
  next ones) looked right by that count: every session with the answer reached the model in 114 of 120 questions
  instead of 99. **Counted by the turn that holds the answer, which LongMemEval marks, it does the opposite:** it shows
  twice as many sessions but leaves out the right session's second piece, and the answer turn reached the model in 59
  of 116 questions instead of 82 (183 instead of 253 on 357 unseen ones). So `spread` is an option, off by default.
  Counted by turn, the notes cost much less than the session count said: Rein 0.2 brings the answer turn in 75 of 116
  questions at 8 pieces, RAG in 79.
- **Searching again brought back what the task already had** (145 of 336 pieces in the 42 real searches of
  LongMemEval). Now a task's searches leave out the pieces it was shown, and say so when everything that matches is
  already above. Replaying those searches, the answer turn ends up read in 16 of 29 questions instead of 14. Over the
  harness, `shown` travels with the task like `recalled`.

Both engines changed together and stay the same word for word (662 contexts). Neither change is measured with a model
yet; `bench/PREREGISTRO-spread.md` was withdrawn before running, for the reason above.

## What it does not show

- **Rein 0.1 lost outside a business's files; 0.2 is measured on few unseen questions.** 45 unseen LongBench v2 questions are enough to say it does not lose to RAG, not that it wins. The whole context was not run on them. On the 90 where it is level with the whole context, the fixes were written after seeing 0.1's results on those same questions, by kind of context.
- **Several documents at once is still weak.** Rein 0.2 loses to RAG there in both sets (2–4 and 1–3).
- **Rein 0.2 reads more than horse-6 on the store.** Its budget is 2,000 tokens counted as 4 characters each; Spanish with tables and numbers packs fewer, so it read about 3,000. For the lean form: `Options::horse_6()` (five pieces, no budget, never whole, tables trimmed).
- **Rein 0.1 on LongBench v2 (thesis 8).** On LongBench v2, across six kinds of real context, Rein scored 47.8 % against 61.1 % for the whole context and 56.7 % for RAG (thesis 8). Its engine assumed the shape of the one kind of data it was tuned on, a store written in markdown: text in any other shape was partly never shown, a long file could not be read, and words outside the Latin alphabet were dropped.
- **Long conversational memory is a weak spot, measured on 0.1, not yet on 0.2.** On LongMemEval, the public memory benchmark, Rein scored 72.5 % against 85.8 % for the whole history (thesis 7). Questions that gather many sessions need to see them all, and 8 pieces are not enough. Rein is built and measured for what a business knows, not for walking a long chat history.

- **One business, one language.** One invented store, in Spanish, with single-turn questions. Rein ships English texts, but they are not measured.
- **The answers were measured with the engine as it was then.** Every accuracy, token and cost figure above, and every chart, comes from runs of the engine that the parity set describes. The current engine gives other contexts in 417 of those 662 cases (79 of 176 in `Options::horse_6()`, see [The same engine that was measured](#the-same-engine-that-was-measured)), and has not been run with a model again. The large-store figures were measured without a model.
- **Not compared with market products yet.** The rivals are techniques built inside the bench (stuffing, RAG, RAG with search), not products such as Mem0, Zep, Letta or a hosted RAG. Of the public benchmarks, LongBench v2 and LongMemEval were run (theses 7 to 9), LoCoMo was not. Published studies point the same way (`bench/ESTADO-DEL-ARTE.md`), but their numbers are not comparable with these.
- **One author.** The same person wrote the store, the questions, the checks and Rein. Preregistration and unseen questions reduce this bias; they do not remove it.
- **No embeddings rival.** RAG here searches by words (BM25), not by meaning. A RAG with embeddings would find some answers ours missed.
- **The table trim and listing questions.** Off by default since 0.2. With Haiku, the trim lost 3 times on «what kinds of paint do you sell?» (0–3 against horse-4 on unseen questions, p = 0.25, not significant). Questions that ask to list want the whole table: if your agent asks many, keep `trim_tables` off.
- **Not measured:** the MCP path, multi-turn conversations, real agents and real files. In the MCP path rules are recalled by their text, since a client does not see Rein's prefix.

## Using it

Rein is written in Rust, in four crates: the engine (`rein`, no network and no keys), the compiler on Anthropic's API
(`rein-anthropic`), the resident process (`rein-server`) and the command line (`rein`).

```sh
cargo install --path crates/rein-cli
rein compile ./files --rules rules.md    # when the files change; one rule per line, «!» first = always applies
rein context "how much is shipping to Quito?"   # what a task would read, to look at it
```

Compiling needs `ANTHROPIC_API_KEY` only when something changed. The store and the memory are two JSON files in
`.rein` (or `--store <folder>`), the format the measured engine wrote.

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
`input_schema` to its own.

Beside an agent in a VM, the process is a 6 MB binary with nothing to install. Serving the largest store of the
bench (489 KB of files, compiled as the parity set compiles it), it holds 8 MB of memory; the JavaScript engine held
82 MB, 43 of them Node itself.
`rein compile` writes the index beside the store (`index.json`), so starting opens it in 0.04 to 0.9 ms at the median
instead of indexing again, and a task's context takes 0.11 to 0.30 ms at the median, 2.1 to 4.6 times faster than
JavaScript on the same inputs (December 7, 2026; the tables, the method and the machine are in
[`bench/latency`](bench/latency/README.md)). Either way Rein's time is nothing next to the model's.

### Large stores

The texts can stay on disk: `Rein::shelved` holds the index and reads only the pieces it shows, with the same answers
as the texts in memory. 16 GiB of generated support tickets run in a 7.8 GiB peak. On 5.6 GiB of the Spanish Wikipedia
(1.84 million articles, 670 requests), a task takes 17.2 ms at the median and holds 4.3 GiB at its peak; on 5.6 GiB of
tickets, 48.0 ms. Every text that says a word of the request is scored, and those texts grow with the store.
`search: Search::Adaptive` scores only the texts the request's rare words find (said by 1 % of the texts or fewer),
plus the words none of those say, and scores them exactly as reading every word does: the same requests found their
answer (Wikipedia: 96 % by a phrase of the article, 82.5 % by its topic), at 6.6 ms on Wikipedia and 2.0 ms on tickets.
A request with no rare word is read whole, so the slowest requests barely change (p95 on Wikipedia 39 → 29 ms). It is
an option, not the default. Measured without a model, on one machine (AMD Ryzen 7 7700X, 29 GB).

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
`search` (`Search::Every`, or `Search::Adaptive` for large stores), and the v6 choices `list_paths`, `one_tool` and
`rules_by_number`. `Options::horse_6()` sets the options measured on the store; the engine under them has changed
since (see [below](#the-same-engine-that-was-measured)). To continue a task in another call:
`rein.resume(recalled).with_shown(shown)`.

### Over MCP, for clients you cannot change

```sh
rein mcp    # for Claude Code, or any MCP client
```

The model calls Rein itself: `rein_context` (first), `search_knowledge`, `read_knowledge`, `rein_remember` and
`rein_memory`. It is the easy way in, but not the measured one: the model spends a turn asking for context, and the
rules reach it inside a tool's answer, by their text, outside the cached prefix. With a key, memory is consolidated
by the model; without one, notes are read with their days.

### The same engine that was measured

Every number above was measured with Rein's first engine, in JavaScript, kept in `bench/engine-js`. The Rust engine
gave its contexts byte for byte: `bench/engine-js/parity.mjs` writes down what the measured engine produces (words,
pieces, search scores to the last bit, compiled stores, and 48 contexts with every tool answer) and the Rust tests
hold the Rust engine to it. On the full set, the 135 LongBench v2 contexts and the 55 store tasks at three sizes,
662 contexts in all, they were the same too. It took two things: lengths counted in UTF-16 units, as JavaScript
counts them, and V8's logarithm instead of the system's, which differs in the last bit often enough to swap two
pieces with the same score.

The Rust engine has since gone further than the measured one: a mistyped word is read as the word one letter away
when a text says it with the rest of the request, a store can carry a table of words near in meaning, a piece that
answers another part of the request is brought ahead (`cover`), copies are named instead of shown (`twins`) and the
task is told when several files answer alike (`alike`). The 48 contexts still match; on the full set, 245 of the 662 are the same and 417 differ,
365 of them already in the first message (79 of the 176 in `Options::horse_6()`, the form measured on the store). The
answers above have not been measured again with these changes.

## Repository

```
crates/rein/            the engine: compile, chunk, search, context, memory. No network, no keys, no unsafe code;
                        it reads files only for texts kept on disk (`shelf.rs`).
crates/rein-anthropic/  an `Ask` on Anthropic's Messages API, with a running bill.
crates/rein-server/     the resident process: the harness's protocol and MCP, JSON-RPC 2.0 over stdio.
crates/rein-cli/        the `rein` command.
examples/harness/       an agent's harness with Rein, in JavaScript with Anthropic's SDK.
bench/                  the experiments: the generated world, the conditions, the runners, the analyses, the
                        preregistrations (PREREGISTRO-v2 … v6, -lme, -lb2, -lb2-rein2), the results (RESULTS.md), the
                        state of the art (ESTADO-DEL-ARTE.md), and every answer.
bench/engine-js/        the JavaScript engine the numbers were measured with, and parity.mjs.
bench/latency/          how long Rein takes on its own, Rust against JavaScript, with the machine and raw results.
bench/ambiguity/escala/rust/  the harness that times Rein on large stores (tickets, Wikipedia), texts on disk, each
                        search option side by side; the data are generated or downloaded, not kept in git.
bench/v1/               the first version, frozen with the code that graded it.
docs/                   the charts in this README (drawn from bench/runs by bench/src/charts.mjs) and spredr's mark.
```

The branch `js` keeps the repository as it was before Rust, with the JavaScript engine as the package.

`cargo test` runs 57 tests that spend nothing: the parity with the measured engine, Rein's behaviour, the resident
process message by message for a harness and for MCP, and `rein mcp` as a real process.
`REIN_PARITY=<file> cargo test --release` checks a bigger parity set, written by
`node bench/engine-js/parity.mjs --big <file>`.

The research documents in `bench/` are in Spanish, as they were written.

To reproduce the analyses without spending anything:

```sh
cd bench && npm install && npm run analyze                 # v5 and v6, graded again from the stored answers
node src/charts.mjs                                       # the README's charts, from those numbers
node src/analyze-v7.mjs                                   # Rein 0.2 on the store
node lb2/analyze-lb2.mjs; node lb2/analyze-lb2.mjs lb2/runs-fresh   # LongBench v2 (the data: lb2/data, not in git)
node src/analyze2.mjs runs/v2-haiku runs/v2-opus          # v2
cd v1 && node src/analyze.mjs results/results-v2-haiku results/results-v2-opus --drop=cotizacion --set=dev
```

To run new experiments, set `ANTHROPIC_API_KEY` (or a `.env` in `bench/`) and run `src/run2.mjs`. It has a `--budget`
in dollars and stops starting runs when the budget is spent.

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
2. Several documents at once, where Rein 0.2 still loses.
3. Multi-turn conversations and tool use with real apps.
4. A RAG with embeddings as a rival, and LongMemEval again on Rein 0.2.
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
