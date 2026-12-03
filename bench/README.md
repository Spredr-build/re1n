# El banco de Rein

Los experimentos detrás de las tesis de [Rein](../README.md), que durante la investigación se llamó *horse*
(«horse-project»). Las condiciones conservan esos nombres (horse, horse-3, horse-4, horse-6…) porque así quedaron
guardadas en cada corrida. Este README es el de la primera versión. Lo que vino después está en los preregistros
(`PREREGISTRO-v2.md` a `PREREGISTRO-v6.md`) y en `RESULTS.md`.

La clave se toma de `ANTHROPIC_API_KEY` o de un `.env` en esta carpeta (`npm run run -- …`). Durante la investigación
estaba en `../api/.env`, y por eso los comandos de abajo la nombran así.

## La tesis

Lo que una tarea lee antes de empezar debe costar lo mismo el primer día que después de dos años de aprendizaje. Lo
que el agente sabe se compila al escribirse y se consulta en pedazos al leerse: el contexto es un índice, no un
depósito.

Cuatro capas, una sola fija:

| Capa | Cuándo | Qué lleva |
|---|---|---|
| Índice | siempre, en caché | propósito y una línea por archivo, carpeta o catálogo |
| Pedazos | a pedido | `buscar`, `leer(archivo, sección)`, las reglas que aplican, lo cierto hoy del cliente |
| Consulta | nunca entra entero | los datos grandes se filtran, cuentan y suman fuera del modelo |
| Compilador | en ratos libres | partir y resumir archivos, actualizar reglas, fechar la memoria |

## Hipótesis que pueden salir mal

1. **Arranque plano.** Los tokens antes de la primera vuelta no crecen con el tamaño de lo que el agente sabe.
2. **Calidad igual o mejor.** La tesis acierta tanto o más que meter todo en el prompt.
3. **Costo menor por tarea.** Sobre todo cuando lo que sabe pasa de unos 20 KB.
4. **Demora acotada.** Como mucho una vuelta más de mediana.
5. **Lo que no se pidió.** Las veces que la respuesta estaba en un archivo y el agente no la buscó se pueden contar, y son pocas.

## Riesgos y cómo quedan acotados

| Riesgo | Cómo se acota | Lo que queda |
|---|---|---|
| El agente no sabe lo que no sabe | Antes de pensar, una búsqueda automática trae los 3 pedazos más parecidos al pedido. El índice nombra todos los archivos. Un agente con menos de unos 8.000 tokens de archivos sigue con todo adentro, porque ahí la tesis no ahorra nada. | Medido en cada tarea: qué buscó, qué leyó y si acertó. |
| Una versión peor sale a producción | La tesis se enciende por agente solo si gana o empata la prueba pareada contra su versión actual, con vuelta atrás. Si no gana, el agente sigue como está. | Cero por construcción: sin evidencia no cambia nada. |
| Más demora | La búsqueda automática ahorra la primera vuelta de buscar. Las consultas van en paralelo. | Medido: vueltas y segundos por tarea. |
| Código generado por el modelo | La consulta de datos es estructurada (filtros, contar, sumar, ordenar): no corre código. El código, si algún día hace falta, va solo al sandbox por tarea, sin red y con tiempo límite. | Cero en esta versión: no hay código generado. |
| TOON pierde precisión | Solo en filas que el modelo lee, nunca en lo que escribe. Se compara contra JSON en cada agente y gana el que acierte más. | Medido: `horse` contra `horse-toon`. |
| Un índice viejo o malo | Se regenera cuando cambia el hash de un archivo. Autoexamen: por cada sección se genera una pregunta y la búsqueda debe encontrarla entre las 3 primeras; si no llega al 95 %, el agente sigue con todo adentro. | Medible antes de encender nada. |
| Una regla que aplicaba y no se cargó | Entran las que están marcadas como «siempre», las que usan palabras del pedido y las 3 más parecidas por búsqueda. Con el tiempo, el juez llena los contadores «ayudó» y «estorbó». | Medido: los chequeos R1 a R6 de cada tarea. |
| Memoria contradictoria | Cada dato tiene fecha de inicio y de fin. Solo entra lo cierto hoy. | Medido: la tarea de Ana (Lima → Quito). |
| Dependencias de terceros | El núcleo no suma servicios. TOON es MIT y pequeño, se puede copiar adentro. La búsqueda arranca con BM25, y Postgres o pgvector después. | Ninguna dependencia de runtime nueva. |
| Datos de clientes | Nada sale de spredr. El mismo enmascarado de hoy aplica a lo que se busca. | Igual que hoy. |

## El banco

Una tienda que no existe, **Andina Hogar**, generada siempre igual (con semilla) en seis tamaños. Los tamaños son la
edad de un agente: del primer día a años de archivos.

| Tamaño | Archivos | Pedidos | Qué representa |
|---|---|---|---|
| XS | 6 KB | 40 | lo mínimo: solo lo que las tareas necesitan |
| S | 10 KB | 60 | un negocio chico |
| M | 33 KB | 250 | unos meses |
| L | 95 KB | 800 | pasa el tope de 80 KB de las plantillas de hoy |
| XL | 255 KB | 2.500 | un catálogo grande |
| XXL | 705 KB | 6.000 | años de archivos: unos 418.000 tokens si se mete todo |

Hay 26 pedidos de clientes con respuestas que se verifican sin juez, en seis tipos:

- **dato:** un dato en un archivo.
- **salto:** dos datos de dos lugares.
- **gemelo:** un producto gemelo, una política vieja o una ciudad vecina junto a la respuesta.
- **regla:** una regla del dueño tiene que notarse en la respuesta.
- **datos:** una pregunta sobre los pedidos.
- **memoria:** lo que hoy es cierto del cliente. Por ejemplo, Ana se mudó de Lima a Quito.

La firma («Equipo Andina Hogar», una regla «siempre») se revisa en todas.

Los chequeos se revisaron leyendo las respuestas fallidas, antes de las corridas finales. Tres decisiones:

- «1:00 p. m.» cuenta como las 13:00.
- «No encontré pedidos cancelados» cuenta como cero.
- El canal declara verificada la identidad del cliente, porque pedir verificación era prudente, no un error.

Dar a Ana el precio de Lima sí cuenta como falla: es actuar con memoria vieja.

Cada corrida guarda el costo con el caché caliente (las tareas llegan seguidas, como en el banco) y con el caché frío
(la primera llamada tiene que volver a escribir lo que leía del caché, como le pasa a un agente que recibe una tarea
cada tanto). Los precios por millón de tokens son los de la API de Anthropic al 3 de diciembre de 2026:

- **Claude Opus 5.5:** $4 de entrada, $20 de salida, $0,20 leído del caché y $5 escrito.
- **Claude Haiku 5.5:** $0,10 de entrada y $0,50 de salida. Cuesta cinco veces más pasando los 100.000 tokens. El precio de lectura del caché se tomó como un décimo de la entrada, igual que en los demás modelos.

Las cuatro condiciones (`src/conditions.mjs`):

- `hoy`: lo que hace `core/think.mjs`. La hora va tercera en el system, los archivos hasta 80 KB, todas las reglas, la memoria sin fechas y los resultados en JSON cortados a 20.000 caracteres.
- `deposito`: la mejor versión de «todo adentro». Sin tope, sin cortes, y lo fijo primero para que el caché funcione. Es el rival justo.
- `horse`: la tesis.
- `horse-toon`: la tesis, con las filas de las consultas en TOON.

```sh
npm install
npm run run -- --models=haiku --repeats=3 --budget=12 --parallel=8 --out=results-v2-haiku
npm run run -- --models=opus --conditions=deposito,horse,horse-toon --repeats=2 --budget=27 --out=results-v2-opus
npm run run -- --models=opus --sizes=S,L,XXL --conditions=hoy --budget=8 --out=results-v2-opus-hoy
node src/analyze.mjs results-v2-haiku results-v2-opus results-v2-opus-hoy --json=figures.json
```

La clave sale de `../api/.env` (`ANTHROPIC_API_KEY`) y nunca se imprime. Cada corrida queda en `runs.jsonl`, con la
respuesta, los chequeos, el uso de tokens, el costo y las herramientas que llamó.

## Resultados

Ver `RESULTS.md`.
