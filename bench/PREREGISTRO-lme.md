# Rein en LongMemEval: preregistro

Escrito el 3 de diciembre de 2026, antes de bajar los datos y antes de correr nada.

## Por qué

Hasta la v6, a Rein solo se lo comparó en nuestro banco y contra rivales construidos ahí. LongMemEval (Wu et al., ICLR
2025) es el benchmark público de memoria de agentes que usan Mem0, Zep y otros para publicar sus cifras. Correr Rein ahí
nos pone en una tabla conocida, con datos que no escribimos nosotros.

## Datos

- **Versión:** `longmemeval_s_cleaned.json`, del repositorio `xiaowu0162/longmemeval-cleaned` (licencia MIT), que reemplazó al original. Cada pregunta trae su propio historial de unas 50 sesiones, con fecha (~115.000 tokens).
- **Muestra estratificada,** por costo: 20 preguntas de cada uno de los 6 tipos (una sola persona, el asistente, preferencias, varias sesiones, razonamiento temporal y actualización de datos). Son 120 en total, elegidas con una semilla fija antes de mirar las preguntas. Las de abstención (`_abs`) entran como salgan en la muestra.

## Condiciones (Claude Haiku 5.5, esfuerzo `medium`, la misma instrucción para responder)

- **todo:** el historial completo en el prompt, con la fecha de cada sesión y la fecha de la pregunta. Es la línea base de contexto completo del paper.
- **rag:** los 8 pedazos más parecidos a la pregunta (BM25), cada uno con su sesión y su fecha.
- **rein:** el motor tal como está (`engine/`, valores por defecto de horse-6, idioma inglés). Cada sesión es un archivo: el compilador le escribe una nota y las preguntas que responde, con Haiku 5.5 y un caché por contenido. Antes de pensar se traen 8 pedazos (igual que rag) y está la herramienta `knowledge` para pedir más.

## Calificación

Las instrucciones de calificación son las oficiales del repositorio de LongMemEval (`src/evaluation/evaluate_qa.py`), una
por tipo, más la de abstención, copiadas al pie de la letra. **El juez es Claude Opus 5.5, no GPT-4o** como en el
original, porque no hay clave de OpenAI. Esa diferencia se informa al lado de cada cifra.

## Hipótesis

- **H1:** rein acierta como mínimo lo mismo que todo, sin perder por más de 5 puntos (prueba de signo en pares sobre la misma pregunta).
- **H2:** rein acierta más que rag (prueba de signo).
- **H3:** rein lee antes de pensar menos del 10 % de lo que lee todo, y su costo por pregunta, contando lo que cuesta compilar, es menor que el de todo.

## Lo que no se puede concluir

- Las cifras publicadas por otros sistemas usan otros modelos (sobre todo GPT-4o), otros jueces y, a veces, el dataset sin limpiar. Se citan solo como referencia, nunca como comparación directa.
- Una muestra de 120 preguntas no es el benchmark completo (500).

## Presupuesto

Tope de $15 de los unos $38 que quedan. Antes va una prueba piloto con 6 preguntas, una por tipo, que no forman parte de la muestra.

## Cambios después de escribir esto

- **3 de diciembre, después de la prueba piloto (6 preguntas fuera de la muestra, $0,84) y antes de la muestra:** el historial completo pesa unos 168.000 tokens, no 115.000, y cuesta unos $0,085 por pregunta con la tarifa de Haiku para más de 100.000 tokens. Compilar Rein cuesta unos $0,05 por pregunta, porque cada una trae su propio historial. El tope sube de $15 a $20 para que las tres condiciones terminen. Nada más cambia.

## Resultado (3 de diciembre, después de correr; nada de lo de arriba se cambió)

Las 120 preguntas de la muestra, con las tres condiciones. 48 preguntas del historial completo fallaron la primera vez
por el límite de velocidad de la cuenta (5 millones de tokens de entrada por minuto) y se repitieron con menos
paralelismo. No cambió nada más.

| condición | aciertos (IC 95 %) | tokens antes de pensar | costo por pregunta |
|---|---|---|---|
| todo (historial completo) | **85,8 %** (78,5–91,0) | 167.155 | $0,084 |
| rag | 70,8 % (62,2–78,2) | 2.285 | $0,0003 |
| rein | 72,5 % (63,9–79,7) | 2.684 | $0,052 (responder $0,0006 + compilar $0,052) |

| tipo | todo | rag | rein |
|---|---|---|---|
| actualización de datos | 95 % | 85 % | 75 % |
| varias sesiones | 70 % | 40 % | **35 %** |
| asistente, una sesión | 100 % | 90 % | 100 % |
| preferencias | 65 % | 35 % | 55 % |
| usuario, una sesión | 95 % | 95 % | 95 % |
| razonamiento temporal | 90 % | 80 % | 75 % |

- **H1: no se cumple.** Rein pierde contra el historial completo por 13,3 puntos: 5 a 21 en pares (p = 0,0025).
- **H2: no se cumple.** Rein empata con rag: 11 a 9 (p = 0,82).
- **H3: se cumple.** Rein lee el 1,6 % de lo que lee el historial completo, y aun pagando compilar cada historial (aquí cada pregunta trae el suyo, así que compilar no se amortiza), cuesta $0,052 contra $0,084.
- **Dónde falla:** en las preguntas que obligan a juntar muchas sesiones («¿cuántas veces…?», «¿qué pasó primero?»). Traer 8 pedazos no alcanza; ver todo el historial sí. Lo mismo le pasa a rag.
- **Lectura:** Rein sirve para consultar lo que sabe un negocio (nuestro banco), pero tal como está no sirve para la memoria de conversaciones largas que hay que recorrer completas. Es el primer resultado externo, y es en contra.
- **Gasto:** $10,23 en respuestas, $6,19 en compilar (incluye las 6 preguntas de la prueba piloto) y $0,57 en el juez. En total, con la prueba piloto, unos $17,80 de los $20.
