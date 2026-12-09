# LongMemEval-S: la tabla pública (8 de diciembre de 2026)

Generada con `node lme/table-public.mjs`. Método y orden de los pasos: `PREREGISTRO-lme-v2.md`.

| sistema | responde | 500 preguntas | 120 de la muestra | tokens antes de responder | costo por pregunta |
|---|---|---|---|---|---|
| re1n, motor tal cual (7.000) | Haiku 5.5 | 87.6 % (84.4 %–90.2 %, n = 500) | 84.2 % (76.6 %–89.6 %, n = 120) | 10.254 | $0.0016 |
| re1n con ajustes (7.000) * | Haiku 5.5 | 89.6 % (86.6 %–92.0 %, n = 500) | 86.7 % (79.4 %–91.6 %, n = 120) | 10.240 | $0.0016 |
| re1n con ajustes (7.000) * | Sonnet 5.5 | - | 92.5 % (86.4 %–96.0 %, n = 120) | 10.357 | $0.0335 |
| mem0, plataforma (200 recuerdos) | GPT-5 | 91.6 % (88.8 %–93.7 %, n = 500) | 88.3 % (81.4 %–92.9 %, n = 120) | ~6.800 (según mem0) | - |
| historial completo | Haiku 5.5 | - | 85.8 % (78.5 %–91.0 %, n = 120) | 167.155 | $0.0843 |

| tipo (500) | budget | all | mem0 |
|---|---|---|---|
| knowledge-update | 89.7 % | 98.7 % | 96.2 % |
| multi-session | 80.5 % | 75.9 % | 85.7 % |
| single-session-assistant | 98.2 % | 100.0 % | 100.0 % |
| single-session-preference | 70.0 % | 80.0 % | 73.3 % |
| single-session-user | 95.7 % | 97.1 % | 97.1 % |
| temporal-reasoning | 88.7 % | 91.7 % | 92.5 % |

- budget contra mem0: gana 16, pierde 36, empatan 448 · p = 0.008
- all contra mem0: gana 22, pierde 32, empatan 446 · p = 0.220
- all-sonnet contra mem0 (las 120): gana 9, pierde 4, empatan 107 · p = 0.267
- all contra todo (las 120): gana 6, pierde 5, empatan 109 · p = 1.000
- budget contra todo (las 120): gana 3, pierde 5, empatan 112 · p = 0.727

| segundo juez (Sonnet 5.5) | preguntas | Opus | Sonnet | coinciden | kappa |
|---|---|---|---|---|---|
| budget | 500 | 87.6 % | 86.0 % | 97.6 % | 0.90 |
| mem0 | 500 | 91.6 % | 89.0 % | 95.4 % | 0.74 |

* Sus dos pesos se fijaron con 374 de las 500 preguntas (no con las 120 de la muestra). La cifra limpia es la del motor tal cual.
Juez: Claude Opus 5.5 con las instrucciones oficiales de LongMemEval (evaluate_qa.py) para todos. mem0: sus respuestas publicadas (memory-benchmarks, commit 4b61c5d), calificadas de nuevo.
