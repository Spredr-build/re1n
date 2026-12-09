// The contexts of PREREGISTRO-lme-v2.md: what a task reads before thinking, built with no model at write time.
// Every arm but the two engine arms (`bare`, `budget`) is built here, bench-side, so the engine stays as it is until
// one of them earns a port. An arm is a choice of pieces, a scorer and a budget:
//   pieces   `session`: the engine's own pieces of each session (chunk, ~900 characters)
//            `turn`: one message each, a long assistant reply cut in parts that each start with what was asked
//   scorer   BM25 over the engine's words, or over lemmas (`lemma`), plus the question's names (`entity`), times a
//            preference for later sessions (`recency`)
// The chosen pieces are shown by session, oldest first, under the session's date, and the `knowledge` tool brings
// more pieces the task has not seen.

import { chunk, createRein } from '../engine-js/src/index.mjs';
import { plain, tokensOf, words } from '../engine-js/src/text.mjs';

export const INSTRUCTION = 'Answer the question using the chat history. Be concise. If the history does not contain what is needed, say that you do not know.';
const MORE = 'Ask for more with knowledge if what you have is not enough.';
const LATEST = 'When the history gives different values for the same thing on different dates, the most recent one holds, unless the question asks about an earlier time.';
const TOOL_TEXT = 'Searches the chat history for more pieces like the query. Pieces already shown are not shown again.';
const PIECE_MOST = 900;
const ASKED_MOST = 160;

// the parameters tuned on the questions outside the sample (PREREGISTRO-lme-v2.md, «Ajuste»), then frozen
export const TUNED = { entity: 0.25, recency: 0.5 };

/** Every arm: its pieces, scorer, budget in tokens and piece cap (null: the budget decides). */
export const ARMS = {
  bare: { engine: true, budget: 2000, pieces: 8 },
  budget: { engine: true, budget: 7000, pieces: null },
  v2base: { pieces: 'session', budget: 2000, cap: 8 },
  turns: { pieces: 'turn', budget: 2000, cap: null },
  lemma: { pieces: 'session', lemma: true, entity: true, budget: 2000, cap: 8 },
  recent: { pieces: 'session', recency: true, budget: 2000, cap: 8 },
  all: { pieces: 'turn', lemma: true, entity: true, recency: true, budget: 7000, cap: null },
  all15k: { pieces: 'turn', lemma: true, entity: true, recency: true, budget: 15000, cap: null },
};

// ── the history as documents and pieces ──

const sessionText = (session) => session.map((turn) => `${turn.role}: ${turn.content}`).join('\n');
export const docsOf = (item) => item.haystack_sessions.map((session, index) => ({ path: `sessions/${item.haystack_dates[index]} · ${item.haystack_session_ids[index]}`, text: `# Session of ${item.haystack_dates[index]}\n\n${sessionText(session)}` }));
export const ask = (item) => `Current date: ${item.question_date}\nQuestion: ${item.question}`;
const sortable = (date) => date.replace(/ \(\w+\)/, '');

/** Sessions oldest first: their place in time, 0 for the first, 1 for the last. */
function timeline(item) {
  const order = item.haystack_dates.map((date, index) => ({ index, key: sortable(date) })).sort((a, b) => a.key.localeCompare(b.key) || a.index - b.index);
  const place = new Map(order.map((one, at) => [one.index, order.length > 1 ? at / (order.length - 1) : 1]));
  return { place, rank: new Map(order.map((one, at) => [one.index, at])) };
}

/** Cuts a text at the last line, stop or space before `most`. */
function cut(text, most) {
  const out = [];
  let rest = text.trim();
  while (rest.length > most) {
    const window = rest.slice(0, most);
    let at = most;
    for (const stop of ['\n', '. ', '? ', '! ', '; ', ', ', ' ']) { const found = window.lastIndexOf(stop); if (found >= most / 2) { at = found + stop.length; break; } }
    out.push(rest.slice(0, at).trim());
    rest = rest.slice(at).trim();
  }
  if (rest) out.push(rest);
  return out;
}

function sessionPieces(item) {
  const indexOf = new Map(item.haystack_dates.map((date, index) => [`sessions/${date} · ${item.haystack_session_ids[index]}`, index]));
  return chunk(docsOf(item)).map((part) => ({ id: part.id, session: indexOf.get(part.path), order: part.index, text: part.text }));
}

/** One piece per message; an assistant reply longer than a piece is cut, each part opening with what was asked. */
function turnPieces(item) {
  const pieces = [];
  item.haystack_sessions.forEach((session, sessionIndex) => {
    let asked = '';
    let order = 0;
    session.forEach((turn, turnIndex) => {
      const lead = turn.role === 'assistant' && asked ? `(asked: ${asked.length > ASKED_MOST ? `${asked.slice(0, ASKED_MOST)}…` : asked})\n` : '';
      const parts = cut(turn.content, PIECE_MOST - lead.length - turn.role.length - 2);
      parts.forEach((part, partIndex) => {
        order += 1;
        pieces.push({ id: `${sessionIndex}:${turnIndex}:${partIndex}`, session: sessionIndex, order, text: `${lead}${turn.role}: ${part}` });
      });
      if (turn.role === 'user') asked = turn.content.replace(/\s+/g, ' ').trim();
    });
  });
  return pieces;
}

// ── words: the engine's, or their lemmas ──

// a short list of the irregular forms a personal history uses most; the rest go by their endings
const IRREGULAR = new Map(Object.entries({
  went: 'go', gone: 'go', bought: 'buy', ran: 'run', ate: 'eat', eaten: 'eat', saw: 'see', seen: 'see', made: 'make',
  took: 'take', taken: 'take', got: 'get', gotten: 'get', gave: 'give', given: 'give', found: 'find', met: 'meet',
  left: 'leave', felt: 'feel', kept: 'keep', began: 'begin', begun: 'begin', wrote: 'write', written: 'write',
  paid: 'pay', sold: 'sell', told: 'tell', said: 'say', thought: 'think', brought: 'bring', taught: 'teach',
  caught: 'catch', spent: 'spend', sent: 'send', built: 'build', lost: 'lose', won: 'win', held: 'hold', drove: 'drive',
  driven: 'drive', flew: 'fly', flown: 'fly', swam: 'swim', sang: 'sing', drank: 'drink', did: 'do', done: 'do',
  had: 'have', sat: 'sit', stood: 'stand', slept: 'sleep', woke: 'wake', wore: 'wear',
  worn: 'wear', chose: 'choose', chosen: 'choose', grew: 'grow', grown: 'grow', knew: 'know', known: 'know',
  threw: 'throw', fell: 'fall', fallen: 'fall', broke: 'break', broken: 'break', heard: 'hear', led: 'lead',
  read: 'read', rode: 'ride', ridden: 'ride', shot: 'shoot', spoke: 'speak', spoken: 'speak', became: 'become',
  child: 'child', children: 'child', men: 'man', women: 'woman', people: 'person', feet: 'foot', teeth: 'tooth',
}));
const DOUBLED = /([bdfgmnprt])\1$/;

function lemma(word) {
  if (IRREGULAR.has(word)) return IRREGULAR.get(word);
  if (/\d/.test(word) || word.length < 5) return word.replace(/ie$/, 'y');
  let stem = word;
  if (stem.endsWith('ing') && stem.length >= 6) stem = stem.slice(0, -3);
  else if (stem.endsWith('ied')) stem = `${stem.slice(0, -3)}y`;
  else if (stem.endsWith('ed') && stem.length >= 5) stem = stem.slice(0, -2);
  if (stem !== word && DOUBLED.test(stem)) stem = stem.slice(0, -1);
  stem = stem.replace(/ie$/, 'y');
  // the silent «e» goes on every word, so bake, baked and baking meet at «bak»
  return stem.length > 3 ? stem.replace(/e$/, '') : stem;
}
const lemmas = (text) => words(text).map(lemma);

// ── names the question says: what it quotes or puts in brackets, and runs of capitalized words ──

const NOT_NAMES = new Set('what how which when where who why whom whose can could do did does is are was were will would should have has had i my me im ive id the a an in on at for of to and or but if'.split(' '));
const JOINERS = /^(of|the|de|and|&)$/i;
const QUOTED = /["“]([^"”]{3,60})["”]|(?:^|\s)['‘]([^'’]{3,60})['’](?=[\s,.?!;:]|$)/g;
const BRACKETED = /\(([^)]{2,40})\)/g;

export function entitiesOf(question) {
  const found = new Set();
  for (const match of question.matchAll(QUOTED)) found.add(plain(match[1] ?? match[2]).trim());
  for (const match of question.matchAll(BRACKETED)) found.add(plain(match[1]).trim());
  const rest = question.replace(QUOTED, ' | ').replace(BRACKETED, ' | ');
  for (const sentence of rest.split(/(?<=[.?!])\s+|\s*[|,;:]\s*/)) {
    let run = [];
    const flush = () => {
      while (run.length && JOINERS.test(run.at(-1))) run.pop();
      const name = plain(run.join(' ')).replace(/'/g, '').trim();
      if (name && !NOT_NAMES.has(name)) found.add(name);
      run = [];
    };
    sentence.split(/\s+/).forEach((token, at) => {
      const clean = token.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
      if (!clean) return flush();
      const capital = /^\p{Lu}/u.test(clean) && !(at === 0 && NOT_NAMES.has(plain(clean).replace(/'/g, '')));
      if (capital || (run.length && (JOINERS.test(clean) || /^\d[\d,.:]*$/.test(clean)))) run.push(clean);
      else flush();
    });
    flush();
  }
  return [...found].filter((name) => name.length >= 2 && !NOT_NAMES.has(name));
}

// ── BM25 over any words, the engine's formula, indexed once per history ──

function index(pieces, termsOf, { k1 = 1.2, b = 0.75 } = {}) {
  const docs = pieces.map((piece) => termsOf(piece.text));
  const df = new Map();
  for (const terms of docs) for (const term of new Set(terms)) df.set(term, (df.get(term) ?? 0) + 1);
  const average = docs.reduce((sum, terms) => sum + terms.length, 0) / Math.max(1, docs.length);
  const counts = docs.map((terms) => { const map = new Map(); for (const term of terms) map.set(term, (map.get(term) ?? 0) + 1); return map; });
  return (query) => {
    const wanted = new Set(termsOf(query));
    return counts.map((count, at) => {
      let score = 0;
      for (const term of wanted) {
        const frequency = count.get(term) ?? 0;
        if (!frequency) continue;
        const known = df.get(term) ?? 0;
        score += Math.log(1 + (docs.length - known + 0.5) / (known + 0.5)) * ((frequency * (k1 + 1)) / (frequency + k1 * (1 - b + (b * docs[at].length) / average)));
      }
      return score;
    });
  };
}

// a history's pieces and index, built once per kind of piece and of word (the tuning grid reads them many times)
const built = new WeakMap();
function prepared(item, kind, lemma) {
  if (!built.has(item)) built.set(item, new Map());
  const cache = built.get(item);
  const key = `${kind} ${lemma}`;
  if (!cache.has(key)) {
    const pieces = kind === 'turn' ? turnPieces(item) : sessionPieces(item);
    cache.set(key, { pieces, cost: pieces.map((piece) => tokensOf(piece.text)), lowered: pieces.map((piece) => plain(piece.text)), search: index(pieces, lemma ? lemmas : words) });
  }
  return cache.get(key);
}

/** Lets go of a history's pieces and index once nothing more reads them. */
export const forget = (item) => built.delete(item);

/** The pieces' scores for a query, as the arm reads them. */
function scorer(arm, { pieces, lowered, search }, item, tuned) {
  const { place } = timeline(item);
  return (query) => {
    const base = search(query);
    const top = Math.max(0, ...base);
    if (!top) return base;
    const names = arm.entity ? entitiesOf(query) : [];
    return base.map((score, at) => {
      if (!score) return 0;
      let value = score / top;
      if (names.length) value += tuned.entity * (names.filter((name) => lowered[at].includes(name)).length / names.length);
      if (arm.recency) value *= 1 + tuned.recency * place.get(pieces[at].session);
      return value;
    });
  };
}

// ── the context ──

/** The context of one task in one arm: { system, first, tools, run }. */
export function buildContext(armName, item, tuned = TUNED) {
  const arm = ARMS[armName];
  if (arm.engine) {
    const store = { lang: 'en', docs: docsOf(item), rules: [] };
    const context = createRein(store, { purpose: INSTRUCTION, budget: arm.budget, pieces: arm.pieces }).context({ request: ask(item), query: item.question });
    return { system: [{ type: 'text', text: context.prefix, cache_control: { type: 'ephemeral' } }], first: context.first, tools: context.tools, run: context.run };
  }
  const ready = prepared(item, arm.pieces, Boolean(arm.lemma));
  const { pieces, cost } = ready;
  const score = scorer(arm, ready, item, tuned);
  const { rank: chronological } = timeline(item);
  const shown = new Set();
  const pick = (query) => {
    const scores = score(query);
    const order = scores.map((value, index) => ({ value, index })).filter((one) => one.value > 0 && !shown.has(one.index)).sort((a, b) => b.value - a.value || a.index - b.index);
    const chosen = [];
    let used = 0;
    for (const { index } of order) {
      if (arm.cap && chosen.length >= arm.cap) break;
      if (used + cost[index] > arm.budget) continue;
      chosen.push(index);
      used += cost[index];
    }
    for (const index of chosen) shown.add(index);
    return chosen;
  };
  const show = (chosen) => {
    const bySession = new Map();
    for (const index of chosen) bySession.set(pieces[index].session, [...(bySession.get(pieces[index].session) ?? []), pieces[index]]);
    return [...bySession.entries()].sort((a, b) => chronological.get(a[0]) - chronological.get(b[0])).map(([session, list]) => `[Session of ${item.haystack_dates[session]}]\n${list.sort((a, b) => a.order - b.order).map((piece) => `› ${piece.text}`).join('\n')}`).join('\n\n');
  };
  const firstText = show(pick(item.question));
  const prefix = [INSTRUCTION, arm.recency ? LATEST : '', MORE].filter(Boolean).join('\n\n');
  const first = [firstText ? `Pieces of the chat history like the question:\n\n${firstText}` : '', ask(item)].filter(Boolean).join('\n\n');
  const tools = [{ name: 'knowledge', description: TOOL_TEXT, input_schema: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] } }];
  const run = (name, input = {}) => {
    if (name !== 'knowledge') return null;
    const more = pick(String(input.query ?? ''));
    return more.length ? show(more) : 'Nothing new like that. Try other words.';
  };
  return { system: [{ type: 'text', text: prefix, cache_control: { type: 'ephemeral' } }], first, tools, run };
}

// ── what the free measure reads: did the evidence reach the first message? ──

const SEGMENT = 120;
const shownIn = (haystack) => (turn) => {
  const content = turn.content.replace(/\s+/g, ' ').trim();
  return cut(content, SEGMENT).filter((one) => one.length >= Math.min(40, content.length)).some((one) => haystack.includes(one));
};

/** Of the turns the dataset marks as evidence, the share with any 120-character stretch in `text`; null if none. */
export function evidenceRecall(item, text) {
  const marked = item.haystack_sessions.flatMap((session) => session.filter((turn) => turn.has_answer));
  return marked.length ? marked.filter(shownIn(text.replace(/\s+/g, ' '))).length / marked.length : null;
}

/** Whether the evidence of the latest session that has any reached `text` (what an update question needs); null if none. */
export function latestShown(item, text) {
  const { rank: chronological } = timeline(item);
  const sessions = item.haystack_sessions.map((session, index) => ({ index, marked: session.filter((turn) => turn.has_answer) })).filter((one) => one.marked.length);
  if (!sessions.length) return null;
  const last = sessions.sort((a, b) => chronological.get(b.index) - chronological.get(a.index))[0];
  return last.marked.some(shownIn(text.replace(/\s+/g, ' ')));
}
