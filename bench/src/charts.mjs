// The README's charts, drawn as SVG files from runs/figures.json (src/figures.mjs), one for GitHub's light theme and one
// for its dark theme. Every chart is the engine as it is today, measured on December 7, 2026:
//   node src/figures.mjs > runs/results.md && node src/charts.mjs
// Colours: the series order validated for both themes (dataviz palette check), Rein in spredr's cobalt.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const OUT = '../docs/charts';
const { store, longbench } = JSON.parse(readFileSync('runs/figures.json', 'utf8'));

const THEMES = {
  light: { bg: '#ffffff', ink: '#1f2328', soft: '#59636e', grid: '#e8eaed', rein: '#2a55d6', search: '#00b894', rag: '#f2a600', stuff: '#ee7fac' },
  dark: { bg: '#0d1117', ink: '#e6edf3', soft: '#9198a1', grid: '#262c36', rein: '#6f8ff2', search: '#00a888', rag: '#d28e05', stuff: '#e24d8b' },
};
const FONT = `-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif`;
const W = 800;
const esc = (text) => String(text).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]);
const num = (value) => Math.round(value).toLocaleString('en-US');
const pct = (value) => `${(100 * value).toFixed(1)} %`;

function svg(theme, height, title, subtitle, body, source) {
  const t = THEMES[theme];
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${height}" viewBox="0 0 ${W} ${height}" font-family="${FONT}" role="img" aria-label="${esc(title)}">
<rect width="${W}" height="${height}" rx="12" fill="${t.bg}"/>
<text x="32" y="40" font-size="19" font-weight="600" fill="${t.ink}">${esc(title)}</text>
<text x="32" y="64" font-size="13.5" fill="${t.soft}">${esc(subtitle)}</text>
${body(t)}
<text x="32" y="${height - 18}" font-size="11.5" fill="${t.soft}">${esc(source)}</text>
</svg>
`;
}

const write = (name, draw) => {
  mkdirSync(OUT, { recursive: true });
  for (const theme of Object.keys(THEMES)) writeFileSync(`${OUT}/${name}-${theme}.svg`, draw(theme));
};

// every condition: its name on the charts, its colour, and whether it is Rein (drawn bold) or Rein's defaults (faded)
const SERIES = {
  'rust-6': { name: 'Rein (horse-6)', color: (t) => t.rein, rein: true },
  rust: { name: 'Rein, defaults', color: (t) => t.rein, faded: true },
  'rag-buscar': { name: 'RAG with search', color: (t) => t.search },
  rag: { name: 'RAG', color: (t) => t.rag },
  deposito: { name: 'Everything in the prompt', color: (t) => t.stuff },
  todo: { name: 'The whole context', color: (t) => t.stuff },
};
const LB_NAME = { rust: 'Rein', rag: 'RAG', todo: 'The whole context' };
const KIND = { 'Single-Document QA': 'One document', 'Multi-Document QA': 'Several documents', 'Long In-context Learning': 'Learning from examples', 'Long-dialogue History Understanding': 'Dialogue history', 'Code Repository Understanding': 'Code repository', 'Long Structured Data Understanding': 'Structured data' };
const KB = { S: 11, L: 75, XXL: 489 };
const HAIKU = 'claude-haiku-5-5', OPUS = 'claude-opus-5-5';
const sizeRow = (model, size, condition) => store.sizes.find((row) => row.model === model && row.size === size && row.condition === condition);
const accuracyOf = (model, condition) => store.accuracy.find((row) => row.model === model && row.condition === condition);
const pairOf = (model, a, b) => store.pairs.find((one) => one.model === model && one.a === a && one.b === b);
const lbCond = (set, cond) => longbench.sets[set].conds.find((one) => one.cond === cond);
/** The lowest tick, in steps of `step`, that leaves room under the smallest value. */
const floorTo = (values, step) => Math.floor((Math.min(...values) - step / 2) / step) * step;
const ticks = (lo, hi, step) => Array.from({ length: Math.round((hi - lo) / step) + 1 }, (_, index) => lo + index * step);

// 1. What a task reads before thinking, as the store grows (log scale)
write('tokens', (theme) => svg(theme, 380, 'What a task reads before thinking', 'Tokens before the first answer, as the agent\'s files grow · log scale · Claude Haiku 5.5',
  (t) => {
    const left = 92, right = W - 290, top = 96, bottom = 320;
    const x = (index) => left + (index * (right - left)) / 2;
    const lo = Math.log10(2000), hi = Math.log10(500000);
    const y = (value) => top + (1 - (Math.log10(value) - lo) / (hi - lo)) * (bottom - top);
    let out = '';
    for (const tick of [3000, 10000, 30000, 100000, 300000]) out += `<line x1="${left}" x2="${right}" y1="${y(tick)}" y2="${y(tick)}" stroke="${t.grid}"/><text x="${left - 10}" y="${y(tick) + 4}" font-size="12" text-anchor="end" fill="${t.soft}">${num(tick)}</text>`;
    Object.keys(KB).forEach((size, index) => { out += `<text x="${x(index)}" y="${bottom + 22}" font-size="12.5" text-anchor="middle" fill="${t.soft}">${KB[size]} KB of files</text>`; });
    const series = ['deposito', 'rust', 'rag', 'rust-6'].map((condition) => ({ ...SERIES[condition], values: Object.keys(KB).map((size) => sizeRow(HAIKU, size, condition).start) }));
    const ends = series.map((one) => ({ ...one, at: y(one.values[2]) })).sort((a, b) => a.at - b.at);
    for (let index = 1; index < ends.length; index += 1) if (ends[index].at - ends[index - 1].at < 18) ends[index].at = ends[index - 1].at + 18;
    for (const one of series) {
      out += `<path d="${one.values.map((value, index) => `${index ? 'L' : 'M'}${x(index)},${y(value)}`).join('')}" fill="none" stroke="${one.color(t)}" stroke-width="${one.rein ? 3.5 : 2.5}"${one.faded ? ' stroke-dasharray="7 5"' : ''} stroke-linejoin="round"/>`;
      one.values.forEach((value, index) => { out += `<circle cx="${x(index)}" cy="${y(value)}" r="${one.rein ? 5 : 4}" fill="${one.color(t)}" stroke="${t.bg}" stroke-width="2"/>`; });
    }
    for (const one of ends) out += `<text x="${right + 14}" y="${one.at + 5}" font-size="13.5" font-weight="${one.rein ? 600 : 400}" fill="${t.ink}">${esc(one.name)} · ${num(one.values[2])}</text>`;
    return out;
  }, 'Source: bench/runs/2026-12-07-haiku · the messy store, 55 questions per size, 3 rounds.'));

// 2. Correct answers on the store, both models
const storeModels = [[HAIKU, 'Claude Haiku 5.5'], [OPUS, 'Claude Opus 5.5']].map(([model, label]) => [model, label, ['rust-6', 'rust', 'rag-buscar', 'rag', 'deposito'].filter((condition) => accuracyOf(model, condition))]);
const storeLow = floorTo(store.accuracy.map((row) => row.share), 0.05);
const accuracyRowsEnd = 92 + storeModels.reduce((sum, [, , conds]) => sum + 46 + conds.length * 24, 0);
const accuracyHeight = accuracyRowsEnd + 40;
write('accuracy', (theme) => svg(theme, accuracyHeight, 'Correct answers on the store', '55 questions × 3 sizes · every check reads the answer, no judge · the same tools, rules and memory for all',
  (t) => {
    const left = 210, right = W - 120;
    const x = (value) => left + ((value - storeLow) / (1 - storeLow)) * (right - left);
    let out = '';
    const bottom = accuracyRowsEnd - 12;
    for (const tick of ticks(storeLow, 1, 0.05)) out += `<line x1="${x(tick)}" x2="${x(tick)}" y1="92" y2="${bottom}" stroke="${t.grid}"/><text x="${x(tick)}" y="${bottom + 16}" font-size="12" text-anchor="middle" fill="${t.soft}">${Math.round(tick * 100)} %</text>`;
    let base = 92;
    for (const [model, label, conds] of storeModels) {
      const pair = pairOf(model, 'rust-6', 'rag').question;
      out += `<text x="32" y="${base + 14}" font-size="13.5" font-weight="600" fill="${t.ink}">${label}<tspan font-weight="400" fill="${t.soft}">  ·  Rein against RAG, by question: ${pair.wins} to ${pair.losses}</tspan></text>`;
      conds.forEach((condition, index) => {
        const row = accuracyOf(model, condition), series = SERIES[condition];
        const yy = base + 36 + index * 24;
        out += `<text x="${left - 12}" y="${yy + 4}" font-size="13" text-anchor="end" fill="${t.ink}">${series.name}</text>`;
        out += `<rect x="${left}" y="${yy - 7}" width="${Math.max(2, x(row.share) - left)}" height="14" rx="4" fill="${series.color(t)}"${series.faded ? ' fill-opacity="0.5"' : ''}/>`;
        out += `<text x="${x(row.share) + 8}" y="${yy + 5}" font-size="13" font-weight="${series.rein ? 600 : 400}" fill="${t.ink}">${pct(row.share)}</text>`;
      });
      base += 46 + conds.length * 24;
    }
    return out;
  }, `Source: bench/runs/2026-12-07-* · axis starts at ${Math.round(storeLow * 100)} %.`));

// 3. What one task costs at 489 KB, with the cache warm and expired
const costRows = ['deposito', 'rag-buscar', 'rag', 'rust-6'].filter((condition) => sizeRow(OPUS, 'XXL', condition));
write('cost', (theme) => svg(theme, 144 + costRows.length * 60, 'What one task costs', 'Claude Opus 5.5 · 489 KB of files · dollars per task, log scale · «expired»: the first call writes the cache again',
  (t) => {
    const left = 210, right = W - 120, bottom = 92 + costRows.length * 60;
    const lo = Math.log10(0.01), hi = Math.log10(3);
    const x = (value) => left + ((Math.log10(value) - lo) / (hi - lo)) * (right - left);
    let out = '';
    for (const tick of [0.01, 0.03, 0.1, 0.3, 1, 3]) out += `<line x1="${x(tick)}" x2="${x(tick)}" y1="92" y2="${bottom}" stroke="${t.grid}"/><text x="${x(tick)}" y="${bottom + 16}" font-size="12" text-anchor="middle" fill="${t.soft}">$${tick}</text>`;
    costRows.forEach((condition, index) => {
      const row = sizeRow(OPUS, 'XXL', condition), series = SERIES[condition];
      const yy = 104 + index * 60;
      out += `<text x="${left - 14}" y="${yy + 14}" font-size="13.5" text-anchor="end" font-weight="${series.rein ? 600 : 400}" fill="${t.ink}">${series.name}</text>`;
      out += `<rect x="${left}" y="${yy}" width="${x(row.warm) - left}" height="12" rx="4" fill="${series.color(t)}" fill-opacity="0.55"/><text x="${x(row.warm) + 8}" y="${yy + 10}" font-size="12" fill="${t.soft}">warm $${row.warm.toFixed(3)}</text>`;
      out += `<rect x="${left}" y="${yy + 18}" width="${x(row.cold) - left}" height="12" rx="4" fill="${series.color(t)}"/><text x="${x(row.cold) + 8}" y="${yy + 28}" font-size="12" font-weight="600" fill="${t.ink}">expired $${row.cold.toFixed(3)}</text>`;
    });
    return out;
  }, 'Source: bench/runs/2026-12-07-opus*.'));

// 4. LongBench v2: correct answers with their 95 % intervals, the 45 unseen questions first, then the 90
const lbSets = [['unseen', `${longbench.sets.unseen.questions} questions kept out of Rein's fixes`], ['seen', `The ${longbench.sets.seen.questions} questions Rein 0.2 was fixed after`]];
const lbShares = lbSets.flatMap(([set]) => longbench.sets[set].conds.flatMap((row) => [row.low, row.high]));
const lbLow = floorTo(lbShares, 0.1), lbHigh = Math.ceil((Math.max(...lbShares) + 0.05) / 0.1) * 0.1;
const lbRowsEnd = 100 + lbSets.length * (30 + 3 * 24 + 14);
write('anycontext', (theme) => svg(theme, lbRowsEnd + 42, 'Correct answers on any kind of context', 'LongBench v2 · multiple choice, graded by the letter · Claude Haiku 5.5 · dot: accuracy, line: 95 % interval',
  (t) => {
    const left = 190, right = W - 110;
    const x = (value) => left + ((value - lbLow) / (lbHigh - lbLow)) * (right - left);
    let out = '';
    for (const tick of ticks(lbLow, lbHigh, 0.1)) out += `<line x1="${x(tick)}" x2="${x(tick)}" y1="92" y2="${lbRowsEnd - 14}" stroke="${t.grid}"/><text x="${x(tick)}" y="${lbRowsEnd + 2}" font-size="12" text-anchor="middle" fill="${t.soft}">${Math.round(tick * 100)} %</text>`;
    let yy = 100;
    for (const [set, label] of lbSets) {
      out += `<text x="32" y="${yy + 6}" font-size="13.5" font-weight="600" fill="${t.ink}">${esc(label)}</text>`;
      yy += 30;
      for (const cond of ['rust', 'rag', 'todo']) {
        const row = lbCond(set, cond), color = SERIES[cond].color(t);
        out += `<text x="${left - 14}" y="${yy + 4}" font-size="13" text-anchor="end" font-weight="${cond === 'rust' ? 600 : 400}" fill="${t.ink}">${LB_NAME[cond]}</text>`;
        out += `<line x1="${x(row.low)}" x2="${x(row.high)}" y1="${yy}" y2="${yy}" stroke="${color}" stroke-width="3" stroke-linecap="round"/>`;
        out += `<circle cx="${x(row.share)}" cy="${yy}" r="6" fill="${color}" stroke="${t.bg}" stroke-width="2"/>`;
        out += `<text x="${x(row.high) + 10}" y="${yy + 4}" font-size="13" font-weight="${cond === 'rust' ? 600 : 400}" fill="${t.ink}">${pct(row.share)}</text>`;
        yy += 24;
      }
      yy += 14;
    }
    return out;
  }, `Source: bench/lb2/runs-2026-12-07, runs-fresh-2026-12-07 · Rein and RAG: mean of 3 runs · overlapping lines: no clear difference.`));

// 5. By kind of context, on every question
const kindShares = longbench.kinds.flatMap((kind) => [kind.rust, kind.rag, kind.todo]);
const kindLow = floorTo(kindShares, 0.1), kindHigh = Math.min(1, Math.ceil((Math.max(...kindShares) + 0.05) / 0.1) * 0.1);
write('kinds', (theme) => svg(theme, 400, 'By kind of context', `LongBench v2, all ${longbench.sets.all.questions} questions, ${Math.min(...longbench.kinds.map((kind) => kind.questions))} to ${Math.max(...longbench.kinds.map((kind) => kind.questions))} per kind · Claude Haiku 5.5`,
  (t) => {
    const left = 200, right = W - 60;
    const x = (value) => left + ((value - kindLow) / (kindHigh - kindLow)) * (right - left);
    let out = '';
    [['rust', 'Rein'], ['rag', 'RAG'], ['todo', 'The whole context']].forEach(([cond, name], index) => { const lx = 32 + index * 150; out += `<circle cx="${lx + 6}" cy="88" r="6" fill="${SERIES[cond].color(t)}"/><text x="${lx + 18}" y="92" font-size="12.5" fill="${t.ink}">${name}</text>`; });
    for (const tick of ticks(kindLow, kindHigh, 0.1)) out += `<line x1="${x(tick)}" x2="${x(tick)}" y1="108" y2="346" stroke="${t.grid}"/><text x="${x(tick)}" y="362" font-size="12" text-anchor="middle" fill="${t.soft}">${Math.round(tick * 100)} %</text>`;
    [...longbench.kinds].sort((a, b) => (b.rust - b.todo) - (a.rust - a.todo)).forEach((kind, index) => {
      const yy = 126 + index * 40;
      out += `<text x="${left - 14}" y="${yy + 4}" font-size="13" text-anchor="end" fill="${t.ink}">${KIND[kind.domain]}</text>`;
      out += `<line x1="${x(Math.min(kind.rust, kind.rag, kind.todo))}" x2="${x(Math.max(kind.rust, kind.rag, kind.todo))}" y1="${yy}" y2="${yy}" stroke="${t.grid}" stroke-width="2"/>`;
      for (const cond of ['todo', 'rag', 'rust']) out += `<circle cx="${x(kind[cond])}" cy="${yy}" r="${cond === 'rust' ? 7 : 6}" fill="${SERIES[cond].color(t)}" stroke="${t.bg}" stroke-width="2"/>`;
      out += `<text x="${x(Math.max(kind.rust, kind.rag, kind.todo)) + 14}" y="${yy + 4}" font-size="12.5" font-weight="600" fill="${t.ink}">Rein ${Math.round(kind.rust * 100)} %</text>`;
    });
    return out;
  }, 'Source: bench/lb2/runs-2026-12-07, runs-fresh-2026-12-07 · about 22 questions per kind: one answer moves a dot about 4.5 points.'));

// 6. What reading costs, against what it gets right
const trade = longbench.sets.all.conds;
const tradeLow = floorTo(trade.map((row) => row.share), 0.1), tradeHigh = Math.ceil((Math.max(...trade.map((row) => row.share)) + 0.05) / 0.1) * 0.1;
write('tradeoff', (theme) => svg(theme, 380, 'Accuracy against what is read', `LongBench v2, all ${longbench.sets.all.questions} questions · tokens before thinking, log scale · Claude Haiku 5.5`,
  (t) => {
    const left = 80, right = W - 60, top = 96, bottom = 316;
    const lx = (value) => left + ((Math.log10(value) - Math.log10(1000)) / (Math.log10(300000) - Math.log10(1000))) * (right - left);
    const ly = (value) => top + (1 - (value - tradeLow) / (tradeHigh - tradeLow)) * (bottom - top);
    let out = '';
    for (const tick of ticks(tradeLow, tradeHigh, 0.1)) out += `<line x1="${left}" x2="${right}" y1="${ly(tick)}" y2="${ly(tick)}" stroke="${t.grid}"/><text x="${left - 10}" y="${ly(tick) + 4}" font-size="12" text-anchor="end" fill="${t.soft}">${Math.round(tick * 100)} %</text>`;
    for (const tick of [1000, 3000, 10000, 30000, 100000, 300000]) out += `<text x="${lx(tick)}" y="${bottom + 20}" font-size="12" text-anchor="middle" fill="${t.soft}">${num(tick)}</text>`;
    for (const row of trade) {
      const cx = lx(row.start), cy = ly(row.share);
      out += `<circle cx="${cx}" cy="${cy}" r="${row.cond === 'rust' ? 8 : 7}" fill="${SERIES[row.cond].color(t)}" stroke="${t.bg}" stroke-width="2"/>`;
      const before = row.cond !== 'rag';
      out += `<text x="${cx + (before ? -14 : 14)}" y="${cy + (row.cond === 'rust' ? -12 : 5)}" font-size="13" text-anchor="${before ? 'end' : 'start'}" font-weight="${row.cond === 'rust' ? 600 : 400}" fill="${t.ink}">${LB_NAME[row.cond]} · ${pct(row.share)} · ${num(row.start)} tok</text>`;
    }
    return out;
  }, 'Source: bench/lb2/runs-2026-12-07, runs-fresh-2026-12-07 · up and to the left is better.'));

console.log(`charts written to ${OUT}`);
