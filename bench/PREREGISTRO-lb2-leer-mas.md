# Leer más, y con vecinos: preregistro

Escrito el 3 de diciembre de 2026, antes de correr. Responde a la pregunta de cómo acertar más, con patrones que ya usa
RAG (`ESTADO-DEL-ARTE.md`, sección «Lo que hace RAG para acertar»), sin inventar.

## Por qué estos dos

- **Leer más.** En LongBench v2, RAG con pedazos grandes (unos 8.000 tokens al arrancar) le gana a RAG con pedazos
  chicos (unos 2.900) por 18 a 10, con la misma búsqueda (`PREREGISTRO-lb2-rag2.md`). Rein lee unos 4.000 tokens.
  Nunca se barrió su presupuesto.
- **Pedazo chico para buscar, grande para leer** (small-to-big, parent document, sentence window). La opción nueva
  `around` hace que cada pedazo que encuentra la búsqueda llegue con sus vecinos del mismo archivo, mientras quepan en
  el presupuesto. La búsqueda sigue siendo la misma; cambia lo que el modelo lee alrededor.

Lo que no es independiente: la idea de leer más sale de los resultados de RAG en estas mismas preguntas, no de los de
Rein. Ninguna de las opciones se ajustó mirando respuestas.

## Qué se corre

Todo a través de `rein serve` (Rust), con los stores que la 0.2 compiló (compilar cuesta $0), Haiku 5.5, la plantilla
del paper. Las 135 preguntas (las 90 y las 45 nuevas), **3 corridas por pregunta y condición**, porque el modelo cambia
unas 6 de 45 respuestas entre corridas con la misma entrada.

| condición | qué es | corridas nuevas |
|---|---|---|
| `rust` | Rein 0.2 como está: 2.000, sin vecinos | 2 (la 1.ª ya existe) |
| `rust-b4000-a1` | presupuesto 4.000, un vecino de cada lado | 3 |
| `rust-b8000-a1` | presupuesto 8.000, un vecino de cada lado | 3 |
| `rag` | RAG con el divisor viejo, el más fuerte | 2 (la 1.ª ya existe) |

El presupuesto está en las unidades de Rein (4 caracteres por token); los tokens reales se reportan. Tope: $3,50.

## Cómo se mide

`lb2/analyze-reps.mjs`: por pregunta, la proporción de sus 3 corridas que acertó; cada condición contra `rust` en pares
por pregunta, con una prueba de permutación de signos (20.000 sorteos, semilla fija) e intervalo por remuestreo.

## Hipótesis

- **H1 (la que cuenta, las 135):** alguna de las dos condiciones nuevas acierta más que Rein 0.2, p < 0,05.
- **H2:** se reporta lo mismo en las 45 nuevas, y cada condición contra RAG.
- **H3:** se reporta por clase de contexto, sin meta (cada clase tiene 20 a 23 preguntas).

## Decisión fijada antes de correr

- Si H1 se cumple, la condición más barata que la cumple pasa a ser candidata a valores por defecto. No cambia los
  valores por defecto todavía: antes hay que correr la tienda (55 tareas) con ella, porque ahí Rein está en 99 % y lee
  más que RAG, y leer más la encarece.
- Si H1 no se cumple, los valores por defecto se quedan, `around` queda como opción, y se publica tal como salga.

## Cambios después de escribir esto

(ninguno)
