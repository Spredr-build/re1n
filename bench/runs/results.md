# Results of December 7, 2026

## The store

### claude-haiku-5-5

| condition | correct (95 % interval, by question) | runs |
|---|---|---|
| rust-6 | 99.4 % (92.4 % to 100.0 %) | 495 |
| rust | 99.2 % (92.0 % to 99.9 %) | 495 |
| rag-buscar | 94.1 % (84.6 % to 97.9 %) | 495 |
| rag | 89.5 % (78.7 % to 95.2 %) | 495 |
| deposito | 97.4 % (89.2 % to 99.4 %) | 495 |

| condition | against | by run | by question |
|---|---|---|---|
| rust-6 | rag | 52 to 3 (p = 0.000) | 5 to 0 (p = 0.063) |
| rust-6 | rag-buscar | 29 to 3 (p = 0.000) | 3 to 0 (p = 0.250) |
| rust-6 | deposito | 13 to 3 (p = 0.021) | 0 to 0 (p = 1.000) |
| rust-6 | rust | 4 to 3 (p = 1.000) | 0 to 0 (p = 1.000) |
| rust | rag | 52 to 4 (p = 0.000) | 5 to 0 (p = 0.063) |

| size | condition | tokens before thinking | warm cost | cold cost |
|---|---|---|---|---|
| S | rust-6 | 3458 | $0.0005 | $0.0007 |
| S | rust | 5786 | $0.0007 | $0.0010 |
| S | rag-buscar | 3748 | $0.0005 | $0.0007 |
| S | rag | 3623 | $0.0005 | $0.0007 |
| S | deposito | 7895 | $0.0003 | $0.0012 |
| L | rust-6 | 3563 | $0.0005 | $0.0007 |
| L | rust | 6568 | $0.0009 | $0.0011 |
| L | rag-buscar | 4340 | $0.0006 | $0.0008 |
| L | rag | 4215 | $0.0006 | $0.0008 |
| L | deposito | 44251 | $0.0008 | $0.0058 |
| XXL | rust-6 | 3660 | $0.0006 | $0.0008 |
| XXL | rust | 6562 | $0.0009 | $0.0011 |
| XXL | rag-buscar | 4289 | $0.0006 | $0.0008 |
| XXL | rag | 4164 | $0.0006 | $0.0008 |
| XXL | deposito | 305556 | $0.0212 | $0.1947 |

Rein's misses:

- rust garantia-taladro: factura_R5 ×1
- rust m-garantias-taladros: factura_R5 ×1
- rust pedidos-lima: firma_R6 ×1
- rust puntos: mil ×1
- rust-6 cancelados-quito: firma_R6 ×1
- rust-6 h-rendimiento: cuarenta ×1
- rust-6 puntos: mil ×1

### claude-opus-5-5

| condition | correct (95 % interval, by question) | runs |
|---|---|---|
| rust-6 | 98.8 % (91.4 % to 99.8 %) | 330 |
| rag-buscar | 96.7 % (88.1 % to 99.1 %) | 330 |
| rag | 90.6 % (80.0 % to 95.9 %) | 330 |
| deposito | 97.0 % (88.6 % to 99.2 %) | 165 |

| condition | against | by run | by question |
|---|---|---|---|
| rust-6 | rag | 30 to 3 (p = 0.000) | 5 to 1 (p = 0.219) |
| rust-6 | rag-buscar | 9 to 2 (p = 0.065) | 1 to 1 (p = 1.000) |
| rust-6 | deposito | 3 to 1 (p = 0.625) | 1 to 0 (p = 1.000) |

| size | condition | tokens before thinking | warm cost | cold cost |
|---|---|---|---|---|
| S | rust-6 | 3450 | $0.0153 | $0.0243 |
| S | rag-buscar | 3748 | $0.0174 | $0.0260 |
| S | rag | 3623 | $0.0167 | $0.0248 |
| S | deposito | 7895 | $0.0098 | $0.0461 |
| L | rust-6 | 3579 | $0.0165 | $0.0257 |
| L | rag-buscar | 4340 | $0.0213 | $0.0302 |
| L | rag | 4215 | $0.0196 | $0.0279 |
| L | deposito | 44251 | $0.0216 | $0.2293 |
| XXL | rust-6 | 3626 | $0.0207 | $0.0299 |
| XXL | rag-buscar | 4289 | $0.0218 | $0.0306 |
| XXL | rag | 4164 | $0.0195 | $0.0277 |
| XXL | deposito | 305556 | $0.1072 | $1.5463 |

Rein's misses:

- rust-6 h-chapinero-domingo: cerrada ×4

## LongBench v2

### seen: 90 questions

| condition | correct (95 % interval) | tokens before thinking | cost per answer | runs |
|---|---|---|---|---|
| rust | 58.5 % (48.2 % to 68.1 %) | 4332 | $0.0020 | 270 |
| rag | 56.7 % (46.4 % to 66.4 %) | 7703 | $0.0012 | 270 |
| todo | 64.4 % (54.1 % to 73.6 %) | 147373 | $0.0684 | 90 |

- rust-todo, by question (most runs right): 6 to 11, 73 level · p = 0.332
- rust-rag, by question (most runs right): 13 to 10, 67 level · p = 0.678
- rag-todo, by question (most runs right): 6 to 14, 70 level · p = 0.115
- Rein's three runs disagree on 15 of 90 questions

### unseen: 45 questions

| condition | correct (95 % interval) | tokens before thinking | cost per answer | runs |
|---|---|---|---|---|
| rust | 52.6 % (38.4 % to 66.4 %) | 4463 | $0.0025 | 135 |
| rag | 54.8 % (40.5 % to 68.4 %) | 8333 | $0.0013 | 135 |
| todo | 66.7 % (52.1 % to 78.6 %) | 164567 | $0.0748 | 45 |

- rust-todo, by question (most runs right): 3 to 8, 34 level · p = 0.227
- rust-rag, by question (most runs right): 5 to 4, 36 level · p = 1.000
- rag-todo, by question (most runs right): 5 to 11, 29 level · p = 0.210
- Rein's three runs disagree on 10 of 45 questions

### all: 135 questions

| condition | correct (95 % interval) | tokens before thinking | cost per answer | runs |
|---|---|---|---|---|
| rust | 56.5 % (48.1 % to 64.6 %) | 4375 | $0.0022 | 405 |
| rag | 56.0 % (47.6 % to 64.1 %) | 7913 | $0.0012 | 405 |
| todo | 65.2 % (56.8 % to 72.7 %) | 153104 | $0.0705 | 135 |

- rust-todo, by question (most runs right): 9 to 19, 107 level · p = 0.087
- rust-rag, by question (most runs right): 18 to 14, 103 level · p = 0.597
- rag-todo, by question (most runs right): 11 to 25, 99 level · p = 0.029
- Rein's three runs disagree on 25 of 135 questions

| kind | rust | rag | todo | questions |
|---|---|---|---|---|
| Code Repository Understanding | 58.3 % | 51.7 % | 65.0 % | 20 |
| Long In-context Learning | 44.9 % | 53.6 % | 65.2 % | 23 |
| Long Structured Data Understanding | 60.9 % | 62.3 % | 78.3 % | 23 |
| Long-dialogue History Understanding | 63.8 % | 53.6 % | 78.3 % | 23 |
| Multi-Document QA | 47.8 % | 50.7 % | 39.1 % | 23 |
| Single-Document QA | 63.8 % | 63.8 % | 65.2 % | 23 |

Spent answering: store $31.08 · LongBench v2 $10.91
