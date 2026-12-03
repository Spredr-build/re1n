// The compiler: the work done once, when something is written, so each task reads little. A model does it through
// `ask` (injected: Rein holds no keys and depends on no provider), never sees a task, and can be wrong.
//   docs    a note of a few words per file, and the questions each file answers (doc2query)
//   rules   the subjects each rule speaks of, so it is recalled next to the data it touches
// Compiling again only asks about what changed: a file is known by the hash of its text, a rule by the hash of its own.

import { createHash } from 'node:crypto';
import { WORDS } from './words.mjs';

export const STORE_VERSION = 1;
const hash = (text) => createHash('sha256').update(text).digest('hex').slice(0, 16);

const TOPICS_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['rules'],
  properties: { rules: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['id', 'topics'], properties: { id: { type: 'string' }, topics: { type: 'array', items: { type: 'string' } } } } } },
};

/**
 * Compiles files and rules into a store.
 *   docs   [{ path, text }]
 *   rules  [{ id, text, always? }]  (always: loaded and never recalled, like a signature)
 *   ask    async (system, content, { schema }) => text, or the parsed object when a schema is given
 *   previous  a store compiled before: what did not change is kept as it was
 */
export async function compile({ docs, rules = [], ask, lang = 'es', noteWords = 12, previous = null }) {
  const say = WORDS[lang] ?? WORDS.es;
  const kept = new Map((previous?.docs ?? []).map((doc) => [doc.path, doc]));
  const compiledDocs = [];
  let asked = 0;
  for (const doc of docs) {
    const digest = hash(doc.text);
    const before = kept.get(doc.path);
    if (before && before.hash === digest && previous?.lang === lang) { compiledDocs.push({ ...before, text: doc.text }); continue; }
    const content = `${say.file}: ${doc.path}\n\n${doc.text.slice(0, 60_000)}`;
    const note = String(await ask(say.note(noteWords), content)).replace(/\s+/g, ' ').trim();
    const questions = String(await ask(say.questions, content)).trim();
    asked += 2;
    compiledDocs.push({ path: doc.path, hash: digest, text: doc.text, note, questions });
  }
  const keptRules = new Map((previous?.rules ?? []).map((rule) => [rule.id, rule]));
  const changed = rules.filter((rule) => !rule.always && keptRules.get(rule.id)?.hash !== hash(rule.text));
  const topics = new Map();
  if (changed.length) {
    const answer = await ask(say.topics, changed.map((rule) => `${rule.id}: ${rule.text}`).join('\n'), { schema: TOPICS_SCHEMA });
    asked += 1;
    for (const one of answer.rules ?? []) topics.set(one.id, one.topics.map((word) => word.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')));
  }
  const compiledRules = rules.map((rule) => ({
    id: rule.id, text: rule.text, always: Boolean(rule.always), hash: hash(rule.text),
    topics: rule.always ? [] : topics.get(rule.id) ?? keptRules.get(rule.id)?.topics ?? [],
  }));
  return { version: STORE_VERSION, lang, noteWords, compiledAt: new Date().toISOString(), asked, docs: compiledDocs, rules: compiledRules };
}
