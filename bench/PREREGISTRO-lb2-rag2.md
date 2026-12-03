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
