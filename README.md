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

<p align="center">Part of <a href="https://spredr.cloud">spredr</a> · works on any platform, through a library or MCP · every claim below was measured, and every answer is kept in this repository</p>

---

Rein is the engine that decides how a model behaves when it works with what an agent knows:

- **what it reads** before thinking;
- **how it asks for more**;
- **how the owner's rules reach it**;
- **what it remembers** of each person.

It was built and measured over six preregistered versions (once under the working name *horse*), against stuffing
everything into the prompt and against RAG, with Claude Haiku 5.5 and Claude Opus 5.5.

| On 55 questions, 10 of them written before any run | Rein | RAG | Everything in the prompt |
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
    <img src="docs/charts/tokens-light.svg" width="800" alt="What a task reads before thinking as the files grow from 11 KB to 489 KB: everything in the prompt climbs to 305,556 tokens; RAG stays near 4,164 and Rein near 3,624.">
  </picture>
</p>

## Contents

- [How it works](#how-it-works)
- [The theses and how they were tested](#the-theses-and-how-they-were-tested)
- [How it was measured](#how-it-was-measured)
- [What it does not show](#what-it-does-not-show)
- [Using it](#using-it)
- [Repository](#repository)
- [What comes next](#what-comes-next)

## How it works

```
 when something is written (once)                       every task
┌──────────────────────────────────────┐   ┌────────────────────────────────────────────────────┐
│ compile, with a model you choose     │   │ prefix (cached between tasks):                     │
│  · a short note per file             │──▶│   purpose · every rule, numbered                   │
│    («2025 list, no longer valid»)    │   │ first message:                                     │
│  · the questions each file answers,  │   │   the 5 pieces most like the request, grouped by   │
│    in a customer's words (doc2query) │   │   file under its note; tables trimmed to the rows  │
│  · the subjects of each rule         │   │   that touch the request; «remember rules 4, 5»;   │
│  · a person's notes → what is true   │   │   what is true today of the person                 │
│    today (only when they change)     │   │ one tool, `knowledge`, to search or read for more  │
└──────────────────────────────────────┘   └────────────────────────────────────────────────────┘
```

**The search** is BM25 over each piece. It also reads, alongside the piece, its file's compiled note and the questions
the file answers. That is how «when do I get my money back?» finds «refund» without embeddings.

**Compiling again** only asks about what changed. Compiling 489 KB of files costs about $0.07 with Claude Haiku 5.5.

## The theses and how they were tested

Each thesis was written before the runs that tested it (`bench/PREREGISTRO-v*.md`). A thesis that failed or was
retracted stays here.

| # | Thesis | Status | How it was tested | Result |
|---|---|---|---|---|
| 1 | What a task reads before thinking need not grow with what the agent knows. | **Held** | Six sizes of the same business, 6 KB to 705 KB (v1); three sizes of a messy version, 11 KB to 489 KB (v2–v6). | Stuffing everything grew ×85 (4,938 → 418,591 tokens). Rein: 3,453 → 3,624 from 11 KB to 489 KB (v6). |
| 2 | When there is much to know, reading pieces costs a fraction of stuffing everything. | **Held, against that rival only** | The same tasks under both, cost from the API's usage, with a warm and an expired cache. | 489 KB, Opus: $0.017 vs $0.102 warm, $0.026 vs $1.547 cold. **With few files and a warm cache there is no saving:** at 11 KB, $0.015 vs $0.010. |
| 3 | Stuffing everything makes a cheap model worse as the files grow. | **Retracted** | v1 showed Haiku falling from 91 % to 81 %. v2 gave every condition the same tools and the same memory. | With equal tools and memory, stuffing scored 97–99 % even at 489 KB. The v1 drop came from those differences, not from the context's size. |
| 4 | Compiling when something is written answers what retrieval alone cannot: stale data, today's facts about a person, rules tied to data. | **Held** | RAG and RAG-with-search as rivals, the same tools and notes for all, a 2025 price list left in the files as a trap, 10 questions unseen by any version (v2, v3). | Opus on unseen questions: 100 % vs 90 % (6–0, p = 0.031). On the stale price, RAG was right 13 % of the time; Rein 100 %. |
| 5 | Rein can read less than RAG and still be right more often. | **Held** | Four cuts measured one by one (v5, v6), with 10 more unseen questions built to break the table trim. | v6: 0.85–0.95× RAG's tokens, 0.93–0.97× its cold cost, 51–4 and 32–1 against it. |
| 6 | Writing table rows in TOON instead of JSON saves meaningfully. | **Not supported** | The same condition with TOON and with JSON rows (v1, v2). | No change in accuracy, under 5 % fewer input tokens: Rein already brings few rows. |
| 7 | Reading in pieces is enough for an agent's memory of long conversations. | **Not supported** | LongMemEval (ICLR 2025), the public memory benchmark: 120 questions sampled by type from `longmemeval_s_cleaned`, about 167,000 tokens of chat history each, Haiku 5.5, graded with the benchmark's own prompts (by Claude Opus 5.5, not GPT-4o). Preregistered in `bench/PREREGISTRO-lme.md`. | The whole history: 85.8 %. Rein: 72.5 %, losing 5–21 in pairs (p = 0.0025), level with RAG (70.8 %). Rein fails where answers gather many sessions: 35 % vs 70 % on multi-session questions. It reads 1.6 % of the tokens and costs $0.052 vs $0.084 per question, compile included. |
| 8 | Rein works for any kind of context, not only a business's files. | **Not supported** | LongBench v2, the public long-context benchmark: 90 multiple-choice questions, 15 from each of its 6 kinds of context (one document, several documents, long in-context learning, dialogue history, code repositories, structured data), short and medium lengths, Haiku 5.5, graded by the letter with no judge. Preregistered in `bench/PREREGISTRO-lb2.md`. | The whole context 61.1 %, RAG 56.7 %, Rein 47.8 % (7–19 against the whole context, p = 0.029). Rein wins only on single documents (86.7 % vs 66.7 %) and loses hardest on structured data (26.7 % vs 73.3 %), where its table trim hides the rows a question has to walk. |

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
- **Pairs and intervals.** The same question, size and round under two conditions: a win is one right and the other wrong. The sign test gives the p-value. Shares carry Wilson 95 % intervals.
- **Unseen questions.** Three sets of 10, each written and frozen before the version it judges was run. Pilots ran only on older questions.
- **Fixing the checks.** When reading answers showed a check wrong (for example «1:00 p. m.» for 13:00, or penalising an answer that rightly mentions a twin product), the fix was applied to every condition at once, all stored answers were graded again, and the fix was logged in the preregistration with its date. For the main result of v2, the numbers are reported with the original check and with the fixed one.
- **Scale and cost.** About 10,700 runs from v1 to v6, about $125 in API costs. Every answer, token count and cost is in `bench/runs/*/runs.jsonl` and `bench/v1/results/`.

## What it does not show

- **Outside a business's files, Rein loses, measured.** On LongBench v2, across six kinds of real context, Rein scored 47.8 % against 61.1 % for the whole context and 56.7 % for RAG (thesis 8). Its defaults were tuned on one kind of data, a store, and they do not carry over: the table trim hurts structured data, and 8 pieces are not enough for several documents or a code repository.
- **Long conversational memory is a weak spot, measured.** On LongMemEval, the public memory benchmark, Rein scored 72.5 % against 85.8 % for the whole history (thesis 7). Questions that gather many sessions need to see them all, and 8 pieces are not enough. Rein is built and measured for what a business knows, not for walking a long chat history.

- **One business, one language.** One invented store, in Spanish, with single-turn questions. Rein ships English texts, but they are not measured.
- **Not compared with market products or public benchmarks yet.** The rivals are techniques built inside the bench (stuffing, RAG, RAG with search), not products such as Mem0, Zep, Letta or a hosted RAG, and not public benchmarks such as LongMemEval or LoCoMo. Published studies point the same way (`bench/ESTADO-DEL-ARTE.md`), but their numbers are not comparable with these.
- **One author.** The same person wrote the store, the questions, the checks and Rein. Preregistration and unseen questions reduce this bias; they do not remove it.
- **No embeddings rival.** RAG here searches by words (BM25), not by meaning. A RAG with embeddings would find some answers ours missed.
- **The table trim and listing questions.** With Haiku, the trim lost 3 times on «what kinds of paint do you sell?» (0–3 against horse-4 on unseen questions, p = 0.25, not significant). Questions that ask to list want the whole table: if your agent asks many, try `trimTables: false`.
- **Not measured:** the MCP path, multi-turn conversations, real agents and real files. In the MCP path rules are recalled by their text, since a client does not see Rein's prefix.

## Using it

### As a library

```js
import { compile, createRein, anthropicSystem } from '@spredr/rein';
import { anthropicAsk } from '@spredr/rein/anthropic';

const { ask, bill } = await anthropicAsk();                 // the model that compiles: Claude Haiku 5.5 by default
const store = await compile({ docs, rules, ask });          // docs: [{ path, text }], rules: [{ id, text, always? }]
const rein = createRein(store, { purpose: 'You are the agent of …' });

const { prefix, first, tools, run, withRules } = rein.context({ request, subject: 'Ana Ruiz', memory });
// system: anthropicSystem(prefix) · messages: [{ role: 'user', content: first }] · tools: [...tools, ...yours]
// when the model calls `knowledge`: run('knowledge', input)
// results of your own tools: withRules(text), so the rules that touch that data reach the model
```

`compile` takes any `ask(system, content, { schema })`; Rein depends on no provider. Each v6 choice is an option that can
go back to the measured horse-4 form: `listPaths`, `trimTables`, `oneTool` and `rulesByNumber`.

### Over MCP, without code

```sh
rein compile ./files --rules rules.md    # one rule per line; «!» first marks a rule that always applies (a signature)
rein context "how much is shipping to Quito?"
rein mcp                                 # for Claude Code, spredr's agents, or any MCP client
```

Tools: `rein_context` (call it first), `search_knowledge`, `read_knowledge`, `rein_remember` and `rein_memory`.

## Repository

```
engine/   @spredr/rein: compile, context, memory, the MCP server and the CLI. No runtime dependencies.
          npm test runs 9 tests that spend nothing, one with the MCP server as a real process.
bench/    the experiments: the generated world, the conditions, the runners, the analyses, the preregistrations
          (PREREGISTRO-v2 … v6), the results (RESULTS.md), the state of the art (ESTADO-DEL-ARTE.md), and every answer.
bench/v1/ the first version, frozen with the code that graded it.
docs/     the charts in this README (drawn from bench/runs by bench/src/charts.mjs) and spredr's mark.
```

The research documents in `bench/` are in Spanish, as they were written.

To reproduce the analyses without spending anything:

```sh
cd bench && npm install && npm run analyze                 # v5 and v6, graded again from the stored answers
node src/charts.mjs                                       # the README's charts, from those numbers
node src/analyze2.mjs runs/v2-haiku runs/v2-opus          # v2
cd v1 && node src/analyze.mjs results/results-v2-haiku results/results-v2-opus --drop=cotizacion --set=dev
```

To run new experiments, set `ANTHROPIC_API_KEY` (or a `.env` in `bench/`) and run `src/run2.mjs`. It has a `--budget`
in dollars and stops starting runs when the budget is spent.

## What comes next

1. Wire Rein into spredr's agents and measure it on real tasks replayed from their traces, with no real effects.
2. Multi-turn conversations and tool use with real apps.
3. A RAG with embeddings as a rival, and a public memory benchmark.
4. Another domain and another language.

Status: private, inside spredr. License to be decided.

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
