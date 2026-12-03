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
