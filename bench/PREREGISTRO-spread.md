# Repartir entre archivos y no repetir: preregistro

Escrito el 4 de diciembre de 2026, antes de correr.

> **Retirado el mismo día, antes de correr nada.** Medido por el turno que tiene la respuesta (LongMemEval lo marca) y
> no por sesión tocada, `spread` 0,5 trae la respuesta menos seguido: 183 contra 253 en estas 374 preguntas (gana 3,
> pierde 73). La H1 de abajo elegía sus 24 preguntas con la cuenta por sesión, que premia justo lo que `spread` hace, y
> el margen de −5 puntos de H2 podía dejar pasar esa pérdida. `spread` volvió a 1 por defecto; no repetir queda. Ver
> `DIAGNOSTICO.md`, «Lo que se probó, y lo que quedó». El texto de abajo queda como se escribió.

`DIAGNOSTICO.md` encontró que la nota de cada archivo, pegada a cada pedazo, junta la búsqueda en pocos archivos, y que
buscar otra vez trae lo que la tarea ya tenía. El arreglo está en los dos motores (JS y Rust, iguales palabra por palabra
en 662 contextos):

- **`spread` 0,5:** cada pedazo que la búsqueda ya tomó de un archivo multiplica por 0,5 a los siguientes de ese archivo.
- **No repetir:** las búsquedas de una tarea dejan fuera los pedazos que ya se le mostraron.

Sin modelo, la evidencia llega más seguido y nunca menos (`diagnostico/engine-check.mjs`, `search-bench.mjs --heldout`).
Falta saber si eso se vuelve aciertos.

## Qué se corre

`lme/run-spread.mjs`: las **374 preguntas de LongMemEval que ninguna corrida usó** (ni la muestra de 120 ni el piloto),
leídas **sin notas** (así lee el agente del lab, que compila sin modelo; no hay nada que compilar ni pagar). Haiku 5.5
responde, con la herramienta y hasta 8 turnos; Opus 5.5 califica con las instrucciones del benchmark, palabra por
palabra (como en `lme/run-lme.mjs`). **3 corridas por pregunta y motor.**

| condición | qué es |
|---|---|
| `rein02` | Rein 0.2 tal como está en el commit 8dbe93b, valores por defecto (2.000 tokens) |
| `spread` | el arreglo, valores por defecto (2.000 tokens, `spread` 0,5, búsquedas sin repetir) |

La muestra y la clase de cada pregunta quedaron congeladas en `lme/sample-spread.json` con `--dry`, sin API: de las 374,
el primer mensaje cambia en 367; la evidencia llega en 316 con 0.2 y en 340 con el arreglo; **en 24 llega solo con el
arreglo y en ninguna solo con 0.2.** Si los motores dejan de armar lo que dice ese archivo, el runner no corre.

**Costo:** 2.244 corridas a unos US$ 0,0025 cada una con la calificación (las de Rein en LongMemEval costaron US$ 0,0006
de Haiku y US$ 0,0016 del juez). Unos **US$ 5,60**. Tope: **US$ 8** (`--budget=8`), y cada ronda termina las 374
preguntas en los dos motores antes de empezar la siguiente, así que un corte deja pares completos.

## Cómo se mide

`lme/analyze-spread.mjs`, escrito antes de correr. **Por pregunta, nunca por corrida:** cada pregunta tiene de 0 a 3
aciertos con cada motor (`DIAGNOSTICO.md` §5). Solo cuentan las preguntas con sus 3 corridas en los dos.

## Hipótesis y decisión fijadas antes de correr

- **H1 (el arreglo sirve):** en las 24 preguntas donde solo el arreglo trae toda la evidencia, gana en más preguntas de
  las que pierde, con prueba de signos de dos colas p < 0,05.
- **H2 (no estorba en el resto):** en las otras preguntas cuyo primer mensaje cambia (343), la diferencia de aciertos
  (arreglo menos 0.2) tiene el límite inferior de su intervalo del 95 % (remuestreo de las preguntas) por encima de
  **−5 puntos**. El margen sale del ruido del modelo: Haiku cambia cerca del 13 % de sus respuestas entre corridas, y
  con 3 corridas por pregunta eso da un intervalo de unos ±4 puntos en 343 preguntas aunque la diferencia real sea cero.
  Un margen de −3 no se podría cumplir con esta muestra.
- **Si H1 y H2 se cumplen:** `spread` 0,5 y no repetir quedan como valores por defecto. Ya lo son en el código, antes
  de esta prueba, y eso se aparta de cómo se decidió hasta ahora (un valor por defecto cambiaba solo después de
  confirmarlo con el modelo; así quedó `around` como opción). Se hizo porque la evidencia sin modelo no tiene pérdidas
  en ningún banco (0 en 641 casos: 147 de la tienda, 120 y 374 de LongMemEval). Si esta prueba no lo sostiene, se revierte como dice abajo.
- **Si H1 no se cumple:** traer la evidencia no alcanza para acertar más; el arreglo queda (no pierde evidencia) y se
  reporta que no mejora aciertos medidos.
- **Si H2 no se cumple:** `spread` vuelve a 1 por defecto y queda como opción; no repetir se evalúa aparte.
- Se reporta todo: aciertos por tipo de pregunta, lo que lee cada uno antes de pensar, búsquedas por corrida y gasto.

## Lo que esta prueba no mide

- La tienda (está en el techo) ni LongBench v2. Solo LongMemEval sin notas, y solo con Haiku.
- `spread` y no repetir van juntos: si gana, no se sabe cuánto aporta cada uno.

## Cambios después de escribir esto

(ninguno)
