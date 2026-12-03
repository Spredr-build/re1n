preguntas con las tres condiciones: 120 de 120

| condición | aciertos (IC 95 %) | arranque medio (tok) | costo por pregunta | corridas |
|---|---|---|---|---|
| the whole history | 85.8 % (78.5 %–91.0 %) | 167155 | $0.0843 | 120 |
| RAG | 70.8 % (62.2 %–78.2 %) | 2285 | $0.0003 | 120 |
| Rein | 72.5 % (63.9 %–79.7 %) | 2684 | $0.0522 (responder $0.0006 + compilar $0.0516) | 120 |

| tipo | the whole history | RAG | Rein |
|---|---|---|---|
| knowledge-update | 95.0 % | 85.0 % | 75.0 % |
| multi-session | 70.0 % | 40.0 % | 35.0 % |
| single-session-assistant | 100.0 % | 90.0 % | 100.0 % |
| single-session-preference | 65.0 % | 35.0 % | 55.0 % |
| single-session-user | 95.0 % | 95.0 % | 95.0 % |
| temporal-reasoning | 90.0 % | 80.0 % | 75.0 % |
| (abstención, dentro de los tipos) | 100.0 % de 6 | 100.0 % de 6 | 100.0 % de 6 |

- rein contra todo: gana 5, pierde 21, empatan 94 · p = 0.0025
- rein contra rag: gana 11, pierde 9, empatan 100 · p = 0.8238
- rag contra todo: gana 2, pierde 20, empatan 98 · p = 0.0001

H1 · rein − todo = -13.3 puntos (pierde por más de 5: sí; pares {"wins":5,"losses":21,"ties":94,"p":0.002493917942047119})
H2 · rein contra rag: {"wins":11,"losses":9,"ties":100,"p":0.8238029479980469}
H3 · arranque rein / todo = 1.61 % · costo rein (con compilar) $0.0522 contra todo $0.0843

gasto: responder $10.23 · compilar $6.19 · juez $0.57
