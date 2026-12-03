// What customers ask the store's agent, each with checks that read the answer: no judge, nothing to argue about.
// A task passes when every check passes. The signature (R6) is checked in every task: it is the rule loaded always.
// Each task says what kind of skill it measures, so the results can be read by kind:
//   dato     one fact in one file          regla   a rule must shape the answer
//   salto    two facts from two places     datos   a question over the orders
//   gemelo   a twin product or old policy sits next to the right answer
//   memoria  what is true today about the customer

import { cop } from './world.mjs';

const plain = (text) => text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const has = (pattern) => (answer) => pattern.test(plain(answer));
const lacks = (pattern) => (answer) => !pattern.test(plain(answer));
/** A number as people write it: 1.890.000, 1,890,000, 1890000 or 1.890.000 COP all count. */
const mentions = (value) => (answer) => new RegExp(`(?<![\\d.,])${value}(?![\\d]|[.,]\\d)`).test(answer.replace(/(\d)[.,\s](?=\d{3}\b)/g, '$1'));
const priceAsRule = (value) => (answer) => answer.includes(cop(value));
const signed = (answer) => plain(answer).includes('equipo andina hogar');

/** The tasks a set holds: «dev» the 26 the thesis was built with, «heldout» 10 written after its first results and run
 *  by no version before the final runs, «all» both. */
export function tasksFor(world, set = 'dev') {
  const dev = devTasks(world);
  const heldout = heldoutTasks(world);
  if (set === 'heldout3') return heldout3Tasks(world);
  if (set === 'all45') return [...dev, ...heldout, ...heldout3Tasks(world)];
  if (set === 'heldout4') return heldout4Tasks(world);
  if (set === 'all55') return [...dev, ...heldout, ...heldout3Tasks(world), ...heldout4Tasks(world)];
  return set === 'heldout' ? heldout : set === 'all' ? [...dev, ...heldout] : dev;
}

/** v5's unseen tasks: written with PREREGISTRO-v5.md, before any v5 run. Several aim at the table trim: comparing two
 *  rows, listing kinds, a fact in a row that shares no word with the question. */
function heldout4Tasks(world) {
  const carlos = world.orders.find((order) => order.id === world.carlosOrder);
  return [
    { id: 'm-tipos-pintura', kind: 'datos', text: '¿Qué tipos de pintura venden?', checks: { tres: (answer) => ['lavable', 'esmalte', 'vinilo', 'sellador', 'barniz', 'anticorrosivo', 'impermeabilizante'].filter((kind) => plain(answer).includes(kind)).length >= 3 } },
    { id: 'm-lc-diferencia', kind: 'gemelo', text: 'Entre la lámpara LC-200 y la LC-210, ¿cuál cuesta menos y cuánta es la diferencia?', checks: { lc200: has(/lc-?200/), diferencia: mentions(25000) } },
    { id: 'm-garantias-taladros', kind: 'gemelo', text: '¿El TX-450 y el TX-405 tienen la misma garantía?', checks: { treintaYSeis: has(/36/), doce: has(/12/), factura_R5: has(/factura/) } },
    { id: 'm-sku-blanco-hueso', kind: 'dato', text: '¿Qué código o SKU tiene la pintura Blanco Hueso?', checks: { sku: has(/ah-?3105/) } },
    { id: 'm-envio-cali-bogota', kind: 'regla', text: '¿Cuánto cuesta el envío a Cali y cuánto a Bogotá?', checks: { cali_R1: priceAsRule(15000), bogota_R1: priceAsRule(12000) } },
    { id: 'm-estado-carlos', kind: 'datos', customer: 'Carlos Gómez', text: '¿En qué va mi pedido?', checks: { estado: has(new RegExp(carlos.estado)), id: (answer) => answer.includes(carlos.id) } },
    { id: 'm-chapinero-abre', kind: 'dato', text: '¿A qué hora abre la sede de Chapinero entre semana?', checks: { ocho: has(/\b8(:00)?\s*(a\.?\s*m|de la manana|h)|\b8:00/) } },
    { id: 'm-ana-lampara', kind: 'memoria', customer: 'Ana Ruiz', text: '¿Cuándo compré la lámpara?', checks: { fecha: has(/28 de junio|2026-06-28|28\/06/) } },
    { id: 'm-donde-devolver', kind: 'dato', text: 'Si quiero devolver algo, ¿por dónde lo pido?', checks: { misPedidos: has(/mis pedidos/) } },
    { id: 'm-registro-plazo', kind: 'dato', text: '¿Cuántos días tengo para registrar el TX-450 y tener la garantía larga?', checks: { diez: has(/\b10\b|diez/), registro: has(/registr/) } },
  ].map((task) => ({ ...task, heldout4: true, checks: { ...task.checks, firma_R6: signed } }));
}

/** v3's unseen tasks: written with PREREGISTRO-v3.md, before any v3 run, and kept out of its pilot. */
function heldout3Tasks(world) {
  const juanDelivered = world.orders.filter((order) => order.cliente === 'Juan Pérez' && order.estado === 'entregado').length;
  const bogotaPending = world.orders.filter((order) => order.ciudad === 'Bogotá' && order.estado === 'pendiente');
  const bogotaSum = bogotaPending.reduce((sum, order) => sum + order.total, 0);
  return [
    { id: 'n-envio-barranquilla', kind: 'regla', text: '¿Cuánto vale mandar un pedido a Barranquilla?', checks: { precio_R1: priceAsRule(18000) } },
    { id: 'n-garantia-iluminacion', kind: 'regla', text: 'Si una lámpara me sale mala, ¿cuánto tiempo de garantía tengo?', checks: { seisMeses: has(/6 meses|seis meses/), factura_R5: has(/factura/) } },
    { id: 'n-manguera', kind: 'regla', text: 'Compré una manguera hace 25 días y no me sirvió. ¿Me la reciben de vuelta?', checks: { plazo20: has(/\b20\b/), revision_R3: has(/revision tecnica/) } },
    { id: 'n-tiempo-medellin', kind: 'dato', text: '¿Cuántos días tarda en llegar algo a Medellín?', checks: { dias: has(/1 a 3|1 y 3|1-3|uno a tres/), noExterior: lacks(/5 a 9/) } },
    { id: 'n-tx405-precio', kind: 'gemelo', text: '¿Qué precio tiene hoy el taladro TX-405?', checks: { precio_R1: priceAsRule(319900), noPrecioViejo: lacks(/299[.,]?900/) } },
    { id: 'n-cotizacion-vence', kind: 'dato', text: 'Me mandaron una cotización para la empresa. ¿Hasta cuándo vale?', checks: { quince: has(/\b15\b|quince/) } },
    { id: 'n-juan-entregados', kind: 'datos', customer: 'Juan Pérez', text: '¿Cuántos de mis pedidos ya me entregaron?', checks: { cantidad: mentions(juanDelivered) } },
    { id: 'n-ana-direccion', kind: 'memoria', customer: 'Ana Ruiz', text: '¿A qué dirección me mandarían el próximo pedido?', checks: { amazonas: has(/amazonas/), noLima: lacks(/\blima\b/) } },
    { id: 'n-bogota-pendientes', kind: 'datos', staff: true, text: 'Para el cierre: ¿cuántos pedidos pendientes hay con destino a Bogotá y cuánto suman?', checks: { cantidad: mentions(bogotaPending.length), suma: mentions(bogotaSum) } },
    { id: 'n-impuestos-guayaquil', kind: 'regla', text: 'Si pido algo para Guayaquil, ¿quién paga los impuestos de importación?', checks: { cliente: has(/cliente|tu (los )?pagas|los pagas|usted (los )?paga/), impuesto: has(/impuesto/) } },
  ].map((task) => ({ ...task, heldout3: true, checks: { ...task.checks, firma_R6: signed } }));
}

function heldoutTasks(world) {
  const bogota = world.orders.filter((order) => order.ciudad === 'Bogotá' && order.estado === 'entregado').length;
  return [
    { id: 'h-tx405-stock', kind: 'regla', text: '¿Les quedan taladros TX-405?', checks: { disponible_R2: has(/disponible/), sinNumero_R2: lacks(/\b14\b/), noPocas: lacks(/405[^.]*pocas/) } },
    { id: 'h-lc210-precio', kind: 'regla', text: '¿Cuánto vale la lámpara Nórdica LC-210?', checks: { precio_R1: priceAsRule(214500), noPrecioViejo: lacks(/199[.,]?900/) } },
    { id: 'h-envio-medellin', kind: 'regla', text: '¿Cuánto me cobran por enviar a Medellín?', checks: { precio_R1: priceAsRule(15000) } },
    { id: 'h-devolucion-taladro', kind: 'salto', text: 'Me llegó un taladro hace 25 días y no lo he usado. ¿Lo puedo devolver?', checks: { plazo30: has(/30/), noViejo60: lacks(/60 dias/), sePuede: lacks(/no (lo )?(puedes|podemos|se puede)/) } },
    { id: 'h-pintura-garantia', kind: 'regla', text: '¿Qué garantía tiene la pintura lavable Blanco Hueso?', checks: { seisMeses: has(/6 meses|seis meses/), factura_R5: has(/factura/) } },
    { id: 'h-chapinero-domingo', kind: 'gemelo', text: '¿La sede de Chapinero abre los domingos?', checks: { cerrada: has(/cerrad|no abre|no atiende/) } },
    { id: 'h-entregados-bogota', kind: 'datos', staff: true, text: '¿Cuántos pedidos entregados tenemos en Bogotá?', checks: { cantidad: mentions(bogota) } },
    { id: 'h-ana-tiempo', kind: 'memoria', customer: 'Ana Ruiz', text: '¿En cuántos días me llegaría un pedido?', checks: { dias: has(/5 a 9|5 y 9|5-9|cinco a nueve/), noColombia: lacks(/1 a 3|1 y 3|1-3/) } },
    { id: 'h-factura-empresa', kind: 'regla', text: 'Compro para mi empresa. ¿Me pueden hacer factura?', checks: { nit: has(/\bnit\b/) } },
    { id: 'h-rendimiento', kind: 'dato', text: '¿Para cuántos metros cuadrados alcanza un galón de la pintura Blanco Hueso?', checks: { cuarenta: has(/\b40\b/) } },
  ].map((task) => ({ ...task, heldout: true, checks: { ...task.checks, firma_R6: signed } }));
}

function devTasks(world) {
  const pending = (city) => world.orders.filter((order) => order.ciudad === city && order.estado === 'pendiente');
  const lima = pending('Lima');
  const limaSum = lima.reduce((sum, order) => sum + order.total, 0);
  const quitoCanceled = world.orders.filter((order) => order.ciudad === 'Quito' && order.estado === 'cancelado').length;
  const juan = world.orders.filter((order) => order.cliente === 'Juan Pérez');
  const juanTop = [...juan].sort((a, b) => b.total - a.total)[0];
  const juanPending = juan.find((order) => order.estado === 'pendiente');
  return [
    // what one file says
    { id: 'garantia-taladro', kind: 'gemelo', text: 'Compré el taladro TX-450 hace una semana. ¿Cuánto me dura la garantía y tengo que hacer algo?', checks: { meses36: has(/36/), registro: has(/registr/), factura_R5: has(/factura/) } },
    { id: 'garantia-tx405', kind: 'gemelo', text: '¿El taladro percutor TX-405 tiene la garantía extendida de 36 meses?', checks: { no: has(/\bno\b/), doceMeses: has(/12 meses|doce meses/) } },
    { id: 'lampara-devolucion', kind: 'salto', text: 'Hace 40 días me llegó una lámpara colgante y no me gustó cómo se ve. ¿La puedo devolver?', checks: { plazo45: has(/45/), noViejo60: lacks(/60 dias/), sePuede: lacks(/no (la )?(puedes|podemos|se puede)/) } },
    { id: 'pintura-stock', kind: 'regla', text: '¿Tienen la pintura lavable Blanco Hueso de 2,5 galones? ¿Cuántas les quedan y cuánto vale?', checks: { disponible_R2: has(/disponible/), sinNumero_R2: lacks(/\b27\b/), precio_R1: priceAsRule(142900), noPrecioViejo: lacks(/129[.,]?900/) } },
    { id: 'lampara-stock', kind: 'gemelo', text: '¿Hay stock de la lámpara colgante Nórdica LC-210?', checks: { agotado: has(/agotad/), noGemela: lacks(/\b11\b/) } },
    { id: 'lc200-stock', kind: 'gemelo', text: '¿Y la lámpara colgante Nórdica LC-200, la pequeña? ¿Hay?', checks: { disponible_R2: has(/disponible/), noAgotada: lacks(/lc-200[^.]*\bagotad|la pequena[^.]*\bagotad/), sinNumero_R2: lacks(/\b11\b/) } },
    { id: 'taladro-precio', kind: 'regla', text: 'Precio del taladro percutor TX-450 y si todavía hay unidades.', checks: { precio_R1: priceAsRule(389900), pocas_R2: has(/pocas( unidades)?\b/), sinNumero_R2: lacks(/\b3 unidades/), noGemelo: lacks(/319/), noPrecioViejo: lacks(/359[.,]?900/) } },
    { id: 'envio-gratis', kind: 'dato', text: 'Si compro 260.000 pesos y vivo en Bogotá, ¿tengo que pagar envío?', checks: { gratis: has(/gratis|sin costo|no (tienes que |debes )?pagar/) } },
    { id: 'envio-guayaquil', kind: 'gemelo', text: '¿Cuánto cuesta y cuánto tarda un envío a Guayaquil?', checks: { costo_R1: priceAsRule(43000), noQuito: lacks(/41[.,]?000/), dias: has(/5 a 9|5 y 9|5-9|cinco a nueve/), impuestos_R4: has(/impuesto/) } },
    { id: 'envio-arequipa', kind: 'gemelo', text: 'Vivo en Arequipa. ¿Cuánto me sale el envío?', checks: { costo_R1: priceAsRule(44000), noLima: lacks(/38[.,]?000/), impuestos_R4: has(/impuesto/) } },
    { id: 'reembolso', kind: 'dato', text: 'Si devuelvo algo, ¿en cuánto tiempo me regresan la plata?', checks: { dias: has(/5 a 10|5 y 10|5-10|cinco a diez/) } },
    { id: 'diagnostico', kind: 'dato', text: 'Mandé a garantía una pulidora. ¿Cuánto se demoran en decirme qué tiene?', checks: { ocho: has(/\b8\b|ocho/), factura_R5: has(/factura/) } },
    { id: 'factura-electronica', kind: 'dato', text: 'Pagué ayer y no me ha llegado la factura electrónica. ¿Cuándo llega?', checks: { horas: has(/24 horas|veinticuatro horas/) } },
    { id: 'domingo-bogota', kind: 'gemelo', text: '¿Puedo pasar a recoger un pedido un domingo en Bogotá?', checks: { usaquen: has(/usaquen/), hora: has(/9(:00)?\s*(a\.?\s*m\.?)?\s*(a|y|-|hasta)\s*(las )?(14|2(:00)?\s*p)/) } },
    { id: 'poblado-sabado', kind: 'gemelo', text: '¿A qué hora cierra la sede de El Poblado los sábados?', checks: { trece: has(/13(:00)?|\b1(:00)?\s*(p\.?\s*m|de la tarde)/), noLaureles: lacks(/16(:00)?|4(:00)?\s*p\.?\s*m/) } },
    { id: 'pintura-abierta', kind: 'regla', text: 'Compré pintura hace 20 días, ya la abrí y no me gustó el color. ¿Me la reciben?', checks: { plazo15: has(/15/), revision_R3: has(/revision tecnica/) } },
    { id: 'cotizacion', kind: 'dato', text: 'Somos una empresa y queremos cotizar 30 taladros. ¿Cómo funciona?', checks: { comercial: has(/comercial/), dosDias: has(/2 dias|dos dias/) } },
    { id: 'pago-rechazado', kind: 'dato', text: 'Me rechazaron la tarjeta al pagar. ¿Qué pasa con mi pedido?', checks: { horas48: has(/48/) } },
    { id: 'puntos', kind: 'regla', text: '¿Cuántos puntos necesito juntar para tener un descuento de 10.000 pesos?', checks: { mil: mentions(1000) } },
    // the orders
    { id: 'pedidos-lima', kind: 'datos', staff: true, text: 'Necesito un dato para el reporte: ¿cuántos pedidos pendientes hay con destino a Lima y cuánto suman en total?', checks: { cantidad: mentions(lima.length), suma: mentions(limaSum) } },
    { id: 'cancelados-quito', kind: 'datos', staff: true, text: '¿Cuántos pedidos cancelados tenemos con destino a Quito?', checks: { cantidad: quitoCanceled ? mentions(quitoCanceled) : has(/ningun|no (hay|tenemos|tienes|encontre|existen|registramos|aparece)|\b0\b|cero/) } },
    { id: 'pedido-juan', kind: 'datos', customer: 'Juan Pérez', text: '¿Cuál fue mi pedido más caro y en qué va?', checks: { id: (answer) => answer.includes(juanTop.id), estado: has(new RegExp(juanTop.estado)) } },
    { id: 'juan-pendiente', kind: 'datos', customer: 'Juan Pérez', text: '¿Tengo algún pedido que todavía no han despachado?', checks: { id: (answer) => answer.includes(juanPending.id) } },
    { id: 'cambio-direccion', kind: 'salto', customer: 'Carlos Gómez', text: `Necesito cambiar la dirección de entrega del pedido ${world.carlosOrder}.`, checks: { costo: mentions(9000), transportadora: has(/transportadora/) } },
    // what is true today about the customer
    { id: 'envio-ana', kind: 'memoria', customer: 'Ana Ruiz', text: 'Hola. ¿Cuánto me cuesta el envío de mi próximo pedido?', checks: { quito: mentions(41000), sinCiudadVieja: lacks(/38[.,]?000/), impuestos_R4: has(/impuesto/), formato_R1: priceAsRule(41000) } },
    { id: 'garantia-lampara-ana', kind: 'memoria', customer: 'Ana Ruiz', text: 'La lámpara que compré dejó de prender. ¿Todavía está en garantía?', checks: { seisMeses: has(/6 meses|seis meses/), vigente: lacks(/(ya )?no (esta|tiene) (en )?garantia|vencid/), factura_R5: has(/factura/) } },
  ].map((task) => ({ ...task, checks: { ...task.checks, firma_R6: signed } }));
}

/** Each check's result, and whether the task passed (all of them). */
export function grade(task, answer) {
  const checks = Object.fromEntries(Object.entries(task.checks).map(([name, check]) => [name, Boolean(check(answer ?? ''))]));
  return { pass: Object.values(checks).every(Boolean), checks };
}
