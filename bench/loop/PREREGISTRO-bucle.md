# Rein en el bucle entre agentes: preregistro

Escrito el 3 de diciembre de 2026, antes de correr y antes de que exista el código que se mide (`SPREDR_KNOWLEDGE=rein` en
`spredr-agent-templates/core`, lo escribe la otra sesión). Lo que se fija aquí no se cambia mirando respuestas; cualquier
cambio va al final, con su fecha y su motivo.

## La pregunta

En una conversación entre agentes con el bucle encendido, lo que cada parte le devuelve a otra hoy entra entero al
historial de quien pidió (hasta 20.000 caracteres, `core/agents.mjs`) y se acumula ronda tras ronda. Rein propone lo
contrario: «índice, no depósito». La respuesta de una parte entra a una libreta que se busca; en línea van solo sus primeros
~1.500 caracteres, y lo que el revisor exige va como regla de la conversación, siempre presente.

Las dos cosas que pueden salir mal, y que esta prueba mira:

- **Tokens:** que la libreta no ahorre más que simplemente recortar las respuestas.
- **Retención:** que una corrección pedida en la ronda 2 se pierda en la ronda 6, porque la búsqueda elige por lo que se
  pide ahora. Es la falla de Rein en LongMemEval multi-sesión (35 % contra 70 %, tesis 7).

## El montaje

Todo en el lab de spredr (`npm run lab` en `api/`, cuenta exenta «lab»), con agentes reales desplegados desde plantillas,
conectados por delegación desde el panel y con el bucle de la conversación encendido. Nada en dev ni en prod.

- **Redactor**: la plantilla «En blanco» de la galería, sin cambios, con Claude Haiku 5.5. Uno por brazo (`loop-whole`,
  `loop-cut`, `loop-rein`), los tres con el mismo paquete (upload `e0cce1e`, rama `rein` de spredr-agent-templates,
  commit 077f267 o posterior publicado al lab) y `SPREDR_TURNS=16`, porque el bucle necesita 7 `ask_agent` más la
  respuesta y 10 turnos dejaban sin margen a quien busca. Su conocimiento son los 46 archivos de la tienda del banco en
  tamaño XL (188 KB, `gen-cases.mjs`), subidos como sus archivos (hilo `knowledge`, como los sube el panel): más del
  doble de los 80 KB que `knowledge.mjs` lee enteros hoy. El pedido de cada caso le dice que escriba la cotización y se
  la pase al revisor hasta que la apruebe; la conexión con el revisor dice cuándo pedírselo. Todas las rondas pasan
  dentro de **una sola tarea** del redactor, que es la forma real del bucle.
- **Revisor** (`loop-reviewer`, plantilla de prueba): **sin modelo, con guion.** En la ronda *k* devuelve el requisito
  *k* de su lista de 6, con un texto largo de justificación (unos 6.000 caracteres, como un revisor real que explica), y
  nunca repite los anteriores. En la ronda 7 dice «aprobado». Así lo que se mide es lo que retiene el redactor, no lo que
  insiste el revisor, y el costo es la mitad.
- **Los requisitos** dependen del conocimiento (usar el precio vigente y no el de 2025, citar el plazo de devolución de la
  política, nombrar la sede correcta…) y de la conversación (un tono, un dato que el revisor da en la ronda 2 y que no está
  en ningún archivo). Cada uno se comprueba con una regla que lee el texto, sin juez, como en el banco de la tienda.

8 casos (8 clientes y pedidos distintos sobre el mismo conocimiento), cada uno con sus 6 requisitos, escritos y congelados
en `cases.json` antes de la primera corrida.

## Los brazos

La misma plantilla; solo cambian sus variables.

| brazo | variables | qué es |
|---|---|---|
| `whole` | `SPREDR_KNOWLEDGE=whole`, `SPREDR_PARTS=whole` | hoy |
| `whole-cut` | `SPREDR_KNOWLEDGE=whole`, `SPREDR_PARTS=whole`, `SPREDR_PART_MOST=4000` | hoy, con las respuestas de las partes recortadas |
| `rein` | `SPREDR_KNOWLEDGE=rein`, `SPREDR_PARTS=rein` | Rein: conocimiento por Rein, respuestas de las partes a la libreta (1.500 caracteres en línea, el resto por `rein/add`), lo exigido como regla de la conversación |

El revisor devuelve `{ text, demands: [«…»] }`. En `whole` y `whole-cut` el redactor lee solo `text` (como hoy, que ya
dice el requisito); en `rein`, cada `demands` entra como regla fija al prefijo del redactor en esa tarea y en las
siguientes de la conversación (guardada en la memoria del hilo, `thread:<id>:demands`). Que un revisor real separe lo que
exige es parte del diseño que se prueba, no una ventaja escondida: se dice aquí.

Cómo queda el brazo `rein` dentro de una tarea (core/ en el commit 077f267): cada respuesta de una parte deja 1.500
caracteres en línea y el resto buscable con `knowledge`, y **al final de cada respuesta va la lista acumulada de todo lo
exigido hasta ahora** («cúmplelo siempre»). En tareas siguientes de la conversación, la lista va además en el system.
Por eso `rein` aquí es «respuestas recortadas con el resto buscable + lista acumulada de exigencias + archivos por
Rein». Si `rein` gana en retención, no se puede atribuir a Rein solo: también puede ser la lista. Un cuarto brazo
(`whole` con la lista) lo separaría y costaría un tercio más; no se corre ahora, y se dice así en el resultado.
Compilar el conocimiento no usa modelo (sin notas: en LongBench v2 no acierta menos, medido por la otra sesión).

**3 corridas por caso y brazo**: 8 × 3 × 3 = 72 conversaciones.

## Qué se mide

Por conversación, leído de ai (`/tasks/:id/family` y `/tasks/:id/steps`) y del texto final:

1. **Retención (la que cuenta):** después de cada ronda *k*, cuántos de los requisitos 1…*k* cumple el borrador. La
   medida principal es **el borrador final: cuántos de los 6 cumple**. La secundaria: si el requisito 2 se sigue cumpliendo
   en el borrador de la ronda 6.
2. **Tokens por ronda:** los tokens de entrada de las llamadas al modelo del redactor en cada ronda. Se reporta la
   pendiente (¿crecen con las rondas o se quedan planos?) y el total por conversación.
3. **Costo** por conversación, el que ai le pone a cada paso.
4. **Terminó:** si la conversación llegó a «aprobado» dentro de las rondas que permite el bucle.

## Hipótesis

- **H1 (la que cuenta):** `rein` cumple al menos tantos requisitos en el borrador final como `whole`: no peor por más de
  0,5 requisitos de media, con intervalo de remuestreo al 95 %.
- **H2:** `rein` lee menos tokens por conversación que `whole-cut`, p < 0,05.
- **H3:** en `whole`, los tokens por ronda crecen con las rondas; en `rein`, la pendiente es al menos un 50 % menor.
- Se reporta sin meta: el requisito 2 en la ronda 6 por brazo, el costo, y cuántas conversaciones terminaron.

Comparación en pares por caso (la media de sus 3 corridas), con prueba de permutación de signos (20.000 sorteos, semilla
fija) como `lb2/analyze-reps.mjs`.

## Decisión fijada antes de correr

- Si H1 y H2 se cumplen: la libreta pasa a construirse en ai (guardada por familia, visible en el panel), y
  `SPREDR_KNOWLEDGE=rein` pasa a candidato por defecto, después del ensayo de una plantilla en sombra.
- Si H2 se cumple y H1 no: Rein ahorra pero pierde lo exigido. No se construye la libreta; se prueba primero poner
  todo lo exigido por cualquier parte como regla de la conversación.
- Si H2 no se cumple: recortar alcanza. Se baja `SPREDR_PART_MOST` por defecto y la libreta no se construye.
- Se publica tal como salga.

## Lo que no es independiente

La idea de la libreta y la de las reglas de la conversación salieron de leer el código y los números de Rein, no de esta
prueba. Los requisitos los escribe la misma sesión que mide. El revisor con guion no es un revisor real: un revisor con
modelo se corre después, aparte, como comprobación, no como prueba de hipótesis.

## Costo

Haiku 5.5 a US$0,10 el millón de tokens de entrada y US$0,50 el de salida (`api/ai/src/runs/prices.ts`). En el peor
brazo (`whole`), unos 8 a 10 turnos de unos 30.000 tokens de entrada cada uno (80 KB de archivos más el historial):
unos 300.000 tokens por conversación, unos US$0,03 a 0,05. 72 conversaciones: entre US$1,50 y US$3,50. **Tope: US$6**;
el script (`run-loop.mjs run --budget=6`) deja de empezar conversaciones al llegar. El revisor no gasta y compilar
tampoco.

## Cambios después de escribir esto

- 3 de diciembre, antes de correr: el redactor es la plantilla «En blanco» de la galería y no una plantilla nueva
  (`loop-writer` no se escribió); `SPREDR_TURNS=16` en los tres brazos; el mecanismo de la lista acumulada en `rein`,
  descrito arriba. Ninguna respuesta se había visto.
