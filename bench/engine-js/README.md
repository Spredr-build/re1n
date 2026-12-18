# Rein's JavaScript engine (the measured reference)

Every number in [Rein's README](../../README.md) was measured with this engine. On 11 December 2026 it stopped knowing
languages, like the Rust one: it drops no stop word, folds no plural and keeps accents. The numbers measured before then
are run again at commit 0758ed6. The engine in use is the Rust one in [`crates/`](../../crates); `node parity.mjs` writes down what this one
produces (`crates/rein/tests/parity.json`), and the Rust tests hold the Rust engine to it word for word.

## API

| Export | What it does |
|---|---|
| `compile({ docs, rules, ask, lang = 'en', noteWords = 12, previous })` | Compiles files and rules into a store: a note and the questions each file answers, the subjects of each rule. With `previous`, it only asks about what changed (by hash). `ask(system, content, { schema })` returns text, or the parsed object when a schema is given. |
| `createRein(store, options)` | One Rein over a store. Options: `purpose`, `pieces = 5`, `extraTools`, and the measured choices `listPaths = false`, `trimTables = true`, `oneTool = true`, `rulesByNumber = true` (horse-6); `compactTools` applies only with two tools. |
| `rein.context({ request, query = request, subject, memory, now })` | `{ prefix, first, tools, run, withRules }` for one task. `run(name, input)` answers `knowledge` (or `search_knowledge` and `read_knowledge`); `withRules(text)` recalls the rules a result of your own tool touches. |
| `rein.search(query, limit)` | The pieces most like a query, with their file's note and score. |
| `emptyMemory()`, `remember(memory, subject, text, day)`, `consolidate(memory, subject, { ask, today, lang })`, `recallSubject(memory, subject, lang)` | Memory: dated notes, consolidated into what is true today only when they change. |
| `loadStore`, `saveStore`, `loadMemory`, `saveMemory` | JSON files in a folder, `.rein` by default. |
| `anthropicSystem(prefix)` | The prefix as a cached system block for Anthropic's Messages API. |
| `@spredr/rein/anthropic`: `anthropicAsk({ client, model, effort })` | An `ask` on Anthropic's API (optional peer dependency `@anthropic-ai/sdk`), with a running bill. |
| `@spredr/rein/mcp`: `createServer({ store, memory, ask, onMemoryChange })` | The MCP server; `handle(message)` for tests, `serve()` for stdio. |

## CLI

```sh
rein compile <folder> [--store .rein] [--rules rules.md] [--lang en|es] [--model claude-haiku-5-5]
rein context "<request>" [--subject name] [--store .rein]
rein mcp [--store .rein]
```

## Tests

`npm test`: 13 tests with a fake `ask`, no API spend. One starts the MCP server as a separate process and talks to it
over stdio.
