# horse-project v4: preregistro

Escrito el 3 de diciembre de 2026, antes de correr la v4. Es la última medición antes de empaquetar horse.

## Qué cambia frente a horse-3

horse-3 no llegó a dos metas frente a RAG: el arranque (1,45×, meta 1,2×) y el costo con el caché frío en XXL con
Opus (1,32×, meta 1,3×). **horse-4** cambia dos cosas, las dos para gastar menos, no para acertar más:

1. **Contextual BM25,** como el Contextual Retrieval de Anthropic: la nota compilada de cada archivo también se indexa en la búsqueda, junto a sus pedazos y sus preguntas.
2. **La nota va una vez por archivo, no en cada pedazo.** Los pedazos del mismo archivo van juntos bajo una sola cabecera, y antes de pensar se traen 5 pedazos en lugar de 6.

## Hipótesis y decisión

- **H1, arranque:** horse-4 arranca con no más de 1,2 veces lo que arranca RAG, en S, L y XXL.
- **H2, aciertos:** horse-4 no pierde contra horse-3 (prueba de signo, p ≥ 0,05 en su contra) en las 45 tareas (las 35, más las 10 de la v3), con ninguno de los dos modelos.
- **H3, costo frío:** en XXL, no más de 1,3 veces RAG con los dos modelos.

**Decisión:**

- Si se cumplen las tres, horse-4 es la versión que se empaqueta.
- Si pierde aciertos, se empaqueta horse-3 y se informa cuánto costaba ahorrar.
- Si no pierde aciertos pero no llega a las metas, se empaqueta horse-4 si no es peor que horse-3 en ninguna medida, y la distancia con RAG se informa tal cual.

**Aviso:** las 45 tareas ya las vi. horse-4 no se diseñó mirando sus fallas, sino el costo, pero no hay tareas nuevas en esta medición.

## Cómo se corre

- **Mundo:** sucio, en S, L y XXL.
- **Repeticiones:** 3 en Haiku 5.5 y 2 en Opus 5.5.
- **Tope:** $8.

## Cambios después de escribir esto

(ninguno)

## Resultado (3 de diciembre, después de correr)

- **H1, arranque:** no se cumple, por poco. horse-4 arranca con 4.592, 5.399 y 5.347 tokens en S, L y XXL, entre 1,27 y 1,29 veces lo de RAG; la meta era 1,2.
- **H2, aciertos:** se cumple. Contra horse-3: 5 a 2 con Haiku (p = 0,45) y 0 a 2 con Opus (p = 0,5). Aciertos en las 45 tareas: 99,3 % con Haiku y 98,9 % con Opus.
- **H3, costo frío en XXL:** se cumple. 1,20 veces RAG con Haiku y 1,22 con Opus.
- **Decisión, por la regla escrita arriba:** se empaqueta horse-4. No llega a la meta de arranque, pero no es peor que horse-3 en ninguna medida: un arranque un 13 % menor (6.149 → 5.347 en XXL), un costo frío menor y los mismos aciertos.
- **Contra RAG, en las 45 tareas:** 38 a 2 con Haiku y 25 a 2 con Opus (los dos con p < 0,001). Contra RAG con búsqueda: 26 a 3 con Haiku (p < 0,001) y 10 a 3 con Opus (p = 0,09, no concluyente).
- **Gasto:** $5,78 en tareas y $0,14 en compilar.

## v4.1: el paquete (escrito antes de correrlo)

El paquete `horse` (`playground/spreadr/horse`) implementa horse-4, con sus propias instrucciones de compilación
(genéricas: hablan de «un negocio», no de «una tienda») y su propia memoria. Se corre el banco a través del paquete,
como condición `horse-pkg`, en las 45 tareas, con 3 repeticiones en Haiku y 2 en Opus, y con un tope de $8.

- **El paquete se da por estable** si no pierde contra horse-4 (prueba de signo, p ≥ 0,05 en su contra) con ninguno de los dos modelos, y si su arranque queda dentro del 10 % del de horse-4.
- **Si pierde**, se busca la diferencia entre el paquete y el banco antes de seguir.

## Resultado de la v4.1 (3 de diciembre, después de correr)

- **Contra horse-4:** el paquete no pierde (Haiku 2 a 3, p = 1; Opus 3 a 1, p = 0,63).
- **Arranque:** entre 0,96 y 1,00 veces el de horse-4, dentro del 10 % fijado.
- **Aciertos:** 99,2 % con Haiku (373 corridas) y 99,6 % con Opus (236).
- **Contra RAG:** 34 a 2 con Haiku y 20 a 1 con Opus (p < 0,001). Contra RAG con búsqueda: 24 a 2 con Haiku (p < 0,001) y 4 a 1 con Opus (no concluyente).
- **Compilar con el paquete** costó $0,005 (S), $0,017 (L) y $0,070 (XXL), una vez.
- **Cobertura:** el tope de gasto dejó sin correr 31 corridas de Haiku en XXL y 33 de Opus (9 en S, 15 en L y 9 en XXL), al final de sus grupos. Las comparaciones en pares solo usan pares completos.
- **Decisión:** el paquete se da por estable.
- **Gasto:** $8,09 en tareas y unos $0,18 en compilar.
