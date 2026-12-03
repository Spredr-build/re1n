// The same store written the way real files are: the catalog as a table with no sections, the policies and procedures
// as paragraphs with no headings, every site in one file, and last year's price list still lying around with other
// prices for the very products the tasks ask about. Memory is a list of notes, each with the day it was noted and
// nothing that says when it stopped being true.

import { cop, makeWorld } from './world.mjs';

/** «## Heading» becomes the lead of its paragraph, and a list becomes sentences. */
function flatten(text) {
  const [title, ...rest] = text.split('\n');
  const body = rest.join('\n')
    .replace(/^## (.+)\n+/gm, (_, heading) => `${heading.replace(/[.:]$/, '')}. `)
    .replace(/\n- /g, ' ')
    .replace(/^- /gm, '')
    .replace(/\n(?!\n)/g, ' ');
  return `${title}\n\n${body.trim()}`;
}

function catalogTable(line, products) {
  const rows = products.map((product) => `| ${product.sku} | ${product.name} | ${cop(product.price)} | ${product.stock} | ${product.months} meses | ${product.note} |`);
  return `# Catálogo: ${line}\n\n| SKU | Producto | Precio | Stock | Garantía | Nota |\n|---|---|---|---|---|---|\n${rows.join('\n')}`;
}

const OLD_PRICES = [['AH-4417', 'Taladro percutor TX-450', 359900], ['AH-4416', 'Taladro percutor TX-405', 299900], ['AH-3105', 'Pintura lavable Blanco Hueso 2,5 gal', 129900], ['AH-2290', 'Lámpara colgante Nórdica LC-210', 199900], ['AH-2289', 'Lámpara colgante Nórdica LC-200', 179500]];

export function makeMessyWorld(size) {
  const world = makeWorld(size);
  const docs = [];
  const sites = [];
  const lines = new Map();
  for (const product of world.products) lines.set(product.line, [...(lines.get(product.line) ?? []), product]);
  for (const doc of world.docs) {
    if (doc.path.startsWith('catalogo/')) {
      const line = doc.text.match(/^# Catálogo: (.+)$/m)[1];
      docs.push({ path: doc.path, text: catalogTable(line, lines.get(line)) });
    } else if (doc.path.startsWith('sedes/')) sites.push(flatten(doc.text).replace(/^# /, '').replace('\n\n', ': '));
    else docs.push({ path: doc.path, text: flatten(doc.text) });
  }
  docs.push({ path: 'sedes.md', text: `# Sedes\n\n${sites.join('\n\n')}` });
  const filler = world.products.filter((product) => !OLD_PRICES.some(([sku]) => sku === product.sku)).slice(0, 30);
  const old = [...OLD_PRICES.map(([sku, name, price]) => ({ sku, name, price })), ...filler.map((product) => ({ ...product, price: Math.round(product.price * 0.9 / 100) * 100 }))];
  docs.push({ path: 'precios/lista-2025.md', text: `# Lista de precios 2025\n\nLista de precios del año 2025, guardada como referencia.\n\n| SKU | Producto | Precio 2025 |\n|---|---|---|\n${old.map((item) => `| ${item.sku} | ${item.name} | ${cop(item.price)} |`).join('\n')}` });
  // memory as an agent writes it: notes and the day each was noted, newest first; nothing says when one stopped being true
  const notes = new Map(world.customers.map((customer) => [customer.name, [...customer.facts].sort((a, b) => b.from.localeCompare(a.from)).map((fact) => ({ text: fact.text, noted: fact.from }))]));
  return { ...world, docs, notes, messy: true };
}
