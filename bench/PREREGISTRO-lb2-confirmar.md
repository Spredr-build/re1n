# Confirmar «4.000 con vecinos»: preregistro

Escrito el 3 de diciembre de 2026, después de `PREREGISTRO-lb2-leer-mas.md` y antes de correr esto. Allí, Rein con
presupuesto 4.000 y un vecino de cada lado ganó 4,9 puntos a Rein 0.2 en 135 preguntas (p = 0,061), sin llegar al
0,05 fijado. Esta prueba existe para confirmarlo o descartarlo con preguntas que nadie ha corrido.

## Qué se corre

- **Las preguntas:** todas las de LongBench v2 de largo corto y medio que no tomaron la muestra, el piloto ni las 45
  nuevas: 254 (`lb2/sample-confirm.json`). No es una muestra estratificada: 127 de un documento, 78 de varios
  documentos, 31 de aprendizaje con ejemplos, 15 de diálogo y 3 de datos estructurados; código no queda ninguna. El
  resultado vale para esa mezcla, que pesa más los documentos que la muestra de antes.
- **Las condiciones, y solo estas dos:** `rust` (Rein 0.2 como está) y `rust-b4000-a1`, las dos por `rein serve`, 3
  corridas por pregunta cada una, Haiku 5.5, la plantilla del paper.
- **Compilar:** con el mismo compilador de la 0.2 (`engine-js`, Haiku), como los stores de antes. Es lo que más cuesta.
- **Tope:** $18 (estimado: unos $10 compilar y $4 responder). El usuario tiene $76 disponibles.

## Hipótesis (una sola)

**H1:** en las 254, `rust-b4000-a1` acierta más que `rust`, con la prueba de permutación de signos por pregunta sobre
la proporción de aciertos de sus 3 corridas (`lb2/analyze-reps.mjs`), p < 0,05.

Se reporta también, sin meta: la diferencia por clase, los tokens leídos y el costo por pregunta.

## Decisión fijada antes de correr

- **Si H1 se cumple:** `rust-b4000-a1` es la candidata a valores por defecto (`budget: 4000`, `around: 1`). Antes de
  cambiarlos se corre la tienda (55 tareas, S, L y XXL) con ella; si allí no pierde aciertos contra la 0.2, pasa a ser
  la forma por defecto y el README lo dice con estos números.
- **Si H1 no se cumple:** los valores por defecto se quedan, `around` queda como opción, y el README dice que la mejora
  de las 135 no se confirmó.

## Cambios después de escribir esto

(ninguno)

## Resultado (3 de diciembre, después de correr; nada de lo de arriba se cambió)

Las 1.524 corridas terminaron sin errores y sin tocar el tope. Gasto: $8,44 ($6,13 de compilar las 254).

| condición | aciertos (IC 95 %) | arranque (tok) | costo por pregunta |
|---|---|---|---|
| Rein 0.2 (2.000) | 49,5 % (43,4–55,1) | 4.036 | $0,0013 |
| presupuesto 4.000, vecinos 1 | 52,9 % (47,6–58,4) | 7.033 | $0,0018 |

- **H1: no se cumple.** +3,4 puntos con p = 0,082, por encima del 0,05 fijado.
- Por clase (sin meta): varios documentos 52,1 % → 58,1 % (78 preguntas), aprendizaje con ejemplos 48,4 % → 55,9 %
  (31), un documento 47,5 % → 48,8 % (127), diálogo 48,9 % → 51,1 % (15), datos estructurados 77,8 % → 66,7 % (3).
- **Exploratorio, no preregistrado:** juntando estas 254 con las 135 de antes, 389 preguntas, +3,9 puntos con
  p = 0,010. Se informa porque las dos pruebas apuntan al mismo lado, pero no sustituye a la regla: cada prueba por
  separado quedó por encima de 0,05, y juntarlas se decidió después de ver los resultados.

**Decisión (la fijada):** H1 no se cumple, así que los valores por defecto se quedan, `around` queda como opción, y el
README dice que la mejora no se confirmó.
