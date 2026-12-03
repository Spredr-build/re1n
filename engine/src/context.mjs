// The context of one task, as Rein builds it (measured in ../bench as horse-4, then horse-6): a fixed prefix (purpose, every rule, the files' paths) that
// the cache keeps between tasks; the pieces most like the request grouped by file under the file's compiled note; the
// rules recalled next to the data they touch; what is true today of the subject; and two tools to ask for more.
// Provider-neutral: the prefix and the first message are text; the tools are plain JSON Schema, and `anthropic()`
// shapes them for the Messages API.

import { chunk } from './chunk.mjs';
import { bm25 } from './search.mjs';
import { words } from './text.mjs';
import { recallSubject } from './memory.mjs';
import { WORDS } from './words.mjs';

const PIECE_SHOWN = 900;

/** Keeps a table piece's header and the rows that share words with the query (up to `most`), saying how many were
 *  left out; with no row in common, its first 3. Prose pieces pass whole. */
function trimRows(text, query, path, say, most = 6) {
  const lines = text.split('\n');
  if (!lines[0]?.startsWith('|') || lines.length <= 3) return text;
  const header = lines.slice(0, 2);
  const rows = lines.slice(2);
  const wanted = new Set(words(query));
  const scored = rows.map((row, index) => ({ row, index, score: words(row).filter((word) => wanted.has(word)).length }));
  let kept = scored.filter((one) => one.score > 0).sort((a, b) => b.score - a.score).slice(0, most).sort((a, b) => a.index - b.index);
  if (!kept.length) kept = scored.slice(0, 3);
  const left = rows.length - kept.length;
  return [...header, ...kept.map((one) => one.row), ...(left > 0 ? [say.rowsLeft(left, path)] : [])].join('\n');
}

/**
 * One Rein over one compiled store. Build it once; build a context per task. The defaults are horse-6, the form that
 * read less than RAG before thinking and did not lose accuracy to horse-4 (../bench/PREREGISTRO-v6.md). Every
 * option can be turned back to horse-4 (listPaths: true, trimTables: false, oneTool: false, rulesByNumber: false).
 *   listPaths     the files' paths in the prefix (horse-4); off, the paths show only in the pieces (v5)
 *   compactTools  tools described in one sentence (v5)
 *   trimTables    table pieces keep only the rows that touch the query (v5)
 *   oneTool       one tool, `knowledge`, that searches (query) or reads (path) (v6)
 *   rulesByNumber the rules are numbered in the prefix and recalled by number, not repeated (v6)
 */
export function createRein(store, { purpose = '', pieces = 5, extraTools = [], listPaths = false, compactTools = false, trimTables = true, oneTool = true, rulesByNumber = true } = {}) {
  const say = WORDS[store.lang] ?? WORDS.es;
  const byPath = new Map(store.docs.map((doc) => [doc.path, doc]));
  const parts = chunk(store.docs);
  const search = bm25(parts, (part) => `${part.title} ${byPath.get(part.path)?.note ?? ''} ${part.text} ${byPath.get(part.path)?.questions ?? ''}`);
  const rules = store.rules ?? [];
  const number = new Map(rules.map((rule, index) => [rule.id, index + 1]));
  const ruleLine = (rule) => (rulesByNumber ? `${number.get(rule.id)}. ${rule.text}` : `- ${rule.text}`);
  const prefix = [purpose, rules.length ? [say.rules, ...rules.map(ruleLine)].join('\n') : '', listPaths ? say.paths(store.docs.map((doc) => doc.path).join(', ')) : oneTool ? say.moreOne : say.more].filter(Boolean).join('\n\n');

  const grouped = (found, query = '') => {
    const files = new Map();
    for (const part of found) files.set(part.path, [...(files.get(part.path) ?? []), part]);
    const shown = (part) => (trimTables && query ? trimRows(part.text, query, part.path, say) : part.text).slice(0, PIECE_SHOWN);
    return [...files.entries()].map(([path, list]) => `[${path}] ${byPath.get(path)?.note ?? ''}\n${list.map((part) => `› ${shown(part)}`).join('\n')}`).join('\n\n');
  };

  const tools = oneTool ? [
    { name: 'knowledge', description: say.oneTool, input_schema: { type: 'object', properties: { query: { type: 'string' }, path: { type: 'string' }, contains: { type: 'string' } } } },
    ...extraTools,
  ] : [
    { name: 'search_knowledge', description: compactTools ? say.searchShort : say.searchTool, input_schema: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] } },
    { name: 'read_knowledge', description: compactTools ? say.readShort : say.readTool, input_schema: { type: 'object', properties: { path: { type: 'string' }, contains: { type: 'string' } }, required: ['path'] } },
    ...extraTools,
  ];

  /** The context of one task. `subject` names whose memory to bring; `memory` is Rein's memory object. */
  /** `query` is what the search reads (the request by default); `request` is what the model reads. */
  function context({ request, query = request, subject = null, memory = null, now = null }) {
    const recalled = new Set();
    const recall = (text) => {
      const present = new Set(words(text));
      const due = rules.filter((rule) => !rule.always && !recalled.has(rule.id) && rule.topics.some((topic) => words(topic).some((word) => present.has(word))));
      for (const rule of due) recalled.add(rule.id);
      if (!due.length) return '';
      return rulesByNumber ? `\n\n${say.recallNumbers(due.map((rule) => number.get(rule.id)))}` : `\n\n${say.recall} ${due.map((rule) => rule.text).join(' ')}`;
    };
    const found = grouped(search(query, pieces).map(({ item }) => item), query);
    const first = [
      found ? `${say.pieces}\n\n${found}${recall(found)}` : '',
      subject && memory ? recallSubject(memory, subject, store.lang) : '',
      now ? String(now) : '',
      request,
    ].filter(Boolean).join('\n\n');

    function run(name, input = {}) {
      if (name === 'knowledge') return input.path ? run('read_knowledge', input) : run('search_knowledge', { query: input.query ?? input.contains ?? '' });
      if (name === 'search_knowledge') {
        const text = grouped(search(String(input.query ?? ''), pieces).map(({ item }) => item), String(input.query ?? '')) || say.nothing;
        return text + recall(text);
      }
      if (name === 'read_knowledge') {
        const doc = byPath.get(input.path) ?? store.docs.find((one) => one.path.includes(String(input.path ?? '')));
        if (!doc) return say.noFile(input.path);
        const own = parts.filter((part) => part.path === doc.path);
        let text;
        if (input.contains) {
          const wanted = words(String(input.contains));
          const hits = own.filter((part) => { const have = new Set(words(part.text)); return wanted.every((word) => have.has(word)); });
          text = hits.length ? grouped(hits.slice(0, 3)) : say.noPart(doc.path);
        } else text = doc.text.length <= 6_000 ? `[${doc.path}] ${doc.note}\n${doc.text}` : say.long(doc.path, own.length);
        return text + recall(text);
      }
      return null;
    }

    /** Recalls the rules a result of one of the app's own tools touches: wrap the text before giving it to the model. */
    const withRules = (text) => text + recall(text);
    return { prefix, first, tools, run, withRules };
  }

  return { context, tools, prefix, search: (query, limit = pieces) => search(query, limit).map(({ item, score }) => ({ ...item, note: byPath.get(item.path)?.note ?? '', score })) };
}

/** The prefix as Anthropic's Messages API caches it: a system block with a breakpoint. */
export const anthropicSystem = (prefix) => [{ type: 'text', text: prefix, cache_control: { type: 'ephemeral' } }];
