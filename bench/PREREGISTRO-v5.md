# horse-project v5: cerrar la brecha con RAG (preregistro)

Escrito el 3 de diciembre de 2026, antes de correr la v5.

## Dónde está la brecha

En XXL, horse-4 lee antes de pensar unos 1.200 tokens más que RAG (5.347 contra 4.141). El conteo sin API de sus
partes:

- la lista de rutas de archivos en el prefijo: unos 450 tokens;
- las dos herramientas que RAG no tiene: unos 150;
- las notas y las reglas recordadas en el primer mensaje: el resto.

Aparte, los pedazos de tabla traen unas 10 filas aunque la pregunta toque una.

## Variantes (las dos son opciones del paquete `horse`)

- **horse-5a**, cambios seguros: sin la lista de rutas en el prefijo (las rutas ya aparecen en cada pedazo y en lo que devuelve la búsqueda) y herramientas descritas en una frase.
- **horse-5b**, horse-5a más el recorte de tablas: de cada pedazo de tabla quedan el encabezado y las filas que comparten palabras con lo que se busca (hasta 6). Se avisa cuántas filas quedaron fuera y cómo pedirlas. Si ninguna fila comparte palabras, quedan las 3 primeras y el aviso.

## Tareas

- Las 45 de antes.
- **10 nuevas (`heldout4`)**, escritas ahora, antes de correr nada. Varias están pensadas para romper el recorte: comparar dos productos, listar los tipos de algo, preguntar por un dato de una fila que no comparte palabras con la pregunta.

## Hipótesis y decisión

- **H1, arranque:** no más de 1,1 veces lo de RAG en S, L y XXL. La meta ambiciosa, que se informa aparte, es igualar o bajar a RAG (≤ 1,0).
- **H2, aciertos:** no pierde contra horse-4 (prueba de signo, p ≥ 0,05 en su contra) en las 55 tareas, ni en las 10 nuevas por separado, con ninguno de los dos modelos.
- **H3, costo frío en XXL:** no más de 1,1 veces RAG.

**Decisión:**

- La variante que cumpla H2 y tenga el menor arranque pasa a ser la forma por defecto del paquete.
- Si 5b pierde aciertos (H2), se queda 5a, y el recorte queda como opción apagada.
- Si ninguna cumple H2, el paquete sigue como horse-4.

## Cómo se corre

- **Mundo:** sucio, en S, L y XXL. **Repeticiones:** 3 en Haiku 5.5 y 2 en Opus 5.5.
- **Las 10 nuevas** también se corren con rag, rag-buscar y horse-4, para comparar.
- **Tope:** $22.

## Cambios después de escribir esto

- **3 de diciembre, antes de correr nada de la v5:** la API rechazó la prueba piloto por el tope de uso de la cuenta («You will regain access on 2027-01-01»). No corrió ninguna tarea de la v5: ni las 10 nuevas ni las viejas.

## Lo que se pudo medir sin API (estimación, no resultado)

El arranque de cada variante se armó sin llamar al modelo, con los almacenes reconstruidos desde el caché del
compilador, y se pasó de caracteres a tokens con lo que RAG midió de verdad en cada tamaño. Calibrada contra horse-4,
la estimación sale entre un 3 % y un 4 % alta; abajo ya está corregida.

| Tamaño | horse-4 (medido) | horse-5a (estimado) | horse-5b (estimado) | meta H1 |
|---|---|---|---|---|
| S | 1,27× | ~1,19× | ~1,14× | 1,1× |
| L | 1,28× | ~1,08× | ~1,00× | 1,1× |
| XXL | 1,29× | ~1,09× | ~1,03× | 1,1× |

- **En L y XXL,** las dos variantes llegarían a la meta, y 5b quedaría prácticamente igual que RAG.
- **En S no llegan:** con pocos archivos pesa más lo fijo, es decir, las reglas recordadas, las notas y las dos herramientas.
- **H2 (aciertos) y H3 (costo frío) no se pueden saber sin correr el modelo.** Esto no decide nada hasta que se corran.

## Resultado (corrido junto con la v6; ver PREREGISTRO-v6.md)

- **horse-5a:** arranque de 1,18× en S y de 1,06–1,08× en L y XXL. No cumple H1 en S. Cumple H2.
- **horse-5b:** arranque de 1,10× en S y de 0,94–0,98× en L y XXL. Cumple H1 y H2, y en las 10 nuevas no pierde contra horse-4 (Haiku 0 a 1, Opus 0 a 0).
- **Las estimaciones sin API acertaron dentro de unos 4 puntos:** se esperaba ~1,14× en S y ~1,00–1,03× en L y XXL para 5b.
- **Decisión:** por la regla de la v6, la forma por defecto es horse-6, que arranca con menos todavía.
