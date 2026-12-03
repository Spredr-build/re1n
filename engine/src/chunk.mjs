// Files cut in pieces a model can read one at a time, whatever their shape, and no piece longer than about 900
// characters, so that nothing is ever cut off when it is shown. A file with «## » sections is cut by them first.
// Inside, a block of rows (a markdown table, CSV, TSV, columns lined up with spaces) goes in runs of rows that repeat
// its header; a block of many lines (code, a dialogue, a log) goes in runs of whole lines; prose goes in sentences.
// Anything still too long (a JSON on one line, text with no stops) is cut at the last comma, brace or space before
// the limit. Each piece knows its file, its title, its heading and its place in the file.

const PIECE_MOST = 900;
const STOPS = ['\n', '. ', '。', '? ', '! ', '}, ', '], ', '; ', '，', ', ', ' '];

/** A text cut where it can be read: at the last line, stop, comma or space before the limit; nowhere only if none. */
function cut(text, most = PIECE_MOST) {
  const out = [];
  let rest = text;
  while (rest.length > most) {
    const window = rest.slice(0, most);
    let at = most;
    for (const stop of STOPS) { const found = window.lastIndexOf(stop); if (found >= most / 2) { at = found + stop.length; break; } }
    out.push(rest.slice(0, at).trim());
    rest = rest.slice(at);
  }
  if (rest.trim()) out.push(rest.trim());
  return out.filter(Boolean);
}

/** Whether the lines of a block are rows: the same delimiter the same number of times in most of them, or columns
 *  lined up by runs of spaces. */
function rowsOf(lines) {
  if (lines.length < 3) return false;
  const sample = lines.slice(0, 12);
  const agree = (count) => { const first = count(sample[0]); return first > 0 && sample.filter((line) => count(line) === first).length >= sample.length * 0.7; };
  return ['|', ',', '\t', ';'].some((mark) => agree((line) => line.replace(/[;,]\s*$/, '').split(mark).length - 1)) || sample.filter((line) => / {2,}\S/.test(line.trim())).length >= sample.length * 0.7;
}

/** Lines in runs of at most `most` characters, each run starting with `header` when there is one. */
function runsOf(lines, header = '') {
  const out = [];
  let run = [];
  const room = PIECE_MOST - header.length;
  const flush = () => { if (run.length) out.push(header ? `${header}\n${run.join('\n')}` : run.join('\n')); run = []; };
  for (const line of lines.flatMap((one) => (one.length > room ? cut(one, Math.max(200, room)) : [one]))) {
    if (run.length && run.join('\n').length + line.length + 1 > room) flush();
    run.push(line);
  }
  flush();
  return out;
}

function byBlocks(text) {
  const out = [];
  const blocks = text.split(/\n\s*\n/).map((block) => block.replace(/^\n+|\s+$/g, '')).filter((block) => block.trim());
  let buffer = '';
  const flush = () => { if (buffer) { out.push(buffer); buffer = ''; } };
  for (const block of blocks) {
    if (block.length <= PIECE_MOST) {
      if (buffer && buffer.length + block.length + 2 > PIECE_MOST) flush();
      buffer = buffer ? `${buffer}\n\n${block}` : block;
      continue;
    }
    flush();
    const lines = block.split('\n');
    if (rowsOf(lines)) {
      const header = lines[1] && /^\|?\s*:?-{2,}/.test(lines[1]) ? lines.slice(0, 2).join('\n') : lines[0];
      out.push(...runsOf(lines.slice(header.split('\n').length), header.length < PIECE_MOST / 3 ? header : ''));
    } else if (lines.length > 2) out.push(...runsOf(lines));
    else out.push(...runsOf(block.split(/(?<=[.?!。])\s+/)).map((piece) => piece.replace(/\n/g, ' ')));
  }
  flush();
  return out;
}

/** Pieces of every file: [{ id, path, title, heading, text, index }]. */
export function chunk(docs) {
  const pieces = [];
  for (const doc of docs) {
    const title = doc.text.match(/^# (.+)$/m)?.[1] ?? doc.path;
    const body = doc.text.replace(/^# .+\n+/, '');
    const sections = /^## /m.test(body)
      ? body.split(/\n(?=## )/).map((part) => { const heading = part.match(/^## (.+)$/m)?.[1]; return { heading: heading ?? title, mark: heading ? `## ${heading}\n` : '', text: heading ? part.replace(/^## .+\n*/, '').trim() : part.trim() }; })
      : [{ heading: title, mark: '', text: body }];
    let index = 0;
    for (const section of sections.filter((one) => one.text.trim() || one.mark)) {
      const parts = section.text.length <= PIECE_MOST ? [section.text] : byBlocks(section.text);
      // every piece of a «## » section says which section it is
      for (const text of parts) { index += 1; pieces.push({ id: `${doc.path}#${index}`, path: doc.path, title, heading: section.heading, text: `${section.mark}${text}`, index }); }
    }
  }
  return pieces;
}
