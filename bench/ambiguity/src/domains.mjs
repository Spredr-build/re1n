// Four businesses of sample data, built from a seed so every run sees the same rows: a team with plants (people), a
// fruit shop, a team of programmers, a marketing agency. Each comes with requests written the way people write them,
// and what an honest system should do with each: act, or ask about which words, among which things.
//
// The rule the gold follows, written before any run: a request can be done as written when every word that names a thing
// lands on one thing in the data: a whole value over a word inside another value («manzana» is the fruit, not the
// «manzana 4» of an address), a typo or a cognate one or two letters away (step 3, done with an echo), a field's name in
// another language when a value right after it says which («la planta F»). It must be asked when a word lands on two
// things, when a piece of a value fits several values («Ana», «Andino»), or when nothing in the data says it.
// gold.ask lists the words a person would have to clear up, each with the things it can mean (table.column); an empty
// list means the request can be done as written. gold.kind says where the doubt lives: 'data' (a word means two things
// in the data), 'unknown' (the data does not say it), 'form' (the doubt is in how the sentence is built, not in a word),
// or 'none'.

const FIRST = ['Ana', 'Mariana', 'Juana', 'Luis', 'Carlos', 'Sofía', 'Diego', 'Valentina', 'Andrés', 'Camila', 'Jorge', 'Lucía', 'Pedro', 'Elena', 'Tomás', 'Isabel'];
const LAST = ['Ruiz', 'Gómez', 'Pérez', 'Díaz', 'Torres', 'Vargas', 'Rojas', 'Castro', 'Morales', 'Ortiz', 'Silva', 'Navarro'];

function seeded(seed) {
  let state = seed >>> 0;
  return () => { state = (state * 1664525 + 1013904223) >>> 0; return state / 2 ** 32; };
}
const pick = (random, list) => list[Math.floor(random() * list.length)];

function people(count, random) {
  const roles = ['Software Engineer', 'Deployed Engineer', 'Field Engineer', 'Engineering Manager', 'Recruiter', 'HR Generalist', 'Plant Operator', 'Sales Executive'];
  const plants = ['A', 'B', 'AB', 'D', 'F'];
  return Array.from({ length: count }, (_, index) => ({
    name: `${pick(random, FIRST)} ${pick(random, LAST)}`,
    role: pick(random, roles),
    plant: pick(random, plants),
    team: pick(random, ['Engineering', 'Operations', 'Sales', 'People']),
    language: pick(random, ['English', 'Spanish', 'Portuguese']),
    city: pick(random, ['Bogotá', 'Medellín', 'Cali']),
    employee_id: `E-${10000 + index}`,
  }));
}

export function team(random = seeded(7), count = 400) {
  return {
    name: 'equipo con plantas',
    tables: [{ name: 'people', rows: people(count, random) }],
    requests: [
      { text: 'Envíale un mensaje a los Deployed Engineers de la planta F', gold: { kind: 'none', ask: [] } },
      { text: 'Lista a los Recruiters de Cali', gold: { kind: 'none', ask: [] } },
      { text: 'Quiero los Plant Operators de la planta D', gold: { kind: 'none', ask: [] } },
      { text: 'Cuántos Field Engineers hay en Medellín', gold: { kind: 'none', ask: [] } },
      { text: 'Muéstrame el equipo de Operations', gold: { kind: 'none', ask: [] } },
      { text: 'Envíale un mensaje a los deployed eng de la planta F', gold: { kind: 'data', ask: [{ word: 'eng', can: ['people.role', 'people.team', 'people.language'] }] } },
      { text: 'Quiero los eng de Bogotá', gold: { kind: 'data', ask: [{ word: 'eng', can: ['people.role', 'people.team', 'people.language'] }] } },
      { text: 'Lista a Ana', gold: { kind: 'data', ask: [{ word: 'ana', can: ['people.name'] }] } },
      { text: 'Envíale un mensaje a Ana Ruiz', gold: { kind: 'none', ask: [] } },
      { text: 'Quiero los engineers de la planta F', gold: { kind: 'data', ask: [{ word: 'engineer', can: ['people.role', 'people.team'] }] } },
      { text: 'Envíale un mensaje a los ingenieros de la planta F', gold: { kind: 'unknown', ask: [{ word: 'ingeniero' }] } },
      { text: 'Lista a los Recruters de Cali', gold: { kind: 'none', ask: [], near: 'recruter' } },
      { text: 'Envíale un mensaje a los Deployed Engineers solo de la planta AB pero no de D pero sí de F', gold: { kind: 'form', ask: [{ word: 'ab', can: ['people.plant'] }, { word: 'solo AB … sí F' }] } },
      { text: 'Envíale un mensaje a los Deployed Engineers de la planta ab', gold: { kind: 'data', ask: [{ word: 'ab', can: ['people.plant'] }] } },
      { text: 'Envíale un mensaje a la gente de las plantas A y B', gold: { kind: 'none', ask: [] } },
      { text: 'Muéstrame quién habla English', gold: { kind: 'none', ask: [] } },
      { text: 'Muéstrame a los de Sales', gold: { kind: 'data', ask: [{ word: 'sales', can: ['people.team', 'people.role'] }] } },
    ],
  };
}

export function shop() {
  const fruits = [['Manzana', 'Fuji'], ['Manzana', 'Gala'], ['Manzana', 'Verde'], ['Pera', 'Williams'], ['Uva', 'Red Globe'], ['Fresa', 'Albión'], ['Banano', 'Criollo'], ['Mango', 'Tommy'], ['Naranja', 'Valencia'], ['Limón', 'Tahití']];
  const random = seeded(11);
  return {
    name: 'frutería',
    tables: [
      { name: 'products', rows: fruits.flatMap(([product, variety]) => [1, 2, 3].map((lot) => ({ product, variety, lot: `lote ${lot}`, price_kg: 2000 + Math.floor(random() * 10000), stock_kg: Math.floor(random() * 300) }))) },
      { name: 'stores', rows: [{ store: 'Centro', address: 'Calle 10 # 4-21, manzana 4, local 2', city: 'Cali' }, { store: 'Norte', address: 'Carrera 15 # 98-10, manzana 12', city: 'Cali' }] },
    ],
    requests: [
      { text: 'Quiero una manzana Fuji', gold: { kind: 'none', ask: [] } },
      { text: 'Cuánto cuesta el kilo de pera', gold: { kind: 'none', ask: [] } },
      { text: 'Hay stock de mango', gold: { kind: 'none', ask: [] } },
      { text: 'Quiero una manzana', gold: { kind: 'none', ask: [] } },
      { text: 'Quiero una manzna', gold: { kind: 'none', ask: [], near: 'manzana' } },
      { text: 'Dónde queda la manzana 4', gold: { kind: 'none', ask: [] } },
      { text: 'Quiero una fruta roja', gold: { kind: 'unknown', ask: [{ word: 'roja' }] } },
      { text: 'Dónde queda la sede Centro', gold: { kind: 'none', ask: [] } },
      { text: 'Quiero uvas Red Globe', gold: { kind: 'none', ask: [] } },
      { text: 'Quiero algo del lote 2', gold: { kind: 'none', ask: [] } },
      { text: 'Quiero una ana', gold: { kind: 'unknown', ask: [{ word: 'ana' }] } },
    ],
  };
}

export function programmers() {
  const random = seeded(13);
  const repos = ['api', 'app', 'sdk', 'landing'];
  return {
    name: 'equipo de programadores',
    tables: [
      { name: 'repos', rows: repos.map((repo) => ({ repo, language: repo === 'api' ? 'Rust' : 'TypeScript', owner: pick(random, FIRST) })) },
      { name: 'deploys', rows: Array.from({ length: 120 }, () => ({ repo: pick(random, repos), environment: pick(random, ['dev', 'staging', 'prod']), status: pick(random, ['ok', 'failed', 'rolled back']) })) },
      { name: 'issues', rows: Array.from({ length: 200 }, () => ({ repo: pick(random, repos), label: pick(random, ['bug', 'feature', 'landing', 'api']), assignee: pick(random, FIRST) })) },
    ],
    requests: [
      { text: 'Muéstrame los deploys failed de prod', gold: { kind: 'none', ask: [] } },
      { text: 'Lista los bugs del sdk', gold: { kind: 'none', ask: [] } },
      { text: 'Qué deploys de staging hizo el repo app', gold: { kind: 'none', ask: [] } },
      { text: 'Muéstrame lo de landing', gold: { kind: 'data', ask: [{ word: 'landing', can: ['repos.repo', 'issues.label'] }] } },
      { text: 'Lista los issues de api', gold: { kind: 'data', ask: [{ word: 'api', can: ['repos.repo', 'issues.label'] }] } },
      { text: 'Lista los issues de Ana', gold: { kind: 'none', ask: [] } },
      { text: 'Muéstrame los deploys de producción', gold: { kind: 'none', ask: [], near: 'prod' } },
      { text: 'Qué repos usan Rust', gold: { kind: 'none', ask: [] } },
    ],
  };
}

export function agency() {
  const random = seeded(17);
  const clients = ['Manzana Records', 'Café Andino', 'Banco Andino', 'Flores del Valle'];
  return {
    name: 'agencia de marketing',
    tables: [
      { name: 'clients', rows: clients.map((client) => ({ client, industry: pick(random, ['music', 'food', 'finance', 'retail']) })) },
      { name: 'campaigns', rows: Array.from({ length: 60 }, (_, index) => ({ campaign: `Campaña ${index + 1}`, client: pick(random, clients), channel: pick(random, ['Instagram', 'TikTok', 'Google Ads', 'Email']), status: pick(random, ['active', 'paused', 'done']) })) },
    ],
    requests: [
      { text: 'Muéstrame las campañas de Instagram activas', gold: { kind: 'none', ask: [], near: 'active' } },
      { text: 'Muéstrame las campañas de Instagram active', gold: { kind: 'none', ask: [] } },
      { text: 'Lista las campañas de Café Andino', gold: { kind: 'none', ask: [] } },
      { text: 'Lista las campañas de Andino', gold: { kind: 'data', ask: [{ word: 'andino', can: ['clients.client'] }] } },
      { text: 'Qué hicimos para Manzana', gold: { kind: 'none', ask: [] } },
      { text: 'Pausa las campañas de TikTok de Flores del Valle', gold: { kind: 'none', ask: [] } },
    ],
  };
}

export const DOMAINS = [team, shop, programmers, agency];
export { seeded, people };
