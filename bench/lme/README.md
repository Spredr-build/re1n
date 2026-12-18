# Interpreting LongMemEval runs

The archived `budget` run in `runs2/runs.jsonl` recorded 438 positive grades across 500 questions. That experiment used the JavaScript engine, Claude Haiku, tool access and a separate judge. The Cloud API was not part of that run.

**The archived experiment exposed a source hint.** Reconstructing the first messages with revision `c92369f` showed session identifiers beginning with `answer_` in 497 of 500 cases. Those identifiers correspond to reference sessions. The same paths could appear in tool results. The impact on answer quality is unknown. Keep the historical count separate from measurements with neutral paths. It cannot establish an 85% minimum by category. The original run had 21/30 for preferences and 96/121 for questions across sessions, counting abstentions separately.

## Running with neutral session names

The reader gets the date and a local session number. Only the evaluator maps that number back to a reference ID. The paths use the same convention in the initial context and in tool responses. The scripts `run-lme.mjs` and `run-lme2.mjs` now write to separate folders, `runs-neutral` and `runs2-neutral`, with separate pilot folders. Resuming an incompatible file is rejected. The checked-in historical data and publication tables are preserved.

Run the following from `bench/` to check the input boundary and measure retrieval without a model. The second command requires the LongMemEval-S dataset under `lme/data`.

```sh
node --test lme/sessions.test.mjs
node lme/reach.mjs --arms=budget --budgets=7000
```

Retrieval scores measure the presence of evidence. A new accuracy estimate requires new answers and grading. Keep the raw judgments, reader and judge versions, code revision, data checksum, tool settings and category denominators together. When analyzing a new run, pass its directory explicitly to `analyze-lme2.mjs`. The historical table script still reads the archived folders.
