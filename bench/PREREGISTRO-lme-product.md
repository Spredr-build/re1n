# El motor del producto en LongMemEval, respondido con gpt-4.1-mini: preregistro

Escrito el 11 de diciembre de 2026, después del paso 0 (gratis, sin modelo) y antes de gastar en modelos. Lo que sigue no
se cambia después de ver resultados; si algo cambia por el piloto, queda anotado al final con su motivo.

## Por qué

Nunca se midió el motor que corre en la nube (rein en el commit `a840256`, el `REIN_REF` del Dockerfile de
`rein-backend`) respondiendo preguntas. Todas las cifras de LongMemEval venían de `engine-js`. El paso 0 midió cuánta
evidencia llega al contexto sin modelo. Con el presupuesto por defecto del producto (2000 tokens), solo el 49 % de las
preguntas multisesión tiene toda su evidencia, contra el 76 % con 7000.

## Datos y forma

- `lme/data/longmemeval_s_cleaned.json`: 500 preguntas, cada una con su historial de ~48 sesiones.
- Cada sesión entra como un archivo con su fecha, como la subiría un cliente. Se usa `Shelving` → `Rein::shelved` con
  `Search::Every`, y se pide `context(Request::new(pregunta).now(fecha de la pregunta))`. Es lo mismo que hace
  `rein-backend/crates/engine/src/built.rs`.
- Responde **gpt-4.1-mini** (Azure, despliegue `gpt-4.1-mini-1`, temperatura 0, máx. 800 tokens) en una sola llamada y
  sin herramienta. El system es `INSTRUCTION` de `lme/v2.mjs` y el mensaje es el `first` del contexto. Así se mide lo
  que el contexto da, no lo que un agente busca después.
- Califica **gpt-4.1-mini** (temperatura 0) con los prompts oficiales de `lme/grading.mjs`. Cuenta como acierto si dice
  «yes». El juez oficial es gpt-4o, así que las cifras absolutas no se comparan con tablas publicadas. Lo que vale es
  la comparación entre brazos.
- Cada llamada queda en un libro de gastos (tokens y US$) fuera del repo, con un tope por paso.

## Pasos

1. **Piloto: 60 preguntas** (multisesión 15, temporal 15, actualización 10, una sesión del usuario 7, una sesión del
   asistente 7, preferencia 6; al azar con semilla 11 dentro de cada tipo), brazos 2000 y 7000. Solo decide el costo
   por pregunta y que la tubería funcione. No se sacan conclusiones de precisión. Tope US$ 1.
2. **Completo: 500 preguntas**, brazos 2000 y 7000 (más 15000 si el piloto da menos de US$ 0,004 por pregunta a 7000).
   Tope US$ 5.
3. **Notas por sesión (Rein-L)** en las 133 multisesión. Se preregistra en su propia sección antes de correr, con lo
   que digan los pasos 1 y 2.

## Predicciones (paso 2)

- **P1:** 7000 acierta más que 2000 en total, por 5 puntos o más.
- **P2:** en multisesión la diferencia es de 10 puntos o más.
- **P3:** en las preguntas multisesión con toda la evidencia en el contexto, la mayoría de los fallos son de cuenta o
  suma (el modelo tiene los datos y se equivoca), no de datos que faltan. Se revisan a mano 20 fallos al azar.

Prueba: McNemar pareado por pregunta entre 2000 y 7000, en total y por tipo.

## Cambios después del piloto

- El piloto costó US$ 0,0017 por pregunta a 7000 y US$ 0,0007 a 2000, con juez incluido. Como queda bajo US$ 0,004,
  el paso 2 suma el brazo 15000, tal como estaba previsto.
- Las respuestas pasan a tener un máximo de 400 tokens en vez de 800. Ninguna respuesta del piloto llegó cerca: el
  promedio fue de 46.
- Las 120 respuestas del piloto (60 preguntas en 2000 y 7000) se reusan en el paso 2. La configuración es la misma.
- El despliegue tiene un tope de 100k tokens y 100 pedidos por minuto. El runner ahora se frena por debajo de eso y
  reintenta cada llamada por separado. En el piloto se perdieron US$ 0,15 en respuestas que se pagaron dos veces.

## Paso 3: aprender de las sesiones antes de preguntar

Escrito el 11 de diciembre de 2026, con el paso 2 todavía corriendo y antes de ver sus resultados.

**Lo que se vio.** La nube usa solo `Shelving::store` (`rein-backend/crates/engine/src/built.rs`). El motor tiene dos
piezas que el producto no prende: `Compile`, que agrega a cada archivo una nota de 12 palabras y las preguntas que
responde (`index.rs` las suma al texto que se busca), y `Memory`. Rein-L aprende solo de tareas que juzgó una persona
(precedentes y lecciones) y no saca nada de las fuentes. En el piloto, los fallos multisesión vinieron de palabras que
no coinciden («instrumentos musicales» frente a «Korg B1») y de fechas relativas («hace dos semanas» dentro de una sesión
con fecha). En multisesión, 326 de los 327 turnos con evidencia son del usuario.

**Qué se genera.** gpt-4.1-mini hace una llamada por sesión, con temperatura 0 y respuesta en JSON, y lee solo los
turnos del usuario más la fecha de la sesión. Se generan las 5.908 sesiones únicas de los historiales de las 133
preguntas multisesión, y queda un caché por contenido. Devuelve tres cosas:
- `note`: la instrucción de nota del motor (`lang.rs`, EN, 12 palabras), tal cual.
- `questions`: la instrucción de preguntas del motor, tal cual.
- `facts`: lo que el usuario dice de sí mismo, una línea por hecho y cada línea entendible sola. Las fechas relativas
  pasan a fecha absoluta según el día de la sesión, y cada cosa lleva también su nombre general («un instrumento
  musical: un piano Korg B1»).

Leer solo los turnos del usuario es por costo. El compilador del motor lee el archivo entero, que costaría unas 8 veces
más.

**Brazos** (las 133 multisesión, presupuesto 7000, misma respuesta y mismo juez que el paso 2):
- `base`: el del paso 2, sin cambios.
- `index`: cada sesión lleva su `note` y sus `questions` en el `Doc`, como si el producto prendiera `Compile`.
- `facts`: las sesiones más un archivo `facts/<sesión>.md` por sesión, con la fecha de la sesión. Es la forma de
  Rein-L: lo aprendido entra como archivos que Rein busca, no como reglas.
- `both`: `index` y `facts` juntos.

**Predicciones.**
- **P4:** `facts` acierta 5 puntos o más que `base` en multisesión.
- **P5:** `index` acierta 3 puntos o más que `base`.
- **P6:** las sesiones con evidencia que llegan al contexto (por su archivo o por su `facts`) suben con `facts` frente a
  `base`. Se mide gratis después de generar.

Prueba: McNemar pareado contra `base`. Tope del paso: US$ 6.

## Brazo oráculo: el techo del lector

Escrito el 11 de diciembre de 2026, con el paso 2 a mitad y antes de verlo completo.

**Meta del usuario:** llegar cerca del 95 % de verdad. Para eso hay que saber qué limita: el motor (la evidencia no
llega) o el lector (llega y se equivoca). El paso 0 ya mide el motor sin modelo. Este brazo mide el lector.

**Qué es.** Las 500 preguntas, con solo las sesiones que tienen la evidencia (`answer_session_ids`), por el mismo
motor y en el mismo formato, con presupuesto 100000. Así entran enteras: la prueba en seco dio 100 % de evidencia,
6.672 tokens de mediana y 27.667 como máximo. Responde y califica igual que el paso 2. Es la medida de LongMemEval
llamada *oracle*. No es un brazo del producto: usa la etiqueta de evidencia y no puede compararse con un sistema.
Solo da el techo de gpt-4.1-mini como lector. Tope: US$ 2.

**Predicción P7:** gpt-4.1-mini acierta menos del 92 % con toda la evidencia y nada más, con los peores resultados en
temporal y multisesión. Si se cumple, el 95 % no se alcanza con este lector, mejore lo que mejore el motor.

## Cambios del 11 de diciembre, antes de ver el paso 2 completo

- **Por costo** (pedido del usuario: cuidar el gasto), el brazo 15000 queda para después. El paso 0 ya da gratis su
  evidencia.
- **Por costo**, el paso 3 va primero con 60 de las 133 preguntas multisesión (al azar, semilla 13): ~2.800 sesiones,
  ~US$ 2. Si `facts` gana 5 puntos o más sobre `base` en esas 60, se extiende a las 133 con el mismo diseño.
- **re1n entero.** El usuario pide medir el producto completo, no el motor suelto. Los historiales entran por la API
  pública (`POST /v1/files`, cada sesión con su fecha) a espacios de un re1n local: el backend de `main` (`00750ee`, el
  mismo que producción) compilado con el motor en `REIN_REF` (`a840256`), y una base aparte, `rein_bench`. El contexto
  se pide con `POST /v1/context`. Antes de gastar se compara, sin modelo, que el `first` del producto sea idéntico al
  de la sonda. Si lo es, las cifras de la sonda son las del producto. Si no lo es, se miden por el producto.

## Brazo `tool`: re1n como lo usa un agente

Escrito el 11 de diciembre de 2026, antes de correrlo y con el paso 2 todavía sin cerrar.

**Lo que se vio, gratis.** De 120 contextos pedidos por `POST /v1/context` al re1n local de producción, los 120 son
idénticos a los de la sonda. El contexto también trae un system («Ask for more with knowledge if what you have is
not enough.») y la herramienta `knowledge` (buscar con `query` o leer con `path`). Un agente conectado por MCP o por
la API la tiene a mano. Los pasos 1 y 2 responden en una sola llamada y no la usan.

**Qué es.** Las 500 preguntas en un espacio con el presupuesto por defecto del producto (2000). El system es
`INSTRUCTION` más el system de re1n. gpt-4.1-mini recibe la herramienta (pasada a function calling) y cada llamada
va a `POST /v1/run` con lo que ya se mostró (`recalled`, `shown`). Tiene como máximo 4 vueltas de herramienta; en la
quinta se le pide la respuesta sin herramienta. El juez es el mismo. Tope: US$ 1,5.

**Predicción P8:** `tool` en 2000 acierta 5 puntos o más que el 2000 de una sola llamada en total, y 10 o más en
multisesión, con menos costo por pregunta que el 7000 de una sola llamada.

## Paso 3, cambio antes de generar: hechos con esquema y el brazo `layers`

Escrito el 11 de diciembre de 2026. De las 60 preguntas del paso 3 solo están aprendidas las 48 sesiones de una
(`gpt4_194be4b3`, para revisar la idea), y de ningún brazo hay respuestas.

**Por qué.** Con `facts` en prosa, los 4 instrumentos se capturaron, pero ninguno con su tipo, aunque el prompt lo
pedía. El Korg B1 apareció en dos sesiones, y un pedal comprado en Guitar Center se cuenta como guitarra si nadie dice
que no es un instrumento. La idea del usuario es organizar la memoria en tres capas (general, intermedia y
específica) para encontrar las cosas por índice. Para que eso funcione, el tipo tiene que ser un campo obligatorio.

**Qué cambia.**
- `facts` pasa a ser una lista JSON con esquema estricto: `date` (absoluta), `dated` (si el usuario dijo cuándo),
  `kind` (el tipo general, en singular), `area` (un área más amplia), `thing` (lo específico, con nombre o marca),
  `action` (un verbo: owns, bought, returned, attended, …) y `detail`.
- Cada hecho se escribe como una línea `fecha · kind (area) · thing · action · detail` en `facts/<sesión>.md`, igual
  que antes.
- **Brazo nuevo `layers`:** `facts` más un archivo `kinds/<kind>.md` por tipo, armado con todas las sesiones de ese
  historial sin conocer la pregunta. Lista cada cosa una sola vez (normalizada en minúsculas) con sus acciones y
  fechas. Su fecha es la de su hecho más reciente.
- **Brazos:** `index`, `facts` y `layers` (`both` sale). Mismas 60 preguntas, mismo presupuesto (7000), misma
  respuesta y mismo juez.

**Predicción P9:** `layers` acierta 5 puntos o más que `facts` en multisesión. Las preguntas de contar o juntar
(«how many», «total», «in total», «all») son las que más suben.
- Revisado en la pregunta de prueba antes de correr: el título de `kinds/<kind>.md` no lleva el total de cosas. Daba 8
  instrumentos, contando los que el usuario solo pensaba comprar y las menciones de «guitar» sin marca, cuando tiene
  4. El total invita a contar de más; cada línea dice qué se hizo con la cosa (`owns`, `plans`, …).

## Brazo `rawrag`: el control de la literatura

Escrito el 11 de diciembre de 2026, antes de generar contextos o respuestas de este brazo.

**Por qué.** En la revaluación común de OmniMemEval, con gpt-4.1-mini como lector, lo mejor ronda el 89 % en
LongMemEval-S. Un baseline simple sobre texto crudo (RAW-RAG, arXiv 2610.30755) saca 87,5 a 89,9 % con ese lector y
unos 4.100 tokens, y en multisesión 77,7 a 79,2 %, contra nuestro 64,7 % en 7000. Toda capa nueva de Rein (hechos,
`kinds`, páginas de concepto) tiene que ganarle a este control con los mismos tokens; si no, no entra. El usuario lo
pidió así el 11 de diciembre: llegar a lo alto con lo que otros ya hicieron y mejorarlo.

**Método**, igual a su mejor configuración y con modelos locales en una RTX 3060, sin costo de API:
- Cada pregunta busca solo en su propio historial. Cada sesión se escribe `role: content` por turno, bajo su fecha.
- Ventanas de 256 tokens con 32 de solape (tokenizador de Qwen3).
- Qwen3-Embedding-4B elige las 128 ventanas más cercanas a la pregunta (coseno). La pregunta va con la instrucción
  que recomienda el modelo.
- Qwen3-Reranker-4B puntúa cada par pregunta y ventana, y quedan las 15 mejores, con un tope de 5.000 tokens.
- El contexto lleva el mismo marco que el producto («Pieces of your files like the request:», cada pieza con su sesión y
  fecha, ordenadas de la más vieja a la más nueva, luego la fecha de hoy y la pregunta).
- Misma respuesta (gpt-4.1-mini, temperatura 0, la misma instrucción) y mismo juez.
- Preguntas: las mismas 60 de multisesión del paso 3 (semilla 13). Se compara en pares contra el 7000 del paso 2 en esas
  mismas preguntas, y contra los brazos del paso 3 cuando estén.
- Tope de gasto: US$ 1.

**Predicción P10:** `rawrag` acierta 8 puntos o más que el 7000 de una sola llamada en estas 60 preguntas.

**Predicción P11:** `rawrag` muestra la evidencia completa en tantas preguntas o más que el 7000, con 5.000 tokens o
menos.

**Si P10 se cumple**, siguen dos brazos antes de las 500: `hybrid` (BM25 de Rein más el buscador denso, unidos por
rango recíproco, y después el reordenador) y `rawrag` más las páginas `kinds` del paso 3.

## Examen limpio de las páginas por tipo (`layers`)

Escrito el 11 de diciembre de 2026, antes de aprender sesiones o generar respuestas de este examen.

**Resultado que motiva el examen.** En las 60 preguntas del paso 3, `layers` acertó 72,9 % contra 66,1 % de `base`
en las mismas 59 comunes (5 a 1), y 67,8 % del oráculo. P9 se cumplió (5 a 0 contra `facts`, p = 0,063). La revisión
encontró tres problemas que impiden tomarlo como resultado:
- El prompt de hechos se escribió mirando una pregunta del examen: trae «Korg B1 piano» y la regla del pedal, de
  `gpt4_194be4b3`, y sus ejemplos de tipos coinciden con temas de 10 de las 60 preguntas. En esas 10, `base` y
  `layers` dieron igual; las 5 ganancias salen de las otras 49.
- Esas 60 preguntas ya se miraron al diseñar: son desarrollo, no examen.
- Solo se probó multisesión.

**Qué cambia.**
- **Preguntas nunca vistas:** fuera las del paso 3, el piloto, las de humo y la de prueba (112). Quedan las 66
  multisesión restantes, y 20 temporales y 20 de actualización elegidas al azar (semilla 17). Son 106 en total, en
  `exam-ids.txt`.
- **Prompt limpio:** sin ejemplos de tipos, cosas, áreas ni acciones, sin la regla del pedal y sin nada sacado de una
  pregunta. Solo define cada campo. Pide solo los hechos (sin `note` ni `questions`). Se guarda en
  `notes-clean.jsonl`, aparte de lo anterior.
- **Brazos:** `base` (el motor tal cual) y `layers` (hechos más `kinds/<kind>.md`), los dos en la misma corrida,
  con el mismo presupuesto (7000), la misma respuesta y el mismo juez.
- **Revisión a mano:** se leen todas las diferencias entre los dos brazos para confirmar que el juez acierta.
- Tope: US$ 5,50.

**Predicción P12:** en las 66 multisesión, `layers` acierta 5 puntos o más que `base`.

**Predicción P13:** en las 40 temporales y de actualización, `layers` no pierde más de 2 puntos contra `base`. En
actualización acierta igual o más, porque cada cosa lleva sus acciones con fecha.

Prueba: McNemar pareado. Si P12 se cumple con p < 0,05, la idea se puede plantear con la cifra de este examen, al lado
de lo que cuesta guardar.

## Motor: las voces de una conversación (gratis, sin modelo)

Escrito el 11 de diciembre de 2026, después de medir en las 218 preguntas ya usadas y antes de mirar las 282 nunca
vistas.

**Qué cambió en el motor.**
- `Store::voices`: quien arma la tienda nombra las voces de sus archivos (`user`, `assistant`). Cada turno se corta
  aparte, un trozo tiene una sola voz, y un trozo que empieza a mitad de un turno dice de quién es.
- `Options::voices`: el peso de cada voz en el ranking. Baja esos trozos sin sacarlos.
- `Options::in_time`: los archivos se muestran del más viejo al más nuevo. No cambia qué entra, así que no se puede
  medir gratis. Queda apagado.
- Sin voces, el motor da lo mismo que antes: la paridad con el motor medido pasa.

**Lo medido en las 218 ya usadas** (199 sin abstención; toda la evidencia en el contexto / turnos con evidencia):

| Presupuesto | Motor de hoy | Voces | Voces y asistente 0,5 | Voces y asistente 0,25 |
|---|---|---|---|---|
| 2000 | 82,9 % / 75,4 % | 84,9 % / 78,2 % | 91,0 % / 88,4 % | 90,5 % / 89,4 % |
| 7000 | 93,0 % / 90,3 % | 97,0 % / 89,7 % | 97,5 % / 93,3 % | 99,5 % / 96,4 % |

**Elección:** voces y asistente 0,25, la mejor en 7000 y empatada en 2000. Las preguntas sobre lo que dijo el asistente
son las que un peso bajo puede romper, y en las 218 solo hay 6.

**Confirmación en las 282 nunca vistas, con los cuatro brazos:**
- **P14:** con 0,25, toda la evidencia llega 5 puntos o más que con el motor de hoy en 2000.
- **P15:** en las preguntas sobre lo que dijo el asistente, 0,25 no pierde más de 2 puntos contra el motor de hoy, en
  ningún presupuesto. Si pierde más, queda 0,5, si 0,5 cumple esto mismo.
- **P16:** armar el índice cuesta menos de 10 % más y el contexto menos de 0,2 ms más.

Solo se mide qué llega al contexto: ninguna respuesta de estas 282 se mira, así que siguen limpias para una prueba con
modelo.

**Resultado en las 282 nunca vistas** (271 sin abstención; toda la evidencia / turnos con evidencia, en 2000):

| | Motor de hoy | Voces | Voces y 0,5 | Voces y 0,25 |
|---|---|---|---|---|
| Todas | 92,3 % / 85,3 % | 94,5 % / 85,7 % | 94,5 % / 90,3 % | 95,9 % / 89,3 % |
| Lo que dijo el asistente (50) | 100 % / 92 % | 100 % / 86 % | 100 % / 86 % | 100 % / 78 % |

- **P14 falla:** 0,25 sube 3,6 puntos, no 5. Las 282 casi no tienen preguntas de varias sesiones (1), que es donde las 218
  ganaban más.
- **P15 falla:** lo que dijo el asistente pierde 14 puntos con 0,25 y 6 con 0,5 (en 7000: 6 y 2). Cortar en cada turno
  separa la pregunta del usuario del comienzo de la respuesta: sin peso ya pierde 6.
- **P16 se cumple:** armar el índice cuesta 4 % más (13,1 a 13,6 ms) y el contexto 0,06 ms más.

## Motor: las voces, segunda y tercera forma (diseñadas después de ver el alcance de las 282)

Desde aquí, el alcance de las 282 ya no confirma nada limpio: las formas nuevas se diseñaron mirándolo. Sus respuestas
siguen sin mirarse. La confirmación de verdad tiene que ser con modelo o en otro benchmark, y la decide el usuario.

**V2: los cortes de siempre y solo la etiqueta.** Cada trozo dice la voz en que empieza, y pesa por ella. Resultado
(todas, 2000, toda la evidencia / turnos): en las 218, 0,5 da 85,9 % / 81,5 % (V1: 91,0 % / 88,4 %); en las 282, 93,7 % /
85,7 %, con lo del asistente en 90 % (−2). Cumple P15 y gana poco. Además, con 0,25 lo que dijo el usuario pierde 21
puntos en las 282: un trozo que empieza al final de una respuesta y trae un turno del usuario pesa como el asistente.

**V3, fijada antes de medirla** (11 de diciembre de 2026):
- Cada turno empieza su trozo. Un turno de menos de medio trozo (450 caracteres) viaja con el comienzo del turno
  siguiente: la pregunta corta sigue con su respuesta.
- Un trozo pesa como la voz de más peso que contiene. Un peso bajo nunca arrastra las palabras de otra voz.
- La etiqueta, como en V2: un trozo que empieza a mitad de un turno dice de quién es.

Criterios, con los cuatro brazos (hoy, V3, V3 y 0,5, V3 y 0,25):
- **G1:** lo que dijo el asistente (50 en las 282) no pierde más de 2 puntos de turnos contra el motor de hoy, en 2000 ni
  en 7000.
- **G2:** ningún tipo con 20 preguntas o más pierde más de 2 puntos de turnos, en ninguno de los dos grupos.
- **G3:** en las 218, toda la evidencia en 2000 sube al menos 5,4 puntos (dos tercios de lo que subía V1 con 0,5).
- Queda el peso más bajo que cumple G1 y G2; si ninguno cumple G3, queda V3 sin peso solo si no pierde nada, y si no,
  la forma de hoy.

**Resultado de V3** (toda la evidencia / turnos con evidencia):

| | Hoy | V3 | V3 y 0,5 | V3 y 0,25 |
|---|---|---|---|---|
| 218 usadas, 2000 | 82,9 % / 75,4 % | 81,9 % / 76,1 % | 85,9 % / 84,2 % | 85,4 % / 85,0 % |
| 218 usadas, 7000 | 93,0 % / 90,3 % | 93,5 % / 90,4 % | 94,5 % / 92,0 % | 95,0 % / 92,6 % |
| 282 nunca vistas, 2000 | 92,3 % / 85,3 % | 93,0 % / 84,6 % | 93,0 % / 88,1 % | 93,0 % / 87,7 % |
| 282 nunca vistas, 7000 | 97,0 % / 92,9 % | 96,3 % / 92,4 % | 97,0 % / 93,4 % | 97,4 % / 93,4 % |
| Lo que dijo el asistente, 2000 / 7000 (turnos) | 92 % / 96 % | 90 % / 96 % | 92 % / 94 % | 90 % / 94 % |

- **G1 se cumple** con 0,5 y con 0,25: lo del asistente pierde 2 puntos como mucho.
- **G2 se cumple** con 0,5 y con 0,25: ningún tipo de 20 preguntas o más pierde más de 2 puntos. V3 sin peso no lo cumple
  (preferencias −4,2 y actualizaciones −2,3 en 2000).
- **G3 falla:** en las 218, toda la evidencia en 2000 sube 3,0 puntos con 0,5 y 2,5 con 0,25, no 5,4.
- **Por la regla escrita antes:** ninguno cumple G3 y V3 sin peso pierde, así que la prueba de producto sigue con la forma
  de hoy. Las voces y su peso quedan en el motor como opciones apagadas: sin voces nombradas, el motor da lo mismo que
  antes (la paridad pasa), y armar el índice cuesta 0,5 ms más (4 %).
- Lo que el alcance no mide: con voces, 0 % de los trozos llegan sin decir quién habla (hoy, 80 %). Si eso ayuda al
  modelo a responder, solo lo dice una prueba con modelo, y esa la decide el usuario.
