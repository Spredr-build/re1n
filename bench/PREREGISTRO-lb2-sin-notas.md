# Sin notas: preregistro

Escrito el 3 de diciembre de 2026, antes de correr. Pregunta práctica de la integración con spredr: el agente no tiene
la clave del proveedor, así que las notas y preguntas que Rein escribe al compilar costarían llamadas al modelo de su
dueño. Si Rein acierta lo mismo sin ellas, el agente compila sin modelo, en milisegundos, y sin costo.

## Qué se corre

Las 135 preguntas de LongBench v2 (las 90 y las 45 nuevas), Haiku 5.5, la plantilla del paper, a través de `rein serve`
(Rust), **3 corridas por pregunta**:

| condición | qué es |
|---|---|
| `rust-nn` | Rein 0.2 (2.000) con el mismo store, notas y preguntas en blanco |
| `rust-b4000-a1-nn` | 4.000 con vecinos, notas y preguntas en blanco |

Se comparan con `rust` y `rust-b4000-a1`, que ya tienen 3 corridas en las mismas preguntas. Tope: $2,50.

## Cómo se mide

`lb2/analyze-reps.mjs`, en pares por pregunta, prueba de permutación de signos.

## Hipótesis y decisión fijada antes de correr

- **H1:** sin notas no pierde más de 3 puntos frente a con notas (en cada uno de los dos pares). Se decide por el
  intervalo: si el límite inferior de la diferencia por remuestreo queda por encima de −5 puntos y la media por encima de
  −3, las notas no son necesarias para la integración.
- Si H1 se cumple: el agente de spredr compila sin modelo (fase 0 sin gasto ni clave). Las notas quedan como mejora
  opcional, compilada aparte si un día se mide que aportan.
- Si no se cumple: las notas se compilan con el modelo del dueño a través de `ctx.model`, una vez por archivo cambiado.

## Cambios después de escribir esto

(ninguno)
