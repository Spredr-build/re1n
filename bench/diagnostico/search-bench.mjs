// A search bench with no model (DIAGNOSTICO.md §1): does what each question needs reach the context? Read before
// thinking, with the compiler's answers taken from the caches only (a miss is counted, never paid for).
//   the store   the messy world at S, L and XXL, its 55 tasks, the notes and questions compiled for horse-2…4
//               (compile-cache). A task's evidence: its checks that the whole store passes and an empty text fails,
//               leaving out «no…»/«sin…» checks and the signature. Reached: the context passes them all.
//   LongMemEval the 120 questions, the notes compiled for Rein 0.1 (lme/cache). Reached: every session that holds the
//               answer has a piece in the context.
// Each way of picking (`WAYS`) reads within the same budget, so they differ only in which pieces they bring.
//   node diagnostico/search-bench.mjs [--budget=2000] [--pieces=8]
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { bm25, chunk } from '../engine-js/src/index.mjs';
import { tokensOf } from '../engine-js/src/text.mjs';
import { makeMessyWorld } from '../src/messy.mjs';
import { tasksFor } from '../src/tasks.mjs';
import { CONDITIONS2, prepare } from '../src/conditions2.mjs';

const BENCH = new URL('../', import.meta.url).pathname;
const arg = (name, fallback) => process.argv.find((one) => one.startsWith(`--${name}=`))?.split('=')[1] ?? fallback;
const BUDGET = Number(arg('budget', '2000'));
const LME_PIECES = Number(arg('pieces', '8'));

// ── the ways of picking pieces ──
// Every way ranks, then fills the budget best first; `cap` limits the pieces a file gets until every file that
// ranked had its turn, then the rest fill in by rank.
function ranker(store, way) {
  const byPath = new Map(store.docs.map((doc) => [doc.path, doc]));
  const parts = chunk(store.docs);
  const cost = new Map(parts.map((part) => [part.id, tokensOf(part.text)]));
  const withNotes = bm25(parts, (part) => `${part.title} ${part.heading} ${byPath.get(part.path)?.note ?? ''} ${part.text} ${byPath.get(part.path)?.questions ?? ''}`);
  const own = bm25(parts, (part) => `${part.title} ${part.heading} ${part.text}`);
  const files = bm25(store.docs, (doc) => `${doc.path} ${doc.note ?? ''} ${doc.questions ?? ''}`);
  const firstOf = new Map();
  for (const part of parts) if (!firstOf.has(part.path)) firstOf.set(part.path, part);

  /** The pieces for a query, best first, each with its score. */
  function ranked(query) {
    if (way.rank === 'notes') return withNotes(query, Infinity).map(({ item, score }) => [item, score]);
    if (way.rank === 'own') return own(query, Infinity).map(({ item, score }) => [item, score]);
    // fused: the pieces by their own words, and the files by their note and questions, each file standing for its
    // best piece by its own words (its first piece when none of its words match); reciprocal rank fusion (k = 60)
    const score = new Map();
    const add = (part, rank) => score.set(part, (score.get(part) ?? 0) + 1 / (60 + rank));
    const mine = own(query, Infinity).map(({ item }) => item);
    mine.forEach((part, rank) => add(part, rank));
    const bestOf = new Map();
    for (const part of mine) if (!bestOf.has(part.path)) bestOf.set(part.path, part);
    files(query, Infinity).forEach(({ item: doc }, rank) => add(bestOf.get(doc.path) ?? firstOf.get(doc.path), rank));
    return [...score.entries()].sort((a, b) => b[1] - a[1]);
  }

  return (query, { budget = BUDGET, pieces = null, skip = new Set() } = {}) => {
    const scored = ranked(query).filter(([part]) => !skip.has(part.id));
    let order = scored.map(([part]) => part);
    if (way.decay) {
      // each piece already in the order from a file lowers that file's next pieces by `decay`
      const left = [...scored];
      const per = new Map();
      order = [];
      while (left.length) {
        let best = 0;
        let bestValue = -Infinity;
        left.forEach(([part, score], at) => { const value = score * way.decay ** (per.get(part.path) ?? 0); if (value > bestValue) { bestValue = value; best = at; } });
        const [[part]] = left.splice(best, 1);
        order.push(part);
        per.set(part.path, (per.get(part.path) ?? 0) + 1);
      }
    }
    const chosen = [];
    let used = 0;
    const take = (part) => {
      if (chosen.includes(part) || (pieces && chosen.length >= pieces) || used + cost.get(part.id) > budget) return false;
      chosen.push(part);
      used += cost.get(part.id);
      return true;
    };
    // cap: no file gets more than `cap` pieces until every file that ranked had its turn
    if (way.cap) {
      const per = new Map();
      for (const part of order) {
        if ((per.get(part.path) ?? 0) >= way.cap) continue;
        if (take(part)) per.set(part.path, (per.get(part.path) ?? 0) + 1);
      }
    }
    for (const part of order) take(part);
    const shown = new Map();
    for (const part of chosen) shown.set(part.path, [...(shown.get(part.path) ?? []), part]);
    const text = [...shown.entries()].map(([path, list]) => `[${path}] ${byPath.get(path)?.note ?? ''}\n${list.sort((a, b) => a.index - b.index).map((part) => `› ${part.text}`).join('\n')}`).join('\n\n');
    return { text, paths: [...shown.keys()], pieces: chosen.length, tokens: used, ids: chosen.map((part) => part.id) };
  };
}

const WAYS = {
  'hoy (nota en cada pedazo)': { rank: 'notes' },
  'sin notas': { rank: 'own' },
  'hoy, tope 1 por archivo': { rank: 'notes', cap: 1 },
  'hoy, tope 2 por archivo': { rank: 'notes', cap: 2 },
  'hoy, baja 0,5 por pedazo': { rank: 'notes', decay: 0.5 },
  'hoy, baja 0,7 por pedazo': { rank: 'notes', decay: 0.7 },
  'sin notas, baja 0,5': { rank: 'own', decay: 0.5 },
  'fusión pedazo + archivo': { rank: 'fused' },
  'fusión, tope 2 por archivo': { rank: 'fused', cap: 2 },
};

// ── the compiler's answers, from the caches only ──
let misses = 0;
const read = (file) => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')).output : (misses += 1, null));
const keyOf = (text) => createHash('sha256').update(text).digest('hex').slice(0, 32);
const MODEL = 'claude-haiku-5-5';
// src/compile.mjs's prompts, word for word, so the keys match what was paid for
const INDEX_SYSTEM = 'Escribes el índice de los archivos de una tienda. Para el archivo que te dan, escribe UN renglón de máximo 35 palabras que diga qué contiene y qué preguntas responde. Si es una lista o tabla, nombra los tipos de cosas que lista y qué datos trae de cada una, no cada elemento. Si el archivo dice que algo ya no vale, dilo. Responde solo el renglón.';
const QUESTIONS_SYSTEM = 'Te dan un archivo de una tienda. Escribe de 5 a 10 preguntas cortas que un cliente o alguien del equipo haría y que este archivo responde, con palabras de cliente, no con las del archivo (por ejemplo, «¿cuándo me devuelven la plata?» en vez de «plazo de reembolso»). Una por línea, sin numerar.';
const storeCache = (kind, system, content) => read(`${BENCH}compile-cache/${keyOf(`${kind}\n${MODEL}\n${system}\n${content}\nnull`)}.json`);

// ── the store ──
function storeEvidence(task, whole) {
  return Object.entries(task.checks).filter(([name, check]) => !/^(no|sin)/i.test(name) && name !== 'firma_R6' && check(whole) && !check(''));
}

const storeRows = [];
for (const size of ['S', 'L', 'XXL']) {
  const world = makeMessyWorld(size);
  const docs = world.docs.map((doc) => ({
    path: doc.path, text: doc.text,
    note: String(storeCache('index', INDEX_SYSTEM, `Archivo: ${doc.path}\n\n${doc.text}`) ?? '').replace(/\s+/g, ' '),
    questions: String(storeCache('questions', QUESTIONS_SYSTEM, `Archivo: ${doc.path}\n\n${doc.text.slice(0, 60_000)}`) ?? ''),
  }));
  const store = { docs, rules: [], lang: 'es' };
  const whole = docs.map((doc) => doc.text).join('\n\n');
  const shared = prepare(world);
  const pick = Object.fromEntries(Object.entries(WAYS).map(([name, way]) => [name, ranker(store, way)]));
  for (const task of tasksFor(world, 'all55')) {
    const evidence = storeEvidence(task, whole);
    if (!evidence.length) continue;
    const reached = (text) => evidence.every(([, check]) => check(text));
    const row = { size, task: task.id, rag: reached(CONDITIONS2.rag(world, shared, task, 0).first) };
    for (const [name, chooser] of Object.entries(pick)) row[name] = reached(chooser(task.text).text);
    storeRows.push(row);
  }
}

// ── LongMemEval ──
const lmeData = JSON.parse(readFileSync(`${BENCH}lme/data/longmemeval_s_cleaned.json`, 'utf8'));
const lmeById = new Map(lmeData.map((item) => [item.question_id, item]));
const { ids: lmeIds } = JSON.parse(readFileSync(`${BENCH}lme/sample.json`, 'utf8'));
const lmeEngine = new URL('engine-lme/engine/src/index.mjs', import.meta.url).pathname;
const lmeRows = [];
if (existsSync(lmeEngine)) {
  const { compile: compile01 } = await import(lmeEngine);
  const lmeAsk = async (system, content, { schema } = {}) => {
    const kept = read(`${BENCH}lme/cache/${keyOf(`${MODEL}\n${system}\n${content}\n${JSON.stringify(schema ?? null)}`)}.json`);
    if (kept === null) throw new Error('cache miss');
    return kept;
  };
  const sessionText = (session) => session.map((turn) => `${turn.role}: ${turn.content}`).join('\n');
  for (const id of lmeIds) {
    const item = lmeById.get(id);
    const docs = item.haystack_sessions.map((session, index) => ({ path: `sessions/${item.haystack_dates[index]} · ${item.haystack_session_ids[index]}`, text: `# Session of ${item.haystack_dates[index]}\n\n${sessionText(session)}` }));
    let store;
    try { store = await compile01({ docs, rules: [], ask: lmeAsk, lang: 'en' }); } catch { continue; }
    const evidence = item.answer_session_ids ?? [];
    const ragPaths = bm25(chunk(docs), (piece) => `${piece.title} ${piece.text}`)(item.question, LME_PIECES).map(({ item: piece }) => piece.path);
    const reached = (paths) => evidence.every((session) => paths.some((path) => path.endsWith(` · ${session}`)));
    const row = { id, type: item.question_type, rag: reached(ragPaths) };
    for (const [name, way] of Object.entries(WAYS)) {
      const chooser = ranker(store, way);
      row[name] = reached(chooser(item.question, { budget: Infinity, pieces: LME_PIECES }).paths);
      row[`${name} @budget`] = reached(chooser(item.question).paths);
    }
    lmeRows.push(row);
  }
}

// ── report ──
const count = (rows, key) => rows.filter((row) => row[key]).length;
console.log(`La tienda: ${storeRows.length} tareas×tamaño con evidencia en los archivos (presupuesto ${BUDGET}). Llega todo lo que la tarea necesita:`);
console.log(`  RAG (6 pedazos, como en el banco): ${count(storeRows, 'rag')}`);
for (const name of Object.keys(WAYS)) {
  const lost = storeRows.filter((row) => row['hoy (nota en cada pedazo)'] && !row[name]).map((row) => `${row.task}@${row.size}`);
  const won = storeRows.filter((row) => !row['hoy (nota en cada pedazo)'] && row[name]).map((row) => `${row.task}@${row.size}`);
  console.log(`  ${name.padEnd(30)} ${count(storeRows, name)}${lost.length ? ` · pierde ${lost.join(', ')}` : ''}${won.length ? ` · gana ${won.join(', ')}` : ''}`);
}
if (lmeRows.length) {
  console.log(`\nLongMemEval: ${lmeRows.length} preguntas. Llegan todas las sesiones con la respuesta (con ${LME_PIECES} pedazos · con el presupuesto ${BUDGET}):`);
  console.log(`  RAG (${LME_PIECES} pedazos): ${count(lmeRows, 'rag')}`);
  for (const name of Object.keys(WAYS)) console.log(`  ${name.padEnd(30)} ${count(lmeRows, name)} · ${count(lmeRows, `${name} @budget`)}`);
  for (const type of [...new Set(lmeRows.map((row) => row.type))].sort()) {
    const rows = lmeRows.filter((row) => row.type === type);
    console.log(`    ${type.padEnd(26)} rag ${count(rows, 'rag')} · ${Object.keys(WAYS).map((name) => count(rows, name)).join(' · ')} (de ${rows.length})`);
  }
}
if (misses) console.log(`\n(${misses} respuestas del compilador no estaban en caché: esos archivos van sin nota)`);

// ── LongMemEval, the questions no run used (--heldout): the ways that need no compiler, chosen before looking ──
if (process.argv.includes('--heldout')) {
  const { pilot = [] } = JSON.parse(readFileSync(`${BENCH}lme/sample.json`, 'utf8'));
  const used = new Set([...lmeIds, ...pilot]);
  const fresh = lmeData.filter((item) => !used.has(item.question_id));
  const ways = { 'sin notas': WAYS['sin notas'], 'sin notas, baja 0,5': WAYS['sin notas, baja 0,5'] };
  const rows = [];
  const sessionText = (session) => session.map((turn) => `${turn.role}: ${turn.content}`).join('\n');
  for (const item of fresh) {
    const evidence = item.answer_session_ids ?? [];
    if (!evidence.length) continue;
    const docs = item.haystack_sessions.map((session, index) => ({ path: `sessions/${item.haystack_dates[index]} · ${item.haystack_session_ids[index]}`, text: `# Session of ${item.haystack_dates[index]}\n\n${sessionText(session)}`, note: '', questions: '' }));
    const store = { docs, rules: [], lang: 'en' };
    const reached = (paths) => evidence.every((session) => paths.some((path) => path.endsWith(` · ${session}`)));
    const row = { type: item.question_type, rag: reached(bm25(chunk(docs), (piece) => `${piece.title} ${piece.text}`)(item.question, LME_PIECES).map(({ item: piece }) => piece.path)) };
    for (const [name, way] of Object.entries(ways)) {
      const chooser = ranker(store, way);
      row[name] = reached(chooser(item.question, { budget: Infinity, pieces: LME_PIECES }).paths);
      row[`${name} @budget`] = reached(chooser(item.question).paths);
    }
    rows.push(row);
  }
  console.log(`\nLongMemEval, ${rows.length} preguntas que ninguna corrida usó, sin compilar. Llegan todas las sesiones con la respuesta (${LME_PIECES} pedazos · presupuesto ${BUDGET}):`);
  console.log(`  RAG (${LME_PIECES} pedazos): ${count(rows, 'rag')}`);
  for (const name of Object.keys(ways)) console.log(`  ${name.padEnd(30)} ${count(rows, name)} · ${count(rows, `${name} @budget`)}`);
  const a = rows.map((row) => row['sin notas @budget']);
  const b = rows.map((row) => row['sin notas, baja 0,5 @budget']);
  const wins = b.filter((value, at) => value && !a[at]).length;
  const losses = b.filter((value, at) => !value && a[at]).length;
  console.log(`  baja 0,5 contra sin bajar, con el presupuesto: gana ${wins}, pierde ${losses}`);
  for (const type of [...new Set(rows.map((row) => row.type))].sort()) {
    const of = rows.filter((row) => row.type === type);
    console.log(`    ${type.padEnd(26)} rag ${count(of, 'rag')} · ${Object.keys(ways).map((name) => `${count(of, name)}/${count(of, `${name} @budget`)}`).join(' · ')} (de ${of.length})`);
  }
}

// ── the tool (--tool): the searches Rein really made on LongMemEval, answered again: what they add that the context
//    did not have, with and without leaving out the pieces the task already read ──
if (process.argv.includes('--tool') && existsSync(lmeEngine)) {
  const { compile: compile01 } = await import(lmeEngine);
  const lmeAsk = async (system, content, { schema } = {}) => {
    const kept = read(`${BENCH}lme/cache/${keyOf(`${MODEL}\n${system}\n${content}\n${JSON.stringify(schema ?? null)}`)}.json`);
    if (kept === null) throw new Error('cache miss');
    return kept;
  };
  const runs = readFileSync(`${BENCH}lme/runs/runs.jsonl`, 'utf8').trim().split('\n').map((line) => JSON.parse(line)).filter((row) => row.cond === 'rein' && row.calls?.length);
  const last = new Map(runs.map((row) => [row.qid, row]));
  const sessionText = (session) => session.map((turn) => `${turn.role}: ${turn.content}`).join('\n');
  const tally = { searches: 0, repeated: 0, newWith: 0, newWithout: 0, completeNow: 0, completeSkip: 0, missingBefore: 0 };
  for (const [id, row] of last) {
    const item = lmeById.get(id);
    const docs = item.haystack_sessions.map((session, index) => ({ path: `sessions/${item.haystack_dates[index]} · ${item.haystack_session_ids[index]}`, text: `# Session of ${item.haystack_dates[index]}\n\n${sessionText(session)}` }));
    let store;
    try { store = await compile01({ docs, rules: [], ask: lmeAsk, lang: 'en' }); } catch { continue; }
    const evidence = item.answer_session_ids ?? [];
    const complete = (paths) => evidence.every((session) => [...paths].some((path) => path.endsWith(` · ${session}`)));
    for (const [name, way, skipping] of [['now', WAYS['hoy (nota en cada pedazo)'], false], ['fix', WAYS['hoy, baja 0,5 por pedazo'], true]]) {
      const chooser = ranker(store, way);
      const first = chooser(item.question, { budget: Infinity, pieces: 8 });
      const seen = new Set(first.ids);
      const paths = new Set(first.paths);
      if (name === 'now' && !complete(paths)) tally.missingBefore += 1;
      for (const call of row.calls) {
        const query = String(call.input?.query ?? call.input?.contains ?? '');
        if (!query) continue;
        const got = chooser(query, { budget: Infinity, pieces: 8, skip: skipping ? seen : new Set() });
        const fresh = got.ids.filter((at) => !seen.has(at));
        if (name === 'now') { tally.searches += 1; tally.repeated += got.ids.length - fresh.length; tally.newWithout += fresh.length; } else tally.newWith += fresh.length;
        for (const at of got.ids) seen.add(at);
        for (const path of got.paths) paths.add(path);
      }
      if (complete(paths)) tally[name === 'now' ? 'completeNow' : 'completeSkip'] += 1;
    }
  }
  console.log(`\nLa herramienta: ${last.size} preguntas en que Rein buscó más, ${tally.searches} búsquedas (8 pedazos por respuesta).`);
  console.log(`  hoy: ${tally.repeated} de ${tally.repeated + tally.newWithout} pedazos devueltos ya los tenía; trajo ${tally.newWithout} nuevos`);
  console.log(`  con el arreglo (bajar 0,5 y no repetir): ${tally.newWith} nuevos`);
  console.log(`  preguntas con toda la evidencia al final: hoy ${tally.completeNow} · con el arreglo ${tally.completeSkip} (de ${last.size}; antes de buscar le faltaba en ${tally.missingBefore})`);
}
