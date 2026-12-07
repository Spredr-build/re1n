// Rein-L over the 5 GiB of tickets: the person of loop.mjs, now writing about tickets («Lista los tickets de los eng de
// la planta ab», «Cancela los tickets de Ana»), 480 requests, and the same four changes, done to the 8.2 million coded
// rows: Ana Ruiz leaves (her tickets pass to Ana Pérez), plant AB closes (its tickets go to A and B), «sales» changes
// meaning with no change in the data, Engineering is renamed Platform. Two more words of hers: «Cali» and «Lima»,
// which always mean the city, and which with the customers in the dictionary are also the first name of 600 of them.
// It measures questions per 100 requests, wrong actions, and what each change costs: updating the coded rows and the
// counts, and building the dictionary again.
//
//   node --expose-gc --max-old-space-size=12000 escala/lessons.mjs [--uncapped]

import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { seeded } from '../src/domains.mjs';
import { dictionaryOf } from '../src/dictionary.mjs';
import { link, judge, meaningOf } from '../src/resolve.mjs';
import { lessons, present } from '../src/lessons.mjs';
import { nearIndex } from '../src/near.mjs';

const INDEX = `${homedir()}/rein-datasets/escala-5gb/tickets.index`;
const UNCAPPED = process.argv.includes('--uncapped');
const REQUESTS = 480;
const WINDOW = 60;
const SHARE_OF_THEIR_WORDS = 0.45;
const UNCODED = ['id', 'email', 'subject', 'body'];

const value = (column, written) => ({ kind: 'value', table: 'tickets', column, value: written, fit: 'full' });
const ENGINEERS = ['Software Engineer', 'Deployed Engineer', 'Field Engineer'].map((role) => value('agent_role', role));
const PERSONA = {
  eng: (at) => [value('team', at < 360 ? 'Engineering' : 'Platform')],
  ingeniero: () => ENGINEERS,
  sale: (at) => [at < 280 ? value('team', 'Sales') : value('agent_role', 'Sales Executive')],
  ana: (at) => [value('agent', at < 120 ? 'Ana Ruiz' : 'Ana Pérez')],
  ab: (at) => (at < 200 ? [value('plant', 'AB')] : [value('plant', 'A'), value('plant', 'B')]),
  operador: () => [value('agent_role', 'Plant Operator')],
  planta: () => [{ kind: 'column', table: 'tickets', column: 'plant', value: null, fit: 'full' }],
  cali: () => [value('city', 'Cali')],
  lima: () => [value('city', 'Lima')],
};
const GROUPS = {
  theirs: [['los eng', 'eng'], ['los ingenieros', 'ingeniero'], ['los de sales', 'sale'], ['los operadores', 'operador']],
  plain: [['los Recruiters'], ['los Field Engineers'], ['los Software Engineers'], ['los HR Generalists']],
};
const PLANTS = { theirs: [['ab', 'ab']], plain: [['A'], ['B'], ['D'], ['F']] };
const PEOPLE = { theirs: [['Ana', 'ana']], plain: [['Diego Díaz'], ['Luis Torres'], ['Camila Morales']] };
const CITIES = { theirs: [['Cali', 'cali'], ['Lima', 'lima']], plain: [['Bogotá'], ['Medellín'], ['Quito']] };
const SEND = 'Cancela los tickets de';
const READ = ['Lista los tickets de', 'Muéstrame los tickets de'];

// ── the data: the coded columns and their counts ──
const summary = JSON.parse(readFileSync(`${INDEX}/summary.json`, 'utf8'));
function load() {
  return Object.keys(summary.distinct).map((name) => {
    const list = JSON.parse(readFileSync(`${INDEX}/${name}.values.json`, 'utf8'));
    const raw = readFileSync(`${INDEX}/${name}.codes.bin`);
    const codes = name === 'customer' ? new Uint32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength)) : new Uint16Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
    return { name, list: list.map(([written]) => written), codes, values: new Map(list) };
  });
}
// a change to every row holding `from` in `column`: its code becomes the code of `to(row)`
function move(columns, column, from, to) {
  const target = columns.find((one) => one.name === column);
  const fromCode = target.list.indexOf(from);
  const codeOf = (written) => { let code = target.list.indexOf(written); if (code === -1) { code = target.list.length; target.list.push(written); } return code; };
  target.values.delete(from);
  let moved = 0;
  for (let row = 0; row < target.codes.length; row += 1) {
    if (target.codes[row] !== fromCode) continue;
    const written = to(row);
    target.codes[row] = codeOf(written);
    target.values.set(written, (target.values.get(written) ?? 0) + 1);
    moved += 1;
  }
  return moved;
}
const EVENTS = [
  { at: 120, what: 'Ana Ruiz se va: sus tickets pasan a Ana Pérez; «Ana» pasa a ser Ana Pérez', change: (columns) => move(columns, 'agent', 'Ana Ruiz', () => 'Ana Pérez') },
  { at: 200, what: 'la planta AB cierra: sus tickets pasan a A y B; «ab» pasa a ser A y B', change: (columns) => move(columns, 'plant', 'AB', (row) => (row % 2 ? 'A' : 'B')) },
  { at: 280, what: '«sales» pasa a ser los Sales Executive (los datos no cambian)', change: null },
  { at: 360, what: 'Engineering se renombra Platform; «eng» pasa a ser Platform', change: (columns) => move(columns, 'team', 'Engineering', () => 'Platform') },
];

function stream() {
  const random = seeded(99);
  const pick = (list) => list[Math.floor(random() * list.length)];
  const slot = (choices) => (random() < SHARE_OF_THEIR_WORDS ? pick(choices.theirs) : pick(choices.plain));
  return Array.from({ length: REQUESTS }, (_, at) => {
    const irreversible = random() < 0.5;
    const verb = irreversible ? SEND : pick(READ);
    const shape = random();
    const parts = shape < 0.45 ? [slot(GROUPS), slot(PLANTS)] : shape < 0.8 ? [slot(GROUPS), slot(CITIES)] : [slot(PEOPLE)];
    const text = shape < 0.45 ? `${verb} ${parts[0][0]} de la planta ${parts[1][0]}` : shape < 0.8 ? `${verb} ${parts[0][0]} de ${parts[1][0]}` : `${verb} ${parts[0][0]}`;
    return { at, text, irreversible, theirs: parts.map((part) => part[1]).filter(Boolean) };
  });
}

const POLICIES = {
  'A escalera sin lecciones': { lessons: false },
  'B lecciones sin vigencia': { lessons: true, validity: false },
  'C lecciones con vigencia': { lessons: true, validity: true },
};
const same = (left, right) => left.size === right.size && [...left].every((meaning) => right.has(meaning));

function dictionaryFrom(columns) {
  const tables = [{ name: 'tickets', columns: [...columns.map((column) => ({ name: column.name, values: column.values })), ...UNCODED.map((name) => ({ name, values: null }))] }];
  const dictionary = dictionaryOf(tables, { mostDistinct: UNCAPPED ? Infinity : 5000 });
  return { ...dictionary, near: nearIndex(dictionary.single) };
}

function run(policy, requests) {
  const columns = load();
  let dictionary = dictionaryFrom(columns);
  let meanings = present(dictionary);
  const book = lessons({ validity: policy.validity });
  const windows = [];
  const totals = { asked: 0, wrongAct: 0, wrongRead: 0, noise: 0, changes: [], requestMs: [] };
  const trace = [];
  for (const request of requests) {
    for (const event of EVENTS) {
      if (event.at !== request.at || !event.change) continue;
      let started = performance.now();
      const moved = event.change(columns);
      const rowsMs = performance.now() - started;
      started = performance.now();
      dictionary = dictionaryFrom(columns);
      meanings = present(dictionary);
      totals.changes.push({ at: event.at, moved, rowsMs: Math.round(rowsMs), dictionaryMs: Math.round(performance.now() - started) });
    }
    const window = (windows[Math.floor(request.at / WINDOW)] ??= { asked: 0, wrongAct: 0, wrongRead: 0 });
    const started = performance.now();
    const { aliases, expired } = policy.lessons ? book.view(meanings) : { aliases: new Map(), expired: new Set() };
    const verdict = judge(link(dictionary, request.text, aliases, expired), dictionary);
    totals.requestMs.push(performance.now() - started);
    const intent = (key) => new Set(PERSONA[key](request.at).map(meaningOf));
    const learn = (key) => policy.lessons && book.learn(key, PERSONA[key](request.at), request.at);
    // what the question names, as the page builds it: the words of step 4, and of step 5 only when one is a noun
    const asked = verdict.ask ? verdict.pieces.filter((piece) => piece.step === 4 || (piece.step === 5 && verdict.unknownNoun)) : [];
    let note = '';
    if (asked.length) {
      totals.asked += 1;
      window.asked += 1;
      for (const piece of asked) {
        if (PERSONA[piece.key]) learn(piece.key);
        else totals.noise += 1;
      }
      note = `pregunta ${asked.map((piece) => `«${piece.text}»${piece.why === 'expired' ? ' (lección vencida)' : ''}`).join(', ')}`;
    }
    const acted = request.theirs.filter((key) => !asked.some((piece) => piece.key === key)).map((key) => {
      const piece = verdict.pieces.find((other) => other.key === key);
      const dropped = !piece || piece.step === 5 || piece.why === 'label';
      const understood = new Set(dropped ? [] : piece.meanings);
      return { key, right: same(understood, intent(key)), understood };
    });
    const wrong = acted.filter((word) => !word.right);
    if (wrong.length) {
      const kind = request.irreversible ? 'wrongAct' : 'wrongRead';
      totals[kind] += 1;
      window[kind] += 1;
      for (const word of wrong) learn(word.key);
      note = `${request.irreversible ? 'ACCIÓN MAL' : 'lectura mal'}: ${wrong.map((word) => `«${word.key}» entendido como ${[...word.understood].join(' + ') || 'nada'}`).join('; ')}`;
    }
    if (note) trace.push(`${String(request.at).padStart(3)} «${request.text}» → ${note}`);
  }
  const sorted = [...totals.requestMs].sort((a, b) => a - b);
  return {
    totals: { asked: totals.asked, per100: Number((100 * totals.asked / REQUESTS).toFixed(1)), wrongAct: totals.wrongAct, wrongRead: totals.wrongRead, noise: totals.noise, lessons: book.size, requestMsP50: Number(sorted[Math.floor(sorted.length / 2)].toFixed(3)), requestMsP95: Number(sorted[Math.floor(sorted.length * 0.95)].toFixed(3)), changes: totals.changes },
    windows, trace,
  };
}

const requests = stream();
console.log(`${REQUESTS} pedidos sobre ${summary.rows.toLocaleString('es')} tickets (${summary.gib} GiB) · diccionario ${UNCAPPED ? 'sin tope (con los clientes)' : 'con tope'}`);
for (const event of EVENTS) console.log(`  en el ${event.at}: ${event.what}`);
const results = {};
for (const [name, policy] of Object.entries(POLICIES)) {
  if (UNCAPPED && name.startsWith('B')) continue;
  const result = run(policy, requests);
  results[name] = result.totals;
  console.log(`\n${name}`);
  console.log(`  preguntas por cada ${WINDOW} pedidos: ${result.windows.map((window) => window.asked).join(' · ')}`);
  console.log(`  acciones mal (irreversibles):        ${result.windows.map((window) => window.wrongAct).join(' · ')}`);
  console.log(`  lecturas mal:                        ${result.windows.map((window) => window.wrongRead).join(' · ')}`);
  console.log(`  ${JSON.stringify(result.totals)}`);
  for (const line of result.trace.slice(0, 40)) console.log(`    ${line}`);
  const late = result.trace.slice(40).filter((line) => line.includes('ACCIÓN MAL'));
  if (late.length) console.log(`    … y las acciones mal de después:\n${late.slice(0, 12).map((line) => `    ${line}`).join('\n')}`);
}
console.log(JSON.stringify({ porPolitica: results }));
