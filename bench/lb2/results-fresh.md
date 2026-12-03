preguntas con todas las condiciones: 45

| condición | aciertos (IC 95 %) | arranque medio (tok) | costo por pregunta | corridas |
|---|---|---|---|---|
| RAG | 53.3 % (39.1 %–67.1 %) | 8305 | $0.0013 | 45 |
| Rein 0.2 | 55.6 % (41.2 %–69.1 %) | 4340 | $0.0416 (responder $0.0024 + compilar $0.0392) | 45 |

| clase de contexto | RAG | Rein 0.2 | rein2 contra todo | rein2 contra rag |
|---|---|---|---|---|
| Code Repository Understanding | 80.0 % (5) | 60.0 % (5) | 0–0 | 0–1 |
| Long In-context Learning | 37.5 % (8) | 37.5 % (8) | 0–0 | 2–2 |
| Long Structured Data Understanding | 75.0 % (8) | 62.5 % (8) | 0–0 | 0–1 |
| Long-dialogue History Understanding | 37.5 % (8) | 75.0 % (8) | 0–0 | 3–0 |
| Multi-Document QA | 62.5 % (8) | 37.5 % (8) | 0–0 | 1–3 |
| Single-Document QA | 37.5 % (8) | 62.5 % (8) | 0–0 | 2–0 |

- rein2 contra rag: gana 8, pierde 7, empatan 30 · p = 1.0000

respuestas sin letra (cuentan como error): rag 1, rein2 3
rein2: arranque / todo = - · arranque / rag = 0.52× · costo con compilar $0.0416

gasto en esta carpeta: responder $0.17 · compilar 0.2 $1.76 · caché entera: 0.1 $3.58, 0.2 $4.96
