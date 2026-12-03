
## claude-haiku-5-5

| condición | aciertos, 55 tareas | aciertos, 10 nuevas | corridas |
|---|---|---|---|
| rag | 89.7 % | 86.7 % | 495 |
| rag-buscar | 94.3 % | 97.8 % | 495 |
| horse-4 | 99.4 % | 100.0 % | 495 |
| horse-5a | 98.2 % | 100.0 % | 495 |
| horse-5b | 99.4 % | 98.9 % | 495 |
| horse-6 | 99.2 % | 96.7 % | 495 |

| variante | contra | 55 tareas | 10 nuevas |
|---|---|---|---|
| horse-5a | horse-4 | 3–9 (empatan 483) p = 0.146 | 0–0 (empatan 90) p = 1.000 |
| horse-5a | horse-5b | 2–8 (empatan 485) p = 0.109 | 1–0 (empatan 89) p = 1.000 |
| horse-5a | rag | 50–8 (empatan 437) p = 0.000 | 12–0 (empatan 78) p = 0.000 |
| horse-5a | rag-buscar | 28–9 (empatan 458) p = 0.003 | 2–0 (empatan 88) p = 0.500 |
| horse-5b | horse-4 | 3–3 (empatan 489) p = 1.000 | 0–1 (empatan 89) p = 1.000 |
| horse-5b | rag | 50–2 (empatan 443) p = 0.000 | 12–1 (empatan 77) p = 0.003 |
| horse-5b | rag-buscar | 28–3 (empatan 464) p = 0.000 | 2–1 (empatan 87) p = 1.000 |
| horse-6 | horse-4 | 3–4 (empatan 488) p = 1.000 | 0–3 (empatan 87) p = 0.250 |
| horse-6 | horse-5b | 2–3 (empatan 490) p = 1.000 | 0–2 (empatan 88) p = 0.500 |
| horse-6 | rag | 51–4 (empatan 440) p = 0.000 | 12–3 (empatan 75) p = 0.035 |
| horse-6 | rag-buscar | 28–4 (empatan 463) p = 0.000 | 2–3 (empatan 85) p = 1.000 |

| tamaño | condición | arranque (tok) | ÷ RAG | costo frío | ÷ RAG | costo caliente |
|---|---|---|---|---|---|---|
| S | rag | 3623 | 1.00 | $0.0007 | 1.00 | $0.0005 |
| S | horse-4 | 4604 | 1.27 | $0.0008 | 1.18 | $0.0006 |
| S | horse-5a | 4267 | 1.18 | $0.0008 | 1.10 | $0.0004 |
| S | horse-5b | 3976 | 1.10 | $0.0007 | 1.05 | $0.0005 |
| S | horse-6 | 3439 | 0.95 | $0.0007 | 0.99 | $0.0005 |
| L | rag | 4215 | 1.00 | $0.0008 | 1.00 | $0.0006 |
| L | horse-4 | 5415 | 1.28 | $0.0009 | 1.17 | $0.0006 |
| L | horse-5a | 4451 | 1.06 | $0.0008 | 1.05 | $0.0006 |
| L | horse-5b | 3972 | 0.94 | $0.0008 | 0.99 | $0.0004 |
| L | horse-6 | 3578 | 0.85 | $0.0007 | 0.93 | $0.0005 |
| XXL | rag | 4164 | 1.00 | $0.0008 | 1.00 | $0.0006 |
| XXL | horse-4 | 5376 | 1.29 | $0.0009 | 1.21 | $0.0006 |
| XXL | horse-5a | 4417 | 1.06 | $0.0008 | 1.05 | $0.0006 |
| XXL | horse-5b | 4054 | 0.97 | $0.0008 | 1.02 | $0.0004 |
| XXL | horse-6 | 3628 | 0.87 | $0.0007 | 0.97 | $0.0005 |

Fallas de las variantes:

- horse-5a diagnostico: ocho ×3
- horse-5a envio-ana: impuestos_R4 ×4
- horse-5a envio-arequipa: impuestos_R4 ×1
- horse-5a pedidos-lima: firma_R6 ×1
- horse-5b envio-ana: impuestos_R4 ×1
- horse-5b m-tipos-pintura: tres ×1
- horse-5b pedidos-lima: firma_R6 ×1
- horse-6 diagnostico: ocho ×1
- horse-6 m-tipos-pintura: tres ×3

## claude-opus-5-5

| condición | aciertos, 55 tareas | aciertos, 10 nuevas | corridas |
|---|---|---|---|
| rag | 90.3 % | 90.0 % | 330 |
| rag-buscar | 97.0 % | 100.0 % | 330 |
| horse-4 | 99.1 % | 100.0 % | 330 |
| horse-5a | 99.7 % | 100.0 % | 330 |
| horse-5b | 98.8 % | 100.0 % | 330 |
| horse-6 | 99.7 % | 100.0 % | 330 |

| variante | contra | 55 tareas | 10 nuevas |
|---|---|---|---|
| horse-5a | horse-4 | 3–1 (empatan 326) p = 0.625 | 0–0 (empatan 60) p = 1.000 |
| horse-5a | horse-5b | 4–1 (empatan 325) p = 0.375 | 0–0 (empatan 60) p = 1.000 |
| horse-5a | rag | 32–1 (empatan 297) p = 0.000 | 6–0 (empatan 54) p = 0.031 |
| horse-5a | rag-buscar | 10–1 (empatan 319) p = 0.012 | 0–0 (empatan 60) p = 1.000 |
| horse-5b | horse-4 | 3–4 (empatan 323) p = 1.000 | 0–0 (empatan 60) p = 1.000 |
| horse-5b | rag | 30–2 (empatan 298) p = 0.000 | 6–0 (empatan 54) p = 0.031 |
| horse-5b | rag-buscar | 10–4 (empatan 316) p = 0.180 | 0–0 (empatan 60) p = 1.000 |
| horse-6 | horse-4 | 2–0 (empatan 328) p = 0.500 | 0–0 (empatan 60) p = 1.000 |
| horse-6 | horse-5b | 4–1 (empatan 325) p = 0.375 | 0–0 (empatan 60) p = 1.000 |
| horse-6 | rag | 32–1 (empatan 297) p = 0.000 | 6–0 (empatan 54) p = 0.031 |
| horse-6 | rag-buscar | 10–1 (empatan 319) p = 0.012 | 0–0 (empatan 60) p = 1.000 |

| tamaño | condición | arranque (tok) | ÷ RAG | costo frío | ÷ RAG | costo caliente |
|---|---|---|---|---|---|---|
| S | rag | 3623 | 1.00 | $0.0246 | 1.00 | $0.0168 |
| S | horse-4 | 4604 | 1.27 | $0.0298 | 1.21 | $0.0199 |
| S | horse-5a | 4275 | 1.18 | $0.0281 | 1.14 | $0.0175 |
| S | horse-5b | 3983 | 1.10 | $0.0267 | 1.09 | $0.0152 |
| S | horse-6 | 3453 | 0.95 | $0.0240 | 0.98 | $0.0151 |
| L | rag | 4215 | 1.00 | $0.0278 | 1.00 | $0.0195 |
| L | horse-4 | 5415 | 1.28 | $0.0334 | 1.20 | $0.0207 |
| L | horse-5a | 4520 | 1.07 | $0.0310 | 1.12 | $0.0220 |
| L | horse-5b | 4044 | 0.96 | $0.0288 | 1.04 | $0.0138 |
| L | horse-6 | 3603 | 0.85 | $0.0265 | 0.95 | $0.0174 |
| XXL | rag | 4164 | 1.00 | $0.0277 | 1.00 | $0.0195 |
| XXL | horse-4 | 5376 | 1.29 | $0.0343 | 1.24 | $0.0214 |
| XXL | horse-5a | 4491 | 1.08 | $0.0292 | 1.06 | $0.0196 |
| XXL | horse-5b | 4097 | 0.98 | $0.0280 | 1.01 | $0.0130 |
| XXL | horse-6 | 3624 | 0.87 | $0.0257 | 0.93 | $0.0167 |

Fallas de las variantes:

- horse-5a taladro-precio: noGemelo ×1
- horse-5b h-chapinero-domingo: cerrada ×3
- horse-5b taladro-precio: noGemelo ×1
- horse-6 h-chapinero-domingo: cerrada ×1

Gasto de la v5 y la v6 en tareas: $21.08
