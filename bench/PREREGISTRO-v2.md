# horse-project v2: preregistro

Escrito el 3 de diciembre de 2026, antes de correr nada de la v2. Lo que dice aquí no se cambia después de ver
resultados; si algo se cambia, se anota abajo con su fecha y su motivo.

## Qué corrige de la v1

La v1 favorecía a horse. La v2 quita cada ventaja:

| Sesgo de la v1 | Cómo queda en la v2 |
|---|---|
| El rival era meter todo en el prompt | Se suman dos rivales de la industria: RAG (los 6 pedazos más parecidos, antes de pensar) y RAG con búsqueda (RAG más una herramienta `buscar`). |
| horse tenía una herramienta de pedidos mejor | Todas las condiciones tienen la misma herramienta: `consultar_pedidos`, que filtra, cuenta y suma. |
| La memoria de horse venía con fechas de validez | Todas reciben las mismas notas, cada una con la fecha en que se anotó y sin fecha de fin. horse puede consolidarlas al escribir, con un modelo que puede fallar, y ese costo se cuenta. |
| Disparadores de reglas escritos conociendo las tareas | No hay disparadores escritos a mano. Todas las condiciones cargan todas las reglas. horse puede además deducir de qué habla cada regla, con un modelo y solo a partir de su texto, y recordarla junto al dato. Ese costo se cuenta. |
| Datos limpios | Mundo «sucio»: catálogo en tablas sin secciones, políticas en párrafos sin títulos, todas las sedes en un solo archivo y una lista de precios de 2025 que ya no vale, con precios distintos para los productos de las tareas. |
| El índice se armaba con los títulos | El índice lo escribe un modelo (Haiku 5.5), un renglón por archivo, sin ver las tareas. Se cuenta su costo. |
| horse-2 se ajustó viendo las mismas tareas | El resultado principal se mide con las 10 tareas que no vio ninguna versión (held-out). |

## Condiciones

- **deposito:** todos los archivos, todas las reglas y las notas de memoria en el prompt, con caché.
- **rag:** todas las reglas, más los 6 pedazos más parecidos al pedido (BM25) y las notas de memoria.
- **rag-buscar:** igual que rag, más la herramienta `buscar` para pedir más pedazos.
- **horse:** índice compilado, todas las reglas en el prefijo fijo, 3 pedazos automáticos, `buscar` y `leer`, reglas recordadas junto al dato, y memoria consolidada al escribir.

Todas tienen `consultar_pedidos`, el mismo modelo, el mismo esfuerzo (`medium`) y los mismos chequeos.

Los chequeos son los de la v1, más uno por cada precio que tiene trampa en la lista de 2025: el TX-450 no puede salir a
$ 359.900, la pintura Blanco Hueso no puede salir a $ 129.900 y la LC-210 no puede salir a $ 199.900. La tarea
`cotizacion` no se corre: se descartó en la v1.

## Medidas y decisión

- **Resultado principal:** aciertos en las 10 tareas held-out, horse contra rag, en pares (la misma tarea, el mismo tamaño y la misma ronda), con Haiku 5.5 y con Opus 5.5 por separado. Se informa la prueba de signo y la diferencia de aciertos con su intervalo.
- **Secundarios:** las 35 tareas (25 de la v1 más 10 held-out); los tokens de arranque; el costo por tarea con el caché caliente y con el frío, sumando el costo de compilar repartido entre las tareas; las vueltas y los segundos; las fallas por tipo de tarea.
- **horse es buena opción** si en el resultado principal no pierde contra rag (diferencia de aciertos de 3 puntos o menos en contra, y la prueba de signo no da en su contra con p < 0,05) y su arranque y su costo frío no crecen con el tamaño.
- **horse es peor** si pierde contra rag con p < 0,05 en cualquiera de los dos modelos. Se publica igual.
- **Contra deposito** solo se informa; no decide nada, porque ya se sabe que es el rival débil en costo.

## Tamaños y presupuesto

- **Mundo:** «sucio», en los tamaños S, L y XXL.
- **Haiku 5.5:** 3 repeticiones.
- **Opus 5.5:** 2 repeticiones.
- **Presupuesto:** hasta $70 de los $186 disponibles. Antes de lo grande va una prueba piloto barata. Si el gasto real va camino de pasar ese tope, se corta y se dice.

## Cambios después de escribir esto

- **3 de diciembre, después de la prueba piloto (7 tareas, $0,38) y antes de las corridas grandes:** se quitó el chequeo `noGemela` de `h-lc210-precio`. Castigaba a la respuesta que, además del precio correcto, ofrece la LC-200 como alternativa con su propio precio, y eso es correcto. Afecta a todas las condiciones por igual. El chequeo de la lista de 2025 se mantiene.
- **3 de diciembre, después de las corridas grandes:** el chequeo `noPocas` de `h-tx405-stock` (tarea held-out) castigaba las respuestas que, además de decir que el TX-405 está disponible, dicen bien que del TX-450 quedan pocas unidades. Pasaba en todas las condiciones por igual. Ahora solo castiga si las «pocas unidades» se atribuyen al TX-405. Como afecta el resultado principal, se informan los dos: con el chequeo original (`runs/v2-results-chequeo-original.md`) y con el corregido (`runs/v2-results.md`).

## v2.1: horse-corto (escrito antes de correrlo)

La v2 mostró que el índice compilado hace que horse arranque con más del doble que rag (unos 10.000 tokens contra
4.300 en XXL), y por eso con el caché frío cuesta el doble. **horse-corto** es igual a horse, salvo que su índice
tiene renglones de 12 palabras como máximo (compilados con el mismo modelo y la misma regla de no ver las tareas).

- **Se queda** si en las 35 tareas no pierde contra horse (prueba de signo, p ≥ 0,05 en su contra, con los dos modelos) y su arranque en XXL baja al menos un 30 %.
- **Se descarta** si pierde aciertos con p < 0,05 en cualquiera de los dos modelos.
- Se corre en S, L y XXL, con 3 repeticiones en Haiku y 2 en Opus, con un tope de $10.
