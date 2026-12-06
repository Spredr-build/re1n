# Un agente con Rein contra el mismo agente sin Rein, en el lab

4 de diciembre de 2026. Corrida en el lab dev de spredr (imágenes de producción, Supabase dev) a través del mismo
endpoint que usa el panel para «Nueva conversación».

## Qué se comparó

Dos agentes idénticos creados desde la plantilla `support`, con 46 archivos de Andina Hogar XL (184 KB), 40 reglas
publicadas (versión 1) y el modelo Claude Haiku 5.5. La única diferencia es una variable:

- **s06-whole**: como se entrega hoy. Lee sus archivos completos hasta 80 KB y no ve el resto.
- **s06-rein**: `SPREDR_KNOWLEDGE=rein`. Antes de pensar lee los pedazos que se parecen a la pregunta, y luego busca
  más con la herramienta `knowledge` si lo necesita.

Las 40 preguntas del banco son de cuatro tipos, sin las de cliente ni la de cotización:

| tipo | cuántas | qué prueba |
|---|---|---|
| gemelo | 12 | dos versiones parecidas de un dato |
| regla | 14 | una regla del dueño |
| dato | 12 | un dato suelto |
| salto | 2 | unir dos archivos |

Cada pregunta se hizo 3 veces por agente, cada vez en una conversación nueva. Las respuestas las calificaron los
chequeos del banco (`src/tasks.mjs`), con la firma de la regla R6 incluida en todas. Total: 240 tareas.

## Resultado

| | aciertos | tokens por respuesta (mediana) | $ por respuesta | llamadas al modelo | trabajo (mediana) |
|---|---|---|---|---|---|
| **s06-rein** | **113 de 120 (94,2 %)** | **9.042** | **$0,0011** | 1,07 | 69 s |
| s06-whole | 75 de 120 (62,5 %) | 43.171 | $0,0056 | 1,27 | 63 s |

- **Por pregunta** (la unidad que vale: las 3 repeticiones de una pregunta no son independientes, `DIAGNOSTICO.md`
  §5): de las 40, Rein acertó más veces en **15** y whole en **ninguna**; 25 empataron. Prueba de signos p = 0,00006.
  Diferencia **+31,7 puntos**, intervalo del 95 % remuestreando preguntas **+18,3 a +46,7**.
- Contado por corrida (como se escribió primero): 38 pares en que solo acertó Rein, ninguno al revés, intervalo +24,2
  a +39,2. Ese intervalo es más angosto de lo que la muestra permite; citar el de arriba.
- **Gasto total:** Rein usó 1,09 M tokens ($0,14) y whole 6,53 M tokens ($0,68). Rein gasta **unas 5 veces menos**.
- **Lecturas:** Rein leyó sus archivos 1,04 veces por respuesta; casi nunca necesitó buscar de nuevo.

Aciertos por tipo de pregunta:

| tipo | Rein | whole |
|---|---|---|
| gemelo | 34/36 | 16/36 |
| regla | 37/42 | 23/42 |
| dato | 36/36 | 30/36 |
| salto | 6/6 | 6/6 |

Fallos más comunes:
- **s06-whole:** citó el precio viejo (`noPrecioViejo` 12, `precio_R1` 12) y fallaron reglas que dependen de datos que
  no alcanzó a leer (`disponible_R2`, plazos de garantía).
- **s06-rein:** 5 veces mencionó también el precio viejo (`noPrecioViejo`).

Una tarea de whole falló porque el proveedor del modelo respondió 503; cuenta como respuesta mala.

## Contra el rival justo: el mismo agente leyendo los 184 KB (4 de diciembre, tarde)

El agente preparado para leer todo (`s06-full`, `SPREDR_TEXT_MOST=400000`) nunca consiguió máquina en el lab: el equipo
tenía la swap casi llena y el deploy quedó en «waiting-machine». Se corrió a través de `s06-whole` con esa misma
variable (`run.mjs --only=s06-full --via=s06-whole`); las filas se guardan como `s06-full`. Después se quitó la
variable y `s06-whole` quedó como estaba.

Tope de US$ 5: alcanzó para la primera ronda entera (40) y 33 de la segunda; 73 respuestas, US$ 5,28 (el tope se mira al lanzar cada tarea; las que ya estaban en curso lo pasaron).

| | aciertos | tokens por respuesta (mediana) | $ por respuesta |
|---|---|---|---|
| s06-full, lee los 184 KB | **73 de 73 (100 %)** | 115.112 | $0,0724 |
| s06-rein | 113 de 120 (94,2 %) | 9.042 | $0,0011 |
| s06-whole, tope de 80 KB | 75 de 120 (62,5 %) | 43.171 | $0,0056 |

- **Rein contra leer todo, en las mismas 73 respuestas:** Rein acertó 69, leer todo 73. Por pregunta, leer todo acertó
  más en 3 y Rein en ninguna; 37 empatan (p = 0,25; del 95 %, −13,3 a 0,0 puntos). No es significativo, pero el lado
  es claro: **leer todo acierta un poco más, y Rein cuesta unas 64 veces menos por respuesta.**
- **Dónde pierde Rein:** 5 de sus 7 fallos son el precio viejo (la lista de 2025 sigue entre los archivos y Rein la
  muestra junto a la vigente) y 2 son la regla R5 (mencionar la factura). El precio viejo es justo lo que resuelve el
  compilador de Rein: la nota del archivo diría que esa lista ya no vale. En spredr Rein abre los archivos sin
  compilar (`rein/open`, sin modelo), así que esa nota no existe.
- `analyze.mjs` imprime las comparaciones; por pregunta, cada agente cuenta con las rondas que tiene.

## Rein con notas escritas por el modelo del agente (4 de diciembre, tarde)

En spredr Rein abría los archivos sin compilar. Ahora el agente puede compilarlos con su propio modelo
(`SPREDR_REIN_NOTES=model`): Rein le da las instrucciones de su compilador para cada archivo (`rein/asks`), el agente
se las pregunta a su modelo y le pasa las respuestas al abrir el store (`rein/open` con `note` y `questions`). Se
pregunta una vez por versión de cada archivo mientras el agente vive: 92 llamadas para los 46 archivos, compartidas por
las 6 primeras tareas, y ninguna después.

Se corrió por `s06-rein` con esa variable (`run.mjs --only=s06-notes --via=s06-rein`); las filas se guardan como
`s06-notes`. Mismas 40 preguntas, 3 veces cada una. Después se quitó la variable.

| | aciertos | tokens por respuesta (mediana) | $ por respuesta |
|---|---|---|---|
| s06-notes, Rein con notas | **118 de 120 (98,3 %)** | 9.415 | $0,0012 |
| s06-rein, Rein sin notas | 113 de 120 (94,2 %) | 9.042 | $0,0011 |
| s06-full, lee los 184 KB | 73 de 73 (100 %) | 115.112 | $0,0724 |

- **Las notas arreglaron justo lo que se esperaba:** los 5 fallos de precio viejo de Rein desaparecieron
  (`pintura-stock` pasó de 0 a 3 aciertos de 3, `h-lc210-precio` de 1 a 3), y también los 2 de la regla R5
  (`m-garantias-taladros`, de 1 a 3). Aparecieron 2 fallos sueltos que Rein sin notas no tuvo, uno de 3 en cada
  pregunta: R4 (impuestos, `envio-arequipa`) y R3 (revisión, `n-manguera`).
- **Por pregunta no alcanza para afirmarlo:** contra Rein sin notas, gana en 3 y pierde en 2, empatan 35 (p = 1,0;
  del 95 %, −2,5 a +11,7 puntos). Por corrida, 7 contra 2. Contra leer todo, en las mismas 73 respuestas: 71 contra
  73; por pregunta 0 contra 2 (p = 0,50; del 95 %, −4,2 a 0,0).
- **Costo de las notas:** 233.816 tokens de entrada y 20.837 de salida, una vez. A precio de Haiku 5.5 por llamada
  (US$ 0,10 y US$ 0,50 por millón; ninguna pasó de 100.000 tokens) son **US$ 0,034**, menos que la mitad de una
  respuesta que lee todo. spredr lo anotó como US$ 0,169: el agente reportó las 92 llamadas como un solo paso, y
  spredr cotiza un paso como una llamada, a la tarifa de contexto largo por pasar de 100.000. Ya se corrigió: el agente
  parte esos pasos por debajo de 100.000 tokens. El costo por respuesta de la tabla deja ese paso fuera (US$ 0,31 en
  total, de los que US$ 0,169 son ese paso).
- **Lectura:** con notas, Rein queda a 2 respuestas de 73 de leer todo, cuesta unas 60 veces menos por respuesta, y
  las notas se pagan una vez.

## Cómo leerlo

- **Es la comparación contra el agente tal como se entrega hoy, no contra un agente que lea todo.** Los archivos pesan
  184 KB y whole solo lee completos los primeros 80 KB. Parte de su desventaja son archivos que nunca vio. La
  comparación «Rein contra leerlo todo» se midió aparte en LongBench (`PREREGISTRO-lb2-*.md`).
- **El tiempo de trabajo no mide a Rein.** Rein tarda 1 ms en abrir el store. Unos 25 s de cada tarea (y hasta unos
  100 s con 6 tareas a la vez) se van en ai contra la base remota del lab, igual para los dos agentes.
- **Este banco no estaba preregistrado**, a diferencia de los de LongBench. Es una prueba de integración de punta a
  punta, con el mismo método (3 repeticiones, pares, bootstrap y permutación).

## Lo que hubo que arreglar para poder medir

1. **Las reglas no estaban en vivo.** Una regla agregada con `POST /agents/:name/lessons` queda «accepted», pero no
   llega a las tareas hasta que se crea y se publica una versión (`POST /agents/:name/versions` y luego
   `POST /agents/:name/versions/1 {action:"publish"}`). La primera corrida se hizo sin reglas y ningún agente firmaba;
   quedó aparte en `runs-sin-reglas.jsonl`. **Hallazgo para el producto:** desde la API no se ve que esas reglas
   todavía no están en uso.
2. **El agente bajaba sus archivos uno por uno**, unos 100 s antes de pensar. Ahora `core/knowledge.mjs` los baja de 8
   en 8 (rama `rein` de las plantillas, sin commit).
3. **El conteo de tokens se leía demasiado pronto.** 17 tareas recién terminadas daban 0 tokens. `refresh.mjs` vuelve
   a leerlos una vez que ai los suma.

## Archivos

- `runs.jsonl`: las 240 respuestas, con sus chequeos y su conteo.
- `analyze.mjs`: imprime las tablas de arriba.
- `refresh.mjs`: relee los conteos.
- `run.mjs`: la corrida (`node run.mjs --reps=3 --budget=4 --parallel=6`); `run-notes.log`, la de las notas
  (`--only=s06-notes --via=s06-rein --budget=0.5`).
- `setup.mjs`: crea los dos agentes.
- `runs-sin-reglas.jsonl`: la corrida descartada, sin reglas.
