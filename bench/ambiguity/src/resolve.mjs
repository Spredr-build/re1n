// From a request to what each of its words can mean in the data, and how sure that is. No model: one Map lookup per
// phrase, the longest phrase first, then a bounded edit distance or a shared beginning on the words nothing matched.
//
// Each piece of the request lands on a step of the ladder:
//   1 exact    one thing in the data (or one left once the other words pick the table)
//   2 alias    a meaning the person confirmed before (Rein-L hands these over); one whose target left the data is
//              expired, and is asked again («antes era X, ya no está»), never dropped
//   3 near     one thing in the data a letter or two away («manzna» → manzana, «activas» → active), done with an echo
//   4 several  two or more things in the data: ask, with how many of each
//   5 unknown  nothing in the data: a model may only propose, marked as a guess

import { LONGEST_PHRASE } from './dictionary.mjs';
import { tokens, within, allowance } from './terms.mjs';
import { typed, sharing } from './near.mjs';

const NOUN_BEFORE = new Set('what which the their its of whose our your these those cual cuales el la los las sus su de del'.split(' '));
const MODIFIER = new Set('with that who which having where whose without con que cuyo cuya'.split(' '));
const SHORTEST_PREFIX = 3;
const IRREVERSIBLE = new Set('envia enviale envie manda mandale pausa pausar borra borrar elimina eliminar cancela cancelar send delete remove pause cancel'.split(' '));
const LABEL_REACH = 2;
// a code: a few letters («ab», «f»), or letters and digits («l12», «e-1042»)
const isCode = (key) => /^[a-z]{1,3}$/.test(key) || (key.length <= 12 && /^[a-z\d-]+$/.test(key) && /[a-z]/.test(key) && /\d/.test(key));

export const meaningOf = (target) => (target.kind === 'table' ? `table:${target.table}` : target.kind === 'column' ? `column:${target.table}.${target.column}` : `value:${target.table}.${target.column}=${target.value}`);

// The things a phrase can be about, once the same thing said twice is folded: several values of one column are one
// field, and a table with values or columns of its own is that table, narrowed («restaurants» = Restaurants where
// Food_Service is Restaurant). Two columns, or two tables, stay two.
function conceptsOf(targets) {
  const tables = new Set(targets.filter((target) => target.kind === 'table').map((target) => target.table));
  return new Set(targets.map((target) => (tables.has(target.table) || target.kind === 'table' ? `table:${target.table}` : `column:${target.table}.${target.column}`)));
}

// the targets a phrase means best: a whole name or value over a piece of one, except a piece of a short value (a role,
// a label of up to three words), which is another reading: «Sales» is the Sales team, or a Sales Executive
const SHORT_VALUE = 3;
function best(targets) {
  const full = targets.filter((target) => target.fit === 'full');
  if (!full.length) return targets;
  const said = conceptsOf(full);
  const short = targets.filter((target) => target.fit === 'part' && target.kind === 'value' && target.size <= SHORT_VALUE && ![...conceptsOf([target])].some((concept) => said.has(concept)));
  return [...full, ...short];
}

// a word found in most values of its column («campaña» in Campaña 1 … Campaña 60) names the column, it picks none
const COMMON_SHARE = 0.5;
const COMMON_LEAST = 10;
const namesTheColumn = (values) => values.length >= COMMON_LEAST && values.length >= COMMON_SHARE * (values[0].of ?? Infinity);

// words a letter or two away (a typo, a cognate), or sharing a beginning of three letters or more (eng → engineer, the
// other way producción → prod)
// with dictionary.near (src/near.mjs) the same answer comes from the sorted keys instead of walking all of them
function near(dictionary, term) {
  const most = allowance(term);
  const index = dictionary.near;
  const close = !most ? [] : index ? typed(index, term, most) : dictionary.single.filter((key) => key !== term && Math.abs(key.length - term.length) <= most && within(term, key, most));
  if (close.length || term.length < SHORTEST_PREFIX || /^\d+$/.test(term)) return close;
  return index ? sharing(index, term, SHORTEST_PREFIX) : dictionary.single.filter((key) => key.length >= SHORTEST_PREFIX && (key.startsWith(term) || term.startsWith(key)));
}

/** The pieces of a request, each with what it can mean. `aliases` (a Map from key to targets) are checked first, then
 * `expired` (the keys of aliases whose target is gone from the data). */
export function link(dictionary, text, aliases = new Map(), expired = new Set()) {
  const all = tokens(text);
  const words = all.map((token, at) => ({ ...token, at })).filter((token) => token.kind !== 'stop');
  const spans = [];
  for (let index = 0; index < words.length;) {
    let found = null;
    for (let size = Math.min(LONGEST_PHRASE, words.length - index); size >= 1 && !found; size -= 1) {
      const piece = words.slice(index, index + size);
      const key = piece.map((word) => word.term).join(' ');
      if (aliases.has(key)) found = { key, size, how: 'alias', targets: aliases.get(key) };
      else if (expired.has(key)) found = { key, size, how: 'expired', targets: [] };
      else if (dictionary.entries.has(key)) found = { key, size, how: 'exact', targets: best(dictionary.entries.get(key)) };
    }
    const word = words[index];
    // the verb of an action that cannot be undone is the action, not something in the data: never looked up by closeness
    // («Borra» is not the customer «Bora …») and never asked about; only a value written exactly like it is still read
    if (!found && IRREVERSIBLE.has(word.raw)) { index += 1; continue; }
    if (!found && word.kind === 'content') {
      const close = near(dictionary, word.term);
      found = close.length
        ? { key: word.term, size: 1, how: 'near', targets: close.flatMap((key) => best(dictionary.entries.get(key))), close }
        : { key: word.term, size: 1, how: 'none', targets: [] };
    }
    if (found) {
      const previous = all[word.at - 1];
      spans.push({ ...found, text: words.slice(index, index + found.size).map((piece) => piece.raw).join(' '), noun: Boolean(previous && NOUN_BEFORE.has(previous.raw)) });
      index += found.size;
    } else index += 1;
  }
  return { text, spans, quantifier: all.some((token) => token.kind === 'quantifier'), coordination: coordinated(all), irreversible: all.some((token) => IRREVERSIBLE.has(token.raw)) };
}

// «banquet halls and conference rooms with …»: two things joined, then a modifier that may hold for one or both
function coordinated(all) {
  const and = all.findIndex((token) => ['and', 'or', 'y', 'o'].includes(token.raw));
  return and > 0 && all.slice(and + 1).some((token) => MODIFIER.has(token.raw));
}

// a short code whose letters are each a value of the same column: «ab» is the plant AB, or the plants A and B
function splitCode(dictionary, span) {
  if (span.how !== 'exact' || !/^[a-z]{2,3}$/.test(span.key)) return null;
  const whole = span.targets.find((target) => target.kind === 'value');
  if (!whole) return null;
  const letters = [...span.key].map((letter) => (dictionary.entries.get(letter) ?? []).find((target) => target.kind === 'value' && target.table === whole.table && target.column === whole.column));
  return letters.every(Boolean) ? [whole, ...letters] : null;
}

/** The step of the ladder each piece is on, and whether the request can be done without asking. */
export function judge(linked, dictionary) {
  const tablesSaid = new Set();
  for (const span of linked.spans) {
    const tables = new Set(span.targets.map((target) => target.table));
    if (tables.size === 1 && span.how !== 'none') tablesSaid.add([...tables][0]);
  }
  const pieces = linked.spans.map((span, index) => {
    if (span.how === 'none') return { ...span, step: 5, meanings: [], concepts: [] };
    if (span.how === 'expired') return { ...span, step: 4, why: 'expired', meanings: [], concepts: [] };
    if (span.how === 'alias') return { ...span, step: 2, meanings: [...new Set(span.targets.map(meaningOf))], concepts: [...conceptsOf(span.targets)] };
    const split = dictionary && splitCode(dictionary, span);
    if (split) return { ...span, step: 4, why: 'code', meanings: [split[0].value, split.slice(1).map((target) => target.value).join(' + ')], concepts: [`column:${split[0].table}.${split[0].column}`] };
    let targets = span.targets;
    if (conceptsOf(targets).size > 1) {
      const inContext = targets.filter((target) => tablesSaid.has(target.table) || [...(target.vias ?? [])].some((via) => tablesSaid.has(via)));
      if (inContext.length && conceptsOf(inContext).size === 1) targets = inContext;
    }
    // a field's name right before one of its values says which field: «planta F» is the plant, not a Plant Operator
    if (conceptsOf(targets).size > 1) {
      const next = linked.spans.slice(index + 1, index + 1 + LABEL_REACH).flatMap((other) => other.targets.filter((target) => target.kind === 'value'));
      const field = targets.filter((target) => target.kind === 'column' && next.some((value) => value.table === target.table && value.column === target.column));
      if (field.length === 1) targets = field;
    }
    const meanings = [...new Set(targets.map(meaningOf))];
    const concepts = [...conceptsOf(targets)];
    if (concepts.length > 1) return { ...span, step: 4, why: 'things', meanings, concepts, whole: conceptsOf(targets.filter((target) => target.fit === 'full')).size > 1 };
    // a piece of a value that fits several values: which one? («Ana» → Ana Ruiz, Ana Gómez)
    const values = targets.filter((target) => target.kind === 'value');
    if (values.length > 1 && values.every((target) => target.fit === 'part') && !namesTheColumn(values)) return { ...span, step: 4, why: 'values', meanings, concepts };
    return { ...span, step: span.how === 'near' ? 3 : 1, meanings, concepts };
  });
  // a field's name in another language right before a value that says which («la planta F», «el equipo de Operations»),
  // only to read: before an action that cannot be undone, a word the data does not have is asked
  pieces.forEach((piece, index) => {
    if (piece.step !== 5 || linked.irreversible) return;
    const after = pieces.slice(index + 1, index + 1 + LABEL_REACH);
    if (after.some((other) => other.step <= 3 && other.targets.some((target) => target.kind === 'value'))) Object.assign(piece, { step: 1, why: 'label' });
  });
  // a code right after a field's name that is none of its values is a value the data does not have («la planta ab» once
  // AB closed): asked, never dropped, because dropping it widens the request to every plant. Only a code (a few letters,
  // or letters and digits): an ordinary word after a field's name is mostly the rest of the sentence
  pieces.forEach((piece, index) => {
    if (piece.step !== 5 || index === 0 || !isCode(piece.key)) return;
    if (pieces[index - 1].targets.some((target) => target.kind === 'column')) piece.why = 'missing';
  });
  const resolved = pieces.some((piece) => piece.step <= 3);
  const several = pieces.filter((piece) => piece.step === 4);
  const unknown = pieces.filter((piece) => piece.step === 5);
  const unknownNoun = unknown.some((piece) => piece.noun || piece.why === 'missing') || (!resolved && unknown.length > 0);
  return {
    pieces,
    several: several.length > 0,
    severalFull: several.some((piece) => piece.whole),
    unknownNoun,
    unknown: unknown.length > 0,
    quantifier: linked.quantifier,
    coordination: linked.coordination,
    ask: several.length > 0 || unknownNoun,
  };
}
