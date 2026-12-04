# Rein en spredr: estado de la integración

Escrito el 4 de diciembre de 2026 por la sesión stuff-06 (ahora stuff-b0), con stuff-c4. Lo que está hecho, lo que se midió y lo que
falta.

## Hecho y probado

| Pieza | Dónde | Prueba |
|---|---|---|
| `rein serve --store -`: abre stores desde lo que el agente tiene en memoria, sin modelo (`rein/open`, `rein/add`, `rein/close`) | `rein`, commit 40949cf | prueba del servidor, clippy limpio |
| El agente lee sus archivos con Rein (`SPREDR_KNOWLEDGE=rein`), sin tope de 80 KB | `spredr-agent-templates`, rama `rein` | `npm test`: 30 de 30, 6 contra el binario real |
| Respuestas de otros agentes recortadas a 1.500 caracteres, el resto buscable, exigencias acumuladas (`SPREDR_PARTS=rein`) | rama `rein` | ídem |
| `SPREDR_PART_MOST`, `SPREDR_TURNS` | rama `rein` | ídem |
| Cada lectura de Rein es un paso de la tarea («Leyó sus archivos (n)»): se ve en la línea de la conversación | rama `rein` | ídem |
| Binario estático (musl) dentro de cada plantilla | `scripts/pack.mjs` | corre en `node:24-alpine` con `USER node` |
| Plantillas publicadas al lab (dev) | `npm run publish:lab` | 30 plantillas |

Todo está apagado por defecto: sin las variables, o sin el binario, el agente lee como hoy.

## Medido

- **Sin notas** (`PREREGISTRO-lb2-sin-notas.md`): compilar sin modelo no acierta menos en LongBench (+1,7 y +0,2
  puntos), y lee un 4–6 % menos. Por la letra no se cumple por 0,2 puntos en un límite; está anotado como desviación. Por
  eso el agente compila sin modelo: no gasta nada ni necesita la clave del proveedor.

## Medido en el lab: un agente (`agente/RESULTADO.md`)

Mismo agente `support`, mismos 46 archivos (184 KB), 40 reglas y Haiku 5.5; 40 preguntas × 3, 240 tareas, $0,81 en
total.

| | aciertos | tokens por respuesta | $ por respuesta |
|---|---|---|---|
| con Rein | **94,2 %** | **9 mil** | **$0,0011** |
| sin Rein (hoy) | 62,5 % | 43 mil | $0,0056 |

**+31,7 puntos** (IC 95 %: +24,2 a +39,2). En 38 pares acertó solo Rein y en ninguno acertó solo whole. Rein gasta
unas 5 veces menos. Sin Rein, el agente solo lee 80 KB de 184; la comparación es contra el agente tal como se entrega
hoy.

El panel (app-dev.spredr.cloud, a 1.280 y 390 px de ancho) muestra la conversación con sus pasos («Leyó sus archivos
(1)», «Thought with claude-haiku-5-5», «Kept what you talked about»), nada se sale del ancho y no hay errores en la
consola.

## El lab estuvo bloqueado (resuelto el 4 de diciembre)

18 contenedores con claves revocadas se reiniciaban en bucle, y el límite de rechazos por IP de `ai` bloqueaba a todos
los agentes. El usuario los detuvo con `docker stop` (se vuelven a encender con `docker start` y los mismos nombres).
Además el lab estaba apagado del todo y la sesión guardada había caducado: el lab se levantó otra vez
(`npm run lab -- up --dev --tunnel`), la sesión se renovó (`npm run lab -- session`) y los scripts ahora avisan cada
20 minutos que siguen activos.

### Hallazgos para api y sdk (no arreglados)

- **Vecino ruidoso:** el límite de rechazos por IP de `ai` deja que un agente roto de un dueño bloquee a todos los que
  salen por su misma IP. En producción depende de si los agentes de una máquina comparten IP de salida.
- **El SDK se cae con un 429** en `listen`/hello en vez de esperar y reintentar.
- **Deploys que fallan con «all predefined address pools have been fully subnetted»:** Docker se quedó sin rangos.
  stuff-06 y stuff-c4 crearon las redes a mano (`10.251.1-7.0/28`).
- **Las reglas aceptadas no están en uso hasta publicar una versión**, y ni la API ni la tarea lo dicen
  (`lessonsVersion: 0`). Un dueño que agrega reglas por la API cree que ya se aplican.
- **El paso «Leyó sus archivos» sale en el idioma del agente**, no en el del panel: en un panel en inglés se ve en
  español al lado de «Thought with…». Lo arreglaría un tipo de paso que el panel traduzca.
- **Lentitud del lab:** cada llamada autenticada a `ai` tarda entre 0,4 y 1,5 s contra Supabase dev. Con 6 tareas a la
  vez, cada una pasa unos 100 s antes de pensar.

## Falta

1. **Bucle con varios agentes** (stuff-c4, `bench/loop/`): preregistrado y congelado; espera el OK de gasto del
   usuario en esa sesión. La sesión stuff-c4 ya no aparece; sus agentes `loop-*` siguen corriendo con el paquete
   anterior de plantillas (sin la descarga en paralelo). Para que usen el nuevo:
   `POST control /services/<nombre>/templates/<plantilla>/deploy`.
2. **Commits:** la rama `rein` de las plantillas tiene sin commit la descarga en paralelo. Nada está empujado: ni esa
   rama ni los commits de `rein` posteriores a 522c249.
