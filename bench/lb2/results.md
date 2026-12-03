preguntas con las tres condiciones: 90

| condición | aciertos (IC 95 %) | arranque medio (tok) | costo por pregunta | corridas |
|---|---|---|---|---|
| the whole context | 61.1 % (50.8 %–70.5 %) | 147373 | $0.0684 | 90 |
| RAG | 56.7 % (46.4 %–66.4 %) | 7534 | $0.0011 | 90 |
| Rein | 47.8 % (37.8 %–58.0 %) | 3494 | $0.0422 (responder $0.0025 + compilar $0.0397) | 90 |

| clase de contexto | the whole context | RAG | Rein | rein contra todo | rein contra rag |
|---|---|---|---|---|---|
| Code Repository Understanding | 46.7 % (15) | 46.7 % (15) | 33.3 % (15) | 0–2 | 1–3 |
| Long In-context Learning | 66.7 % (15) | 60.0 % (15) | 60.0 % (15) | 2–3 | 2–2 |
| Long Structured Data Understanding | 73.3 % (15) | 60.0 % (15) | 26.7 % (15) | 0–7 | 0–5 |
| Long-dialogue History Understanding | 73.3 % (15) | 60.0 % (15) | 53.3 % (15) | 1–4 | 2–3 |
| Multi-Document QA | 40.0 % (15) | 46.7 % (15) | 26.7 % (15) | 0–2 | 1–4 |
| Single-Document QA | 66.7 % (15) | 66.7 % (15) | 86.7 % (15) | 4–1 | 3–0 |

- rein contra todo: gana 7, pierde 19, empatan 64 · p = 0.0290
- rein contra rag: gana 9, pierde 17, empatan 64 · p = 0.1686
- rag contra todo: gana 11, pierde 15, empatan 64 · p = 0.5572

respuestas sin letra (cuentan como error): todo 0, rag 0, rein 8
H1 · rein − todo = -13.3 puntos (pierde por más de 5: sí; pares {"wins":7,"losses":19,"ties":64,"p":0.028959274291992188})
H2 · rein contra rag: {"wins":9,"losses":17,"ties":64,"p":0.16863754391670227}
H3 · arranque rein / todo = 2.37 % · costo rein (con compilar) $0.0422 contra todo $0.0684

gasto: responder $6.48 · compilar $3.58 (incluye la prueba piloto)
