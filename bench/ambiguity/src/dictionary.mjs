// The value dictionary: every table name, column name and distinct text value of a source, under the terms it is
// written with, pointing at where it lives and how often. Built once, when the data is written, with no model; asked
// with one Map lookup per phrase. A key is its terms joined by a space («deployed engineer»).
//
// A target says what a phrase can mean: { kind: 'table' | 'column' | 'value', table, column, value, count, fit }, and
// for a value also size (its words), of (how many distinct values its column has) and vias (the tables it was read in,
// when it was folded into the table its column points at).
// fit is 'full' when the phrase is the whole name or value, 'part' when it is a piece of it («manufacturer» of
// manufacturer_name), so a whole match wins over pieces.

import { DatabaseSync } from 'node:sqlite';
import { keyTerms } from './terms.mjs';

const LONGEST_PHRASE = 4;
const MOST_DISTINCT = 5000;
const LONGEST_VALUE = 60;
const CATEGORY_MOST = 50;
// words a column name carries that say nothing about what it holds
const GENERIC = new Set('id name code number num nbr no value text info desc description key'.split(' '));

function add(entries, terms, target) {
  const key = terms.join(' ');
  if (!key) return;
  const list = entries.get(key) ?? [];
  const same = list.find((other) => other.kind === target.kind && other.table === target.table && other.column === target.column && other.value === target.value);
  if (same) {
    if (target.fit === 'full') same.fit = 'full';
    for (const via of target.vias ?? []) (same.vias ??= new Set()).add(via);
    return;
  }
  list.push(target);
  entries.set(key, list);
}

// the whole name as 'full'; every shorter run of its words that is not only generic words as 'part'
function addName(entries, terms, target) {
  add(entries, terms, { ...target, fit: 'full' });
  for (let size = Math.min(terms.length - 1, LONGEST_PHRASE); size >= 1; size -= 1) {
    for (let start = 0; start + size <= terms.length; start += 1) {
      const piece = terms.slice(start, start + size);
      if (piece.every((term) => GENERIC.has(term))) continue;
      add(entries, piece, { ...target, fit: 'part' });
    }
  }
}

// a value worth a key: text, short, with at least one real word in it (not «7:30 PM», «200», «A-12»), not an address
const textual = (value) => typeof value === 'string' && value.length > 0 && value.length <= LONGEST_VALUE && /\p{L}{3,}/u.test(value) && !/@|:\/\//.test(value);

/** A dictionary from tables: [{ name, columns: [{ name, values: Map<value, count> }] }]. A column with more distinct
 * values than `mostDistinct` (names of a million customers) keeps its name but not its values. */
export function dictionaryOf(tables, { mostDistinct = MOST_DISTINCT } = {}) {
  const entries = new Map();
  let values = 0;
  for (const table of tables) {
    addName(entries, keyTerms(table.name), { kind: 'table', table: table.name, column: null, value: null, count: 0 });
    for (const column of table.columns) {
      const columnTerms = keyTerms(column.name);
      // a column called only «name» or «id» says nothing by its name, but its values still count
      const nameless = columnTerms.every((term) => GENERIC.has(term));
      // a column named after another table (job_id, guest, ship) points at that table: it means the table, not a field
      const named = columnTerms.filter((term) => !GENERIC.has(term)).join(' ');
      const pointed = !nameless && tables.find((other) => other !== table && keyTerms(other.name).join(' ') === named);
      if (pointed) {
        addName(entries, columnTerms, { kind: 'table', table: pointed.name, column: null, value: null, count: 0 });
        // its values are the pointed table's: «sdk» in deploys.repo is the same sdk as in repos.repo
        const same = pointed.columns.find((other) => keyTerms(other.name).join(' ') === columnTerms.join(' '))?.name ?? column.name;
        for (const [value, count] of column.values ?? []) {
          if (!textual(value)) continue;
          const terms = keyTerms(value);
          if (terms.length && terms.length <= LONGEST_PHRASE * 2) addName(entries, terms, { kind: 'value', table: pointed.name, column: same, value, count, size: terms.length, of: column.values.size, vias: new Set([table.name]) });
        }
        continue;
      }
      if (!nameless) addName(entries, columnTerms, { kind: 'column', table: table.name, column: column.name, value: null, count: 0 });
      if (!column.values || column.values.size > mostDistinct) continue;
      // a short list of values is a category: its codes count («A», «AB», «D»), however short
      const category = column.values.size <= CATEGORY_MOST;
      for (const [value, count] of column.values) {
        if (!textual(value) && !(category && typeof value === 'string' && /\p{L}/u.test(value) && value.length <= 3)) continue;
        values += 1;
        const terms = keyTerms(value).filter((term) => category || term.length > 1 || /\d/.test(term));
        if (terms.length === 0 || terms.length > LONGEST_PHRASE * 2) continue;
        addName(entries, terms, { kind: 'value', table: table.name, column: column.name, value, count, size: terms.length, of: column.values.size });
      }
    }
  }
  const single = [...entries.keys()].filter((key) => !key.includes(' '));
  return { entries, single, values, tables: tables.map((table) => table.name) };
}

const quoted = (name) => `"${name.replace(/"/g, '""')}"`;

/** The tables of a SQLite file, read only, with the distinct values of each column and how many rows hold each. */
export function tablesOfSqlite(path) {
  const database = new DatabaseSync(path, { readOnly: true });
  try {
    const names = database.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all().map((row) => row.name);
    return names.map((name) => ({
      name,
      columns: database.prepare(`PRAGMA table_info(${quoted(name)})`).all().map((column) => {
        const rows = database.prepare(`SELECT ${quoted(column.name)} AS value, COUNT(*) AS count FROM ${quoted(name)} GROUP BY 1 LIMIT ${MOST_DISTINCT + 1}`).all();
        return { name: column.name, values: new Map(rows.map((row) => [row.value, Number(row.count)])) };
      }),
    }));
  } finally {
    database.close();
  }
}

/** The tables of rows held in memory: [{ name, rows: [{ field: value }] }]. */
export function tablesOfRows(sources) {
  return sources.map((source) => {
    const fields = Object.keys(source.rows[0] ?? {});
    return {
      name: source.name,
      columns: fields.map((field) => {
        const values = new Map();
        for (const row of source.rows) values.set(row[field], (values.get(row[field]) ?? 0) + 1);
        return { name: field, values };
      }),
    };
  });
}

export { LONGEST_PHRASE };
