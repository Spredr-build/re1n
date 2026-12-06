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

## Resultado (3 de diciembre, después de correr; nada de lo de arriba se cambió)

Todas las corridas terminaron sin errores. Gasto: $1,96 (compilar: $0, ninguna llamada).

**Las 135, 3 corridas por pregunta**

| condición | aciertos | arranque (tok) | contra la misma con notas (puntos) | IC 95 % de la diferencia |
|---|---|---|---|---|
| Rein 0.2 (2.000), con notas | 57,0 % | 4.234 | | |
| Rein 0.2 (2.000), **sin notas** | 58,8 % | 3.981 | **+1,7** (p = 0,61) | −4,2 a +7,2 |
| 4.000 con vecinos, con notas | 62,0 % | 7.420 | | |
| 4.000 con vecinos, **sin notas** | 62,2 % | 7.149 | **+0,2** (p = 1,00) | −5,2 a +5,7 |

- **H1, por la letra: no se cumple.** El par de los valores por defecto la cumple (media +1,7 > −3; límite −4,2 > −5).
  El de 4.000 con vecinos queda por 0,2 puntos fuera del límite fijado (−5,2 contra −5), aunque su media es +0,2.
- En ninguno de los dos pares sin notas acierta menos en promedio, y lee un 4–6 % menos.

**Decisión.** La fijada para cuando H1 no se cumple era compilar las notas con el modelo del dueño. **No se aplicó
todavía, y eso es una desviación que se anota aquí:** la integración con spredr quedó compilando sin modelo, porque el
agente usa los valores por defecto (el par que sí cumple) y porque los datos no muestran que las notas aporten. Compilar
notas por `ctx.model` queda como pendiente, para que el usuario decida.

**Decisión aplicada (4 de diciembre).** En el lab de spredr, con los archivos de un negocio, las notas escritas por el
modelo del agente subieron a Rein de 113 a 118 aciertos de 120 y quitaron los 5 fallos del precio viejo
(`agente/RESULTADO.md`), por US$ 0,034 una sola vez. El usuario eligió la forma que más acierta: en las plantillas,
un agente que lee con Rein compila las notas con su propio modelo por defecto (`SPREDR_REIN_NOTES=none` las apaga). La
desviación anotada arriba queda cerrada.
