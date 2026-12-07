// A support desk's tickets, one JSON object per line, until the file reaches the size asked (5 GiB by default): the
// big data for escala/. Each ticket has the fields the ladder reads (plant, team, the agent and their role, customer,
// city, product, status…) and a body of text, which is what Rein indexes. Built from a seed, so every run writes the
// same bytes. The agents are the people of «equipo con plantas» (src/domains.mjs), so its requests still make sense.
//
//   node escala/generate.mjs [--gib=5] [--out=~/rein-datasets/escala-5gb/tickets.jsonl]

import { closeSync, mkdirSync, openSync, writeFileSync, writeSync } from 'node:fs';
import { dirname } from 'node:path';
import { homedir } from 'node:os';
import { people, seeded } from '../src/domains.mjs';

const argument = (name, fallback) => process.argv.find((one) => one.startsWith(`--${name}=`))?.split('=')[1] ?? fallback;
const GIB = Number(argument('gib', '5'));
const OUT = argument('out', `${homedir()}/rein-datasets/escala-5gb/tickets.jsonl`).replace(/^~/, homedir());
const TARGET = Math.round(GIB * 2 ** 30);
const AGENTS = 6000;
const CUSTOMERS = 2_000_000;
const CHUNK = 20_000;

const random = seeded(2026);
const pick = (list) => list[Math.floor(random() * list.length)];
const SYLLABLES = 'ma ri lo na ta ve ga so ce li ru da po mi ne xi ba fe co lu sa te vi do ra ni ge zu ca pe mo le ji ha ko fa bo cu se'.split(' ');
const capital = (text) => text[0].toUpperCase() + text.slice(1);
const word = (parts) => Array.from({ length: parts }, () => pick(SYLLABLES)).join('');
const CITIES = ['Bogotá', 'Medellín', 'Cali', 'Barranquilla', 'Cartagena', 'Bucaramanga', 'Pereira', 'Manizales', 'Lima', 'Arequipa', 'Quito', 'Guayaquil', 'Santiago', 'Valparaíso', 'Buenos Aires', 'Córdoba', 'Rosario', 'Montevideo', 'Asunción', 'La Paz', 'Ciudad de México', 'Guadalajara', 'Monterrey', 'Puebla', 'Panamá', 'San José', 'Guatemala', 'Tegucigalpa', 'San Salvador', 'Managua', 'Santo Domingo', 'San Juan', 'Caracas', 'Maracaibo', 'Madrid', 'Barcelona', 'Sevilla', 'Valencia', 'Miami', 'Houston'];
const NOUNS = ['Bomba', 'Válvula', 'Sensor', 'Motor', 'Filtro', 'Panel', 'Compresor', 'Turbina', 'Cable', 'Router', 'Medidor', 'Tablero', 'Banda', 'Rodamiento', 'Actuador', 'Inversor', 'Batería', 'Cargador', 'Tanque', 'Caldera'];
const SERIES = ['TX', 'RX', 'MX', 'PRO', 'ECO', 'MAX', 'LITE', 'NOVA', 'ORION', 'ATLAS'];
const PRODUCTS = Array.from({ length: 1500 }, (_, index) => `${NOUNS[index % NOUNS.length]} ${SERIES[Math.floor(index / NOUNS.length) % SERIES.length]}-${100 + Math.floor(index / (NOUNS.length * SERIES.length)) * 10}`);
const STATUS = ['open', 'pending', 'solved', 'closed', 'escalated'];
const PRIORITY = ['low', 'normal', 'normal', 'high', 'urgent'];
const CHANNEL = ['email', 'phone', 'chat', 'WhatsApp'];
const PROBLEMS = ['Falla', 'Ruido', 'Fuga', 'Error de conexión', 'Calibración', 'Reemplazo', 'Garantía', 'Factura', 'Instalación', 'Sobrecalentamiento', 'Vibración', 'Lectura errónea'];
const OPENINGS = [
  (t) => `${t.customer} reporta que el ${t.product} dejó de responder después de la última actualización.`,
  (t) => `El cliente de ${t.city} escribe por ${t.channel}: el ${t.product} marca el código ${t.code} al arrancar.`,
  (t) => `Llamada de ${t.customer}: el equipo hace un ruido extraño cada ${t.minutes} minutos.`,
  (t) => `Se recibe el ${t.product} con una fuga en la conexión de entrada, lote ${t.lot}.`,
  (t) => `${t.customer} pide la factura del pedido ${t.order} y la garantía del ${t.product}.`,
  (t) => `El sensor envía lecturas de ${t.reading} cuando el valor esperado ronda ${t.expected}.`,
  (t) => `Tras la visita a la planta ${t.plant}, el técnico deja el ${t.product} en observación.`,
  (t) => `El cliente pregunta si el ${t.product} es compatible con la versión ${t.version} del firmware.`,
];
const MIDDLES = [
  (t) => `Se revisó el cableado y la alimentación; el voltaje medido fue ${t.volts} V.`,
  (t) => `${t.agent} propone cambiar la pieza ${t.part} y reprogramar la visita.`,
  (t) => `El registro muestra ${t.events} reinicios en las últimas ${t.hours} horas.`,
  (t) => `Se pidió una foto de la placa y del número de serie ${t.serial}.`,
  (t) => `El caso se parece al ticket ${t.related}, resuelto con un ajuste de calibración.`,
  (t) => `Queda pendiente confirmar el envío desde la bodega de ${t.city}.`,
  (t) => `El cliente indica que el problema empeora con temperaturas sobre ${t.degrees} grados.`,
];
const CLOSINGS = [
  (t) => `Prioridad ${t.priority}; se escala al equipo de ${t.team}.`,
  (t) => `Se acuerda una llamada de seguimiento el ${t.followUp}.`,
  () => 'El cliente confirma que el equipo funciona otra vez.',
  (t) => `Se envía un repuesto por ${t.carrier} con guía ${t.tracking}.`,
  () => 'Sin respuesta del cliente después de dos intentos.',
  (t) => `${t.agent} deja una nota para el turno de la noche.`,
];
const CARRIERS = ['Servientrega', 'DHL', 'FedEx', 'Coordinadora', 'Estafeta'];
const number = (low, high) => low + Math.floor(random() * (high - low + 1));
const day = () => `20${number(24, 26)}-${String(number(1, 12)).padStart(2, '0')}-${String(number(1, 28)).padStart(2, '0')}`;

const agents = people(AGENTS, seeded(7));
const customers = Array.from({ length: CUSTOMERS }, (_, index) => (index === 0 ? 'Marina Lopeta' : `${capital(word(2 + Math.floor(random() * 2)))} ${capital(word(3))}`));

function ticket(index) {
  const agent = pick(agents);
  const customerIndex = Math.floor(random() ** 1.6 * CUSTOMERS);
  const customer = customers[customerIndex];
  const facts = {
    customer, product: pick(PRODUCTS), city: pick(CITIES), channel: pick(CHANNEL), code: `E-${number(1000, 9999)}`,
    minutes: number(2, 90), lot: `L${number(10000, 99999)}`, order: `P-${number(100000, 999999)}`, reading: number(0, 500),
    expected: number(0, 500), plant: agent.plant, version: `${number(1, 9)}.${number(0, 20)}`, volts: number(90, 240),
    agent: agent.name, part: `${pick(SERIES)}${number(100, 999)}`, events: number(1, 40), hours: number(2, 72),
    serial: `SN${number(1000000, 9999999)}`, related: `T${String(number(1, index + 1)).padStart(9, '0')}`, degrees: number(25, 45),
    priority: pick(PRIORITY), team: agent.team, followUp: day(), carrier: pick(CARRIERS), tracking: `${number(100000000, 999999999)}`,
  };
  return {
    id: `T${String(index + 1).padStart(9, '0')}`,
    created: day(),
    plant: agent.plant,
    team: agent.team,
    agent: agent.name,
    agent_role: agent.role,
    agent_language: agent.language,
    customer,
    email: `${customer.toLowerCase().replace(/[^a-z]+/g, '.')}${customerIndex}@correo.example`,
    city: facts.city,
    product: facts.product,
    channel: facts.channel,
    status: pick(STATUS),
    priority: facts.priority,
    subject: `${pick(PROBLEMS)} en ${facts.product}`,
    body: [pick(OPENINGS)(facts), pick(MIDDLES)(facts), pick(MIDDLES)(facts), pick(CLOSINGS)(facts)].join(' '),
  };
}

mkdirSync(dirname(OUT), { recursive: true });
const file = openSync(OUT, 'w');
const started = performance.now();
let written = 0;
let rows = 0;
let nextReport = 2 ** 30;
while (written < TARGET) {
  const lines = [];
  for (let at = 0; at < CHUNK; at += 1) lines.push(JSON.stringify(ticket(rows + at)));
  rows += CHUNK;
  const chunk = `${lines.join('\n')}\n`;
  written += writeSync(file, chunk);
  if (written >= nextReport) {
    console.log(`${(written / 2 ** 30).toFixed(2)} GiB · ${rows.toLocaleString('es')} tickets · ${((performance.now() - started) / 1000).toFixed(0)} s`);
    nextReport += 2 ** 30;
  }
}
closeSync(file);
const seconds = (performance.now() - started) / 1000;
writeFileSync(OUT.replace(/\.jsonl$/, '.manifest.json'), JSON.stringify({ file: OUT, bytes: written, rows, seed: 2026, agents: AGENTS, customers: CUSTOMERS, products: PRODUCTS.length, seconds: Math.round(seconds) }, null, 2));
console.log(`listo: ${(written / 2 ** 30).toFixed(2)} GiB · ${rows.toLocaleString('es')} tickets · ${seconds.toFixed(0)} s → ${OUT}`);
