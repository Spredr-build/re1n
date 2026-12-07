# How long Rein takes on its own

Measured on December 3, 2026, three times: as ported, after faster indexing (`PREREGISTRO-indexar.md`), and after
writing the index when compiling (`PREREGISTRO-abrir.md`). Only Rein's work: no network, no model, no compiling (compiling is the model's time and
the model's bill, reported with each benchmark). Times in milliseconds.

## How

- **Workload:** the big parity set, `node bench/engine-js/parity.mjs --big <file>`: the bench's store at sizes S, L and
  XXL with their 55 tasks, and the 135 LongBench v2 contexts (the 90 and the 45), each with its question. Both engines
  read the same file, so they do the same work; the parity test checks that their answers are the same, byte for byte.
  The stores in that file are compiled by a stand-in compiler, so notes and questions are shorter than a real model's.
- **Operations:** indexing a store (`Rein::new` / `createRein`: cutting the pieces and building the search), opening
  the index `rein compile` writes (reading its JSON and building Rein, Rust only), building a task's context with the default options, and each tool call recorded for that task (10 per task).
- **Repetitions:** 3 warm-up runs, then 15 timed ones of each operation. Percentiles by nearest rank.
- **Rust:** `cargo run --release --example latency -- <file> 15` (release profile, thin LTO), rustc 1.100.
  Its indexing time includes cloning the store, which the JavaScript side does not do.
- **JavaScript:** `node bench/engine-js/latency.mjs <file> 15`, Node 24.22.
- **Machine:** AMD Ryzen 7 7700X (8 cores, 16 threads), 29 GB, Linux 7.0. One thread. Not an idle machine: the load
  average was 4.7 when it started (other work was running), so the tails are wider than they would be on a quiet one,
  for both engines alike. The two ran one after the other, not at the same time.
- **Raw results:** `rust.json`, `js.json`, `machine.txt` in this folder are the first measurement; `after-a/` and
  `after-b/` hold the two after it, with the load of the machine. The tables below are `after-b/`.

### Starting: indexing, or opening the index written when compiling

| store | stores | size | Rust opens the index p50 · p95 · p99 | Rust indexes p50 | JavaScript indexes p50 | JS indexing ÷ Rust opening |
|---|---|---|---|---|---|---|
| store S | 1 | 11 KB | 0.09 · 0.10 · 0.10 | 0.37 | 0.70 | 7.6× |
| store L | 1 | 76 KB | 0.36 · 0.39 · 0.39 | 2.21 | 4.29 | 11.8× |
| store XXL | 1 | 501 KB | 1.77 · 1.79 · 1.79 | 13.7 | 34.6 | 19.5× |
| LongBench v2, under 150 KB | 41 | 93 KB | 0.39 · 0.81 · 0.90 | 2.46 | 7.01 | 18.2× |
| LongBench v2, 150 to 400 KB | 35 | 276 KB | 1.08 · 2.64 · 2.78 | 7.91 | 21.8 | 20.2× |
| LongBench v2, over 400 KB | 59 | 627 KB | 2.11 · 6.24 · 7.96 | 17.1 | 34.6 | 16.5× |

### Building a task's context

| store | samples | Rust p50 · p95 · p99 | JavaScript p50 · p95 · p99 | JS ÷ Rust at p50 |
|---|---|---|---|---|
| store S | 840 | 0.08 · 0.15 · 0.16 | 0.28 · 0.58 · 0.78 | 3.5× |
| store L | 840 | 0.15 · 0.18 · 0.23 | 0.51 · 0.63 · 0.73 | 3.3× |
| store XXL | 840 | 0.17 · 0.22 · 0.27 | 0.62 · 0.92 · 1.23 | 3.7× |
| LongBench v2, under 150 KB | 615 | 0.19 · 0.46 · 0.69 | 0.65 · 1.65 · 1.96 | 3.5× |
| LongBench v2, 150 to 400 KB | 525 | 0.27 · 0.82 · 1.08 | 0.89 · 2.81 · 3.38 | 3.3× |
| LongBench v2, over 400 KB | 885 | 0.31 · 1.09 · 1.83 | 1.11 · 4.90 · 7.83 | 3.6× |

### Answering the tool (search, read, page)

| store | samples | Rust p50 · p95 · p99 | JavaScript p50 · p95 · p99 | JS ÷ Rust at p50 |
|---|---|---|---|---|
| store S | 8400 | 0.02 · 0.12 · 0.14 | 0.04 · 0.40 · 0.54 | 2.4× |
| store L | 8400 | 0.11 · 0.16 · 0.23 | 0.21 · 0.56 · 0.72 | 1.8× |
| store XXL | 8400 | 0.14 · 0.48 · 0.60 | 0.46 · 1.09 · 1.65 | 3.4× |
| LongBench v2, under 150 KB | 6150 | 0.10 · 0.28 · 0.47 | 0.28 · 0.98 · 1.62 | 2.8× |
| LongBench v2, 150 to 400 KB | 5250 | 0.11 · 0.43 · 0.81 | 0.33 · 1.42 · 3.06 | 3.1× |
| LongBench v2, over 400 KB | 8850 | 0.11 · 0.51 · 1.09 | 0.31 · 1.72 · 4.16 | 2.7× |

## What it says

- **Starting no longer indexes.** `rein compile` writes the index, and Rein opens it in 0.09 to 2.1 ms at the median:
  4 to 8 times faster than indexing in Rust, 7.6 to 20 times faster than indexing in JavaScript. From the command line,
  `rein context` on the XXL store takes 7.0 ms with the index against 19.1 ms without it.
- **Indexing itself got faster,** for when there is no index or it does not fit: 1.7 to 2.8 times JavaScript, from
  0.7 to 1.2 times as ported. The word splitter makes one pass and normalizes only the stretches that are not ASCII, and
  the search keeps each word once, by number (Lucene's and Tantivy's term dictionary). As ported, `words` alone took
  21.5 ms of the XXL store's 27.5 ms of indexing.
- **Building a context is 3.3 to 3.7 times faster than JavaScript,** under 0.35 ms at the median in every group (1.3 to
  1.8 times as ported). With the spread order, under 0.4 ms (the last section). The tool, 1.8 to 3.4 times.
- The answers are the same as the measured JavaScript engine's in every case: the parity test checks the 654 contexts.
- Against a model that takes seconds, none of this is visible to a person. It matters when an agent runs many tasks,
  when Rein starts often (a VM per task), and in a small VM, where Rein in Rust holds 12 MB against Node's 82 MB with the
  XXL store (measured separately: `rein serve` alone, not this benchmark, whose memory is mostly the 57 MB parity file).

## The spread order and searches that do not repeat (December 4, 2026)

Measured with `spread` 0.5, which spreads the pieces over the files; a task's searches also leave out what it was
already shown. `spread` went back to 1 by default the same day (it brings the answer less often, `bench/DIAGNOSTICO.md`),
and with 1 the order step is skipped, so the default costs what 0.2 did; the table is what `spread` 0.5 costs as an
option. Measured as an A/B, not against the tables above: 0.2 (built from HEAD 8dbe93b)
and the new code, one after the other, twice, on the same big parity file (662 contexts now), with the machine under the
same load (4 to 5.6). Raw results in `spread/`. Rust, p50 · p95 in milliseconds, the two rounds side by side:

| store | context, 0.2 | context, spread | tool, 0.2 | tool, spread |
|---|---|---|---|---|
| store S | 0.09 · 0.20 / 0.09 · 0.18 | 0.08 · 0.17 / 0.08 · 0.15 | 0.02 · 0.13 / 0.02 · 0.13 | 0.02 · 0.03 / 0.02 · 0.02 |
| store L | 0.15 · 0.21 / 0.15 · 0.23 | 0.16 · 0.24 / 0.15 · 0.18 | 0.11 · 0.19 / 0.11 · 0.19 | 0.10 · 0.16 / 0.10 · 0.14 |
| store XXL | 0.17 · 0.28 / 0.17 · 0.23 | 0.18 · 0.29 / 0.18 · 0.25 | 0.14 · 0.48 / 0.14 · 0.47 | 0.13 · 0.47 / 0.13 · 0.46 |
| LongBench v2, under 150 KB | 0.19 · 0.63 / 0.19 · 0.59 | 0.20 · 0.64 / 0.19 · 0.54 | 0.10 · 0.29 / 0.10 · 0.30 | 0.05 · 0.31 / 0.05 · 0.29 |
| LongBench v2, 150 to 400 KB | 0.27 · 0.81 / 0.26 · 0.82 | 0.29 · 0.88 / 0.30 · 0.82 | 0.11 · 0.45 / 0.11 · 0.46 | 0.09 · 0.48 / 0.09 · 0.47 |
| LongBench v2, over 400 KB | 0.34 · 1.12 / 0.32 · 1.34 | 0.39 · 1.22 / 0.35 · 1.17 | 0.11 · 0.53 / 0.11 · 0.53 | 0.09 · 0.59 / 0.09 · 0.56 |

- Building a context costs **0.03 to 0.05 ms more at the median on the largest contexts** (0.35 to 0.39 ms), and nothing
  that shows above the noise elsewhere. The order takes n · log(files) with a heap; a first version that compared every
  file at every step measured 0.46 ms there (one run, not an A/B).
- The tool is as fast or faster at the median: when every match was already shown it answers so instead of grouping
  pieces again (store S, which fits whole, from 0.13 to 0.03 ms at p95).
- JavaScript was not measured again: its order compares every file at every step, which is clearer and fine for a
  reference engine whose time is spent waiting for the model.

## Again, on December 7, 2026

The same workload and method, after the changes since: texts on disk, mistyped words read as the word one letter away,
`cover`, `twins`, `alike`, and waypoints every 128 postings. The default search (`Search::Every`); `Search::Adaptive`
is for large stores and was not measured here. The parity file has 662 contexts, and the two engines no longer do the
same work on all of them: the Rust engine gives the JavaScript engine's context in 245 of the 662 and another one, with
more done, in 417. Load average 2.0 when it started (lower than on December 3), with another session's VM running.
Rust, then JavaScript, one after the other; times in milliseconds.

| store | Rust opens the index p50 · p95 | Rust context p50 · p95 · p99 | JavaScript context p50 | JS ÷ Rust | Rust tool p50 · p95 | JS ÷ Rust |
|---|---|---|---|---|---|---|
| store S | 0.04 · 0.07 | 0.11 · 0.20 · 0.23 | 0.25 | 2.2× | 0.02 · 0.08 | 1.9× |
| store L | 0.15 · 0.26 | 0.17 · 0.22 · 0.23 | 0.48 | 2.8× | 0.11 · 0.16 | 1.7× |
| store XXL | 0.79 · 0.81 | 0.17 · 0.24 · 0.24 | 0.58 | 3.3× | 0.13 · 0.49 | 3.1× |
| LongBench v2, under 150 KB | 0.13 · 0.27 | 0.28 · 1.10 · 1.63 | 0.59 | 2.1× | 0.05 · 0.56 | 3.4× |
| LongBench v2, 150 to 400 KB | 0.39 · 0.89 | 0.30 · 1.53 · 1.60 | 0.78 | 2.6× | 0.09 · 0.67 | 2.4× |
| LongBench v2, over 400 KB | 0.86 · 2.29 | 0.23 · 0.77 · 1.07 | 1.05 | 4.6× | 0.10 · 0.39 | 1.9× |

- **Opening the index got faster** (0.04 to 0.86 ms at the median, from 0.09 to 2.11).
- **A context still takes under 0.4 ms at the median**, 2.1 to 4.6 times faster than JavaScript, while doing more.
- **Its tail grew on LongBench v2's smaller contexts:** p95 1.10 ms under 150 KB (0.46 on December 3) and 1.53 ms from
  150 to 400 KB (0.82), with the machine less loaded than then. The new work is in those requests: long questions with
  words no text says, each looked for one letter away.
- **Memory:** `rein serve` with the XXL store as the parity set compiles it (its notes are shorter than a real model's)
  peaks at 8.1 MB, three runs (8.06 to 8.15 MB). The 12 MB above were measured with another compile of that store, so
  the two are not an A/B.
