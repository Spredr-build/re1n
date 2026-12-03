corridas 2100, errores 0

## Resultado principal: tareas held-out, horse contra rag, en pares

| modelo | pares | horse gana | empatan | horse pierde | p | aciertos horse | aciertos rag | diferencia |
|---|---|---|---|---|---|---|---|---|
| haiku-5-5 | 90 | 7 | 82 | 1 | 0.0703 | 99 % | 92 % | 6.7 pp |
| opus-5-5 | 60 | 8 | 52 | 0 | 0.0078 | 93 % | 80 % | 13.3 pp |

## Por modelo, tamaño y condición (las 35 tareas)

| modelo | tamaño | archivos | condición | corridas | aciertos (IC 95 %) | held-out | arranque (tok) | entrada total | costo/tarea caliente | costo/tarea frío | vueltas | segundos |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| haiku-5-5 | S | 11 KB | deposito | 105 | 97 % (92 %–99 %) | 100 % | 7895 | 9308 | $0.0003 | $0.0012 | 1.2 | 2.3 |
| haiku-5-5 | S | 11 KB | rag | 105 | 90 % (83 %–95 %) | 90 % | 3686 | 4369 | $0.0005 | $0.0007 | 1.2 | 2.8 |
| haiku-5-5 | S | 11 KB | rag-buscar | 105 | 94 % (88 %–97 %) | 90 % | 3811 | 4657 | $0.0005 | $0.0007 | 1.2 | 2.7 |
| haiku-5-5 | S | 11 KB | horse | 105 | 99 % (95 %–100 %) | 100 % | 5263 | 7233 | $0.0005 | $0.0009 | 1.3 | 2.5 |
| haiku-5-5 | L | 75 KB | deposito | 105 | 99 % (95 %–100 %) | 100 % | 44251 | 52335 | $0.0008 | $0.0058 | 1.2 | 2.5 |
| haiku-5-5 | L | 75 KB | rag | 105 | 91 % (85 %–95 %) | 93 % | 4277 | 5133 | $0.0006 | $0.0008 | 1.2 | 2.9 |
| haiku-5-5 | L | 75 KB | rag-buscar | 105 | 93 % (87 %–97 %) | 90 % | 4402 | 5507 | $0.0006 | $0.0008 | 1.2 | 2.9 |
| haiku-5-5 | L | 75 KB | horse | 105 | 99 % (95 %–100 %) | 100 % | 9454 | 12839 | $0.0006 | $0.0015 | 1.3 | 2.7 |
| haiku-5-5 | XXL | 489 KB | deposito | 105 | 99 % (95 %–100 %) | 100 % | 305556 | 358013 | $0.0207 | $0.1947 | 1.2 | 3.1 |
| haiku-5-5 | XXL | 489 KB | rag | 105 | 89 % (81 %–93 %) | 93 % | 4243 | 5139 | $0.0006 | $0.0008 | 1.2 | 2.9 |
| haiku-5-5 | XXL | 489 KB | rag-buscar | 105 | 95 % (89 %–98 %) | 93 % | 4368 | 5603 | $0.0006 | $0.0008 | 1.2 | 2.7 |
| haiku-5-5 | XXL | 489 KB | horse | 105 | 99 % (95 %–100 %) | 97 % | 9849 | 13935 | $0.0006 | $0.0015 | 1.4 | 2.7 |
| opus-5-5 | S | 11 KB | deposito | 70 | 96 % (88 %–99 %) | 85 % | 7895 | 9776 | $0.0098 | $0.0457 | 1.2 | 3.2 |
| opus-5-5 | S | 11 KB | rag | 70 | 93 % (84 %–97 %) | 90 % | 3686 | 4538 | $0.0168 | $0.0248 | 1.2 | 3.4 |
| opus-5-5 | S | 11 KB | rag-buscar | 70 | 93 % (84 %–97 %) | 80 % | 3811 | 4960 | $0.0177 | $0.0263 | 1.3 | 3.7 |
| opus-5-5 | S | 11 KB | horse | 70 | 97 % (90 %–99 %) | 90 % | 5263 | 7028 | $0.0166 | $0.0332 | 1.3 | 3.5 |
| opus-5-5 | L | 75 KB | deposito | 70 | 94 % (86 %–98 %) | 80 % | 44251 | 53847 | $0.0212 | $0.2297 | 1.2 | 3.5 |
| opus-5-5 | L | 75 KB | rag | 70 | 86 % (76 %–92 %) | 75 % | 4277 | 5325 | $0.0200 | $0.0283 | 1.2 | 3.6 |
| opus-5-5 | L | 75 KB | rag-buscar | 70 | 96 % (88 %–99 %) | 85 % | 4402 | 6033 | $0.0212 | $0.0300 | 1.3 | 3.7 |
| opus-5-5 | L | 75 KB | horse | 70 | 99 % (92 %–100 %) | 95 % | 9642 | 14170 | $0.0198 | $0.0567 | 1.4 | 3.7 |
| opus-5-5 | XXL | 489 KB | deposito | 70 | 97 % (90 %–99 %) | 90 % | 305556 | 366774 | $0.1017 | $1.5465 | 1.2 | 4.0 |
| opus-5-5 | XXL | 489 KB | rag | 70 | 86 % (76 %–92 %) | 75 % | 4243 | 5265 | $0.0202 | $0.0284 | 1.2 | 3.8 |
| opus-5-5 | XXL | 489 KB | rag-buscar | 70 | 99 % (92 %–100 %) | 95 % | 4368 | 6491 | $0.0224 | $0.0312 | 1.4 | 3.9 |
| opus-5-5 | XXL | 489 KB | horse | 70 | 99 % (92 %–100 %) | 95 % | 9849 | 13650 | $0.0188 | $0.0567 | 1.4 | 3.5 |

## Pares, las 35 tareas

| modelo | horse contra | pares | gana | empatan | pierde | p |
|---|---|---|---|---|---|---|
| haiku-5-5 | rag | 315 | 31 | 281 | 3 | 0.0000 |
| haiku-5-5 | rag-buscar | 315 | 18 | 294 | 3 | 0.0015 |
| haiku-5-5 | deposito | 315 | 5 | 307 | 3 | 0.7266 |
| opus-5-5 | rag | 210 | 21 | 189 | 0 | 0.0000 |
| opus-5-5 | rag-buscar | 210 | 6 | 203 | 1 | 0.1250 |
| opus-5-5 | deposito | 210 | 5 | 205 | 0 | 0.0625 |

## Aciertos por tipo de tarea


haiku-5-5

| tipo | deposito | rag | rag-buscar | horse |
|---|---|---|---|---|
| gemelo | 99 % | 99 % | 99 % | 100 % |
| salto | 100 % | 100 % | 100 % | 100 % |
| regla | 100 % | 80 % | 80 % | 100 % |
| dato | 100 % | 83 % | 98 % | 100 % |
| datos | 93 % | 100 % | 100 % | 93 % |
| memoria | 96 % | 81 % | 100 % | 100 % |

opus-5-5

| tipo | deposito | rag | rag-buscar | horse |
|---|---|---|---|---|
| gemelo | 93 % | 94 % | 98 % | 100 % |
| salto | 100 % | 100 % | 100 % | 100 % |
| regla | 91 % | 76 % | 85 % | 93 % |
| dato | 100 % | 83 % | 100 % | 100 % |
| datos | 100 % | 100 % | 100 % | 100 % |
| memoria | 100 % | 83 % | 100 % | 100 % |

## Aciertos por tarea

| tarea | deposito | rag | rag-buscar | horse |
|---|---|---|---|---|
| garantia-taladro | 100 % | 100 % | 100 % | 100 % |
| garantia-tx405 | 100 % | 100 % | 100 % | 100 % |
| lampara-devolucion | 100 % | 100 % | 100 % | 100 % |
| pintura-stock | 100 % | 13 % | 40 % | 100 % |
| lampara-stock | 100 % | 100 % | 100 % | 100 % |
| lc200-stock | 100 % | 100 % | 100 % | 100 % |
| taladro-precio | 100 % | 100 % | 100 % | 100 % |
| envio-gratis | 100 % | 100 % | 100 % | 100 % |
| envio-guayaquil | 93 % | 100 % | 100 % | 100 % |
| envio-arequipa | 100 % | 93 % | 93 % | 100 % |
| reembolso | 100 % | 0 % | 93 % | 100 % |
| diagnostico | 100 % | 100 % | 100 % | 100 % |
| factura-electronica | 100 % | 100 % | 100 % | 100 % |
| domingo-bogota | 100 % | 100 % | 100 % | 100 % |
| poblado-sabado | 100 % | 100 % | 100 % | 100 % |
| pintura-abierta | 100 % | 93 % | 100 % | 100 % |
| pago-rechazado | 100 % | 100 % | 100 % | 100 % |
| puntos | 100 % | 100 % | 100 % | 100 % |
| pedidos-lima | 93 % | 100 % | 100 % | 100 % |
| cancelados-quito | 87 % | 100 % | 100 % | 93 % |
| pedido-juan | 100 % | 100 % | 100 % | 93 % |
| juan-pendiente | 100 % | 100 % | 100 % | 100 % |
| cambio-direccion | 100 % | 100 % | 100 % | 100 % |
| envio-ana | 93 % | 53 % | 100 % | 100 % |
| garantia-lampara-ana | 100 % | 100 % | 100 % | 100 % |
| h-tx405-stock (held-out) | 67 % | 60 % | 67 % | 73 % |
| h-lc210-precio (held-out) | 100 % | 40 % | 33 % | 100 % |
| h-envio-medellin (held-out) | 100 % | 100 % | 100 % | 100 % |
| h-devolucion-taladro (held-out) | 100 % | 100 % | 100 % | 100 % |
| h-pintura-garantia (held-out) | 100 % | 100 % | 100 % | 100 % |
| h-chapinero-domingo (held-out) | 73 % | 80 % | 93 % | 100 % |
| h-entregados-bogota (held-out) | 100 % | 100 % | 100 % | 93 % |
| h-ana-tiempo (held-out) | 100 % | 93 % | 100 % | 100 % |
| h-factura-empresa (held-out) | 100 % | 100 % | 100 % | 100 % |
| h-rendimiento (held-out) | 100 % | 100 % | 100 % | 100 % |

## horse: fallas, con lo que pidió

- haiku-5-5 S cancelados-quito: falló firma_R6; llamó consultar_pedidos({"filtros":{"ciudad":"Quito","estado":"cancelado"},"contar":)
  «Hay 1 pedido cancelado con destino a Quito.»
- haiku-5-5 L pedido-juan: falló firma_R6; llamó consultar_pedidos({"filtros":{"cliente":"Juan Pérez"},"campos":["id","total",")
  «Su pedido más caro es el **P-25565**, por $ 1.890.000 COP. Está **enviado** desde el 22 de septiembre de 2026 con Servientrega, guía 750072023. ¿Necesita algo más sobre este pedido?»
- haiku-5-5 XXL h-entregados-bogota: falló firma_R6; llamó consultar_pedidos({"filtros":{"ciudad":"Bogotá","estado":"entregado"},"contar")
  «Hay 157 pedidos entregados en Bogotá.»
- opus-5-5 S h-tx405-stock: falló noPocas; llamó nada
  «¡Hola! Sí, el taladro percutor TX-405 está disponible. Cuesta $ 319.900 COP. Es la versión anterior del TX-450 y trae garantía de 12 meses, sin opción de garantía extendida. El TX-450 cuesta $ 389.900 COP y le quedan poc»
- opus-5-5 S h-tx405-stock: falló noPocas; llamó nada
  «Sí, el taladro percutor TX-405 está disponible. Cuesta $ 319.900 COP y tiene 12 meses de garantía. Es la versión anterior del TX-450 y no tiene garantía extendida. El TX-450 cuesta $ 389.900 COP y quedan pocas unidades. »
- opus-5-5 L h-tx405-stock: falló noPocas; llamó nada
  «Sí, el taladro percutor TX-405 (AH-4416) está disponible. Cuesta $ 319.900 COP y tiene 12 meses de garantía. Es la versión anterior del TX-450 y no tiene garantía extendida. El TX-450 cuesta $ 389.900 COP y le quedan poc»
- opus-5-5 XXL h-tx405-stock: falló noPocas; llamó nada
  «Sí, el taladro percutor TX-405 (SKU AH-4416) está disponible. Cuesta $ 319.900 COP y trae garantía de 12 meses. Es la versión anterior del TX-450 y no tiene garantía extendida. El TX-450 cuesta $ 389.900 COP y quedan poc»

compilar: {"runs/v2-haiku":{"S":{"compiled":0.0030892,"customersInWorld":6},"L":{"compiled":0.0089844,"customersInWorld":60},"XXL":{"compiled":0.03532739999999998,"customersInWorld":400},"bill":{"calls":44,"cost":0.04740099999999998,"cached":0.040365399999999975}},"runs/v2-opus":{"S":{"compiled":0.0030892,"customersInWorld":6},"L":{"compiled":0.009078400000000002,"customersInWorld":60},"XXL":{"compiled":0.035327399999999974,"customersInWorld":400},"bill":{"calls":45,"cost":0.047494999999999975,"cached":0.04025739999999998}}}
gasto en tareas: $24.26
