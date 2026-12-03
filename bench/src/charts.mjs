// The README's charts, drawn from the stored results as SVG files, one for GitHub's light theme and one for its dark
// theme. Run it after an analysis and the charts follow the numbers:
//   node src/analyze-v6.mjs > runs/v6-results.md && node src/charts.mjs
// Colours: the series order validated for both themes (dataviz palette check), Rein in spredr's cobalt.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const OUT = '../docs/charts';
const v6 = JSON.parse(readFileSync('runs/v6-figures.json', 'utf8'));
const v2 = JSON.parse(readFileSync('runs/v2-figures.json', 'utf8'));

const THEMES = {
  light: { bg: '#ffffff', ink: '#1f2328', soft: '#59636e', grid: '#e8eaed', rein: '#2a55d6', search: '#00b894', rag: '#f2a600', stuff: '#ee7fac' },
  dark: { bg: '#0d1117', ink: '#e6edf3', soft: '#9198a1', grid: '#262c36', rein: '#6f8ff2', search: '#00a888', rag: '#d28e05', stuff: '#e24d8b' },
};
const FONT = `-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif`;
const W = 800;
const esc = (text) => String(text).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]);
const num = (value) => Math.round(value).toLocaleString('en-US');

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

const sizeRow = (model, size, condition) => v6.sizes.find((row) => row.model === model && row.size === size && row.condition === condition);
const KB = { S: 11, L: 75, XXL: 489 };
const stuffing = (size) => v2.groups.find((row) => row.model === 'opus-5-5' && row.size === size && row.condition === 'deposito');

// 1. What a task reads before thinking, as what the agent knows grows (log scale)
write('tokens', (theme) => svg(theme, 380, 'What a task reads before thinking', 'Tokens before the first answer, as the agent\'s files grow · log scale · Haiku and Opus read the same',
  (t) => {
    const left = 92, right = W - 270, top = 96, bottom = 320;
    const x = (index) => left + (index * (right - left)) / 2;
    const lo = Math.log10(2000), hi = Math.log10(500000);
    const y = (value) => top + (1 - (Math.log10(value) - lo) / (hi - lo)) * (bottom - top);
    let out = '';
    for (const tick of [3000, 10000, 30000, 100000, 300000]) out += `<line x1="${left}" x2="${right}" y1="${y(tick)}" y2="${y(tick)}" stroke="${t.grid}"/><text x="${left - 10}" y="${y(tick) + 4}" font-size="12" text-anchor="end" fill="${t.soft}">${num(tick)}</text>`;
    ['S', 'L', 'XXL'].forEach((size, index) => { out += `<text x="${x(index)}" y="${bottom + 22}" font-size="12.5" text-anchor="middle" fill="${t.soft}">${KB[size]} KB of files</text>`; });
    const series = [
      { name: 'Everything in the prompt', color: t.stuff, values: ['S', 'L', 'XXL'].map((size) => stuffing(size).start) },
      { name: 'RAG', color: t.rag, values: ['S', 'L', 'XXL'].map((size) => sizeRow('claude-opus-5-5', size, 'rag').start) },
      { name: 'Rein', color: t.rein, values: ['S', 'L', 'XXL'].map((size) => sizeRow('claude-opus-5-5', size, 'horse-6').start), bold: true },
    ];
    const ends = series.map((one) => ({ ...one, at: y(one.values[2]) }));
    ends.sort((a, b) => a.at - b.at);
    for (let index = 1; index < ends.length; index += 1) if (ends[index].at - ends[index - 1].at < 18) ends[index].at = ends[index - 1].at + 18;
    for (const one of series) {
      out += `<path d="${one.values.map((value, index) => `${index ? 'L' : 'M'}${x(index)},${y(value)}`).join('')}" fill="none" stroke="${one.color}" stroke-width="${one.bold ? 3.5 : 2.5}" stroke-linejoin="round"/>`;
      one.values.forEach((value, index) => { out += `<circle cx="${x(index)}" cy="${y(value)}" r="${one.bold ? 5 : 4}" fill="${one.color}" stroke="${t.bg}" stroke-width="2"/>`; });
    }
    for (const one of ends) out += `<text x="${right + 14}" y="${one.at + 5}" font-size="13.5" font-weight="${one.bold ? 600 : 400}" fill="${t.ink}">${esc(one.name)} · ${num(one.values[2])}</text>`;
    return out;
  }, 'Source: bench/runs (v2 for everything in the prompt, v6 for RAG and Rein). Messy world, Claude Opus 5.5.'));

// 2. Closing the gap with RAG, version by version
write('gap', (theme) => svg(theme, 360, 'Closing the gap with RAG, version by version', 'Tokens read before thinking, as a multiple of RAG\'s · 489 KB of files · Claude Haiku 5.5',
  (t) => {
    const steps = [
      { label: 'v2', note: 'index in prefix', value: 9849 / 4243 },
      { label: 'v3', note: 'notes on pieces', value: 6173 / 4243 },
      { label: 'v4', note: 'contextual BM25', value: sizeRow('claude-haiku-5-5', 'XXL', 'horse-4').startRatio },
      { label: 'v5a', note: 'no paths list', value: sizeRow('claude-haiku-5-5', 'XXL', 'horse-5a').startRatio },
      { label: 'v5b', note: 'trimmed tables', value: sizeRow('claude-haiku-5-5', 'XXL', 'horse-5b').startRatio },
      { label: 'v6', note: 'one tool, rules #', value: sizeRow('claude-haiku-5-5', 'XXL', 'horse-6').startRatio },
    ];
    const left = 70, right = W - 110, top = 92, bottom = 280;
    const max = 2.5;
    const y = (value) => top + (1 - value / max) * (bottom - top);
    const slot = (right - left) / steps.length;
    let out = '';
    for (const tick of [0, 0.5, 1, 1.5, 2, 2.5]) out += `<line x1="${left}" x2="${right}" y1="${y(tick)}" y2="${y(tick)}" stroke="${t.grid}"/><text x="${left - 10}" y="${y(tick) + 4}" font-size="12" text-anchor="end" fill="${t.soft}">${tick.toFixed(1)}×</text>`;
    out += `<line x1="${left}" x2="${right}" y1="${y(1)}" y2="${y(1)}" stroke="${t.rag}" stroke-width="2" stroke-dasharray="6 5"/><text x="${right + 8}" y="${y(1) + 4}" font-size="12.5" font-weight="600" fill="${t.ink}">RAG 1.0×</text>`;
    steps.forEach((step, index) => {
      const cx = left + slot * index + slot / 2;
      const bw = Math.min(56, slot * 0.5);
      const last = index === steps.length - 1;
      out += `<path d="M${cx - bw / 2},${y(0)} V${y(step.value) + 4} q0,-4 4,-4 h${bw - 8} q4,0 4,4 V${y(0)} Z" fill="${t.rein}" fill-opacity="${last ? 1 : 0.45}"/>`;
      out += `<text x="${cx}" y="${y(step.value) - 8}" font-size="13" font-weight="600" text-anchor="middle" fill="${t.ink}">${step.value.toFixed(2)}×</text>`;
      out += `<text x="${cx}" y="${bottom + 20}" font-size="13" font-weight="600" text-anchor="middle" fill="${t.ink}">${step.label}</text><text x="${cx}" y="${bottom + 37}" font-size="11.5" text-anchor="middle" fill="${t.soft}">${esc(step.note)}</text>`;
    });
    return out;
  }, 'Source: bench/PREREGISTRO-v2 … v6 and their runs. Each step kept its accuracy against the one before it.'));

// 3. Correct answers on 55 questions, and pairs against RAG
write('accuracy', (theme) => svg(theme, 380, 'Correct answers on 55 questions', '10 of them written before any run · every check reads the answer, no judge · same tools and memory for all',
  (t) => {
    const models = [['claude-haiku-5-5', 'Claude Haiku 5.5'], ['claude-opus-5-5', 'Claude Opus 5.5']];
    const rows = [['horse-6', 'Rein', t.rein], ['rag-buscar', 'RAG with search', t.search], ['rag', 'RAG', t.rag]];
    const left = 190, right = W - 150, lo = 0.8, hi = 1;
    const x = (value) => left + ((value - lo) / (hi - lo)) * (right - left);
    let out = '';
    for (const tick of [0.8, 0.85, 0.9, 0.95, 1]) out += `<line x1="${x(tick)}" x2="${x(tick)}" y1="122" y2="330" stroke="${t.grid}"/><text x="${x(tick)}" y="346" font-size="12" text-anchor="middle" fill="${t.soft}">${Math.round(tick * 100)} %</text>`;
    models.forEach(([model, label], m) => {
      const base = 100 + m * 114;
      const pair = v6.pairs.find((one) => one.model === model && one.variant === 'horse-6' && one.rival === 'rag');
      out += `<text x="32" y="${base + 14}" font-size="13.5" font-weight="600" fill="${t.ink}">${label}<tspan font-weight="400" fill="${t.soft}">  ·  Rein vs RAG in pairs: ${pair.all.wins} wins, ${pair.all.losses} ${pair.all.losses === 1 ? 'loss' : 'losses'}</tspan></text>`;
      rows.forEach(([condition, name, color], r) => {
        const row = v6.accuracy.find((one) => one.model === model && one.condition === condition);
        const yy = base + 36 + r * 24;
        out += `<text x="${left - 12}" y="${yy + 4}" font-size="13" text-anchor="end" fill="${t.ink}">${name}</text>`;
        out += `<rect x="${left}" y="${yy - 7}" width="${x(row.all) - left}" height="14" rx="4" fill="${color}"/>`;
        out += `<text x="${x(row.all) + 8}" y="${yy + 5}" font-size="13" font-weight="${condition === 'horse-6' ? 600 : 400}" fill="${t.ink}">${(row.all * 100).toFixed(1)} %</text>`;
      });
    });
    return out;
  }, 'Source: bench/runs/v6-*, v2-*, v3-*, v4-* · axis starts at 80 %.'));

// 4. What one task costs, with the cache warm and expired
write('cost', (theme) => svg(theme, 330, 'What one task costs', 'Claude Opus 5.5 · 489 KB of files · dollars per task, log scale · «expired»: the first call writes the cache again',
  (t) => {
    const rows = [
      ['Everything in the prompt', t.stuff, stuffing('XXL').cost, stuffing('XXL').coldCost],
      ['RAG', t.rag, sizeRow('claude-opus-5-5', 'XXL', 'rag').warm, sizeRow('claude-opus-5-5', 'XXL', 'rag').cold],
      ['Rein', t.rein, sizeRow('claude-opus-5-5', 'XXL', 'horse-6').warm, sizeRow('claude-opus-5-5', 'XXL', 'horse-6').cold],
    ];
    const left = 210, right = W - 120;
    const lo = Math.log10(0.01), hi = Math.log10(2);
    const x = (value) => left + ((Math.log10(value) - lo) / (hi - lo)) * (right - left);
    let out = '';
    for (const tick of [0.01, 0.03, 0.1, 0.3, 1]) out += `<line x1="${x(tick)}" x2="${x(tick)}" y1="92" y2="282" stroke="${t.grid}"/><text x="${x(tick)}" y="298" font-size="12" text-anchor="middle" fill="${t.soft}">$${tick}</text>`;
    rows.forEach(([name, color, warm, cold], index) => {
      const yy = 112 + index * 60;
      out += `<text x="${left - 14}" y="${yy + 14}" font-size="13.5" text-anchor="end" font-weight="${name === 'Rein' ? 600 : 400}" fill="${t.ink}">${name}</text>`;
      out += `<rect x="${left}" y="${yy}" width="${x(warm) - left}" height="12" rx="4" fill="${color}" fill-opacity="0.55"/><text x="${x(warm) + 8}" y="${yy + 10}" font-size="12" fill="${t.soft}">warm $${warm.toFixed(3)}</text>`;
      out += `<rect x="${left}" y="${yy + 18}" width="${x(cold) - left}" height="12" rx="4" fill="${color}"/><text x="${x(cold) + 8}" y="${yy + 28}" font-size="12" font-weight="600" fill="${t.ink}">expired $${cold.toFixed(3)}</text>`;
    });
    return out;
  }, 'Source: bench/runs (v2 for everything in the prompt, v6 for RAG and Rein). With few files and a warm cache there is no saving.'));

console.log(`charts written to ${OUT}`);
