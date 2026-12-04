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

- **Diferencia pareada** (misma pregunta y misma repetición, Rein menos whole): **+31,7 puntos**, intervalo del 95 %
  de **+24,2 a +39,2**, p < 0,0001 con permutación de signos.
- **Pares en que solo acertó uno:** 38 veces Rein acertó donde whole falló, y **ninguna vez al revés**.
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
- `run.mjs`: la corrida (`node run.mjs --reps=3 --budget=4 --parallel=6`).
- `setup.mjs`: crea los dos agentes.
- `runs-sin-reglas.jsonl`: la corrida descartada, sin reglas.
