# Rein en LongBench v2: cualquier contexto (preregistro)

Escrito el 3 de diciembre de 2026, antes de bajar los datos y antes de correr nada.

## Por qué

Rein se midió en una tienda (nuestro banco) y en memoria de conversaciones (LongMemEval, donde perdió contra el
historial completo). Falta saber cómo le va con cualquier contexto. LongBench v2 (Bai et al., 2024; Apache 2.0) trae
contextos reales de seis clases:

- un documento;
- varios documentos;
- aprendizaje con ejemplos largos;
- historial de diálogo;
- repositorio de código;
- datos estructurados.

Las preguntas son de opción múltiple (A a D), así que se califica sin juez.

## Datos

- **Archivo:** `data.json` de `zai-org/LongBench-v2`.
- **Longitud:** solo contextos cortos y medios (hasta unas 128.000 palabras), para que el contexto completo quepa en la ventana del modelo. Los largos quedan fuera.
- **Muestra estratificada,** por costo: 15 preguntas de cada una de las 6 clases, elegidas con una semilla fija antes de mirar las preguntas (si una clase tiene menos, entran todas). Son unas 90.
- **Prueba piloto:** una pregunta por clase, fuera de la muestra.

## Condiciones (Claude Haiku 5.5, esfuerzo `medium`)

La instrucción es la del paper para responder sin cadena de pensamiento: leer el texto, la pregunta y las cuatro
opciones, y responder «The correct answer is (X)».

- **todo:** el contexto completo.
- **rag:** los 8 pedazos más parecidos a la pregunta y sus opciones (BM25).
- **rein:** el motor con sus valores por defecto, en inglés. Rein trabaja con archivos y aquí cada contexto es un solo texto, así que se corta en partes de unos 10.000 caracteres, cada una como un archivo, y el compilador escribe la nota y las preguntas de cada parte. Antes de pensar se traen 8 pedazos, igual que rag, y está la herramienta `knowledge` para pedir más.

## Calificación

Se extrae la letra de la respuesta («The correct answer is (B)», o la primera letra entre paréntesis) y se compara con
la correcta. Una respuesta sin letra cuenta como error. El azar da 25 %.

## Hipótesis

- **H1:** rein no pierde contra todo por más de 5 puntos (pares por pregunta, prueba de signo).
- **H2:** rein acierta más que rag (prueba de signo).
- **H3:** rein lee antes de pensar menos del 10 % de lo que lee todo, y cuesta menos por pregunta, aun contando lo que cuesta compilar.

Además se informa por clase de contexto: es lo que responde la pregunta de fondo, si sirve para cualquier contexto.

## Lo que no se puede concluir

- Las cifras del paper usan otros modelos y, a veces, cadena de pensamiento. Se citan solo como referencia.
- Una muestra de unas 90 preguntas da intervalos anchos, de unos ±10 puntos.

## Presupuesto

Tope de $10 de los unos $20 que quedan de los $60.

## Cambios después de escribir esto

- **3 de diciembre, después de la prueba piloto (6 preguntas fuera de la muestra, $0,81) y antes de la muestra:** hay contextos completos de hasta 380.000 tokens ($0,19 la pregunta), y compilar cuesta unos $0,05 por pregunta. El tope sube de $10 a $14 para que las tres condiciones terminen. Nada más cambia. Una respuesta sin letra (Rein buscó, no encontró y no quiso adivinar) cuenta como error, como estaba escrito.

## Resultado (3 de diciembre, después de correr; nada de lo de arriba se cambió)

Las 90 preguntas, con las tres condiciones y sin errores.

| condición | aciertos (IC 95 %) | tokens antes de pensar | costo por pregunta |
|---|---|---|---|
| todo (contexto completo) | **61,1 %** (50,8–70,5) | 147.373 | $0,068 |
| rag | 56,7 % (46,4–66,4) | 7.534 | $0,001 |
| rein | 47,8 % (37,8–58,0) | 3.494 | $0,042 (responder $0,0025 + compilar $0,040) |

| clase de contexto | todo | rag | rein | rein contra todo |
|---|---|---|---|---|
| un documento | 66,7 % | 66,7 % | **86,7 %** | 4 a 1 |
| aprendizaje con ejemplos | 66,7 % | 60,0 % | 60,0 % | 2 a 3 |
| historial de diálogo | 73,3 % | 60,0 % | 53,3 % | 1 a 4 |
| repositorio de código | 46,7 % | 46,7 % | 33,3 % | 0 a 2 |
| varios documentos | 40,0 % | 46,7 % | 26,7 % | 0 a 2 |
| datos estructurados | 73,3 % | 60,0 % | **26,7 %** | 0 a 7 |

- **H1: no se cumple.** Rein pierde por 13,3 puntos contra el contexto completo: 7 a 19 en pares (p = 0,029).
- **H2: no se cumple.** Rein acierta menos que rag: 9 a 17 (p = 0,17, no significativo).
- **H3: se cumple.** Lee el 2,4 % de los tokens y cuesta $0,042 contra $0,068, compilación incluida.
- **Lectura:** Rein no sirve para cualquier contexto tal como está. Solo gana con un documento. Pierde fuerte en datos estructurados, donde el recorte de tablas (`trimTables`, medido en una tienda) esconde las filas que la pregunta necesita recorrer, y en varios documentos.
- **Corrección (mismo día, después de leer los contextos):** la causa escrita arriba está mal. En esos contextos no hay ninguna tabla con `|`, así que el recorte de tablas no tocó nada. La causa es el divisor de la 0.1: un JSON de una línea o un CSV quedaban como un solo pedazo cortado en 900 caracteres al mostrarlo, y el modelo nunca veía el 74 % del texto de datos estructurados. Ver PREREGISTRO-lb2-rein2.md.
- **8 respuestas de Rein no tienen letra:** buscó, no encontró y no quiso adivinar. Cuentan como error, como estaba escrito. Al azar habría acertado unas 2.
- **Gasto:** $6,48 en responder y $3,58 en compilar, con la prueba piloto incluida.
