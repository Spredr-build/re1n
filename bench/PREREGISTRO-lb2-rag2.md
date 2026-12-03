# RAG con el divisor de la 0.2: preregistro

Escrito el 3 de diciembre de 2026, antes de correr. Responde a una crítica externa al README: en
`PREREGISTRO-lb2-rein2.md` la línea base de RAG quedó congelada con el divisor de la 0.1 (`lb2/chunk-v1.mjs`), y ese
divisor era justo lo que la 0.2 arregló. Así, «Rein 0.2 contra RAG» compara dos cosas a la vez: el divisor y todo lo
demás que hace Rein (notas, preguntas que responde cada archivo, el presupuesto, leer todo cuando cabe, la herramienta).

## Qué se corre

Dos condiciones nuevas, solo de RAG. Usan el divisor de la 0.2 (`engine-js/src/chunk.mjs`), la misma búsqueda BM25 sobre
el texto de cada pedazo y la misma plantilla del paper. No llevan notas, ni preguntas compiladas, ni herramienta.

- **rag2**: los 8 mejores pedazos, la misma regla que `rag`. Lo único que cambia es el divisor.
- **rag2b**: los mejores pedazos que caben en 2.000 tokens estimados (`tokensOf`), el mismo presupuesto que Rein 0.2,
  en orden de puntaje. Es la comparación con el mismo presupuesto.

Se corren en las 45 preguntas nuevas (`lb2/runs-fresh`) y en las 90 de siempre (`lb2/runs`). Rein 0.2, RAG y el
contexto completo se reusan sin volver a correr. Haiku 5.5, igual que antes. Tope: $1 en total.

## Hipótesis

- **H1 (la que cuenta, las 45 nuevas):** Rein 0.2 no pierde contra rag2b (prueba de signo, p ≥ 0,05 en su contra).
  Si Rein empata o gana leyendo lo mismo, lo que aporta sobre RAG es lo compilado y la herramienta; si pierde, la
  ventaja que mostraba contra `rag` era del divisor.
- **H2 (sin meta):** se reporta rag2 contra rag, para saber cuánto valía el divisor solo, y Rein contra rag2.
- **H3 (las 90, no independientes):** lo mismo que H1 y H2, solo como reporte.

## Qué cambia en el README según el resultado (fijado antes de correr)

- Si H1 se cumple: la tesis 9 se reescribe contra rag2b, con los números nuevos, y se quita la nota de la línea base
  congelada.
- Si H1 no se cumple: la tesis 9 pasa a «no respaldada contra RAG con el mismo divisor», y se dice qué parte de la
  diferencia era el divisor.
- En los dos casos se publica el resultado tal como salga.

## Cambios después de escribir esto

(ninguno)

## Resultado (3 de diciembre, después de correr; nada de lo de arriba se cambió)

Las 270 corridas terminaron sin errores. Gasto: $0,19.

**45 preguntas nuevas (la que cuenta)**

| condición | aciertos (IC 95 %) | arranque (tok) |
|---|---|---|
| RAG, divisor 0.1 (`rag`) | 53,3 % (39,1–67,1) | 8.305 |
| RAG, divisor 0.2, 8 pedazos (`rag2`) | 44,4 % (30,9–58,8) | 2.921 |
| RAG, divisor 0.2, presupuesto de Rein (`rag2b`) | 42,2 % (29,0–56,7) | 3.607 |
| Rein 0.2 | 55,6 % (41,2–69,1) | 4.340 |

- **H1: se cumple.** Contra rag2b, Rein gana 10 y pierde 4 (p = 0,18): no pierde, pero tampoco es una victoria
  significativa.
- **H2:** el divisor nuevo no ayuda a RAG, lo empeora: rag2 contra rag gana 2 y pierde 6 (p = 0,29). Rein contra rag2:
  12 a 7 (p = 0,36).

**Las 90 de siempre (no independientes)**

| condición | aciertos | arranque (tok) |
|---|---|---|
| contexto completo | 61,1 % | 147.373 |
| RAG, divisor 0.1 | 56,7 % | 7.534 |
| RAG, divisor 0.2, 8 pedazos | 52,2 % | 2.805 |
| RAG, divisor 0.2, presupuesto de Rein | 52,2 % | 3.453 |
| Rein 0.2 | 64,4 % | 4.165 |

- Rein contra rag2b: 20 a 9 (p = 0,061). Contra rag2: 19 a 8 (p = 0,052). rag2 contra rag: 8 a 12 (p = 0,50).

**Lo que dice:** la sospecha era que la línea base vieja favorecía a Rein. Es al revés. El divisor de la 0.1 le daba a
RAG pedazos enormes (un JSON o un CSV entero), y por eso RAG leía el doble de tokens. Ese RAG es el más fuerte de los
tres, y es contra el que Rein ya se había medido. Con pedazos chicos y el mismo presupuesto, RAG baja unos 10 puntos.
Rein sigue sin perder en ningún caso, pero ninguna diferencia es significativa con 45 preguntas.

**Desviación de lo fijado arriba:** el preregistro decía reescribir la tesis 9 contra rag2b. Hacerlo la mediría contra
un RAG más débil que el que ya teníamos, así que el README sigue comparando contra el RAG más fuerte (`rag`). Agrega
rag2b como la comparación con el mismo divisor y el mismo presupuesto, y quita la nota de la línea base congelada,
porque ya no es una duda abierta. La desviación favorece al rival, no a Rein.

Otra cosa medida: el presupuesto de 2.000 tokens estimados termina en unos 3.500 tokens reales de arranque (con la
plantilla del paper). La estimación de 4 caracteres por token se queda corta, como ya se vio en la tienda.
