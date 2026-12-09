# Rein en LongMemEval, segunda vuelta: preregistro

Escrito el 8 de diciembre de 2026, después de la medición gratuita (sin modelo) y antes de cualquier llamada pagada.

## Por qué

En la primera vuelta (`PREREGISTRO-lme.md`, 3 de diciembre), Rein acertó el 72,5 % y el historial completo el 85,8 %.
Rein leía 2.684 tokens antes de pensar, y el historial completo, 167.155. Además, aquel Rein compilaba cada sesión con
un modelo, y la nube vende Rein sin compilar. Esta vuelta prueba cuatro cambios en los que ningún modelo escribe nada
al guardar. Las cifras se usan para decidir precios y para tener un benchmark reciente contra mem0.

## Datos

Las mismas 120 preguntas de `lme/sample.json`: la misma semilla y los mismos 20 por tipo. Son las del mismo
`longmemeval_s_cleaned.json`. El historial completo no se vuelve a correr: su resultado del 3 de diciembre usa el mismo
modelo, el mismo juez y las mismas instrucciones.

## Los cambios (todos en `lme/v2.mjs`, del lado del banco; el motor no se toca)

1. **Presupuesto:** unos 7.000 tokens en vez de 8 pedazos (~1.500).
2. **Pedazos de un turno:** cada mensaje es un pedazo. Una respuesta larga del asistente se corta en partes, y cada parte empieza con lo que se preguntó. Los pedazos se muestran por sesión, de la más vieja a la más nueva, bajo la fecha de su sesión.
3. **Palabras base y nombres:** BM25 sobre lemas. Hay una lista corta de verbos irregulares, y las terminaciones -ing, -ed y -ied se recortan, igual que la «e» muda. Además, la puntuación sube cuando el pedazo trae los nombres propios o las frases entre comillas de la pregunta.
4. **Recencia:** la puntuación sube con el lugar de la sesión en el tiempo. A eso se suma una línea en la instrucción: si el historial da valores distintos para lo mismo, vale el más reciente, salvo que la pregunta pida otro momento.

## Ajuste (gratis, sin modelo, en las 374 preguntas que no están en la muestra ni en el piloto)

La medida gratuita es la **evidencia que llega**: de los turnos que el dataset marca con `has_answer`, la parte que
aparece en el primer mensaje. Para las preguntas de actualización se mide además si llegó la evidencia de la sesión
más reciente. Con eso se fijaron los dos pesos y quedaron congelados en `TUNED` antes de mirar la muestra:

- **Peso de los nombres: 0,25.** Da la mejor evidencia que llega: 79,9 %, contra 78,9 % sin nombres. Con 0,5, 1 y 2 baja.
- **Peso de la recencia: 0,5.** Con él llega la última evidencia de actualización el 96,2 % de las veces, contra 94,2 %. La evidencia total pierde solo 0,4 puntos. Con 1 pierde 1 punto sin ganar nada más.

| condición | evidencia que llega (374 de ajuste) | en la muestra (120) | tokens del primer mensaje |
|---|---|---|---|
| bare: el motor sin compilar, 8 pedazos (lo que vende la nube) | 77,9 % | 75,5 % | ~1.480 |
| budget: el motor, 7.000 tokens | 93,3 % | 87,3 % | ~7.200 |
| turns: solo el cambio 2 | 82,5 % | 80,0 % | ~2.100 |
| lemma: solo el cambio 3 | 79,9 % | 75,6 % | ~1.460 |
| recent: solo el cambio 4 | 77,2 % | 74,4 % | ~1.450 |
| all: los cuatro, 7.000 tokens | 93,1 % | 90,7 % | ~7.150 |
| all15k: los cuatro, 15.000 tokens | 96,2 % | 95,2 % | ~15.100 |

La conclusión es que el presupuesto pesa más que todo lo demás junto. Los otros tres cambios valen, cada uno, entre
1 y 5 puntos a presupuesto chico, y casi nada a 7.000 tokens.

## Condiciones pagadas

Son 4 de las 8, por el presupuesto: **bare**, **budget**, **all** y **all15k**. Todas usan Claude Haiku 5.5 con
esfuerzo `medium`, la herramienta `knowledge` para pedir más y hasta 8 vueltas. Las otras 4 quedan solo con la medida
gratuita.

## Calificación

Igual que en la primera vuelta: las instrucciones oficiales de `evaluate_qa.py`, copiadas al pie de la letra, con Claude
Opus 5.5 como juez.

## Hipótesis

- **H1:** all15k no queda más de 3 puntos por debajo del historial completo (85,8 %), leyendo menos del 10 % de sus tokens (prueba de signo en pares).
- **H2:** all acierta al menos 8 puntos más que bare (prueba de signo).
- **H3:** all acierta más que budget. Es exploratoria: la medida gratuita dice que los cambios 2 a 4 suman poco a 7.000 tokens.
- **H4:** el costo por pregunta de all15k, sumando responder y nada de compilar, es menor que la décima parte del historial completo ($0,084).

## mem0 (pendiente de una clave)

La misma muestra irá a la plataforma de mem0, en su plan gratuito: cada sesión se agrega con su fecha y la pregunta se
busca ahí. Responde el mismo Haiku con la misma instrucción, y juzga el mismo Opus. Su extracción con modelo corre del
lado de mem0, y eso es justamente lo que cobra. Hace falta una clave de mem0 creada por nosotros. Sin ella, esta parte
no corre.

## Lo que no se puede concluir

- `bare` es el puerto en JS del motor que vive en el banco (`engine-js`), no el motor en Rust de la nube. Se parecen, pero no son el mismo código.
- Se ajustaron dos pesos con datos del mismo benchmark, aunque fuera de la muestra. Una cifra en otro benchmark puede salir más baja.
- 120 preguntas no son las 500, y el juez no es GPT-4o. Las cifras publicadas por otros se citan, no se comparan de frente.

## Presupuesto

Hay $10 en total para pruebas con Anthropic. Esta vuelta tiene un tope de **$3**: unos $0,35 por condición a 2.000
tokens, $0,55 a 7.000 y $0,80 a 15.000, juez incluido. Antes va el piloto con las 6 preguntas fuera de la muestra
(unos $0,10, dentro del tope). Lo que sobre queda para mem0 (unos $0,50) y para repetir lo que falle.

## Cambios después de escribir esto

- **8 de diciembre, antes de cualquier llamada pagada:** el extractor de nombres juntaba dos nombres en uno. Por ejemplo, de una pregunta sacaba «museum of modern art moma and the ancient civilizations». Se corrigió: lo que va entre comillas o entre paréntesis es un nombre aparte, y una corrida no termina en «of», «the» ni «and». Se repitió el ajuste y 0,25 siguió siendo el mejor peso. Las cifras de arriba ya son las corregidas: lemma pasó de 80,0 % a 79,9 %, y all y all15k quedaron iguales.

## Resultado (8 de diciembre, después de correr; nada de lo de arriba se cambió)

El piloto (6 preguntas por 4 condiciones) costó $0,07 y salió 24 de 24. La muestra corrió completa: 480 respuestas, sin
errores, por $1,64 ($0,84 en respuestas y $0,80 en juez). El historial completo es el del 3 de diciembre.

| condición | aciertos (IC 95 %) | tokens antes de pensar | parte del historial | costo por pregunta |
|---|---|---|---|---|
| todo (historial completo) | 85,8 % (78,5–91,0) | 167.155 | 100 % | $0,0843 |
| bare (lo que vende la nube) | 80,8 % (72,9–86,9) | 2.515 | 1,5 % | $0,0006 |
| budget (el motor, 7.000) | 84,2 % (76,6–89,6) | 10.362 | 6,2 % | $0,0017 |
| all (los 4 cambios, 7.000) | **86,7 %** (79,4–91,6) | 10.357 | 6,2 % | $0,0016 |
| all15k (los 4 cambios, 15.000) | 86,7 % (79,4–91,6) | 21.249 | 12,7 % | $0,0030 |

| tipo | todo | bare | budget | all | all15k |
|---|---|---|---|---|---|
| knowledge-update | 95 | 85 | 95 | 100 | 100 |
| multi-session | 70 | 50 | 65 | 55 | 65 |
| single-session-assistant | 100 | 100 | 100 | 100 | 100 |
| single-session-preference | 65 | 70 | 65 | 75 | 70 |
| single-session-user | 95 | 95 | 95 | 95 | 95 |
| temporal-reasoning | 90 | 85 | 85 | 95 | 90 |

- **H1, cumplida a medias:** all15k acierta 0,8 puntos más que el historial completo (gana 4, pierde 3, p = 1). Pero lee el 12,7 % de los tokens, no menos del 10 %. El presupuesto se fijó en la unidad del motor (caracteres / 4), y la API cuenta unos 1,4 tokens por cada una de esas unidades. all, que no era la condición de H1, cumple las dos cosas: 86,7 % leyendo el 6,2 %.
- **H2, no cumplida:** all supera a bare por 5,8 puntos, no por 8 (gana 9, pierde 2, p = 0,065).
- **H3, sin evidencia:** all supera a budget por 2,5 puntos (gana 7, pierde 4, p = 0,55).
- **H4, cumplida:** all15k cuesta $0,0030 por pregunta, 28 veces menos que el historial completo. all cuesta $0,0016, 53 veces menos.
- **Fuera de las hipótesis:** bare, sin compilar, acierta el 80,8 %. El Rein compilado de la primera vuelta acertó el 72,5 % con las mismas preguntas. Esta muestra no separa si la diferencia viene de las notas compiladas o de la variación entre corridas.
- **Las fallas que quedan ya no son de recuperación.** En all15k, 14 de las 16 fallas tenían toda la evidencia marcada en el primer mensaje. Las de preferencia son negativas a recomendar («el historial no lo dice»), empujadas por la instrucción común «si no está, di que no sabes». Las de varias sesiones son errores al contar o sumar.

### mem0, por otro camino (8 de diciembre)

En vez de pasar la muestra por la plataforma de mem0, se recalificaron con nuestro juez y las instrucciones oficiales
las 500 respuestas que mem0 publica en `mem0ai/memory-benchmarks` (Apache-2.0, commit `4b61c5d`, archivo
`results/platform/longmemeval_results.json`). En ese archivo responde GPT-5 con 200 recuerdos, y juzga GPT-5 con una
instrucción propia y más permisiva. Se hace con `lme/regrade-mem0.mjs` y costó $0,67.

| | 500 preguntas | las 120 de la muestra |
|---|---|---|
| mem0 con su juez | 93,4 % | 93,3 % |
| mem0 con el juez oficial | **91,6 %** | **88,3 %** |
| all (Rein, Haiku, 7.000 tokens) | - | 86,7 % |
| todo (historial completo, Haiku) | - | 85,8 % |

- Su juez aprueba 9 respuestas que el oficial rechaza, y ninguna al revés. Casi toda la diferencia está en preferencias: 96,7 % con su juez y 73,3 % con el oficial.
- En las mismas 120 preguntas y con el mismo juez, all contra mem0: gana 7, pierde 9 (p ≈ 0,8). No hay diferencia que esta muestra pueda ver.
- Lo que no se puede separar: en mem0 responde GPT-5 y en Rein, Haiku 5.5. mem0 además usa un modelo al guardar, y Rein no.

Gasto total de esta vuelta: $2,38 (piloto $0,07, muestra $1,64, recalificar a mem0 $0,67).

## Tercera fase: las cifras para publicar (escrito el 8 de diciembre, antes de correrla)

El usuario aprobó gastar los $7,62 que quedan de los $10. El orden es por importancia para la página, y cada paso tiene su
tope. Si la cuenta se queda sin saldo, lo que no corrió se dice.

1. **budget en las 500** (tope $2). Es la cifra principal, porque budget no tiene nada ajustado al benchmark: es el motor tal cual, con un solo número de presupuesto. Se pone al lado de mem0 con el juez oficial (91,6 % en las 500). Las 120 ya corridas se reutilizan, porque son la misma condición y el mismo código.
2. **all respondiendo con Sonnet 5.5 en las 120** (tope $4,60). Así responde de los dos lados un modelo de gama alta: mem0 usa GPT-5. Se mantiene el esfuerzo `medium`. Si el modelo se niega a responder, cuenta como error, sin pasar a otro modelo.
3. **all en las 500** (tope $1,50). Se publica marcada: sus dos pesos se fijaron con 374 de estas 500 preguntas.
4. **Con lo que sobre, un segundo juez** (Sonnet 5.5) sobre las respuestas de budget, para medir cuánto coinciden los dos jueces.

Lo que se espera, para no leer los resultados a conveniencia:

- **P1:** budget en las 500 queda dentro del intervalo de las 120 (76,6–89,6 %).
- **P2:** all con Sonnet no queda más de 3 puntos debajo de mem0 en las mismas 120 (88,3 %, prueba de signo).
- **P3:** el segundo juez coincide con Opus en al menos el 90 % de las respuestas.

### Resultado de la tercera fase (8 de diciembre; nada de lo de arriba se cambió)

Las cuatro corridas terminaron sin errores y sin rechazos del modelo. La tabla completa está en `lme/results-v2.md`,
generada por `lme/table-public.mjs`.

| sistema | responde | 500 preguntas | 120 de la muestra |
|---|---|---|---|
| re1n, motor tal cual (budget) | Haiku 5.5 | **87,6 %** (84,4–90,2) | 84,2 % |
| re1n con ajustes (all) | Haiku 5.5 | 89,6 % (86,6–92,0) | 86,7 % |
| re1n con ajustes (all) | Sonnet 5.5 | - | **92,5 %** (86,4–96,0) |
| mem0, plataforma | GPT-5 | 91,6 % (88,8–93,7) | 88,3 % |
| historial completo | Haiku 5.5 | - | 85,8 % |

- **P1, cumplida:** budget en las 500 da 87,6 %, dentro del intervalo de las 120.
- **P2, cumplida:** all con Sonnet supera a mem0 en las mismas 120 por 4,2 puntos (gana 9, pierde 4, p = 0,27). La muestra no alcanza para decir que es mejor; solo que no es peor.
- **P3, cumplida:** el segundo juez coincide con Opus en el 97,6 % de las respuestas de budget (kappa 0,90) y en el 95,4 % de las de mem0 (kappa 0,74). Con Sonnet de juez, budget da 86,0 % y mem0, 89,0 %: la diferencia entre los dos se mantiene.
- **Con Haiku, mem0 sigue arriba en las 500:** budget pierde contra mem0 (gana 16, pierde 36, p = 0,008). all, también con Haiku, queda 2 puntos debajo (gana 22, pierde 32, p = 0,22). En los dos casos, en mem0 responde GPT-5.
- **Por tipo, en las 500:** all supera a mem0 en actualizaciones (98,7 contra 96,2) y en preferencias (80,0 contra 73,3). Queda debajo en varias sesiones (75,9 contra 85,7).

Gasto total de la segunda vuelta: **$9,89** de los $10:

| paso | costo |
|---|---|
| piloto | $0,07 |
| muestra | $1,64 |
| recalificar a mem0 | $0,67 |
| budget en las 500 | $1,13 |
| piloto con Sonnet | $0,18 |
| all con Sonnet | $4,24 |
| all en las 500 | $1,12 |
| segundo juez | $0,84 |

Estimé $4,40 para el paso con Sonnet y costó $4,24: el piloto de Sonnet sirvió para no pasarse.
