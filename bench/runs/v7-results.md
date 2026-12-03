
## claude-haiku-5-5

| condición | aciertos, 55 tareas | aciertos, 10 nuevas | corridas |
|---|---|---|---|
| rag | 89.7 % | 86.7 % | 495 |
| rag-buscar | 94.3 % | 97.8 % | 495 |
| horse-4 | 99.4 % | 100.0 % | 495 |
| horse-6 | 99.2 % | 96.7 % | 495 |
| rein-2 | 99.4 % | 100.0 % | 495 |

| variante | contra | 55 tareas | 10 nuevas |
|---|---|---|---|
| rein-2 | horse-6 | 4–3 (empatan 488) p = 1.000 | 3–0 (empatan 87) p = 0.250 |
| rein-2 | horse-4 | 3–3 (empatan 489) p = 1.000 | 0–0 (empatan 90) p = 1.000 |
| rein-2 | rag | 51–3 (empatan 441) p = 0.000 | 12–0 (empatan 78) p = 0.000 |
| rein-2 | rag-buscar | 28–3 (empatan 464) p = 0.000 | 2–0 (empatan 88) p = 0.500 |

| tamaño | condición | arranque (tok) | ÷ RAG | costo frío | ÷ RAG | costo caliente |
|---|---|---|---|---|---|---|
| S | rag | 3623 | 1.00 | $0.0007 | 1.00 | $0.0005 |
| S | horse-4 | 4604 | 1.27 | $0.0008 | 1.18 | $0.0006 |
| S | horse-6 | 3439 | 0.95 | $0.0007 | 0.99 | $0.0005 |
| S | rein-2 | 5838 | 1.61 | $0.0010 | 1.42 | $0.0008 |
| L | rag | 4215 | 1.00 | $0.0008 | 1.00 | $0.0006 |
| L | horse-4 | 5415 | 1.28 | $0.0009 | 1.17 | $0.0006 |
| L | horse-6 | 3578 | 0.85 | $0.0007 | 0.93 | $0.0005 |
| L | rein-2 | 6614 | 1.57 | $0.0011 | 1.44 | $0.0009 |
| XXL | rag | 4164 | 1.00 | $0.0008 | 1.00 | $0.0006 |
| XXL | horse-4 | 5376 | 1.29 | $0.0009 | 1.21 | $0.0006 |
| XXL | horse-6 | 3628 | 0.87 | $0.0007 | 0.97 | $0.0005 |
| XXL | rein-2 | 6527 | 1.57 | $0.0011 | 1.41 | $0.0009 |

Fallas de las variantes:

- horse-6 diagnostico: ocho ×1
- horse-6 m-tipos-pintura: tres ×3
- rein-2 h-rendimiento: cuarenta ×1
- rein-2 pedidos-lima: firma_R6 ×1
- rein-2 puntos: mil ×1

Gasto de rein-2 en tareas: $0.42
