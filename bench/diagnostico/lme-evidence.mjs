// Offline, no API (PREREGISTRO-lme.md's runs, DIAGNOSTICO.md §1): rebuild what Rein and RAG put in front of the model on each
// LongMemEval question, the compiler's answers read from lme/cache only, and count the evidence sessions each one showed.
//   BLANK=1 blanks every file's note and questions, to see what they do to the search.
//   node diagnostico/lme-evidence.mjs > lme.json
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
const BENCH = new URL('../', import.meta.url).pathname;
// the engine LongMemEval ran with (commit 0143ad5): git -C ../.. archive 0143ad5 engine/src | tar -x -C engine-lme
const { bm25, chunk, compile, createRein } = await import(new URL('engine-lme/engine/src/index.mjs', import.meta.url).pathname);
const MODEL = 'claude-haiku-5-5';
let misses = 0;
async function cacheOnly(system, content, { schema } = {}) {
  const key = createHash('sha256').update(`${MODEL}\n${system}\n${content}\n${JSON.stringify(schema ?? null)}`).digest('hex').slice(0, 32);
  const file = `${BENCH}lme/cache/${key}.json`;
  if (!existsSync(file)) { misses += 1; throw new Error('cache miss'); }
  return JSON.parse(readFileSync(file, 'utf8')).output;
}
const data = JSON.parse(readFileSync(`${BENCH}lme/data/longmemeval_s_cleaned.json`, 'utf8'));
const byId = new Map(data.map((d) => [d.question_id, d]));
const { ids } = JSON.parse(readFileSync(`${BENCH}lme/sample.json`, 'utf8'));
const rows = readFileSync(`${BENCH}lme/runs/runs.jsonl`, 'utf8').trim().split('\n').map(JSON.parse);
const label = new Map(); for (const r of rows) label.set(r.qid + '|' + r.cond, r.label);
const sessionText = (s) => s.map((t) => `${t.role}: ${t.content}`).join('\n');
const docsOf = (item) => item.haystack_sessions.map((s, i) => ({ path: `sessions/${item.haystack_dates[i]} · ${item.haystack_session_ids[i]}`, text: `# Session of ${item.haystack_dates[i]}\n\n${sessionText(s)}` }));
const sid = (path) => path.split(' · ').pop();
const out = [];
for (const id of ids) {
  const item = byId.get(id);
  const evidence = new Set(item.answer_session_ids ?? []);
  const pieces = chunk(docsOf(item));
  const ragPicks = bm25(pieces, (p) => `${p.title} ${p.text}`)(item.question, 8).map(({ item: p }) => sid(p.path));
  let reinPicks = null;
  try {
    const compiled = await compile({ docs: docsOf(item), rules: [], ask: cacheOnly, lang: 'en' }); const store = process.env.BLANK ? { ...compiled, docs: compiled.docs.map((d) => ({ ...d, note: '', questions: '' })) } : compiled;
    const built = createRein(store, { pieces: 8 }).context({ request: item.question, query: item.question });
    reinPicks = [...built.first.matchAll(/^\[sessions\/[^\]]*· ([^\]]+)\]/gm)].map((m) => m[1]);
    // count pieces per file
    const blocks = built.first.split(/\n\n(?=\[sessions\/)/).filter((b) => b.startsWith('[sessions/'));
    reinPicks = blocks.flatMap((b) => { const s = b.match(/· ([^\]]+)\]/)[1]; return Array((b.match(/^› /gm) ?? []).length).fill(s); });
  } catch (error) { if (!String(error).includes('cache miss')) throw error; }
  const cover = (picks) => picks ? [...evidence].filter((e) => picks.includes(e)).length : null;
  out.push({ id, type: item.question_type, evidence: evidence.size, rag: { files: new Set(ragPicks).size, cover: cover(ragPicks), ok: label.get(id + '|rag') }, rein: reinPicks && { files: new Set(reinPicks).size, cover: cover(reinPicks), ok: label.get(id + '|rein') } });
}
console.log(JSON.stringify(out));
console.error('cache misses', misses);
