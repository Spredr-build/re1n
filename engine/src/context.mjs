// The context of one task, as Rein builds it: a fixed prefix (purpose, every rule) that the cache keeps between tasks;
// then, within a budget of tokens, everything when everything fits, or else the pieces most like the request, grouped
// by file under the file's compiled note and in the file's own order; the rules recalled next to the data they touch;
// what is true today of the subject; and one tool to search or read more, page by page.
// Provider-neutral: the prefix and the first message are text; the tools are plain JSON Schema, and `anthropic()`
// shapes them for the Messages API.

import { chunk } from './chunk.mjs';
import { bm25 } from './search.mjs';
import { tokensOf, words } from './text.mjs';
import { recallSubject } from './memory.mjs';
import { WORDS } from './words.mjs';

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
 * One Rein over one compiled store. Build it once; build a context per task.
 *   budget        tokens of the store a task reads before thinking, and at most per answer of the tool (0.2)
 *   whole         when the whole store costs this many tokens or fewer, a task reads all of it (0.2; default: the budget)
 *   pieces        at most this many pieces, if given; the budget decides otherwise (in 0.1 it was the only limit: 5)
 *   listPaths     the files' paths in the prefix (horse-4); off, the paths show only in the pieces (v5)
 *   compactTools  tools described in one sentence (v5)
 *   trimTables    table pieces keep only the rows that touch the query (v5; off since 0.2: it assumes a lookup, and
 *                 a question that counts or compares needs every row)
 *   oneTool       one tool, `knowledge`, that searches (query) or reads (path, contains, page) (v6)
 *   rulesByNumber the rules are numbered in the prefix and recalled by number, not repeated (v6)
 */
export function createRein(store, { purpose = '', budget = 2000, whole = budget, pieces = null, extraTools = [], listPaths = false, compactTools = false, trimTables = false, oneTool = true, rulesByNumber = true } = {}) {
  const say = WORDS[store.lang] ?? WORDS.es;
  const byPath = new Map(store.docs.map((doc) => [doc.path, doc]));
  const parts = chunk(store.docs);
  const cost = new Map(parts.map((part) => [part.id, tokensOf(part.text)]));
  const search = bm25(parts, (part) => `${part.title} ${part.heading} ${byPath.get(part.path)?.note ?? ''} ${part.text} ${byPath.get(part.path)?.questions ?? ''}`);
  const everything = store.docs.reduce((sum, doc) => sum + tokensOf(doc.text) + tokensOf(doc.note ?? ''), 0);
  const rules = store.rules ?? [];
  const number = new Map(rules.map((rule, index) => [rule.id, index + 1]));
  const ruleLine = (rule) => (rulesByNumber ? `${number.get(rule.id)}. ${rule.text}` : `- ${rule.text}`);
  const prefix = [purpose, rules.length ? [say.rules, ...rules.map(ruleLine)].join('\n') : '', listPaths ? say.paths(store.docs.map((doc) => doc.path).join(', ')) : oneTool ? say.moreOne : say.more].filter(Boolean).join('\n\n');

  /** The best pieces for a query that fit in the budget, best first; a piece too big for what is left is skipped. */
  const pick = (query, within = budget, among = parts) => {
    const ranked = among === parts ? search(query, Infinity).map(({ item }) => item) : bm25(among, (part) => `${part.heading} ${part.text}`)(query, Infinity).map(({ item }) => item);
    const chosen = [];
    let used = 0;
    for (const part of ranked) {
      if (pieces && chosen.length >= pieces) break;
      if (used + cost.get(part.id) > within) continue;
      chosen.push(part);
      used += cost.get(part.id);
    }
    return chosen;
  };

  /** Pieces grouped by file, the file with the best piece first, and inside each file in the file's own order. */
  const grouped = (found, query = '') => {
    const files = new Map();
    for (const part of found) files.set(part.path, [...(files.get(part.path) ?? []), part]);
    const shown = (part) => (trimTables && query ? trimRows(part.text, query, part.path, say) : part.text);
    return [...files.entries()].map(([path, list]) => `[${path}] ${byPath.get(path)?.note ?? ''}\n${list.sort((a, b) => a.index - b.index).map((part) => `› ${shown(part)}`).join('\n')}`).join('\n\n');
  };
  const wholeStore = () => store.docs.map((doc) => `[${doc.path}] ${doc.note ?? ''}\n${doc.text}`).join('\n\n');

  const tools = oneTool ? [
    { name: 'knowledge', description: say.oneTool, input_schema: { type: 'object', properties: { query: { type: 'string' }, path: { type: 'string' }, contains: { type: 'string' }, page: { type: 'integer' } } } },
    ...extraTools,
  ] : [
    { name: 'search_knowledge', description: compactTools ? say.searchShort : say.searchTool, input_schema: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] } },
    { name: 'read_knowledge', description: compactTools ? say.readShort : say.readTool, input_schema: { type: 'object', properties: { path: { type: 'string' }, contains: { type: 'string' }, page: { type: 'integer' } }, required: ['path'] } },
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
    const all = everything <= whole;
    const found = all ? wholeStore() : grouped(pick(query), query);
    const first = [
      found ? `${all ? say.everything : say.pieces}\n\n${found}${recall(found)}` : '',
      subject && memory ? recallSubject(memory, subject, store.lang) : '',
      now ? String(now) : '',
      request,
    ].filter(Boolean).join('\n\n');

    function run(name, input = {}) {
      if (name === 'knowledge') return input.path ? run('read_knowledge', input) : run('search_knowledge', { query: input.query ?? input.contains ?? '' });
      if (name === 'search_knowledge') {
        const text = grouped(pick(String(input.query ?? '')), String(input.query ?? '')) || say.nothing;
        return text + recall(text);
      }
      if (name === 'read_knowledge') {
        const doc = byPath.get(input.path) ?? store.docs.find((one) => one.path.includes(String(input.path ?? '')));
        if (!doc) return say.noFile(input.path);
        const own = parts.filter((part) => part.path === doc.path);
        let text;
        if (input.contains) {
          const hits = pick(String(input.contains), budget, own);
          text = hits.length ? grouped(hits) : say.noPart(doc.path);
        } else if (tokensOf(doc.text) <= budget) text = `[${doc.path}] ${doc.note ?? ''}\n${doc.text}`;
        else {
          // a long file is read page by page, each page as many of its pieces, in order, as fit in the budget
          const pages = [];
          let page = [], used = 0;
          for (const part of own) {
            if (page.length && used + cost.get(part.id) > budget) { pages.push(page); page = []; used = 0; }
            page.push(part);
            used += cost.get(part.id);
          }
          if (page.length) pages.push(page);
          const at = Math.min(Math.max(1, Number(input.page) || 1), pages.length);
          text = `${say.page(doc.path, at, pages.length)}\n${grouped(pages[at - 1])}`;
        }
        return text + recall(text);
      }
      return null;
    }

    /** Recalls the rules a result of one of the app's own tools touches: wrap the text before giving it to the model. */
    const withRules = (text) => text + recall(text);
    return { prefix, first, tools, run, withRules, whole: all };
  }

  return { context, tools, prefix, search: (query, limit = pieces ?? 5) => search(query, limit).map(({ item, score }) => ({ ...item, note: byPath.get(item.path)?.note ?? '', score })) };
}

/** The prefix as Anthropic's Messages API caches it: a system block with a breakpoint. */
export const anthropicSystem = (prefix) => [{ type: 'text', text: prefix, cache_control: { type: 'ephemeral' } }];
