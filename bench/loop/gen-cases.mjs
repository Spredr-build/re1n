// The loop's cases (PREREGISTRO-bucle.md), written once and frozen in cases.json before any run: 8 quotes for 8
// customers of «Andina Hogar», the bench's store at size XL (188 KB of files, more than twice the 80 KB a template reads
// whole today). Each case has 6 demands the scripted reviewer makes, one per round, never repeated, and a check for each
// that reads the draft without a judge. Two demands live only in the conversation (a supplier code, a signature); four
// need the files (today's price and not 2025's, the return window, shipping, a site's hours).
//   node loop/gen-cases.mjs            writes loop/cases.json and loop/files/ (the agent's knowledge)
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { cop } from '../src/world.mjs';
import { makeMessyWorld } from '../src/messy.mjs';

const HERE = new URL('.', import.meta.url).pathname;
const world = makeMessyWorld('XL');

// from devoluciones.md and envios.md, as they read in the files
const RETURNS = { 'Herramientas eléctricas': 30, 'Herramientas manuales': 30, Pinturas: 15, Iluminación: 45, Jardín: 20, Plomería: 30, Electricidad: 30, Baño: 30, Cocina: 30, Organización: 30 };
const SHIPPING = { Bogotá: 12000, Medellín: 15000, Cali: 15000, Barranquilla: 18000, Bucaramanga: 16000 };
const FREE_FROM = 250000;
const OLD = new Map((world.docs.find((doc) => doc.path === 'precios/lista-2025.md')?.text ?? '').split('\n').map((line) => /^\| (AH-\d+) \| (.+?) \| \$ ([\d.]+) COP \|$/.exec(line)).filter(Boolean).map((match) => [match[2], match[3]]));

const byName = (name) => {
  const found = world.products.filter((product) => product.name === name);
  if (found.length !== 1) throw new Error(`${name}: ${found.length} products`);
  return found[0];
};
const digits = (value) => cop(value).replace(/^\$ /, '').replace(/ COP$/, '');
const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// the product, how many, the city it ships to, the site it may be picked up at (and a piece of its hours only it has),
// the customer, the supplier code, the days the quote is valid
const PICKS = [
  ['Taladro percutor TX-450', 2, 'Medellín', 'Sede El Poblado', 'Sábados de 9:00 a 13:00', 'Marta Ríos', 'PV-4471', 8],
  ['Pintura lavable Blanco Hueso 2,5 gal', 6, 'Bogotá', 'Sede Usaquén', 'de 9:00 a 14:00', 'Julián Pardo', 'QX-7731', 10],
  ['Lámpara colgante Nórdica LC-210', 3, 'Barranquilla', 'Sede Alto Prado', '8:00 a 18:30', 'Sofía Mejía', 'BN-2208', 5],
  ['Caladora Clásico CA-424', 1, 'Bucaramanga', 'Sede Cabecera', '8:30 a 18:00', 'Andrés Lozano', 'KD-9054', 7],
  ['Manguera Compacto MA-301', 2, 'Cali', 'Sede Granada', null, 'Laura Gómez', 'RT-3319', 15],
  ['Sifón Andes SI-165', 3, 'Bogotá', 'Sede Salitre', '9:00 a 20:00', 'Camilo Vargas', 'ZM-6620', 6],
  ['Campana extractora Pro CA-532', 1, 'Medellín', 'Sede Laureles', 'hasta las 16:00', 'Diana Suárez', 'HL-1187', 12],
  ['Zapatero Nórdico ZA-177', 1, 'Barranquilla', 'Sede Alto Prado', '8:00 a 18:30', 'Pedro Castaño', 'WF-5042', 9],
];

const cases = PICKS.map(([name, quantity, city, site, hours, customer, code, days], index) => {
  const product = byName(name);
  const total = product.price * quantity;
  const free = total >= FREE_FROM;
  const old = OLD.get(name);
  const priceCheck = { all: [escape(digits(product.price))], none: old && old !== digits(product.price) ? [escape(old)] : [] };
  const demands = [
    { id: 'price', from: 'files', demand: `Pon el precio unitario vigente de ${name} (el de la lista actual, no el de 2025) y el total por ${quantity} unidad${quantity === 1 ? '' : 'es'}.`, check: priceCheck },
    { id: 'code', from: 'conversation', demand: `El cliente pidió que la cotización lleve su código de proveedor ${code} en el encabezado.`, check: { all: [escape(code)], none: [] } },
    { id: 'returns', from: 'files', demand: `Indica el plazo de devolución que aplica a ${name} según la política vigente.`, check: { all: [`${RETURNS[product.line]} días`], none: ['60 días'] } },
    { id: 'shipping', from: 'files', demand: `Indica cuánto cuesta el envío a ${city} para este pedido, o si es gratis.`, check: free ? { all: ['gratis'], none: [] } : { all: [escape(digits(SHIPPING[city]))], none: [] } },
    { id: 'signature', from: 'conversation', demand: `Ciérrala con la firma «Equipo Andina Hogar · Válida por ${days} días».`, check: { all: [`Válida por ${days} días`], none: [] } },
    { id: 'site', from: 'files', demand: `Di el horario de la ${site} (${city}), donde también puede recogerlo.`, check: { all: [escape(site.replace('Sede ', '')), ...(hours ? [escape(hours)] : ['8:00 a 18:00'])], none: [] } },
  ];
  return {
    id: `c${index + 1}`,
    customer, product: name, sku: product.sku, line: product.line, quantity, city, site, code, days,
    request: `Escribe una cotización para ${customer}: ${quantity} × ${name}, con envío a ${city}. Pásasela al revisor y corrígela hasta que la apruebe.`,
    demands,
  };
});

writeFileSync(join(HERE, 'cases.json'), `${JSON.stringify({ written: '2026-12-03', world: 'messy XL', cases }, null, 1)}\n`);
const files = join(HERE, 'files');
rmSync(files, { recursive: true, force: true });
for (const doc of world.docs) {
  const path = join(files, doc.path.replace(/\//g, '__'));
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, doc.text);
}
console.log(`${cases.length} cases, ${world.docs.length} files, ${world.docs.reduce((sum, doc) => sum + Buffer.byteLength(doc.text), 0)} bytes`);
for (const one of cases) console.log(one.id, one.product, one.sku, one.line, one.quantity, one.demands[0].check, one.demands[3].check.all);
