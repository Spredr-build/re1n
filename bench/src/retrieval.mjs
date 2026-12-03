// The «compiler» of the thesis in its plainest form, with no model: files cut by section (each piece carries its file
// and heading, the cheap kind of contextual retrieval), a BM25 search over them, and an index made from the headings.

const STOP = new Set('a al ante con de del el en es la las lo los me mi mis o para por que se si su sus un una uno y yo tu te le les como cual cuanto cuantos hay ya hace'.split(' '));

export const words = (text) => text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().split(/[^a-z0-9]+/)
  .filter((word) => word && !STOP.has(word)).map((word) => (word.length > 4 && word.endsWith('es') ? word.slice(0, -2) : word.length > 3 && word.endsWith('s') ? word.slice(0, -1) : word));

/** Every file cut at its «## » headings; a piece knows where it comes from. */
export function chunksOf(docs) {
  const chunks = [];
  for (const doc of docs) {
    const title = doc.text.match(/^# (.+)$/m)?.[1] ?? doc.path;
    const parts = doc.text.split(/\n(?=## )/);
    for (const part of parts) {
      const heading = part.match(/^## (.+)$/m)?.[1] ?? title;
      chunks.push({ id: `${doc.path}#${chunks.length}`, path: doc.path, title, heading, text: part.replace(/^# .+\n+/, '').trim() });
    }
  }
  return chunks;
}

export function bm25(items, textOf) {
  const docs = items.map((item) => words(textOf(item)));
  const df = new Map();
  for (const terms of docs) for (const term of new Set(terms)) df.set(term, (df.get(term) ?? 0) + 1);
  const average = docs.reduce((sum, terms) => sum + terms.length, 0) / Math.max(1, docs.length);
  const k1 = 1.2;
  const b = 0.75;
  return (query, limit) => {
    const terms = words(query);
    const scored = docs.map((doc, index) => {
      let score = 0;
      for (const term of terms) {
        const frequency = doc.filter((one) => one === term).length;
        if (!frequency) continue;
        const idf = Math.log(1 + (docs.length - (df.get(term) ?? 0) + 0.5) / ((df.get(term) ?? 0) + 0.5));
        score += idf * ((frequency * (k1 + 1)) / (frequency + k1 * (1 - b + (b * doc.length) / average)));
      }
      return { item: items[index], score };
    });
    return scored.filter((one) => one.score > 0).sort((x, y) => y.score - x.score).slice(0, limit);
  };
}

/** One line per file: what it is and what it holds. A catalog names its kinds of products, not each product; a folder
 *  of many alike files (sedes, procedimientos) is one line that names them. */
export function indexOf(docs) {
  const folders = new Map();
  for (const doc of docs) {
    const folder = doc.path.includes('/') ? doc.path.split('/')[0] : '';
    folders.set(folder, [...(folders.get(folder) ?? []), doc]);
  }
  const grouped = new Set([...folders.entries()].filter(([folder, list]) => folder && folder !== 'catalogo' && list.length > 5).map(([folder]) => folder));
  const lines = [];
  for (const [folder, list] of folders) {
    if (grouped.has(folder)) lines.push(`- ${folder}/ (${list.length} archivos, uno por ${folder === 'sedes' ? 'sede: horario y servicios' : 'tema'}): ${list.map((doc) => doc.path.slice(folder.length + 1, -3)).join(', ')}.`);
    else lines.push(...list.map(lineOf));
  }
  return lines.join('\n');
}

function lineOf(doc) {
    const title = doc.text.match(/^# (.+)$/m)?.[1] ?? doc.path;
    const headings = [...doc.text.matchAll(/^## (.+)$/gm)].map((match) => match[1]);
    if (doc.path.startsWith('catalogo/')) {
      // the kind of a product is its name without its code and without the model's capitalised words
      const kindOf = (heading) => {
        const tokens = heading.split(' ').filter((token) => !/\d/.test(token));
        while (tokens.length > 1 && /^[A-ZÁÉÍÓÚÑ]/.test(tokens.at(-1))) tokens.pop();
        return tokens.join(' ').toLowerCase();
      };
      const kinds = [...new Set(headings.map(kindOf))];
      return `- ${doc.path}: ${title}. ${headings.length} productos (${kinds.join(', ')}), cada uno con SKU, precio, stock, garantía y notas.`;
    }
    const shown = headings.slice(0, 6);
    return `- ${doc.path}: ${title}.${shown.length ? ` Secciones: ${shown.join('; ')}${headings.length > shown.length ? `; y ${headings.length - shown.length} más` : ''}.` : ''}`;
}

const PIECE_MOST = 900;

/** Any file cut in pieces: by its «## » sections when it has them; otherwise a table in runs of rows that repeat its
 *  header, and prose in paragraphs joined up to about 900 characters. Each piece knows its file and its part. */
export function chunksOfAny(docs) {
  const chunks = [];
  for (const doc of docs) {
    if (/^## /m.test(doc.text)) { chunks.push(...chunksOf([doc]).map((chunk) => ({ ...chunk, id: `${doc.path}#${chunks.length + chunk.id}` }))); continue; }
    const title = doc.text.match(/^# (.+)$/m)?.[1] ?? doc.path;
    const blocks = doc.text.replace(/^# .+\n+/, '').split(/\n\s*\n/).map((block) => block.trim()).filter(Boolean);
    let part = 0;
    const push = (text) => { part += 1; chunks.push({ id: `${doc.path}#${part}`, path: doc.path, title, heading: `${title} (parte ${part})`, text }); };
    let buffer = '';
    for (const block of blocks) {
      if (block.startsWith('|')) {
        if (buffer) { push(buffer); buffer = ''; }
        const rows = block.split('\n');
        const header = rows.slice(0, 2).join('\n');
        let run = [];
        for (const row of rows.slice(2)) {
          if (run.length && header.length + run.join('\n').length + row.length > PIECE_MOST) { push(`${header}\n${run.join('\n')}`); run = []; }
          run.push(row);
        }
        if (run.length) push(`${header}\n${run.join('\n')}`);
        continue;
      }
      // a long paragraph goes in runs of whole sentences
      const sentences = block.length > PIECE_MOST ? block.split(/(?<=[.?!])\s+/) : [block];
      for (const sentence of sentences) {
        if (buffer && buffer.length + sentence.length > PIECE_MOST) { push(buffer); buffer = ''; }
        buffer = buffer ? `${buffer}${sentences.length > 1 ? ' ' : '\n\n'}${sentence}` : sentence;
      }
    }
    if (buffer) push(buffer);
  }
  return chunks;
}
