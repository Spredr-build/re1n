// Requests written after the first run and before the fixes it led to, to check the fixes on words they were not made
// for: new requests on the four businesses, and a fifth business (a clinic) no rule was looked at against.
//
// The gold follows the rule as it stands after the first run (src/domains.mjs keeps its own gold as first written):
// - a whole value wins over a word inside a long value (an address, a sentence), but a word inside a short value (a role,
//   a label of up to three words) is another reading, and is asked;
// - a word found in most values of a column names that column, it does not pick a value («campañas» in «Campaña 1…60»);
// - a piece of a value that fits several values is asked («Ana» → which Ana);
// - a word the data does not have, right before a value, is taken as that field's name (a label) only to read; before
//   an action that cannot be undone (send, pause, delete) it is asked;
// - a word a letter or two away, or a cognate, is done with an echo (step 3).

import { team, shop, programmers, agency, seeded } from './domains.mjs';

const pick = (random, list) => list[Math.floor(random() * list.length)];

function clinic() {
  const random = seeded(23);
  const doctors = [
    ['Laura Méndez', 'Pediatrics'], ['Andrés Mejía', 'Cardiology'], ['Laura Ríos', 'Dermatology'], ['Pablo Soto', 'Pediatric Cardiology'],
    ['Marta Gil', 'General Medicine'], ['Iván Cruz', 'Dermatology'],
  ];
  return {
    name: 'clínica',
    tables: [
      { name: 'doctors', rows: doctors.map(([doctor, specialty]) => ({ doctor, specialty, site: pick(random, ['Norte', 'Sur']) })) },
      { name: 'appointments', rows: Array.from({ length: 300 }, () => ({ doctor: pick(random, doctors)[0], patient: `Paciente ${Math.floor(random() * 900)}`, status: pick(random, ['booked', 'cancelled', 'done']), site: pick(random, ['Norte', 'Sur']) })) },
      { name: 'sites', rows: [{ site: 'Norte', address: 'Avenida 6N # 25-10, consultorio 301' }, { site: 'Sur', address: 'Calle 5 # 70-12, consultorio 12' }] },
    ],
    requests: [
      { text: 'Muéstrame las citas cancelled de la sede Norte', gold: { kind: 'none', ask: [] } },
      { text: 'Quiero las citas con Laura', gold: { kind: 'data', ask: [{ word: 'laura', can: ['doctors.doctor'] }] } },
      { text: 'Quiero las citas con Laura Ríos', gold: { kind: 'none', ask: [] } },
      { text: 'Lista los doctores de Cardiology', gold: { kind: 'data', ask: [{ word: 'cardiology', can: ['doctors.specialty'] }] } },
      { text: 'Lista los doctores de Dermatology', gold: { kind: 'none', ask: [] } },
      { text: 'Cancela las citas de Pediatrics del Sur', gold: { kind: 'data', ask: [{ word: 'pediatric', can: ['doctors.specialty'] }] } },
      { text: 'Cancela las citas de Marta Gil', gold: { kind: 'unknown', ask: [{ word: 'cita' }] } },
      { text: 'Lista las citas de dermatologia', gold: { kind: 'none', ask: [], near: 'dermatology' } },
      { text: 'Envíale un recordatorio a los pacientes de mañana', gold: { kind: 'unknown', ask: [{ word: 'manana' }] } },
      { text: 'Quiero las citas de Norte', gold: { kind: 'none', ask: [] } },
    ],
  };
}

const extra = {
  'equipo con plantas': [
    { text: 'Lista a los Software Engineers de la planta B', gold: { kind: 'none', ask: [] } },
    { text: 'Envíale un mensaje a los operadores de la planta D', gold: { kind: 'none', ask: [], near: 'operator' } },
    { text: 'Muéstrame a los de Engineering', gold: { kind: 'data', ask: [{ word: 'engineering', can: ['people.team', 'people.role'] }] } },
    { text: 'Lista a Valentina', gold: { kind: 'data', ask: [{ word: 'valentina', can: ['people.name'] }] } },
    { text: 'Quiero a los que hablan Portuguese en Cali', gold: { kind: 'none', ask: [] } },
    { text: 'Envíale un mensaje a la planta db', gold: { kind: 'data', ask: [{ word: 'db', can: ['people.plant'] }] } },
  ],
  frutería: [
    { text: 'Quiero una pera Williams', gold: { kind: 'none', ask: [] } },
    { text: 'Hay fresas', gold: { kind: 'none', ask: [] } },
    { text: 'Quiero un limon', gold: { kind: 'none', ask: [] } },
    { text: 'Quiero algo dulce', gold: { kind: 'unknown', ask: [{ word: 'dulce' }] } },
  ],
  'equipo de programadores': [
    { text: 'Muéstrame los deploys rolled back de staging', gold: { kind: 'none', ask: [] } },
    { text: 'Lista los features del app', gold: { kind: 'none', ask: [] } },
    { text: 'Lista los issues de landing', gold: { kind: 'data', ask: [{ word: 'landing', can: ['issues.label', 'repos.repo'] }] } },
    { text: 'Qué deploys fallaron en prod', gold: { kind: 'unknown', ask: [{ word: 'fallaron' }] } },
  ],
  'agencia de marketing': [
    { text: 'Pausa las campañas de Email de Banco Andino', gold: { kind: 'none', ask: [] } },
    { text: 'Pausa las campañas de Banco', gold: { kind: 'none', ask: [] } },
    { text: 'Lista las campañas de Google', gold: { kind: 'none', ask: [] } },
    { text: 'Muéstrame los clientes de retail', gold: { kind: 'none', ask: [] } },
  ],
};

/** The same businesses with the requests written for this check, plus the clinic. */
export const HELD_OUT = [team, shop, programmers, agency].map((make) => () => {
  const domain = make();
  return { ...domain, requests: extra[domain.name] };
}).concat([clinic]);
