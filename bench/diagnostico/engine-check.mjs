// Offline, no API: the fix measured in search-bench.mjs, run again through the engine itself (createRein), so the
// numbers belong to the code that ships and not to a copy of it. Spread 1 is the order of the search (the default); counted by session.
// A task's searches leave out what it was shown in both (that part has no switch); the tool section counts what that adds.
//   node diagnostico/engine-check.mjs
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { bm25, chunk, createRein } from '../engine-js/src/index.mjs';
import { makeMessyWorld } from '../src/messy.mjs';
import { tasksFor } from '../src/tasks.mjs';
import { CONDITIONS2, prepare } from '../src/conditions2.mjs';

const BENCH = new URL('../', import.meta.url).pathname;
const SPREADS = [1, 0.5];
let misses = 0;
const read = (file) => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')).output : (misses += 1, null));
const keyOf = (text) => createHash('sha256').update(text).digest('hex').slice(0, 32);
const MODEL = 'claude-haiku-5-5';
// src/compile.mjs's prompts, word for word, so the keys match what was paid for (as in search-bench.mjs)
const INDEX_SYSTEM = 'Escribes el índice de los archivos de una tienda. Para el archivo que te dan, escribe UN renglón de máximo 35 palabras que diga qué contiene y qué preguntas responde. Si es una lista o tabla, nombra los tipos de cosas que lista y qué datos trae de cada una, no cada elemento. Si el archivo dice que algo ya no vale, dilo. Responde solo el renglón.';
const QUESTIONS_SYSTEM = 'Te dan un archivo de una tienda. Escribe de 5 a 10 preguntas cortas que un cliente o alguien del equipo haría y que este archivo responde, con palabras de cliente, no con las del archivo (por ejemplo, «¿cuándo me devuelven la plata?» en vez de «plazo de reembolso»). Una por línea, sin numerar.';
const storeCache = (kind, system, content) => read(`${BENCH}compile-cache/${keyOf(`${kind}\n${MODEL}\n${system}\n${content}\nnull`)}.json`);
/** The files a context or an answer of the tool shows, by the `[path]` each group starts with. */
const pathsIn = (text) => [...text.matchAll(/^\[([^\]\n]+)\]/gm)].map((match) => match[1]);

// ── the store: what the context shows, within 2,000 tokens, never whole ──
const store = { rag: 0, total: 0, ...Object.fromEntries(SPREADS.map((spread) => [spread, 0])) };
const storeSplit = { wins: 0, losses: 0 };
for (const size of ['S', 'L', 'XXL']) {
  const world = makeMessyWorld(size);
  const docs = world.docs.map((doc) => ({
    path: doc.path, text: doc.text,
    note: String(storeCache('index', INDEX_SYSTEM, `Archivo: ${doc.path}\n\n${doc.text}`) ?? '').replace(/\s+/g, ' '),
    questions: String(storeCache('questions', QUESTIONS_SYSTEM, `Archivo: ${doc.path}\n\n${doc.text.slice(0, 60_000)}`) ?? ''),
  }));
  const compiled = { docs, rules: [], lang: 'es' };
  const whole = docs.map((doc) => doc.text).join('\n\n');
  const shared = prepare(world);
  const reins = SPREADS.map((spread) => [spread, createRein(compiled, { whole: 0, spread })]);
  for (const task of tasksFor(world, 'all55')) {
    const evidence = Object.entries(task.checks).filter(([name, check]) => !/^(no|sin)/i.test(name) && name !== 'firma_R6' && check(whole) && !check(''));
    if (!evidence.length) continue;
    const reached = (text) => evidence.every(([, check]) => check(text));
    store.total += 1;
    if (reached(CONDITIONS2.rag(world, shared, task, 0).first)) store.rag += 1;
    const got = reins.map(([spread, rein]) => [spread, reached(rein.context({ request: '', query: task.text }).first)]);
    for (const [spread, ok] of got) if (ok) store[spread] += 1;
    if (got[1][1] && !got[0][1]) storeSplit.wins += 1;
    if (!got[1][1] && got[0][1]) storeSplit.losses += 1;
  }
}
console.log(`La tienda: ${store.total} tareas×tamaño. Llega todo lo que la tarea necesita: RAG ${store.rag} · spread 1 ${store[1]} · spread 0,5 ${store[0.5]} (gana ${storeSplit.wins}, pierde ${storeSplit.losses})`);

// ── LongMemEval: the 120 questions, every session with the answer in what the context shows ──
const lmeEngine = new URL('engine-lme/engine/src/index.mjs', import.meta.url).pathname;
if (existsSync(lmeEngine)) {
  const { compile: compile01 } = await import(lmeEngine);
  const lmeAsk = async (system, content, { schema } = {}) => {
    const kept = read(`${BENCH}lme/cache/${keyOf(`${MODEL}\n${system}\n${content}\n${JSON.stringify(schema ?? null)}`)}.json`);
    if (kept === null) throw new Error('cache miss');
    return kept;
  };
  const data = new Map(JSON.parse(readFileSync(`${BENCH}lme/data/longmemeval_s_cleaned.json`, 'utf8')).map((item) => [item.question_id, item]));
  const { ids } = JSON.parse(readFileSync(`${BENCH}lme/sample.json`, 'utf8'));
  const runs = readFileSync(`${BENCH}lme/runs/runs.jsonl`, 'utf8').trim().split('\n').map((line) => JSON.parse(line)).filter((row) => row.cond === 'rein' && row.calls?.length);
  const calls = new Map(runs.map((row) => [row.qid, row.calls]));
  const sessionText = (session) => session.map((turn) => `${turn.role}: ${turn.content}`).join('\n');
  const tally = { questions: 0, rag: 0, eight: { 1: 0, 0.5: 0 }, budget: { 1: 0, 0.5: 0 } };
  const tool = { questions: 0, searches: 0, before: 0, after: 0, fresh: 0 };
  for (const id of ids) {
    const item = data.get(id);
    const docs = item.haystack_sessions.map((session, index) => ({ path: `sessions/${item.haystack_dates[index]} · ${item.haystack_session_ids[index]}`, text: `# Session of ${item.haystack_dates[index]}\n\n${sessionText(session)}` }));
    let compiled;
    try { compiled = await compile01({ docs, rules: [], ask: lmeAsk, lang: 'en' }); } catch { continue; }
    const evidence = item.answer_session_ids ?? [];
    const complete = (paths) => evidence.every((session) => [...paths].some((path) => path.endsWith(` · ${session}`)));
    tally.questions += 1;
    if (complete(bm25(chunk(docs), (piece) => `${piece.title} ${piece.text}`)(item.question, 8).map(({ item: piece }) => piece.path))) tally.rag += 1;
    for (const spread of SPREADS) {
      if (complete(pathsIn(createRein(compiled, { budget: Infinity, pieces: 8, whole: 0, spread }).context({ request: '', query: item.question }).first))) tally.eight[spread] += 1;
      if (complete(pathsIn(createRein(compiled, { whole: 0, spread }).context({ request: '', query: item.question }).first))) tally.budget[spread] += 1;
    }
    // the searches Rein really made, answered again by today's engine: 8 pieces each, as in search-bench.mjs --tool
    if (!calls.has(id)) continue;
    const task = createRein(compiled, { budget: Infinity, pieces: 8, whole: 0 }).context({ request: '', query: item.question });
    const paths = new Set(pathsIn(task.first));
    tool.questions += 1;
    if (complete(paths)) tool.before += 1;
    for (const call of calls.get(id)) {
      const query = String(call.input?.query ?? call.input?.contains ?? '');
      if (!query) continue;
      const had = task.shown().length;
      for (const path of pathsIn(task.run('knowledge', { query }))) paths.add(path);
      tool.searches += 1;
      tool.fresh += task.shown().length - had;
    }
    if (complete(paths)) tool.after += 1;
  }
  console.log(`LongMemEval: ${tally.questions} preguntas. Todas las sesiones con la respuesta, 8 pedazos · presupuesto:`);
  console.log(`  RAG ${tally.rag} (8 pedazos) · spread 1 ${tally.eight[1]} · ${tally.budget[1]} · spread 0,5 ${tally.eight[0.5]} · ${tally.budget[0.5]}`);
  console.log(`La herramienta: ${tool.questions} preguntas, ${tool.searches} búsquedas; ${tool.fresh} pedazos nuevos; con toda la evidencia antes de buscar ${tool.before}, después ${tool.after}`);
}
if (misses) console.log(`(${misses} respuestas del compilador no estaban en caché; esos archivos van sin nota)`);
