# Indexar más rápido: preregistro

Escrito el 3 de diciembre de 2026, antes de tocar el código. `bench/latency` midió que indexar no es más rápido en Rust
(0,7 a 1,2 veces lo que tarda JavaScript, 38 ms el store XXL). Medido por partes en el XXL: sacar las palabras
(`words`) son 21,5 ms de los 27,5 del índice BM25; en JavaScript, 14,8 de 24,4.

## La tesis

Rust indexa al menos 2 veces más rápido que JavaScript, en la mediana, en los seis grupos de `bench/latency`, con la
misma salida.

## Las reglas

- **Misma salida:** el test de paridad con el conjunto del repositorio y con el grande (654 contextos,
  `REIN_PARITY=<archivo>`) tiene que pasar entero, y los 25 tests también. Un cambio que altere una palabra, un pedazo
  o un puntaje se descarta, aunque sea más rápido.
- **Sin librerías nuevas:** las mismas que ya usamos (`regex`, `unicode-normalization`). Se cambia cómo se usan.
- **Medida:** `bench/latency` igual que antes, 15 repeticiones, Rust y JavaScript uno detrás del otro, con la carga de
  la máquina anotada. Se reportan los seis grupos aunque alguno no llegue.
- **También se reporta** armar el contexto y la herramienta: no pueden empeorar más de un 10 % en la mediana.

## Cambios después de escribir esto

(ninguno)

## Resultado (3 de diciembre, después de medir; nada de lo de arriba se cambió)

Dos cambios: `words` en una sola pasada que normaliza solo los tramos con caracteres que no son ASCII, y un índice que
guarda cada palabra una vez y trabaja con su número (el diccionario de términos de Lucene y Tantivy). La salida es la
misma: 86.098 textos del conjunto grande dan las mismas palabras, y el test de paridad pasa con los 654 contextos y con
los 25 tests. Carga de la máquina: 2,2 al empezar, 3,8 al terminar. Resultados en `after-a/`.

Mediana de indexar, en ms:

| grupo | Rust antes | Rust ahora | JavaScript | JS ÷ Rust |
|---|---|---|---|---|
| store S | 0,86 | 0,38 | 0,65 | 1,72× |
| store L | 5,45 | 2,26 | 4,50 | 1,99× |
| store XXL | 38,2 | 14,0 | 31,9 | 2,27× |
| LongBench v2, menos de 150 KB | 6,33 | 2,62 | 7,27 | 2,78× |
| LongBench v2, 150 a 400 KB | 19,3 | 8,04 | 20,5 | 2,55× |
| LongBench v2, más de 400 KB | 39,7 | 17,4 | 34,3 | 1,97× |

- **La tesis no se cumple por la letra:** pedía 2× en los seis grupos y tres quedan en 1,72, 1,99 y 1,97. Rust pasó de
  ser más lento que JavaScript a ser 1,7 a 2,8 veces más rápido.
- **Armar el contexto y la herramienta no empeoraron, mejoraron:** el contexto pasa a 3,2–3,7× JavaScript (antes
  1,3–1,8×) y la herramienta a 1,7–3,1×. El mismo diccionario de términos acelera la búsqueda.
- Lo siguiente es no indexar al arrancar: guardar el índice al compilar (preregistro aparte).
