# Rein en spredr: estado de la integración

Escrito el 4 de diciembre de 2026 por la sesión stuff-06, con stuff-c4. Lo que está hecho, lo que se midió y lo que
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

## Bloqueado: el lab no corre tareas de ningún agente

Ninguna tarea de agente termina en el lab dev; todas reciben 429 «Too many refused requests». La causa:

1. Hay 18 contenedores viejos que se reinician en bucle desde hace unas 8 horas (unos 427 reinicios cada uno), con su
   clave revocada. Unos son duplicados v1 de agentes que ya corren en una versión nueva. Los otros son agentes que no
   existen en la base dev: quedaron de cuando el lab corría en modo local.
2. Cada arranque da 401, y `ai` admite 30 rechazos por minuto **por IP**. Todos los contenedores salen por la misma
   IP, así que `ai` bloquea a todos.
3. El SDK trata el 429 del «hello» como fatal: el agente se cae, Docker lo reinicia y la tormenta se sostiene sola.

Detenerlos (`docker stop`, sin borrarlos) fue rechazado por el control de permisos de la sesión, y no lo hizo nadie.
Para desbloquear:

```sh
docker stop spreadr-avisos-sol-v3-918cf6 spreadr-sol-haea-v6-50258c spreadr-brk-qtq3b-v10-e95632 spreadr-lang-check-v6-9c787a spreadr-brk-q9oq1-v7-69cd6e spreadr-triaje-en-linear-v10-ebdbf5 spreadr-change-reviewer-v10-611ae1 spreadr-resumen-de-slack-v7-915c8f spreadr-tienda-sol-v4-fda305 spreadr-recepcion-sol-v4-226477 spreadr-tickets-v1-d29187 spreadr-billing-v1-435a42 spreadr-cameras-v1-93a881 spreadr-sales-reports-v1-09b125 spreadr-security-scan-v1-043c84 spreadr-researcher-v1-f8662e spreadr-receipts-v1-ed0b1a spreadr-store-support-v1-c3d78e 
```

(Se vuelven a encender con `docker start` y los mismos nombres.)

### Hallazgos para api y sdk (no arreglados)

- **Vecino ruidoso:** el límite de rechazos por IP de `ai` deja que un agente roto de un dueño bloquee a todos los que
  salen por su misma IP. En producción depende de si los agentes de una máquina comparten IP de salida.
- **El SDK se cae con un 429** en `listen`/hello en vez de esperar y reintentar.
- **Deploys que fallan con «all predefined address pools have been fully subnetted»:** Docker se quedó sin rangos.
  stuff-06 y stuff-c4 crearon las redes a mano (`10.251.1-7.0/28`).

## Falta, en cuanto el lab corra

1. **Un agente** (stuff-06, `bench/agente/`): `s06-whole` contra `s06-rein` (plantilla support, Haiku 5.5, 46 archivos
   de Andina Hogar XL, 188 KB, y 40 reglas como lecciones), listos y en vivo. 40 preguntas × 3 corridas:
   `node run.mjs` (tope $4), calificadas con los chequeos del banco.
2. **Bucle** (stuff-c4, `bench/loop/`): preregistrado y congelado, espera el OK de gasto del usuario.
3. **Panel:** recorrer las dos cosas por `app-dev.spredr.cloud` y ver los pasos «Leyó sus archivos» en la línea.
