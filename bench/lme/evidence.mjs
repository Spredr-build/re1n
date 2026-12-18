// What a text holds of the evidence LongMemEval marks, read three ways, from the loosest to the strict one:
//   sessions  every session with evidence is named in the text: the engine heads it `[… · session-NNNN]`, lme/v2.mjs's own arms
//             `[Session of date]`
//   touched   every turn marked `has_answer` shows some 120-character stretch of itself
//   whole     every marked turn shows at least 90 % of its runs of eight words
// A change is read on `whole` and `touched` together, question by question: a session named can leave out the turn
// with the answer; `touched` can leave out most of it; `whole` asks for all of a long reply when one line may answer.
// `turns`, the share of marked turns touched, is the measure PREREGISTRO-lme-v2.md was run on.

import { sessionLabel } from './sessions.mjs';
import { cut, timeline } from './v2.mjs';

const SEGMENT = 120;
const RUN = 8;
const WHOLE = 0.9;

const flat = (text) => text.replace(/\s+/g, ' ').trim();
const markedIn = (session) => session.filter((turn) => turn.has_answer);

/** The stretches of a turn any one of which, found in a text, counts as the turn touched. */
function stretches(turn) {
  const content = flat(turn.content);
  return cut(content, SEGMENT).filter((one) => one.length >= Math.min(40, content.length));
}

/** The runs of eight words of a turn; a turn of eight words or fewer is one run. */
function runs(turn) {
  const words = flat(turn.content).split(' ');
  if (words.length <= RUN) return [words.join(' ')];
  return Array.from({ length: words.length - RUN + 1 }, (_, at) => words.slice(at, at + RUN).join(' '));
}

const touchedIn = (text) => (turn) => stretches(turn).some((one) => text.includes(one));
const coverIn = (text) => (turn) => {
  const all = runs(turn);
  return all.filter((one) => text.includes(one)).length / all.length;
};

/** How the marked evidence reached `text`: { sessions, touched, whole, turns, cover }; null when nothing is marked. */
export function evidenceIn(item, text) {
  const marked = item.haystack_sessions.flatMap(markedIn);
  const ids = item.answer_session_ids ?? [];
  if (!marked.length && !ids.length) return null;
  const seen = flat(text);
  const touched = marked.map(touchedIn(seen));
  const cover = marked.map(coverIn(seen));
  const positions = new Map(item.haystack_session_ids.map((id, at) => [id, at]));
  const named = (id) => {
    const at = positions.get(id);
    return at !== undefined && (text.includes(` · ${sessionLabel(at)}]`) || text.includes(`[Session of ${item.haystack_dates[at]}]`));
  };
  return {
    sessions: ids.length > 0 && ids.every(named),
    touched: marked.length > 0 && touched.every(Boolean),
    whole: marked.length > 0 && cover.every((share) => share >= WHOLE),
    turns: marked.length ? touched.filter(Boolean).length / marked.length : null,
    cover: marked.length ? cover.reduce((sum, share) => sum + share, 0) / marked.length : null,
  };
}

/** Whether the evidence of the latest session that has any reached `text` (what an update question needs); null if none. */
export function latestShown(item, text) {
  const { rank: chronological } = timeline(item);
  const sessions = item.haystack_sessions.map((session, index) => ({ index, marked: markedIn(session) })).filter((one) => one.marked.length);
  if (!sessions.length) return null;
  const last = sessions.sort((a, b) => chronological.get(b.index) - chronological.get(a.index))[0];
  return last.marked.some(touchedIn(flat(text)));
}
