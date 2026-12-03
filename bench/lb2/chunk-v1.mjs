// Frozen: the chunker of Rein 0.1 (commit a48468f), so the RAG baseline of LongBench v2 stays the one preregistered.
// Files cut in pieces a model can read one at a time: by «## » sections when a file has them; otherwise a table in
// runs of rows that repeat its header, and prose in paragraphs (long ones in whole sentences) up to about 900
// characters. Each piece knows its file, its title and its part.

const PIECE_MOST = 900;

function bySections(doc, title) {
  return doc.text.split(/\n(?=## )/).map((part) => ({ heading: part.match(/^## (.+)$/m)?.[1] ?? title, text: part.replace(/^# .+\n+/, '').trim() })).filter((piece) => piece.text);
}

function byBlocks(doc) {
  const out = [];
  const blocks = doc.text.replace(/^# .+\n+/, '').split(/\n\s*\n/).map((block) => block.trim()).filter(Boolean);
  let buffer = '';
  const flush = () => { if (buffer) { out.push(buffer); buffer = ''; } };
  for (const block of blocks) {
    if (block.startsWith('|')) {
      flush();
      const rows = block.split('\n');
      const header = rows.slice(0, 2).join('\n');
      let run = [];
      for (const row of rows.slice(2)) {
        if (run.length && header.length + run.join('\n').length + row.length > PIECE_MOST) { out.push(`${header}\n${run.join('\n')}`); run = []; }
        run.push(row);
      }
      if (run.length) out.push(`${header}\n${run.join('\n')}`);
      continue;
    }
    const sentences = block.length > PIECE_MOST ? block.split(/(?<=[.?!])\s+/) : [block];
    for (const sentence of sentences) {
      if (buffer && buffer.length + sentence.length > PIECE_MOST) flush();
      buffer = buffer ? `${buffer}${sentences.length > 1 ? ' ' : '\n\n'}${sentence}` : sentence;
    }
  }
  flush();
  return out;
}

/** Pieces of every file: [{ id, path, title, heading, text }]. */
export function chunk(docs) {
  const pieces = [];
  for (const doc of docs) {
    const title = doc.text.match(/^# (.+)$/m)?.[1] ?? doc.path;
    const parts = /^## /m.test(doc.text) ? bySections(doc, title) : byBlocks(doc).map((text, index) => ({ heading: `${title} (${index + 1})`, text }));
    parts.forEach((part, index) => pieces.push({ id: `${doc.path}#${index + 1}`, path: doc.path, title, heading: part.heading, text: part.text }));
  }
  return pieces;
}
