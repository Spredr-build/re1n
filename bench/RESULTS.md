# horse-project: resultados de la v2 a la v6

Corridas del 3 de diciembre de 2026, preregistradas en `PREREGISTRO-v2.md`. Son 2.625 corridas con Claude Haiku 5.5
y Claude Opus 5.5 sobre el mundo «sucio», en tres tamaños (S 11 KB, L 75 KB y XXL 489 KB). El detalle está en
`runs/v2-results.md` y las cifras, en `runs/v2-figures.json`. La v1, con sus números, quedó congelada en `v1/`.

## Resultado principal (preregistrado)

Las 10 tareas que ninguna versión vio, horse contra RAG, en pares:

| Modelo | Pares | horse gana | Empatan | horse pierde | p | horse | RAG |
|---|---|---|---|---|---|---|---|
| Opus 5.5 | 60 | 6 | 54 | 0 | 0,031 | 100 % | 90 % |
| Haiku 5.5 | 90 | 7 | 82 | 1 | 0,070 | 99 % | 92 % |

- **Opus:** horse gana.
- **Haiku:** la diferencia va a favor de horse, pero no es significativa. Por el criterio preregistrado, eso cuenta como «no pierde», no como «gana».
- **Con el chequeo original** de `h-tx405-stock`, que se corrigió después de correr (ver el preregistro), Opus daba 8 a 0 con p = 0,008 y Haiku, lo mismo. La conclusión no cambia.

## Secundarios

- **Las 35 tareas, contra RAG:** horse gana 31 a 3 con Haiku y 19 a 0 con Opus (p < 0,001 en los dos).
- **Contra RAG con búsqueda,** que es RAG más una herramienta para pedir más pedazos: 18 a 3 con Haiku (p = 0,002) y 4 a 0 con Opus (no significativo). Buena parte de la ventaja sobre RAG la da poder buscar más; el índice y lo compilado suman encima.
- **Contra meter todo en el prompt:** empate en aciertos (5 a 3 con Haiku y 4 a 0 con Opus, ninguno significativo).
- **Por qué gana a RAG:**
  - **Precios viejos.** La lista de 2025: el índice compilado la marcó como histórica y horse da el precio vigente; RAG duda entre los dos. En `pintura-stock`, RAG acierta el 13 % y horse el 100 %.
  - **Vocabulario.** Ante «¿En cuánto tiempo me regresan la plata?», la búsqueda por palabras de RAG no encuentra «reembolso» (0 %).
  - **Reglas.** En las tareas de reglas, RAG acierta entre el 80 % y el 87 % y horse el 100 %, con las reglas recordadas junto al dato.
- **Arranque:** horse lee entre 5.263 y 9.849 tokens; RAG, entre 3.686 y 4.243; meter todo, entre 7.895 y 305.556. **El arranque de horse sí crece**, con la cantidad de archivos: el índice tiene un renglón por archivo. De L a XXL casi no se mueve, aunque el contenido crece 6,5 veces.
- **Costo con Opus en XXL:**

  | | Caché caliente | Caché frío |
  |---|---|---|
  | horse | $0,019 | $0,057 |
  | RAG | $0,020 | $0,028 |
  | Meter todo | $0,102 | $1,547 |

  Con el caché frío, horse cuesta el doble que RAG por su índice.
- **Compilar** costó $0,13 en total (índices, temas de las reglas y memoria de los tres tamaños, más el índice corto), y se paga una sola vez.

## v3: horse-3, RAG y horse juntos (preregistrada en PREREGISTRO-v3.md)

horse-3 arranca como RAG (sin índice en el prefijo, con los 6 pedazos más parecidos antes de pensar) y lleva lo
compilado pegado a cada pedazo: la nota del archivo, las preguntas que responde cada archivo sumadas a la búsqueda,
las reglas recordadas junto al dato y la memoria consolidada. Se midió con 10 tareas nuevas, escritas antes de correr.

| Tareas nuevas | rag | rag-buscar | horse | horse-3 |
|---|---|---|---|---|
| Haiku 5.5 | 91 % | 91 % | 100 % | 98 % |
| Opus 5.5 | 88 % | 90 % | 100 % | 100 % |

**Contra los RAG, en las tareas nuevas:**
- **Opus:** horse-3 le gana a rag 7 a 0 (p = 0,016) y a rag-buscar 6 a 0 (p = 0,031).
- **Haiku:** 8 a 2 contra cada uno (p = 0,11, no concluyente). horse, contra rag, 8 a 0 (p = 0,008).

**Contra horse:** no pierde aciertos. En las tareas nuevas, 0 a 2 con Haiku y 0 a 0 con Opus; en las 35, 3 a 4 y 0 a 1.

**Arranque y costo en XXL:**

| | horse | horse-3 | RAG |
|---|---|---|---|
| Arranque | 9.849 | 6.173 (−37 %) | 4.243 |
| Costo frío, Opus | $0,057 | $0,038 (−34 %) | $0,028 |

**Veredicto por la letra del preregistro:** horse-3 no reemplaza a horse, porque su arranque queda en 1,45 veces el de
RAG (la meta era 1,2) y su costo frío con Opus en 1,32 veces (la meta era 1,3). Pero no es peor que horse en ninguna
medida: mismos aciertos, más barato y más liviano. Adoptarlo como base es una decisión que queda explícita.

Lo que lo separa de RAG es un arranque 1,45 veces mayor. A cambio, gana en las preguntas que RAG no puede resolver:
el precio vigente cuando hay una lista vieja y lo que hoy es cierto del cliente.

Gasto de la v3: $10,23.

## v4: horse-4 y el paquete (preregistrada en PREREGISTRO-v4.md)

horse-4 es horse-3 gastando menos de dos formas:

- la nota de cada archivo también se indexa en la búsqueda (Contextual BM25);
- los pedazos del mismo archivo van juntos bajo una sola nota, y antes de pensar se traen 5 en lugar de 6.

En las 45 tareas:

| | Haiku 5.5 | Opus 5.5 |
|---|---|---|
| Aciertos de horse-4 | 99,3 % | 98,9 % |
| Contra horse-3 | 5 a 2 | 0 a 2 (no pierde) |
| Contra RAG | 38 a 2 | 25 a 2 |
| Arranque frente a RAG | 1,27–1,29× (meta 1,2×) | igual |
| Costo frío frente a RAG en XXL | 1,20× (meta 1,3×) | 1,22× |

Por la regla del preregistro, **se empaquetó horse-4**: no llegó a la meta de arranque, pero no es peor que horse-3 en
ninguna medida.

**El paquete** (`../horse`) se validó corriendo el banco a través de él, con sus propias instrucciones de compilación:

- **Contra horse-4:** no pierde (2 a 3 y 3 a 1).
- **Arranque:** entre 0,96 y 1,00 veces el de horse-4.
- **Aciertos:** 99,2 % con Haiku y 99,6 % con Opus, con cerca del 90 % de las corridas, porque el tope de gasto cortó el resto.
- **Compilar** un negocio de 489 KB cuesta $0,07, una vez.
- **Veredicto:** el paquete se da por estable.

**Cuánto cuesta en XXL (489 KB), por tarea, con Opus:**

| | Caché caliente | Caché frío |
|---|---|---|
| Paquete | $0,021 | $0,034 |
| RAG | $0,020 | $0,028 |
| Meter todo | $0,102 | $1,547 |

## v5 y v6: la brecha con RAG, cerrada (preregistradas en PREREGISTRO-v5.md y PREREGISTRO-v6.md)

La brecha de horse-4 con RAG (1,28× de arranque) tenía tres fuentes: la lista de rutas en el prefijo, dos herramientas
de más, y notas y reglas repetidas. Aparte, los pedazos de tabla traían filas que la pregunta no tocaba. Cuatro cambios,
todos opciones del paquete:

- sin la lista de rutas;
- recortar las tablas a las filas que tocan la pregunta, avisando cuántas quedaron fuera;
- una sola herramienta, `knowledge`;
- reglas numeradas y recordadas por número.

**horse-6** (los cuatro), en las 55 tareas, 10 de ellas nuevas y escritas antes de correr:

| | Haiku 5.5 | Opus 5.5 |
|---|---|---|
| Aciertos | 99,2 % | 99,7 % |
| Aciertos de RAG | 89,7 % | 90,3 % |
| Contra RAG | 51 a 4 | 32 a 1 |
| Contra RAG con búsqueda | 28 a 4 | 10 a 1 |
| Contra horse-4 | 3 a 4 | 2 a 0 |
| Arranque frente a RAG (S / L / XXL) | 0,95 / 0,85 / 0,87 | igual |
| Costo frío frente a RAG en XXL | 0,97 | 0,93 |

**horse-6 lee menos que RAG antes de pensar, cuesta un poco menos y acierta más.** Pasó a ser la forma por defecto del
paquete.

**La señal a vigilar:** el recorte de tablas perjudicó 3 veces la pregunta «¿Qué tipos de pintura venden?» con Haiku (no
significativo). Las preguntas que piden listar quieren ver la tabla entera.

## Lo que hay que retractar de la v1

En la v1, meter todo en el prompt bajaba del 91 % al 81 % con Haiku al crecer. En la v2, con las mismas herramientas y
la misma memoria para todos, meter todo acierta entre el 97 % y el 99 % con Haiku, incluso con 489 KB. Esa caída venía
de las diferencias de herramientas y de memoria, no del tamaño del contexto. La frase «meter todo empeora a un modelo
económico» queda retirada.

## horse-corto (v2.1, preregistrado)

Un índice de 12 palabras por archivo:

- **Arranque en XXL:** bajó de 9.849 a 7.194 tokens (−27 %).
- **Aciertos:** no perdió (Haiku 3 a 3; Opus 0 a 2, p = 0,5).
- **Veredicto:** el criterio era bajar al menos un 30 %, así que **se descarta tal como está**. Queda como pista: el índice se puede achicar sin perder aciertos.

## Sesgos que quedan

- **El RAG busca por palabras (BM25), no por significado (embeddings),** como hace buena parte de la industria. Con embeddings, casos como el del reembolso probablemente los encontraría.
- **Las tareas, los chequeos y horse los escribió la misma persona.** En la v2 se corrigieron dos chequeos después de ver respuestas; los dos están anotados en el preregistro y se aplicaron a todas las condiciones.
- **Una sola tienda,** en español y con preguntas de un turno.

## Gasto

- **v2 y v2.1:** $28,79 ($28,66 en tareas y $0,13 en compilar).
- **v3:** $10,37 ($10,23 en tareas y unos $0,14 en compilar).
- **v4 y v4.1:** $14,19.
- **v5 y v6:** $21,50, de los $60 sumados al tope.
- **v1:** $49,33.
- **Quedan** cerca de $38 de los $60 sumados al tope (la cuenta llegó a su tope antes de los $186 que se habían calculado).

El lugar de horse entre lo que publicaron otros, y qué tomar de cada uno, está en `ESTADO-DEL-ARTE.md`.
