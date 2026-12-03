# Rein 0.2: preregistro

Escrito el 3 de diciembre de 2026, después de LongBench v2 (PREREGISTRO-lb2.md) y antes de correr Rein 0.2. Quedan
unos $10 de los $60.

## Por qué hay una 0.2

LongBench v2 dejó a Rein 0.1 en 47,8 %, contra 61,1 % del contexto completo y 56,7 % de RAG. El usuario señaló que
Rein se hizo con sesgo. Leyendo el código aparecen sesgos concretos: todo se probó con una tienda de archivos markdown
que escribimos nosotros, y el motor daba por hecha esa forma.

- **El divisor escondía texto.** Suponía párrafos separados por línea en blanco y tablas con `|`. Un bloque sin esa
  forma, como un JSON de una línea, un CSV o código sin líneas en blanco, quedaba como un solo pedazo. Al mostrarlo se
  cortaba en 900 caracteres. Medido sin API sobre las 90 preguntas, el modelo nunca podía ver este porcentaje del texto:
  datos estructurados 74 %, código 23 %, diálogo 14 %, aprendizaje con ejemplos 4 %, varios documentos 3 %, un documento
  1 %. Es el mismo orden en que Rein perdió.
- **El recorte de tablas no fue la causa.** El resultado de LongBench culpó a `trimTables`, pero en esos contextos no
  hay ni una tabla con `|`: son CSV, columnas alineadas con espacios y JSON. Esa explicación estaba mal y se corrige.
- **Leer un archivo largo se negaba.** Con más de 6.000 caracteres, la herramienta respondía «es largo, usa contains».
  Cada parte de LongBench mide 10.000, así que el modelo nunca pudo leer una parte entera. Además, `contains` exigía todas
  las palabras a la vez.
- **Las palabras eran solo del alfabeto latino.** `[^a-z0-9]` borraba el chino, el ruso, el árabe, etc. Tampoco partía
  los nombres de código (`getUserName`).
- **El compilador hablaba de un negocio.** Las notas y las preguntas pedían «los archivos de un negocio» y «palabras de
  cliente».
- **Un número fijo de pedazos (5, u 8 en LongBench), sin mirar su tamaño ni el del contexto.** Un contexto pequeño se
  leía en pedazos aunque cupiera entero.

## Qué cambia en la 0.2 (escrito antes de correr)

Cada cambio responde a un principio que no depende de LongBench:

1. **Ningún pedazo se corta al mostrarlo.** Todo pedazo mide como máximo unos 900 caracteres, sea cual sea la forma del
   texto. Las filas (markdown, CSV, TSV, columnas con espacios) van en tramos que repiten el encabezado. Las líneas
   (código, diálogo, registros) van en tramos de líneas enteras. La prosa va en frases. Lo que sigue siendo largo se
   corta en la última coma, llave o espacio antes del límite.
2. **Un presupuesto de tokens en lugar de un número de pedazos.** El valor por defecto es `budget: 2000`, elegido antes
   de mirar respuestas: es lo que ocupaban los 8 pedazos de 900 caracteres de la 0.1 (unos 7.200 caracteres). Se toman
   los pedazos mejor puntuados que caben.
3. **Leer todo cuando cabe.** Si todo el almacén cuesta menos que el presupuesto, se lee entero. Leer todo nunca pierde
   contra leer una parte cuando cuesta lo mismo.
4. **Leer nunca se niega.** Un archivo largo se lee por páginas (`page`). `contains` ordena las partes del archivo por
   parecido en vez de exigir todas las palabras.
5. **Las tablas no se recortan por defecto.** Recortar supone que la pregunta busca una fila, y una pregunta que cuenta o
   compara necesita todas. La opción sigue existiendo.
6. **Palabras de cualquier alfabeto.** Chino, japonés, coreano y tailandés se leen en pares de caracteres. Los nombres de
   código se parten donde cambia la mayúscula.
7. **El compilador habla de documentos**, no de un negocio ni de clientes.
8. **Los pedazos de un archivo se muestran en el orden del archivo.**

No cambia: la búsqueda sigue siendo BM25 sin embeddings, la herramienta sigue siendo una (`knowledge`), y las reglas y
la memoria siguen igual. Nada de esto ataca juntar información de muchas sesiones (LongMemEval).

Lo que no es independiente: estos cambios se escribieron después de ver el resultado de LongBench por clase de
contexto (no pregunta por pregunta). Por eso la medida que cuenta es la B, con preguntas que nadie ha corrido.

## Cómo se mide

La línea base de RAG queda congelada: usa el divisor de la 0.1 (`lb2/chunk-v1.mjs`), igual que en la primera corrida.
Rein 0.1 vive en el commit `a48468f`, y sus 90 respuestas se reusan sin volver a correr.

- **A. Las mismas 90 preguntas** (`lb2/runs`): solo `rein2`. El contexto completo, RAG y Rein 0.1 se reusan.
- **B. 45 preguntas nuevas** (`lb2/runs-fresh`, `lb2/sample-fresh.json`): la misma regla con otra semilla, sobre lo
  que la muestra y la prueba piloto no tomaron. Son 8 por clase de contexto, salvo código, que tiene 5 libres. Se corren
  `rein2` y `rag`. El contexto completo no se corre aquí por dinero (unos $3).
- **C. La tienda** (`runs/v7-haiku`): `rein-2` en las 55 tareas, tamaños S, L y XXL, 3 repeticiones, solo Haiku 5.5.
  Se empareja con horse-6 y RAG de la v6 por tarea, tamaño y repetición.
- **Antes:** las 6 preguntas piloto con `rein2`, para encontrar fallos de código.
- **Tope:** piloto $0,30, C $1, B $2,50, A $4,50. Total $8,30.

## Hipótesis

- **H1 (B, la que cuenta):** en preguntas nuevas, Rein 0.2 no pierde contra RAG (prueba de signo, p ≥ 0,05 en su
  contra) y arranca con menos tokens que RAG.
- **H2 (A):** Rein 0.2 le gana a Rein 0.1 en las mismas 90 (prueba de signo, p < 0,05). No es independiente: se
  reporta, pero sola no sostiene nada.
- **H3 (A):** contra el contexto completo no hay meta. Se reporta la diferencia y los pares.
- **H4 (C):** en la tienda, Rein 0.2 no pierde aciertos contra horse-6 (prueba de signo, p ≥ 0,05 en su contra). Se
  reportan el arranque y el costo frío contra RAG por tamaño. Se espera que arranque con más tokens que horse-6, porque
  el presupuesto es mayor que 5 pedazos.

**Decisión fijada antes de correr:**
- Si H1 y H4 se cumplen, la 0.2 queda como la forma por defecto.
- Si H1 se cumple y H4 no, la 0.2 queda por defecto igual (es la general), y el README dice qué opciones devuelven a
  horse-6 en la tienda.
- Si H1 no se cumple, los arreglos 1, 4 y 6 quedan, porque son errores, no apuestas. El README dice que no está
  respaldado.

## Cambios después de escribir esto

(ninguno)

## Resultado (3 de diciembre, después de correr; nada de lo de arriba se cambió)

Todas las corridas terminaron, sin errores y dentro de los topes. Gasto: piloto $0,30, tienda $0,51 (con compilar),
preguntas nuevas $1,92, las 90 de siempre $3,12. Total $5,85.

**B. 45 preguntas nuevas (la que cuenta)**

| condición | aciertos (IC 95 %) | arranque (tok) | costo por pregunta |
|---|---|---|---|
| RAG | 53,3 % (39,1–67,1) | 8.305 | $0,0013 |
| Rein 0.2 | 55,6 % (41,2–69,1) | 4.340 | $0,042 (compilar $0,039) |

- **H1: se cumple.** Rein 0.2 no pierde contra RAG: gana 8, pierde 7 (p = 1). Arranca con 0,52× los tokens de RAG.
  Con 45 preguntas el intervalo es ancho: es un empate, no una victoria.
- Por clase (Rein contra RAG): diálogo 3 a 0, un documento 2 a 0, aprendizaje con ejemplos 2 a 2, código 0 a 1, datos
  estructurados 0 a 1, varios documentos 1 a 3.

**A. Las mismas 90 (no independiente)**

| condición | aciertos (IC 95 %) | arranque (tok) | costo por pregunta |
|---|---|---|---|
| contexto completo | 61,1 % (50,8–70,5) | 147.373 | $0,068 |
| RAG | 56,7 % (46,4–66,4) | 7.534 | $0,001 |
| Rein 0.1 | 47,8 % (37,8–58,0) | 3.494 | $0,042 |
| Rein 0.2 | **64,4 %** (54,1–73,6) | 4.165 | $0,038 |

- **H2: se cumple.** Rein 0.2 le gana a Rein 0.1: 19 a 4 (p = 0,0026).
- **H3 (sin meta):** contra el contexto completo, 7 a 4 (p = 0,55): no hay diferencia significativa, leyendo el 2,8 % de
  los tokens. Contra RAG, 15 a 8 (p = 0,21).
- Por clase: datos estructurados pasa de 26,7 % a 73,3 %, igual al contexto completo. Código de 33,3 % a 46,7 %. Diálogo
  de 53,3 % a 80,0 %. Varios documentos sigue mal: 33,3 %, contra 40,0 % del contexto completo y 46,7 % de RAG.
- Respuestas sin letra: 2, contra 8 de la 0.1.

**C. La tienda (Haiku 5.5, 495 corridas)**

- **H4: se cumple.** Contra horse-6: 4 a 3 en las 55 tareas (p = 1), 3 a 0 en las 10 nuevas (p = 0,25). Aciertos 99,4 %
  (horse-6 99,2 %). Ya no falla «¿qué tipos de pintura venden?», que horse-6 fallaba porque recortaba la tabla.
- **Lee más, como se esperaba, y más de lo estimado:** 1,57–1,61× el arranque de RAG (horse-6: 0,85–0,95×), con
  costo frío 1,41–1,44× RAG. El presupuesto de 2.000 se calcula con 4 caracteres por token, y en español con tablas y
  números cada token lleva menos caracteres: en la tienda, los pedazos ocupan unos 3.000 tokens reales.
- Contra RAG sigue ganando: 51 a 3 (p < 0,001).

**Decisión (la fijada):** H1 y H4 se cumplen, así que la 0.2 queda como la forma por defecto. La tesis 5 del README
(«lee menos que RAG») vale para la forma horse-6, que sigue disponible con opciones, y no para los valores por defecto
de la 0.2.

**Lo que queda abierto:** varios documentos (Rein pierde contra RAG en las dos tandas), la estimación de tokens, el
contexto completo en preguntas nuevas (no se corrió), y LongMemEval con la 0.2 (no se corrió).
