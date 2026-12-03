// Memory as an agent writes it: notes about a subject (a customer, a thread), each with the day it was noted. Nothing
// says when a note stopped being true; consolidating (with a model, when notes change) turns them into what is true
// today, the way the bench measured it. Until it is consolidated, the notes are read with their days.

import { createHash } from 'node:crypto';
import { WORDS } from './words.mjs';

const hash = (notes) => createHash('sha256').update(JSON.stringify(notes)).digest('hex').slice(0, 16);

export const emptyMemory = () => ({ subjects: {} });

/** Adds a note about a subject. Returns the memory (changed in place). */
export function remember(memory, subject, text, day = new Date().toISOString().slice(0, 10)) {
  const entry = memory.subjects[subject] ?? (memory.subjects[subject] = { notes: [], compiled: null });
  entry.notes.push({ text: String(text).trim(), noted: day });
  return memory;
}

/** Makes a subject's notes into what is true today, unless they did not change since the last time. */
export async function consolidate(memory, subject, { ask, today = new Date().toISOString().slice(0, 10), lang = 'es' }) {
  const entry = memory.subjects[subject];
  if (!entry?.notes.length) return null;
  const digest = hash(entry.notes);
  if (entry.compiled?.from === digest && entry.compiled?.today === today) return entry.compiled.text;
  const say = WORDS[lang] ?? WORDS.es;
  const listed = [...entry.notes].sort((a, b) => b.noted.localeCompare(a.noted)).map((note) => `- (${note.noted}) ${note.text}`).join('\n');
  const text = String(await ask(say.consolidate(today), `${subject}\n${listed}`)).trim();
  entry.compiled = { text, from: digest, today };
  return text;
}

/** What to tell the model about a subject: the consolidated text when it is current, else the notes with their days. */
export function recallSubject(memory, subject, lang = 'es') {
  const entry = memory?.subjects?.[subject];
  if (!entry?.notes.length) return '';
  const say = WORDS[lang] ?? WORDS.es;
  if (entry.compiled && entry.compiled.from === hash(entry.notes)) return `${say.memory}\n${entry.compiled.text}`;
  return [say.notes, ...[...entry.notes].sort((a, b) => b.noted.localeCompare(a.noted)).map((note) => `- (${note.noted}) ${note.text}`)].join('\n');
}
