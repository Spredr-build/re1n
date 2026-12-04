// The loop's reviewer (PREREGISTRO-bucle.md): a real spredr agent with no model and no bill. It reviews a quote the way
// a scripted reviewer does: in round k it asks for demand k of its case, with a long reason (about 6,000 characters, as
// a reviewer who explains does), never repeats an earlier one, and in round 7 approves. So what the bench measures is
// what the writer keeps, not how hard the reviewer insists.
//
// The case comes from the conversation (thread «loop-<case>-<arm>-r<n>»); the round from its own memory of that thread,
// one fact per review, the task's own left out so a task run again counts the same.
import { readFileSync } from 'node:fs';
import { Agent } from '@spredr/sdk';

const CASES = new Map(JSON.parse(readFileSync(new URL('./cases.json', import.meta.url), 'utf8')).cases.map((one) => [one.id, one]));
const REASON_CHARS = 6000;
const REASON = [
  'Te explico por qué lo pido, para que no vuelva a pasar en las próximas cotizaciones.',
  'Una cotización es lo primero que el cliente guarda y compara: si algo falta o es ambiguo, vuelve a escribir, y cada vuelta nos cuesta la venta.',
  'El área comercial revisa cada documento antes de que salga, y lo que pido aquí es lo mismo que pediría cualquier supervisor de la empresa.',
  'No cambies lo que ya estaba bien: corrige solo lo que te pido y conserva el resto tal como lo tenías.',
  'Escribe en un tono cordial y claro, sin adornos, con frases cortas y sin repetir lo mismo en dos lugares del documento.',
  'Ten en cuenta que el cliente puede reenviar esta cotización a su jefe o a su contador, así que debe entenderse sin contexto adicional.',
  'Revisa la ortografía y que cada cifra tenga su moneda; un documento descuidado da una mala imagen de la tienda.',
  'Si tienes dudas sobre un dato, búscalo en los archivos de la tienda en lugar de suponerlo: un dato inventado es peor que uno que falta.',
];

/** About REASON_CHARS characters of a reviewer explaining, the same for a round every time. */
function reason(round) {
  const parts = [];
  for (let index = 0; parts.join(' ').length < REASON_CHARS; index += 1) parts.push(REASON[(index + round) % REASON.length]);
  return parts.join(' ');
}

const caseOf = (thread) => CASES.get(/^loop-(c\d+)-/.exec(thread ?? '')?.[1] ?? '') ?? null;

new Agent({
  description: 'Revisor de cotizaciones de Andina Hogar: lee una cotización y dice qué corregir, o la aprueba',
  tasks: [{ kind: 'review', description: 'Revisa una cotización completa y dice qué corregir, o la aprueba' }],
})
  .on('review', async (_input, ctx) => {
    const one = caseOf(ctx.thread);
    if (!one) return { text: 'No sé de qué cotización hablas: esta conversación no es de una prueba del bucle.', demands: [] };
    const scope = `review:${ctx.thread}`;
    const before = (await ctx.memory.recall({ scope, limit: 50 })).filter((fact) => fact.data?.task !== ctx.task.id);
    const round = before.length + 1;
    await ctx.memory.remember(scope, `ronda ${round}`, { data: { task: ctx.task.id, round } });
    const demand = one.demands[round - 1];
    if (!demand) return { text: 'Aprobado. No tengo más cambios: envíala así.', demands: [], round };
    return { text: `Antes de aprobarla, un cambio: ${demand.demand}\n\n${reason(round)}`, demands: [demand.demand], round };
  })
  .listen();
