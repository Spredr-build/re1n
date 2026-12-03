# horse-project: lo que medimos y lo que no

Corridas del 3 de diciembre de 2026 con Claude Haiku 5.5 y Claude Opus 5.5 sobre la API de Anthropic: 2.760 en el
análisis, calificadas sin juez. El detalle está en `results-final.md` y las cifras de los gráficos, en `figures.json`.
La página con gráficos está en `thesis.html`.

## Lo que se sostiene

1. **El arranque no crece con lo que sabe el agente.** Lo que sabe creció 117 veces (de 6 KB a 705 KB) y el arranque de horse pasó de 2.451 a 3.427 tokens. Meter todo pasó de 4.938 a 418.591. Es mecánico: el índice crece con la cantidad de archivos, no con su contenido.
2. **Frente a meter todo en el prompt, el costo baja mucho cuando hay mucho que saber.** Con Opus y 705 KB: $0,013 contra $0,219 por tarea con el caché caliente (17×), y $0,026 contra $2,147 con el caché frío (84×). Con 6 KB y el caché caliente no hay ahorro.
3. **Con un modelo chico, meter todo empeora con el tamaño.** Haiku con todo adentro bajó del 91 % al 81 %. Ese dato es de meter todo, no de horse.

## Lo que no se sostiene (los aciertos)

Las diferencias de aciertos a favor de horse se explican por ventajas de diseño que solo tenía horse:

- **Pedidos:** una herramienta que cuenta y suma.
- **Memoria:** fechas que venían en los datos.
- **Regla de impuestos:** disparadores escritos conociendo las tareas.

Además, horse tiene un error propio: una regla que no se cargó. Explica 30 de sus 33 fallas en 750 corridas; las otras 3 fueron búsquedas fallidas.

Fuera de memoria y pedidos:

| Modelo | horse gana | horse pierde | Empatan |
|---|---|---|---|
| Haiku 5.5 | 28 (casi todas por la regla de impuestos) | 19 (casi todas por la regla de stock) | 295 |
| Opus 5.5 | 0 | 14 (12 por la regla de stock) | 214 |

El empate global de Opus (14 a 14) es la suma de esas ventajas y ese error, que se compensan; no es un empate limpio.

## Sesgos del banco

- **El rival fue meter todo en el prompt, no RAG**, que es lo normal en la industria y también arranca chico.
- **Ventajas que solo tenía horse:** la herramienta de pedidos, las fechas de la memoria y los disparadores de reglas, que escribí conociendo las tareas.
- **Datos limpios.** Archivos con secciones y una sola tienda, en español, con 25 tareas cortas.
- **Sin costo de compilar** índices ni memoria.
- **Chequeos:** los corregí tras leer respuestas, siempre a favor de la respuesta correcta y aplicados a todas las condiciones por igual, con todas las respuestas recalificadas. Una tarea descartada por ambigua.
- **horse-2** (la corrección del error de reglas) acertó todo en 529 corridas, pero se probó con las mismas tareas: no cuenta como resultado.
- **TOON** no hizo diferencia: no cambió los aciertos y ahorró menos del 5 % de la entrada.

## Lo que se puede decir

- «Lo que tu agente lee antes de cada tarea no crece con lo que sabe»: 3.427 tokens con 705 KB, contra 418.591 metiendo todo.
- «Con mucho que saber, cuesta una fracción de meter todo en el prompt»: 17× con el caché caliente y 84× con el frío, con Opus 5.5 y 705 KB. Siempre nombrando el rival y sin hablar de aciertos.
- «Con modelos económicos, meter todo pierde aciertos a medida que crece»: del 91 % al 81 % con Haiku 5.5.

No decir: «acierta más», «100 %», «recuerda mejor», ni el 84× sin nombrar el rival.

## Para afirmar más

- Comparar con un RAG normal, con las mismas herramientas para todos.
- Fechar la memoria con un modelo y medir cuánto falla.
- Usar agentes y archivos reales del lab.
- Correr las 10 tareas nuevas ya escritas (`--set=heldout`).

Gasto total: $49,33. La clave de `api/.env` quedó en el tope de uso de su cuenta.
