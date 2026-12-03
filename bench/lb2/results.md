preguntas con todas las condiciones: 90

| condición | aciertos (IC 95 %) | arranque medio (tok) | costo por pregunta | corridas |
|---|---|---|---|---|
| the whole context | 61.1 % (50.8 %–70.5 %) | 147373 | $0.0684 | 90 |
| RAG | 56.7 % (46.4 %–66.4 %) | 7534 | $0.0011 | 90 |
| Rein 0.1 | 47.8 % (37.8 %–58.0 %) | 3494 | $0.0422 (responder $0.0025 + compilar $0.0397) | 90 |
| Rein 0.2 | 64.4 % (54.1 %–73.6 %) | 4165 | $0.0375 (responder $0.0019 + compilar $0.0356) | 90 |

| clase de contexto | the whole context | RAG | Rein 0.1 | Rein 0.2 | rein2 contra todo | rein2 contra rag |
|---|---|---|---|---|---|---|
| Code Repository Understanding | 46.7 % (15) | 46.7 % (15) | 33.3 % (15) | 46.7 % (15) | 1–1 | 1–1 |
| Long In-context Learning | 66.7 % (15) | 60.0 % (15) | 60.0 % (15) | 66.7 % (15) | 1–1 | 3–2 |
| Long Structured Data Understanding | 73.3 % (15) | 60.0 % (15) | 26.7 % (15) | 73.3 % (15) | 1–1 | 2–0 |
| Long-dialogue History Understanding | 73.3 % (15) | 60.0 % (15) | 53.3 % (15) | 80.0 % (15) | 1–0 | 3–0 |
| Multi-Document QA | 40.0 % (15) | 46.7 % (15) | 26.7 % (15) | 33.3 % (15) | 0–1 | 2–4 |
| Single-Document QA | 66.7 % (15) | 66.7 % (15) | 86.7 % (15) | 86.7 % (15) | 3–0 | 4–1 |

- rein contra todo: gana 7, pierde 19, empatan 64 · p = 0.0290
- rein contra rag: gana 9, pierde 17, empatan 64 · p = 0.1686
- rag contra todo: gana 11, pierde 15, empatan 64 · p = 0.5572
- rein2 contra rein: gana 19, pierde 4, empatan 67 · p = 0.0026
- rein2 contra todo: gana 7, pierde 4, empatan 79 · p = 0.5488
- rein2 contra rag: gana 15, pierde 8, empatan 67 · p = 0.2100

respuestas sin letra (cuentan como error): todo 0, rag 0, rein 8, rein2 2
0.1 · H1 · rein − todo = -13.3 puntos (pares {"wins":7,"losses":19,"ties":64,"p":0.028959274291992188}) · H2 · rein contra rag: {"wins":9,"losses":17,"ties":64,"p":0.16863754391670227}
rein: arranque / todo = 2.37 % · arranque / rag = 0.46× · costo con compilar $0.0422
rein2: arranque / todo = 2.83 % · arranque / rag = 0.55× · costo con compilar $0.0375

gasto en esta carpeta: responder $6.65 · compilar 0.2 $3.20 · caché entera: 0.1 $3.58, 0.2 $4.96
