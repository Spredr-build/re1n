# Abrir el índice en vez de indexar: preregistro

Escrito el 3 de diciembre de 2026, después de escribir el código y antes de medirlo en `bench/latency`. Solo se midió
una vez, en el store XXL, para elegir el formato: leer el índice de JSON tardó 1,9 ms; construirlo, 9,9 ms.

## Qué cambia

`rein compile` escribe `index.json` junto a `store.json`: los pedazos, lo que cuesta cada uno y la búsqueda ya
construida. `rein context`, `serve` y `mcp` lo leen en vez de indexar. Es el patrón de Lucene y Tantivy, que escriben
sus segmentos una vez y los abren sin volver a indexar. El índice dice de qué store y de qué versión de Rein salió; si
no coincide, se construye de nuevo. `store.json` no cambia, así que sigue siendo igual al del motor de JavaScript. Sin
librerías nuevas: el JSON que ya usamos.

## La tesis

Abrir un índice guardado es al menos 3 veces más rápido que indexar, en la mediana, en los seis grupos, y Rein responde
lo mismo.

## Las reglas

- Misma salida: los 26 tests, la paridad grande (654 contextos) y un test que compara el contexto de un índice leído
  con el de uno construido.
- Medida: `bench/latency` con la operación `open` (leer el JSON del índice y armar Rein), 15 repeticiones, la carga
  anotada. Se compara contra `index` en Rust y contra indexar en JavaScript.

## Cambios después de escribir esto

(ninguno)

## Resultado (3 de diciembre, después de medir; nada de lo de arriba se cambió)

Carga de la máquina: 3,1 al empezar, 4,0 al terminar. Resultados en `after-b/`. Mediana, en ms:

| grupo | indexar (Rust) | abrir (Rust) | indexar ÷ abrir | indexar en JavaScript ÷ abrir |
|---|---|---|---|---|
| store S | 0,37 | 0,09 | 4,0× | 7,6× |
| store L | 2,21 | 0,36 | 6,1× | 11,8× |
| store XXL | 13,65 | 1,77 | 7,7× | 19,5× |
| LongBench v2, menos de 150 KB | 2,46 | 0,39 | 6,4× | 18,2× |
| LongBench v2, 150 a 400 KB | 7,91 | 1,08 | 7,3× | 20,2× |
| LongBench v2, más de 400 KB | 17,09 | 2,11 | 8,1× | 16,5× |

- **La tesis se cumple:** abrir es entre 4,0 y 8,1 veces más rápido que indexar en los seis grupos (la meta era 3×).
- **Misma salida:** 26 tests, la paridad grande y un test que compara el contexto de un índice leído con uno construido.
- **De punta a punta,** con el binario real: `rein context` sobre el store XXL tarda 7,0 ms de mediana con `index.json` y
  19,1 ms sin él (40 arranques de cada uno, mientras corría esta medida, así que con la máquina ocupada para los dos).
- **El costo:** `index.json` pesa 1,1 MB con el store XXL, el doble que `store.json`, porque guarda los pedazos y la
  búsqueda ya armada.

## Con el modelo (LongBench v2, Haiku 5.5, $0,38)

Las 135 preguntas de LongBench v2 corrieron a través del binario real: `rein compile` de Rust escribió el índice de cada
contexto (sin clave, con los stores que la 0.2 compiló), y Haiku respondió hablando con `rein serve`, que leyó ese
índice y respondió las llamadas a la herramienta. Condición `rust` en `bench/lb2/run-lb2.mjs`.

- **El modelo vio lo mismo.** En las 45 preguntas nuevas, el contexto de `rein serve` es igual al del motor de
  JavaScript salvo que los archivos se llaman `part-001.md` en vez de `part-001` (el CLI lee archivos `.md`).
- **Los aciertos:** 45 nuevas, Rust 51,1 % contra 55,6 % de la corrida de la 0.2 (4 a 6, p = 0,75); las 90, 60,0 %
  contra 64,4 % (3 a 7, p = 0,34).
- **Eso es el ruido del modelo, no Rust.** La misma 0.2 en JavaScript, corrida otra vez sobre las 45 (`rein2again`),
  sacó 51,1 %: contra su propia primera corrida, 2 a 4. Rust contra esa segunda corrida: 2 a 2 (p = 1). Con el mismo
  contexto, Haiku cambia de respuesta en unas 6 de 45 preguntas de una corrida a otra.
