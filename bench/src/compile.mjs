// horse's compiler: the work done once, when something is written, so that each task reads little. A model (Haiku 5.5)
// does it, without ever seeing a task, and it can be wrong; what it costs is kept and added to horse's bill.
//   index        one line per file: what it holds and what it answers
//   topics       for each rule, the subjects it speaks of, read from the rule's own words, so it can be recalled next
//                to a piece of data about them
//   memory       a customer's notes made into what is true today
// Each answer is kept on disk by the hash of what was asked, so a second run of the bench does not pay again.

import Anthropic from '@anthropic-ai/sdk';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const MODEL = 'claude-haiku-5-5';
const PRICE = { input: 0.10, output: 0.50 };
const CACHE = 'compile-cache';
const client = new Anthropic();
export const compileBill = { calls: 0, cost: 0, cached: 0 };

async function ask(kind, system, content, schema) {
  const key = createHash('sha256').update(`${kind}\n${MODEL}\n${system}\n${content}\n${JSON.stringify(schema ?? null)}`).digest('hex').slice(0, 32);
  const file = `${CACHE}/${key}.json`;
  if (existsSync(file)) {
    const kept = JSON.parse(readFileSync(file, 'utf8'));
    compileBill.cached += kept.cost;
    compileBill.cost += kept.cost;
    return kept.output;
  }
  const response = await client.messages.create({
    model: MODEL, max_tokens: 4000, output_config: { effort: 'low', ...(schema ? { format: { type: 'json_schema', schema } } : {}) },
    system, messages: [{ role: 'user', content }],
  });
  const text = response.content.filter((block) => block.type === 'text').map((block) => block.text).join('').trim();
  const output = schema ? JSON.parse(text) : text;
  const cost = ((response.usage.input_tokens ?? 0) * PRICE.input + (response.usage.output_tokens ?? 0) * PRICE.output) / 1e6;
  compileBill.calls += 1;
  compileBill.cost += cost;
  mkdirSync(CACHE, { recursive: true });
  writeFileSync(file, JSON.stringify({ kind, output, cost }));
  return output;
}

/** One line per file, written by the model from the file alone. */
export async function compileIndex(docs, words = 35) {
  const lines = [];
  for (const doc of docs) {
    const line = await ask('index', `Escribes el índice de los archivos de una tienda. Para el archivo que te dan, escribe UN renglón de máximo ${words} palabras que diga qué contiene y qué preguntas responde. Si es una lista o tabla, nombra los tipos de cosas que lista y qué datos trae de cada una, no cada elemento. Si el archivo dice que algo ya no vale, dilo. Responde solo el renglón.`, `Archivo: ${doc.path}\n\n${doc.text}`);
    lines.push(`- ${doc.path}: ${line.replace(/\s+/g, ' ')}`);
  }
  return lines.join('\n');
}

const TOPICS_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['reglas'],
  properties: { reglas: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['id', 'temas'], properties: { id: { type: 'string' }, temas: { type: 'array', items: { type: 'string' } } } } } },
};

/** For each rule, 3 to 8 words of the data it is about, from the rule's text alone. */
export async function compileTopics(rules) {
  const listed = rules.map((rule) => `${rule.id}: ${rule.text}`).join('\n');
  const answer = await ask('topics', 'Te dan las reglas que el dueño de una tienda le puso a su agente. Para cada regla, escribe de 3 a 8 palabras sueltas, en minúsculas y sin tildes, que nombren los datos o temas a los que se aplica (por ejemplo: precio, stock, envio, garantia), tal como aparecerían en un archivo o en un dato. Usa solo el texto de la regla.', listed, TOPICS_SCHEMA);
  return new Map(answer.reglas.map((one) => [one.id, one.temas.map((word) => word.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, ''))]));
}

/** A customer's notes, newest first with the day each was noted, made into what is true on `today`. */
export async function consolidate(name, notes, today) {
  const listed = notes.map((note) => `- (anotado el ${note.noted}) ${note.text}`).join('\n');
  return ask('memory', `Te dan las notas que un agente guardó sobre un cliente, cada una con el día en que se anotó. Escribe lo que es cierto hoy (${today}): una línea por dato, empezando con «- », con «(desde AAAA-MM-DD)» al final. Si una nota más nueva reemplaza a una vieja (por ejemplo, una mudanza), quédate solo con la nueva. No inventes nada.`, `Cliente: ${name}\n${listed}`);
}

/** The questions a customer would ask that a file answers, in a customer's words (doc2query): the search indexes them
 *  with the file's pieces, so «¿cuándo me regresan la plata?» finds «reembolso». The model never reads them. */
export async function compileQuestions(doc) {
  return ask('questions', 'Te dan un archivo de una tienda. Escribe de 5 a 10 preguntas cortas que un cliente o alguien del equipo haría y que este archivo responde, con palabras de cliente, no con las del archivo (por ejemplo, «¿cuándo me devuelven la plata?» en vez de «plazo de reembolso»). Una por línea, sin numerar.', `Archivo: ${doc.path}\n\n${doc.text.slice(0, 60_000)}`);
}

/** The compiled index as a map: path → its line. */
export const linesByPath = (index) => new Map(index.split('\n').map((line) => line.match(/^- ([^:]+): (.*)$/)).filter(Boolean).map((match) => [match[1], match[2]]));
