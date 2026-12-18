# LongMemEval-S: qué evidencia llega al primer mensaje, leída en estricto (11 de diciembre de 2026)

Generada con `node lme/reach.mjs --arms=budget,bare,all --budgets=2000,7000`, sin modelos, sobre las 470 preguntas con
evidencia marcada. Las tres lecturas están en `lme/evidence.mjs`:

- **sessions:** cada sesión con evidencia está nombrada en el texto.
- **touched:** cada turno marcado (`has_answer`) muestra algún tramo suyo de 120 letras.
- **whole:** cada turno marcado muestra al menos el 90 % de sus tramos de ocho palabras.

Un cambio se lee en `whole` y `touched` juntos, pregunta por pregunta. `sessions` va al lado porque una vez leyó una
pérdida como ahorro: la sesión estaba nombrada, pero faltaba el turno con la respuesta.

| arm | budget | questions | sessions | touched | whole | tokens |
|---|---|---|---|---|---|---|
| budget | 2000 | 470 | 84.0 % | 71.9 % | 67.2 % | 2129 |
| bare | 2000 | 470 | 79.6 % | 67.9 % | 62.1 % | 1502 |
| all | 2000 | 470 | 81.5 % | 71.7 % | 64.7 % | 2097 |
| budget | 7000 | 470 | 95.1 % | 84.3 % | 81.1 % | 7290 |
| bare | 7000 | 470 | 79.6 % | 67.9 % | 62.1 % | 1502 |
| all | 7000 | 470 | 93.8 % | 86.0 % | 78.5 % | 7191 |

| whole by type | budget 2000 | bare 2000 | all 2000 | budget 7000 | bare 7000 | all 7000 |
|---|---|---|---|---|---|---|
| knowledge-update | 87.5 % | 83.3 % | 77.8 % | 94.4 % | 83.3 % | 95.8 % |
| multi-session | 43.0 % | 36.4 % | 38.8 % | 66.9 % | 36.4 % | 60.3 % |
| single-session-assistant | 62.5 % | 55.4 % | 78.6 % | 76.8 % | 55.4 % | 89.3 % |
| single-session-preference | 43.3 % | 30.0 % | 40.0 % | 70.0 % | 30.0 % | 60.0 % |
| single-session-user | 93.8 % | 93.8 % | 95.3 % | 96.9 % | 93.8 % | 96.9 % |
| temporal-reasoning | 73.2 % | 69.3 % | 66.1 % | 83.5 % | 69.3 % | 76.4 % |

bare against budget at 2000: whole −24 +0 · touched −19 +0 · sessions −21 +0

all against budget at 2000: whole −45 +33 · touched −28 +27 · sessions −24 +12

bare against budget at 7000: whole −89 +0 · touched −77 +0 · sessions −73 +0

all against budget at 7000: whole −31 +19 · touched −16 +24 · sessions −15 +9

**Lectura.**
- El motor tal cual (`budget`) trae entera la evidencia en el 81,1 % de las preguntas a 7.000 tokens y en el 67,2 % a
  2.000. La medida de PREREGISTRO-lme-v2.md (la parte de turnos tocados) daba 93,3 % a 7.000, en otra unidad y con
  otras preguntas.
- `all` (los ajustes de la tabla pública) toca más turnos que el motor, pero trae enteros menos: a 7.000 pierde 31 y
  gana 19 en `whole`, y gana en `touched` (−16 +24). Corta en partes las respuestas largas del asistente.
- La conclusión de entonces se sostiene en estricto: el presupuesto pesa más que todo lo demás (`bare` 62,1 %,
  `budget` a 7.000 81,1 %).
- `whole` puede pedir de más en una respuesta larga, donde una línea bastaba para responder. Por eso se lee junto a `touched`.
