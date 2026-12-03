# horse-project v3: preregistro

Escrito el 3 de diciembre de 2026, antes de correr nada de la v3. Los cambios posteriores se anotan abajo, con su
fecha y su motivo.

## La idea

La v2 mostró que RAG y horse tienen virtudes distintas:

- **RAG:** arranca chico y plano, con unos 4.000 tokens en cualquier tamaño.
- **horse:** acierta más gracias a lo que compila y a poder buscar más.
- **El problema de horse:** su índice va en el prefijo y crece con la cantidad de archivos, así que con el caché frío cuesta el doble que RAG.

**horse-3** junta las dos:

| Pieza | De dónde viene | Cómo queda en horse-3 |
|---|---|---|
| Arranque | RAG | Sin índice en el prefijo: solo la lista de rutas de los archivos. Los 6 pedazos más parecidos van antes de pensar. |
| Lo que el compilador sabe de cada archivo | horse | Viaja pegado a cada pedazo: el renglón compilado del archivo («histórica, no sirve para precios actuales») va en su cabecera. |
| Encontrar con otras palabras | nuevo | El compilador escribe, por archivo, las preguntas que responde, con palabras de cliente. Se suman al texto que la búsqueda indexa; el modelo no las ve. Es la técnica conocida como *doc2query*. |
| Pedir más | RAG con búsqueda y horse | `buscar` y `leer`. |
| Reglas | horse | Todas en el prefijo, más el recordatorio junto al dato. |
| Memoria | horse | Consolidada al escribir. |
| Pedidos | todos | `consultar_pedidos`. |

## Tareas

- Las 35 de la v2: 25 de la v1 y las 10 held-out de la v2, que ya vi.
- **10 tareas nuevas (`heldout3`)**, escritas en este mismo momento, antes de correr nada. Deciden el resultado.

## Hipótesis y decisión

- **H1, arranque:** horse-3 arranca con no más del 120 % de lo que arranca RAG, en cada tamaño.
- **H2, aciertos:** en las 10 tareas nuevas y en las 35, horse-3 no pierde contra horse (prueba de signo, p ≥ 0,05 en su contra) con ninguno de los dos modelos.
- **H3, costo:** su costo con el caché frío no pasa de 1,3 veces el de RAG en XXL.

**Decisión:**

- Si se cumplen las tres, horse-3 pasa a ser horse.
- Si pierde aciertos contra horse, se informa el intercambio (cuánto ahorra y cuánto pierde) y horse sigue como está.
- Contra RAG y RAG con búsqueda se informa siempre, en las tareas nuevas y en las 35.

## Cómo se corre

- **Mundo:** sucio, en los tamaños S, L y XXL. **Repeticiones:** 3 en Haiku 5.5 y 2 en Opus 5.5.
- **Tareas nuevas:** rag, rag-buscar, horse y horse-3.
- **Las 35 tareas:** solo horse-3; los demás ya están corridos en la v2 con las mismas tareas, tamaños y rondas.
- **Antes:** una prueba piloto barata, solo con tareas de la v1, nunca con las nuevas.
- **Tope:** $15.

## Cambios después de escribir esto

(ninguno todavía)

## Resultado (3 de diciembre, después de correr; nada de lo de arriba se cambió)

- **H1, arranque:** no se cumple. horse-3 arranca con 5.171, 6.238 y 6.173 tokens en S, L y XXL (Haiku; Opus casi igual), entre 1,40 y 1,46 veces lo de RAG. La meta era 1,2.
- **H2, aciertos:** se cumple.
  - Tareas nuevas, contra horse: 0 a 2 con Haiku (p = 0,5) y 0 a 0 con Opus.
  - Las 35 tareas, contra horse: 3 a 4 con Haiku y 0 a 1 con Opus.
- **H3, costo frío en XXL:** con Haiku es 1,25 veces RAG (se cumple) y con Opus, 1,32 (no se cumple, por poco).
- **Decisión por la letra del preregistro:** horse-3 no reemplaza a horse.
- **Lo que el preregistro no previó:** horse-3 no es peor que horse en ninguna medida. Con los mismos aciertos, tiene un arranque un 37 % menor (9.849 → 6.173 en XXL) y un costo frío un 34 % menor (Opus en XXL: $0,057 → $0,038). Cambiar la base a horse-3 queda como decisión explícita, no como resultado de este preregistro.
- **Tareas nuevas, aciertos:**

  | Modelo | rag | rag-buscar | horse | horse-3 |
  |---|---|---|---|---|
  | Haiku | 91 % | 91 % | 100 % | 98 % |
  | Opus | 88 % | 90 % | 100 % | 100 % |

  Con Opus, horse-3 le gana a rag 7 a 0 (p = 0,016) y a rag-buscar 6 a 0 (p = 0,031). Con Haiku, 8 a 2 contra los dos (p = 0,11, no concluyente); horse contra rag, 8 a 0 (p = 0,008).
- **Dónde fallan los RAG:** en el precio vigente del TX-405, por la lista de 2025, y en la dirección de Ana, por la memoria sin consolidar.
- **Gasto:** $10,23 en tareas y unos $0,14 en compilar.
