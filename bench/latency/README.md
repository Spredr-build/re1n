# How long Rein takes on its own

Measured on December 3, 2026. Only Rein's work: no network, no model, no compiling (compiling is the model's time and
the model's bill, reported with each benchmark). Times in milliseconds.

## How

- **Workload:** the big parity set, `node bench/engine-js/parity.mjs --big <file>`: the bench's store at sizes S, L and
  XXL with their 55 tasks, and the 135 LongBench v2 contexts (the 90 and the 45), each with its question. Both engines
  read the same file, so they do the same work; the parity test checks that their answers are the same, byte for byte.
  The stores in that file are compiled by a stand-in compiler, so notes and questions are shorter than a real model's.
- **Operations:** indexing a store (`Rein::new` / `createRein`: cutting the pieces and building the search), building
  a task's context with the default options, and each tool call recorded for that task (10 per task).
- **Repetitions:** 3 warm-up runs, then 15 timed ones of each operation. Percentiles by nearest rank.
- **Rust:** `cargo run --release --example latency -- <file> 15` (release profile, thin LTO), rustc 1.100.
  Its indexing time includes cloning the store, which the JavaScript side does not do.
- **JavaScript:** `node bench/engine-js/latency.mjs <file> 15`, Node 24.22.
- **Machine:** AMD Ryzen 7 7700X (8 cores, 16 threads), 29 GB, Linux 7.0. One thread. Not an idle machine: the load
  average was 4.7 when it started (other work was running), so the tails are wider than they would be on a quiet one,
  for both engines alike. The two ran one after the other, not at the same time.
- **Raw results:** `rust.json`, `js.json`, `machine.txt` in this folder.

### Indexing a store (once, when Rein starts or the store changes)

| store | stores | size | samples | Rust p50 · p95 · p99 | JavaScript p50 · p95 · p99 | JS ÷ Rust at p50 |
|---|---|---|---|---|---|---|
| store S | 1 | 11 KB | 15 | 0.86 · 0.89 · 0.89 | 0.64 · 3.02 · 3.02 | 0.7× |
| store L | 1 | 76 KB | 15 | 5.45 · 5.56 · 5.56 | 4.53 · 5.20 · 5.20 | 0.8× |
| store XXL | 1 | 501 KB | 15 | 38 · 40 · 40 | 32 · 36 · 36 | 0.8× |
| LongBench v2, under 150 KB | 41 | 93 KB | 615 | 6.33 · 10 · 11 | 7.49 · 17 · 22 | 1.2× |
| LongBench v2, 150 to 400 KB | 35 | 276 KB | 525 | 19 · 27 · 29 | 22 · 39 · 44 | 1.2× |
| LongBench v2, over 400 KB | 59 | 627 KB | 885 | 40 · 86 · 118 | 36 · 98 · 146 | 0.9× |

### Building a task's context

| store | stores | size | samples | Rust p50 · p95 · p99 | JavaScript p50 · p95 · p99 | JS ÷ Rust at p50 |
|---|---|---|---|---|---|---|
| store S | 1 | 11 KB | 840 | 0.21 · 0.39 · 0.42 | 0.28 · 0.53 · 0.65 | 1.4× |
| store L | 1 | 76 KB | 840 | 0.39 · 0.46 · 0.64 | 0.50 · 0.62 · 0.73 | 1.3× |
| store XXL | 1 | 501 KB | 840 | 0.41 · 0.49 · 0.52 | 0.61 · 0.89 · 1.11 | 1.5× |
| LongBench v2, under 150 KB | 41 | 93 KB | 615 | 0.46 · 1.21 · 1.47 | 0.66 · 1.69 · 1.96 | 1.4× |
| LongBench v2, 150 to 400 KB | 35 | 276 KB | 525 | 0.61 · 1.90 · 2.31 | 0.89 · 2.91 · 3.65 | 1.5× |
| LongBench v2, over 400 KB | 59 | 627 KB | 885 | 0.65 · 2.43 · 3.83 | 1.20 · 5.80 · 8.46 | 1.8× |

### Answering the tool (search, read, page)

| store | stores | size | samples | Rust p50 · p95 · p99 | JavaScript p50 · p95 · p99 | JS ÷ Rust at p50 |
|---|---|---|---|---|---|---|
| store S | 1 | 11 KB | 8400 | 0.05 · 0.32 · 0.37 | 0.04 · 0.39 · 0.50 | 0.9× |
| store L | 1 | 76 KB | 8400 | 0.29 · 0.42 · 0.62 | 0.20 · 0.55 · 0.69 | 0.7× |
| store XXL | 1 | 501 KB | 8400 | 0.35 · 1.36 · 1.64 | 0.44 · 1.01 · 1.45 | 1.3× |
| LongBench v2, under 150 KB | 41 | 93 KB | 6150 | 0.25 · 0.71 · 1.33 | 0.29 · 0.97 · 1.71 | 1.1× |
| LongBench v2, 150 to 400 KB | 35 | 276 KB | 5250 | 0.28 · 0.97 · 1.92 | 0.34 · 1.43 · 2.92 | 1.2× |
| LongBench v2, over 400 KB | 59 | 627 KB | 8850 | 0.29 · 1.07 · 2.46 | 0.32 · 1.82 · 5.04 | 1.1× |
## What it says

- **Building a context is where Rust wins:** 1.3 to 1.8 times faster at the median, and more in the tail. On the
  largest contexts (627 KB on average) the p99 is 3.8 ms against 8.5 ms. The median stays under 1 ms in every group.
- **Indexing is not faster in Rust.** On the bench's store it is 0.7 to 0.8 times as fast as JavaScript, and about the
  same on LongBench. It happens once, when Rein starts or the store changes: 38 ms for the XXL store (501 KB). This is
  the next thing to optimize.
- **The tool** is about the same in both, under half a millisecond at the median.
- Against a model that takes seconds to answer, none of this is visible to a person. It matters when an agent runs
  many tasks, and in a small VM, where Rein in Rust holds 12 MB against Node's 82 MB with the XXL store (measured
  separately: `rein serve` alone, not this benchmark, whose memory is mostly the 57 MB parity file).
