# horse-project v6: preregistro

Escrito el 3 de diciembre de 2026, con $60 más de tope en la cuenta y antes de correr nada de la v5 ni de la v6. La v5
(`PREREGISTRO-v5.md`) se corre tal como se escribió, en la misma tanda.

## Qué agrega la v6

La estimación sin API dejó a horse-5b cerca de RAG en L y XXL, pero no en S (~1,14×), donde pesa lo fijo. **horse-6** es
horse-5b con dos cambios para lo fijo:

1. **Una sola herramienta, `knowledge`,** que busca (`query`) o lee (`path`, y opcionalmente `contains`), en lugar de dos.
2. **Las reglas van numeradas en el prefijo** y se recuerdan por número («Recuerda tus reglas 4, 5 para estos datos»), en vez de repetir su texto.

## Hipótesis y decisión

- **H1, arranque:** no más de 1,1 veces lo de RAG también en S; en L y XXL, no más de 1,0 veces.
- **H2, aciertos:** no pierde contra horse-4 ni contra horse-5b (prueba de signo, p ≥ 0,05 en su contra), en las 55 tareas y en las 10 nuevas por separado, con ninguno de los dos modelos. El riesgo propio de la v6: que el modelo no siga una regla que se le recuerda solo por su número.
- **H3, costo frío en XXL:** no más de 1,1 veces RAG.

**Decisión, junto con la de la v5:** de las variantes que cumplan H2 (5a, 5b o 6), la de menor arranque pasa a ser la
forma por defecto del paquete. Si ninguna cumple H2, el paquete sigue como horse-4.

## Cómo se corre (la v5 y la v6 juntas)

- **Mundo:** sucio, en S, L y XXL. **Repeticiones:** 3 en Haiku 5.5 y 2 en Opus 5.5.
- **Las 55 tareas:** horse-5a, horse-5b y horse-6.
- **Las 10 nuevas:** también rag, rag-buscar y horse-4.
- **Antes:** una prueba piloto solo con tareas viejas.
- **Tope total:** $35 de los $60.

## Cambios después de escribir esto

(ninguno)

## Resultado (3 de diciembre, después de correr; nada de lo de arriba se cambió)

Arranque frente a RAG (los dos modelos leen casi lo mismo):

| Tamaño | horse-4 | horse-5a | horse-5b | horse-6 |
|---|---|---|---|---|
| S | 1,27× | 1,18× | 1,10× | **0,95×** |
| L | 1,28× | 1,06× | 0,94× | **0,85×** |
| XXL | 1,29× | 1,06× | 0,97× | **0,87×** |

- **H1:** horse-6 la cumple (meta: 1,1× en S y 1,0× en L y XXL). horse-5b cumple la de la v5 (1,1×). horse-5a no la cumple en S.
- **H2, aciertos:** ninguna variante pierde con significancia contra horse-4 ni contra horse-5b.
  - **horse-6 contra horse-4,** en las 55 tareas: Haiku 3 a 4 (p = 1) y Opus 2 a 0. En las 10 nuevas: Haiku 0 a 3 (p = 0,25) y Opus 0 a 0.
  - **Señal:** las 3 derrotas de horse-6 con Haiku son en «¿Qué tipos de pintura venden?». El recorte de tablas perjudica las preguntas que piden listar. No es significativo.
- **H3, costo frío en XXL:** horse-6 sale 0,97× RAG con Haiku y 0,93× con Opus.
- **Contra RAG, en las 55 tareas:** horse-6 gana 51 a 4 con Haiku y 32 a 1 con Opus (p < 0,001). Contra RAG con búsqueda: 28 a 4 con Haiku (p < 0,001) y 10 a 1 con Opus (p = 0,012).
- **Aciertos en las 55 tareas:** horse-6 99,2 % (Haiku) y 99,7 % (Opus); RAG 89,7 % y 90,3 %.
- **Decisión:** horse-6 tiene el menor arranque entre las variantes que cumplen H2, así que pasa a ser la forma por defecto del paquete. Cada opción se puede volver a la de horse-4.
- **Un fallo que la prueba del paquete encontró al cambiar los valores por defecto:** por MCP, el cliente no recibe el prefijo de horse, así que no puede saber cuál es «la regla 1». El servidor MCP recuerda las reglas por su texto. La v6 midió el uso como biblioteca, no por MCP.
- **Gasto:** $21,08 en tareas y unos $0,40 en compilar.
