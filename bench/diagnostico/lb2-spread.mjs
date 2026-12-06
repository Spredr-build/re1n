// Offline, no API (DIAGNOSTICO.md §1, §4): on LongBench v2's 90, how many distinct parts of the context RAG and Rein 0.2
// show, and how much text. BLANK=1 blanks every file's note and questions.
//   node diagnostico/lb2-spread.mjs > lb2.json
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
const BENCH = new URL('../', import.meta.url).pathname;
const { bm25, chunk, compile, createRein } = await import(BENCH + 'engine-js/src/index.mjs');
const MODEL = 'claude-haiku-5-5';
let misses = 0;
async function cacheOnly(system, content, { schema } = {}) {
  const key = createHash('sha256').update(`${MODEL}\n${system}\n${content}\n${JSON.stringify(schema ?? null)}`).digest('hex').slice(0, 32);
  const file = `${BENCH}lb2/cache/${key}.json`;
  if (!existsSync(file)) { misses += 1; throw new Error('cache miss'); }
  return JSON.parse(readFileSync(file, 'utf8')).output;
}
const PART = 10_000;
function partsOf(item) {
  const parts = []; let rest = item.context;
  while (rest.length) { let cut = Math.min(PART, rest.length); if (cut < rest.length) { const at = rest.lastIndexOf('\n', cut); if (at > PART * 0.5) cut = at; } parts.push(rest.slice(0, cut)); rest = rest.slice(cut); }
  return parts.map((text, index) => ({ path: `context/part-${String(index + 1).padStart(3, '0')}`, text: `# Part ${index + 1} of ${parts.length}\n\n${text}` }));
}
const queryOf = (item) => `${item.question} ${item.choice_A} ${item.choice_B} ${item.choice_C} ${item.choice_D}`;
const data = JSON.parse(readFileSync(`${BENCH}lb2/data/data.json`, 'utf8'));
const byId = new Map(data.map((d) => [d._id, d]));
const sample = JSON.parse(readFileSync(`${BENCH}lb2/sample.json`, 'utf8'));
const ids = sample.ids ?? sample.sample ?? sample;
const runs = readFileSync(`${BENCH}lb2/runs/runs.jsonl`, 'utf8').trim().split('\n').map(JSON.parse);
const ok = new Map(); for (const r of runs) if (!r.error) ok.set(`${r.cond} ${r.id}`, r.correct ?? r.label ?? r.ok);
const out = [];
for (const id of ids) {
  const item = byId.get(id);
  const docs = partsOf(item);
  const ragParts = bm25(chunk(docs), (p) => p.text)(queryOf(item), 8).map(({ item: p }) => p.path);
  let reinParts = null, wholeShown = false, reinPieces = 0, reinChars = 0;
  try {
    const compiled = await compile({ docs, rules: [], ask: cacheOnly, lang: 'en' }); const store = process.env.BLANK ? { ...compiled, docs: compiled.docs.map((d) => ({ ...d, note: '', questions: '' })) } : compiled;
    const built = createRein(store, { purpose: 'x' }).context({ request: 'x', query: queryOf(item) });
    wholeShown = built.whole;
    reinPieces = (built.first.match(/^› /gm) ?? []).length; reinChars = built.first.length; reinParts = [...built.first.matchAll(/^\[(context\/part-\d+)\]/gm)].map((m) => m[1]);
  } catch (error) { if (!String(error).includes('cache miss')) throw error; }
  out.push({ id, domain: item.domain, parts: docs.length, rag: new Set(ragParts).size, rein: reinParts && new Set(reinParts).size, wholeShown, reinPieces, reinChars, ragChars: bm25(chunk(docs), (p) => p.text)(queryOf(item), 8).reduce((s, { item: p }) => s + p.text.length, 0), okRag: ok.get(`rag ${id}`), okRein2: ok.get(`rein2 ${id}`), okTodo: ok.get(`todo ${id}`) });
}
console.log(JSON.stringify(out));
console.error('cache misses', misses);
