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
