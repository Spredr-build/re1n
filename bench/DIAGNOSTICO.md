# Por qué Rein se queda atrás: los informes, uno por uno

Escrito el 4 de diciembre de 2026, sin llamar a ningún modelo: todo sale de las corridas guardadas y de rearmar, con lo
compilado en caché, lo que cada condición le mostró al modelo. Se leyeron todos los informes del banco (v1, v2 a v7,
LongMemEval, los seis de LongBench v2, el agente del lab, la latencia y el estado del arte). Los números nuevos se
repiten con los scripts de `diagnostico/` (ver al final).

## En una frase

Fuera de la tienda, lo que Rein agrega a un RAG por palabras no ayuda o estorba: la nota de cada archivo angosta la
búsqueda, lee menos texto que RAG, y la herramienta para buscar más no compensa. Lo que gana en la tienda lo gana en
pocas preguntas, contra un RAG sin herramienta, y contado por corrida en vez de por pregunta.

## 1. La nota de cada archivo, pegada a cada pedazo, angosta la búsqueda (causa confirmada)

Rein indexa cada pedazo junto con la nota y las preguntas compiladas **de todo su archivo**
(`engine-js/src/context.mjs:46`, igual en la versión de LongMemEval). Si la nota de un archivo se parece a la pregunta,
todos sus pedazos suben juntos y ocupan los lugares que irían a otros archivos.

Contextual Retrieval de Anthropic, que el estado del arte cita como modelo, hace otra cosa: le escribe a **cada pedazo**
su propio contexto. Una nota común a todo el archivo no distingue entre sus pedazos; solo empuja el archivo entero.

| LongMemEval, las 120 preguntas, 8 pedazos | RAG | Rein | Rein con notas y preguntas en blanco |
|---|---|---|---|
| Sesiones distintas en lo que vio el modelo | 3,95 | **2,77** | 3,95 |
| Preguntas en que vio todas las sesiones con la respuesta | 100 | **92** | 100 |
| · varias sesiones (de 20) | 12 | 9 | 12 |
| · razonamiento temporal (de 20) | 15 | 12 | 15 |
| · datos que cambian (de 20) | 20 | 18 | 20 |

Con las notas en blanco, Rein vuelve exactamente a lo que ve RAG. Las clases donde pierde evidencia son las mismas donde
pierde aciertos. En la 0.2 pasa lo mismo: en LongBench v2 ve 5,62 partes distintas del contexto con notas y 6,98 sin
ellas.

De las 33 fallas de Rein en LongMemEval, en 18 no tenía delante alguna sesión con la respuesta (RAG: 15 de 35). Ejemplo,
`f9e8c073`: «¿a cuántas sesiones del grupo de duelo fui?». Rein solo vio la sesión de mayo («tres») y respondió tres;
RAG vio también la de octubre («cinco») y acertó.

## 2. Lo compilado no gana fuera de la tienda, y en la tienda gana en trampas que escribimos nosotros

- **Sin notas acierta igual en LongBench** (`PREREGISTRO-lb2-sin-notas.md`): +1,7 y +0,2 puntos sin ellas. Compilar con
  un modelo, la idea central («compilar una vez, al escribir»), no muestra aporte medible fuera de la tienda.
- **El agente real corre sin notas** (`INTEGRACION.md`): compila sin modelo. Lo que se mide en el lab no es la tesis.
- **En la tienda, las victorias sobre RAG salen de tres mecanismos** que la misma persona diseñó junto con las preguntas
  (`diagnostico/store-per-task.mjs`):
  - **el precio viejo**: la nota «lista 2025, ya no vale» (`pintura-stock`, `h-lc210-precio`, `n-tx405-precio`);
  - **el vocabulario**: las preguntas compiladas por archivo unen «plata» con «reembolso» (`reembolso`,
    `m-donde-devolver`). Un RAG con embeddings probablemente también lo resolvería;
  - **la memoria con fechas** (`envio-ana`, `n-ana-direccion`).
- **Nunca se midió la tienda sin notas.** Es justo donde las notas deberían aportar, y la forma que usa el agente.

## 3. La herramienta para buscar más no compensa

En LongMemEval, Rein buscó más en 32 de 120 preguntas. Le faltaba evidencia en 28: buscó en 17 y acertó en 10. De las 18
que falló sin evidencia, en 11 **sí buscó**. Buscar otra vez usa el mismo buscador del punto 1, que vuelve a traer los
mismos archivos. En el agente del lab leyó 1,04 veces por respuesta: casi nunca pide más.

## 4. Lee menos texto que RAG fuera de la tienda

- El presupuesto de 2.000 tokens se cuenta como 4 caracteres por token y se queda corto en tokens reales (unos 3.000 en
  la tienda y unos 3.500 en LongBench), pero aun así lee menos que el RAG contra el que se compara (4.165 contra 7.534 en
  LongBench).
- Leer más mejora: 4.000 con vecinos sumó +4,9 puntos en 135 preguntas (p = 0,061) y +3,4 en 254 nuevas (p = 0,082).
  Juntas, 389 preguntas, +3,9 (p = 0,010, exploratorio). Varios documentos pasó de 52,1 % a 58,1 % en las 254. Cada prueba
  sola quedó sobre el 0,05 fijado, y por eso los valores por defecto no cambiaron. La señal va siempre para el mismo lado.
- RAG con pedazos grandes le gana a RAG con pedazos chicos, 18 a 10, con la misma búsqueda (`PREREGISTRO-lb2-rag2.md`).

## 5. Las cifras de la tienda están contadas por corrida, no por pregunta

Un «par» de los informes es tarea × tamaño × repetición. Una pregunta que RAG siempre falla cuenta 6 o 9 veces, y la
prueba de signos trata esas repeticiones como si fueran independientes.

| horse-6 contra | contado por corrida (informes) | contado por pregunta |
|---|---|---|
| RAG, Haiku | 51 a 4, p < 0,0001 | **12 a 2**, p = 0,013 |
| RAG, Opus | 32 a 1 (38 a 1 con todas las rondas) | **9 a 0**, p = 0,004 |
| RAG con búsqueda, Haiku | 28 a 4, p < 0,001 | **7 a 2, p = 0,18** |
| RAG con búsqueda, Opus | 10 a 1, p = 0,012 (15 a 1 con todas las rondas) | **5 a 0, p = 0,063** |
| RAG, Opus, las 10 nuevas | 6 a 0, p = 0,031 | **1 a 0**: una sola pregunta (`m-donde-devolver`) |

- Contra RAG sin herramienta, la ventaja aguanta por pregunta, pero mucho más débil.
- **Contra RAG con búsqueda, que es el rival justo, deja de ser significativa.** En las 10 preguntas nuevas, Haiku queda
  2 a 3 y Opus 0 a 0 (`runs/v6-results.md`).
- La tienda está en el techo: 99 % para casi todo. De la v3 a la v6, cada cambio se aceptó porque «no pierde» en ella,
  sobre preguntas ya vistas. En el techo esa prueba casi no puede ver una pérdida.

## 6. Muestras chicas que no se repiten

- **Un documento:** 86,7 % en las 15 primeras preguntas de LongBench, que el README y la página usaron como la clase
  donde Rein gana. En las 127 de la confirmación: **47,5 %**.
- Rein 0.2 sobre las 254 de la confirmación acierta 49,5 %, sin rival en esa tanda: ni RAG ni el contexto completo se
  corrieron ahí. El contexto completo no se corrió en ninguna pregunta nueva.
- Haiku cambia unas 6 de 45 respuestas entre corridas con la misma entrada. Con 45 preguntas solo se puede decir «empata».

## 7. Pruebas que midieron otra cosa

- **LongMemEval no usó la memoria de Rein.** El runner llama a `context({ request, query })` sin `subject` ni
  `memory`: cada sesión fue un archivo, y Rein compitió como buscador de documentos. La parte que consolida «lo cierto
  hoy» (`memory.mjs`), pensada justo para los datos que cambian, no corrió. Además se midió solo la 0.1.
- **LongBench cortó cada contexto en partes ciegas de 10.000 caracteres** (`lb2/run-lb2.mjs:71`), sin respetar dónde
  empieza y termina cada documento. La nota de una parte puede describir el final de un documento y el comienzo de otro.
  Eso pega justo en varios documentos.
- **El agente del lab (+31,7) mezcla dos cosas:** el tope de 80 KB del agente de hoy, que solo lee completos sus primeros
  80 KB de 184 (por eso «whole» citó el precio viejo en 12 de sus 120 respuestas), y Rein. La comparación justa, el mismo agente leyendo
  los 184 KB (`s06-full`), está pendiente. Tampoco estaba preregistrada.

## 8. Lo que no es el problema

- **La velocidad.** Armar un contexto tarda menos de 0,35 ms (`latency/README.md`).
- **La instrucción de decir «no sé».** En LongMemEval, la mayoría de las fallas de las tres condiciones son de ese tipo
  (Rein 25 de 33, RAG 26 de 35, el historial completo 11 de 17). Pesa parejo y no explica la diferencia. Sí confirma que
  el cuello de botella es traer la evidencia.

## Por qué nos quedamos atrás

1. **Lo propio de Rein estorba al buscar.** La nota por archivo concentra la búsqueda (§1). Fuera de la tienda no suma
   aciertos (§2), y la herramienta repite el mismo sesgo (§3).
2. **Lee poco.** Los valores por defecto leen menos texto que el RAG contra el que se compara, y leer más ayuda (§4).
3. **El banco donde gana no puede mostrar que pierde.** Está en el techo, con preguntas y trampas escritas por el autor,
   y los pares se cuentan por corrida (§5).
4. **Las pruebas externas no midieron la tesis:** ni la memoria (LongMemEval), ni archivos con sus límites reales
   (LongBench), ni el agente contra leerlo todo (lab) (§7).

## Lo que hay que corregir en lo publicado

- `rn.c4.src` y `rn.ts.r5` de la página /rein, y el README de Rein: «51 a 4 y 32 a 1, p < 0,0001» está contado por
  corrida. Por pregunta: 12 a 2 (p = 0,013) y 9 a 0 (p = 0,004), y contra RAG con búsqueda no es significativo.
- `rn.c4.t` («RAG se equivoca 1 de cada 10, Rein menos de 1 de cada 100»): es contra RAG sin herramienta. Hay que
  nombrarlo.
- El README dice que Rein gana con un documento (86,7 %). No se repitió: 47,5 % en 127.

## Lo que se probó, y lo que quedó (4 de diciembre)

**Repartir entre archivos (`spread` 0,5) parecía arreglar §1 y en realidad empeora: queda como opción, apagada.** Cada
pedazo que la búsqueda toma de un archivo baja a la mitad a los siguientes de ese archivo. Contado como en §1 (al menos
un pedazo de la sesión con la respuesta), ganaba en todo: LongMemEval 99 → 114 de 120, 316 → 340 de 374 preguntas
nuevas, la tienda 133 → 137. Pero esa cuenta premia por diseño a lo que toca más sesiones, que es justo lo que hace
repartir. LongMemEval marca el turno exacto con la respuesta (`has_answer`), y contado por ese turno
(`diagnostico/turn-evidence.mjs`, la mitad del turno a la vista):

| | RAG | 0.2 | `spread` 0,5 |
|---|---|---|---|
| 357 preguntas nuevas, sin notas, presupuesto: llega cada turno con la respuesta | | 253 | 183 (gana 3, pierde 73) |
| Las mismas, 8 pedazos | 237 | 237 | 177 |
| Las 120 con notas (116 con turno marcado), presupuesto | | 82 | 59 (gana 6, pierde 29) |
| Las mismas, 8 pedazos | 79 | 75 | 54 |
| Sesiones distintas en el primer mensaje, 357 sin notas | | 5,8 | 11,0 |

Con un criterio más blando (que llegue algo del turno) pasa lo mismo: 261 contra 202. Repartir muestra el doble de
sesiones y deja fuera el segundo pedazo de la sesión buena, que muchas veces es el que tiene la respuesta. En la
tienda, donde las pruebas miran datos concretos y no sesiones, sí ganaba 4 a 0; por eso queda como opción.

Esto también achica §1: contado por turno, las notas le cuestan a Rein 4 preguntas de 116 frente a RAG (75 contra 79
con 8 pedazos), no 8 de 120 como decía la cuenta por sesión.

**Buscar otra vez sin repetir sí queda.** La tarea recuerda los pedazos que se le mostraron (en el primer mensaje, en
búsquedas y en lecturas) y las búsquedas los dejan fuera; si todo lo que coincide ya se mostró, lo dice («ya está más
arriba»). Leer un archivo por su ruta lo trae entero igual. Con las 42 búsquedas reales de LongMemEval, contado por
turno, la respuesta termina leída en 16 de 29 preguntas en vez de 14 (con `spread` 0,5 encima, 12). Por el arnés,
`shown` viaja con la tarea como `recalled`.

Los dos motores siguen iguales palabra por palabra (662 contextos). Ninguno de los dos cambios está medido con el modelo.
`PREREGISTRO-spread.md` se retiró antes de correr: su H1 se elegía con la cuenta por sesión.

La lección es la misma de §5 con otra cara: **una medida gruesa elegida antes de mirar puede premiar justo lo que se
está probando.** Antes de aceptar un cambio de búsqueda, medirlo por turno o por dato, no por archivo tocado.

## Repetir estos números

Todo sin API, desde `rein/bench`:

```sh
git -C .. archive 0143ad5 engine/src | tar -x -C diagnostico/engine-lme   # el motor con que corrió LongMemEval
node diagnostico/lme-evidence.mjs > lme.json                # §1: sesiones vistas por RAG y Rein
BLANK=1 node diagnostico/lme-evidence.mjs > lme-blank.json  # §1: Rein con notas y preguntas en blanco
node diagnostico/lb2-spread.mjs > lb2.json                  # §1 y §4: LongBench, partes y caracteres que ve cada uno
BLANK=1 node diagnostico/lb2-spread.mjs > lb2-blank.json
node diagnostico/store-per-task.mjs                         # §5: la tienda por pregunta (horse-6 contra rag)
node diagnostico/store-per-task.mjs horse-6 rag-buscar
node diagnostico/search-bench.mjs --heldout --tool          # las formas de repartir, a mano; y la herramienta otra vez
node diagnostico/engine-check.mjs                           # lo mismo con el motor de verdad (createRein), por sesión
node diagnostico/turn-evidence.mjs                          # por el turno con la respuesta, 374 sin notas
node diagnostico/turn-evidence.mjs --notes --tool           # las 120 con notas, y las búsquedas reales otra vez
git -C .. archive 8dbe93b bench/engine-js/src | tar -x -C diagnostico/engine-02   # 0.2, para el preregistro
node lme/run-spread.mjs --dry                               # la muestra congelada del preregistro, sin API
```

«Sesión vista» quiere decir que al menos un pedazo de esa sesión llegó al modelo. Es una medida gruesa: puede contar
una sesión aunque falte justo el pedazo con la respuesta.
