// Offline, no API: a finer check than «a session was seen» (which favours whatever spreads over more files by design).
// LongMemEval marks the turns that hold the answer (`has_answer`). A turn reached: at least half of its 80-character
// windows are in the first message (strict), or at least one is (lenient). 0.2 against the spread fix, and RAG.
//   node diagnostico/turn-evidence.mjs           PREREGISTRO-spread.md's 374 questions, no notes, default options
//   node diagnostico/turn-evidence.mjs --notes   the 120 of the LongMemEval run, with 0.1's notes from the cache
// Needs diagnostico/engine-02 (see lme/run-spread.mjs) and, for --notes, diagnostico/engine-lme.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';

const BENCH = new URL('../', import.meta.url).pathname;
const ENGINES = { rein02: await import(`${BENCH}diagnostico/engine-02/bench/engine-js/src/index.mjs`), spread: await import(`${BENCH}engine-js/src/index.mjs`) };
const data = JSON.parse(readFileSync(`${BENCH}lme/data/longmemeval_s_cleaned.json`, 'utf8'));
const { ids, pilot = [] } = JSON.parse(readFileSync(`${BENCH}lme/sample.json`, 'utf8'));
const used = new Set([...ids, ...pilot]);
const withNotes = process.argv.includes('--notes');
const MODEL = 'claude-haiku-5-5';
const keyOf = (text) => createHash('sha256').update(text).digest('hex').slice(0, 32);
const compile01 = withNotes ? (await import(`${BENCH}diagnostico/engine-lme/engine/src/index.mjs`)).compile : null;
const cachedAsk = async (system, content, { schema } = {}) => {
  const file = `${BENCH}lme/cache/${keyOf(`${MODEL}\n${system}\n${content}\n${JSON.stringify(schema ?? null)}`)}.json`;
  if (!existsSync(file)) throw new Error('cache miss');
  return JSON.parse(readFileSync(file, 'utf8')).output;
};
const sessionText = (session) => session.map((turn) => `${turn.role}: ${turn.content}`).join('\n');

/** The share of a turn's 80-character windows found in the text the model reads. */
function seen(turn, text) {
  const body = `${turn.role}: ${turn.content}`;
  const windows = [];
  for (let at = 0; at < body.length; at += 80) windows.push(body.slice(at, at + 80));
  return windows.filter((window) => text.includes(window)).length / Math.max(1, windows.length);
}

// the ways compared: RAG's 8 pieces as in the LongMemEval run, and each engine at 8 pieces and with its default budget;
// spread is pinned at 0.5 here, since the engine's default went back to 1
const WAYS = {
  rag: null,
  'rein02 8': ['rein02', { budget: Infinity, pieces: 8, whole: 0 }], 'spread 8': ['spread', { budget: Infinity, pieces: 8, whole: 0, spread: 0.5 }],
  'rein02 budget': ['rein02', {}], 'spread budget': ['spread', { spread: 0.5 }],
};
const rows = [];
const pool = withNotes ? data.filter((one) => ids.includes(one.question_id)) : data.filter((one) => !used.has(one.question_id));
for (const item of pool) {
  const answers = item.haystack_sessions.flat().filter((turn) => turn.has_answer);
  if (!answers.length) continue;
  const docs = item.haystack_sessions.map((session, index) => ({ path: `sessions/${item.haystack_dates[index]} · ${item.haystack_session_ids[index]}`, text: `# Session of ${item.haystack_dates[index]}\n\n${sessionText(session)}`, note: '', questions: '' }));
  let store = { rules: [], lang: 'en', docs };
  if (withNotes) { try { store = await compile01({ docs: docs.map(({ path, text }) => ({ path, text })), rules: [], ask: cachedAsk, lang: 'en' }); } catch { continue; } }
  const row = { type: item.question_type };
  for (const [name, way] of Object.entries(WAYS)) {
    const text = way ? ENGINES[way[0]].createRein(store, way[1]).context({ request: '', query: item.question }).first
      : ENGINES.spread.bm25(ENGINES.spread.chunk(docs), (piece) => `${piece.title} ${piece.text}`)(item.question, 8).map(({ item: piece }) => piece.text).join('\n');
    const sessions = new Set([...text.matchAll(/ · ([^\]\n]+)\]/g)].map((match) => match[1])).size;
    row[name] = { strict: answers.every((turn) => seen(turn, text) >= 0.5), lenient: answers.every((turn) => seen(turn, text) > 0), sessions };
  }
  rows.push(row);
}
const count = (of, name, kind) => of.filter((row) => row[name][kind]).length;
const versus = (of, kind, a, b) => `${of.filter((row) => row[b][kind] && !row[a][kind]).length}–${of.filter((row) => !row[b][kind] && row[a][kind]).length}`;
console.log(`${rows.length} questions with marked answer turns${withNotes ? ', with notes (the 120)' : ', no notes (the 374)'}. Every answer turn reaches the model:`);
for (const kind of ['strict', 'lenient']) {
  console.log(`  ${kind.padEnd(8)} ${Object.keys(WAYS).map((name) => `${name} ${count(rows, name, kind)}`).join(' · ')}`);
  console.log(`           spread against 0.2, wins–losses: 8 pieces ${versus(rows, kind, 'rein02 8', 'spread 8')} · budget ${versus(rows, kind, 'rein02 budget', 'spread budget')}`);
}
const mean = (name) => (rows.reduce((total, row) => total + row[name].sessions, 0) / rows.length).toFixed(2);
console.log(`  distinct sessions in the first message, mean: ${Object.keys(WAYS).filter((name) => name !== 'rag').map((name) => `${name} ${mean(name)}`).join(' · ')}`);
for (const type of [...new Set(rows.map((row) => row.type))].sort()) {
  const of = rows.filter((row) => row.type === type);
  console.log(`  ${type.padEnd(26)} strict, budget: 0.2 ${count(of, 'rein02 budget', 'strict')} · spread ${count(of, 'spread budget', 'strict')} of ${of.length} · rag ${count(of, 'rag', 'strict')}`);
}

// ── --tool (with --notes): the searches Rein really made, answered again; the answer turns in everything it read ──
if (withNotes && process.argv.includes('--tool')) {
  const runs = readFileSync(`${BENCH}lme/runs/runs.jsonl`, 'utf8').trim().split('\n').map((line) => JSON.parse(line)).filter((row) => row.cond === 'rein' && row.calls?.length);
  const calls = new Map(runs.map((row) => [row.qid, row.calls]));
  const forms = { '0.2 (repeats)': ['rein02', {}], 'no repeat, 0.2 order': ['spread', { spread: 1 }], 'no repeat + spread 0.5': ['spread', { spread: 0.5 }] };
  const tally = Object.fromEntries(Object.keys(forms).map((name) => [name, { before: 0, after: 0 }]));
  let questions = 0;
  for (const item of data.filter((one) => calls.has(one.question_id))) {
    const answers = item.haystack_sessions.flat().filter((turn) => turn.has_answer);
    if (!answers.length) continue;
    const docs = item.haystack_sessions.map((session, index) => ({ path: `sessions/${item.haystack_dates[index]} · ${item.haystack_session_ids[index]}`, text: `# Session of ${item.haystack_dates[index]}\n\n${sessionText(session)}` }));
    let store;
    try { store = await compile01({ docs, rules: [], ask: cachedAsk, lang: 'en' }); } catch { continue; }
    questions += 1;
    for (const [name, [engine, options]] of Object.entries(forms)) {
      const task = ENGINES[engine].createRein(store, { budget: Infinity, pieces: 8, whole: 0, ...options }).context({ request: '', query: item.question });
      let read = task.first;
      if (answers.every((turn) => seen(turn, read) >= 0.5)) tally[name].before += 1;
      for (const call of calls.get(item.question_id)) {
        const query = String(call.input?.query ?? call.input?.contains ?? '');
        if (query) read += `\n${task.run('knowledge', { query })}`;
      }
      if (answers.every((turn) => seen(turn, read) >= 0.5)) tally[name].after += 1;
    }
  }
  console.log(`\nThe tool: ${questions} questions where Rein searched (8 pieces each). Every answer turn read, before searching → after:`);
  for (const [name, one] of Object.entries(tally)) console.log(`  ${name.padEnd(24)} ${one.before} → ${one.after}`);
}
