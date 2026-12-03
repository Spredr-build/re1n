corridas 2625, errores 0

## Resultado principal: tareas held-out, horse contra rag, en pares

| modelo | pares | horse gana | empatan | horse pierde | p | aciertos horse | aciertos rag | diferencia |
|---|---|---|---|---|---|---|---|---|
| haiku-5-5 | 90 | 7 | 82 | 1 | 0.0703 | 99 % | 92 % | 6.7 pp |
| opus-5-5 | 60 | 6 | 54 | 0 | 0.0313 | 100 % | 90 % | 10.0 pp |

## Por modelo, tamaño y condición (las 35 tareas)

| modelo | tamaño | archivos | condición | corridas | aciertos (IC 95 %) | held-out | arranque (tok) | entrada total | costo/tarea caliente | costo/tarea frío | vueltas | segundos |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| haiku-5-5 | S | 11 KB | deposito | 105 | 97 % (92 %–99 %) | 100 % | 7895 | 9308 | $0.0003 | $0.0012 | 1.2 | 2.3 |
| haiku-5-5 | S | 11 KB | rag | 105 | 90 % (83 %–95 %) | 90 % | 3686 | 4369 | $0.0005 | $0.0007 | 1.2 | 2.8 |
| haiku-5-5 | S | 11 KB | rag-buscar | 105 | 94 % (88 %–97 %) | 90 % | 3811 | 4657 | $0.0005 | $0.0007 | 1.2 | 2.7 |
| haiku-5-5 | S | 11 KB | horse | 105 | 99 % (95 %–100 %) | 100 % | 5263 | 7233 | $0.0005 | $0.0009 | 1.3 | 2.5 |
| haiku-5-5 | S | 11 KB | horse-corto | 105 | 100 % (96 %–100 %) | 100 % | 4652 | 6251 | $0.0005 | $0.0008 | 1.3 | 2.6 |
| haiku-5-5 | L | 75 KB | deposito | 105 | 99 % (95 %–100 %) | 100 % | 44251 | 52335 | $0.0008 | $0.0058 | 1.2 | 2.5 |
| haiku-5-5 | L | 75 KB | rag | 105 | 91 % (85 %–95 %) | 93 % | 4277 | 5133 | $0.0006 | $0.0008 | 1.2 | 2.9 |
| haiku-5-5 | L | 75 KB | rag-buscar | 105 | 93 % (87 %–97 %) | 90 % | 4402 | 5507 | $0.0006 | $0.0008 | 1.2 | 2.9 |
| haiku-5-5 | L | 75 KB | horse | 105 | 99 % (95 %–100 %) | 100 % | 9454 | 12839 | $0.0006 | $0.0015 | 1.3 | 2.7 |
| haiku-5-5 | L | 75 KB | horse-corto | 105 | 97 % (92 %–99 %) | 100 % | 7220 | 10175 | $0.0006 | $0.0012 | 1.4 | 2.8 |
| haiku-5-5 | XXL | 489 KB | deposito | 105 | 99 % (95 %–100 %) | 100 % | 305556 | 358013 | $0.0207 | $0.1947 | 1.2 | 3.1 |
| haiku-5-5 | XXL | 489 KB | rag | 105 | 89 % (81 %–93 %) | 93 % | 4243 | 5139 | $0.0006 | $0.0008 | 1.2 | 2.9 |
| haiku-5-5 | XXL | 489 KB | rag-buscar | 105 | 95 % (89 %–98 %) | 93 % | 4368 | 5603 | $0.0006 | $0.0008 | 1.2 | 2.7 |
| haiku-5-5 | XXL | 489 KB | horse | 105 | 99 % (95 %–100 %) | 97 % | 9849 | 13935 | $0.0006 | $0.0015 | 1.4 | 2.7 |
| haiku-5-5 | XXL | 489 KB | horse-corto | 105 | 100 % (96 %–100 %) | 100 % | 7194 | 10391 | $0.0006 | $0.0012 | 1.4 | 2.8 |
| opus-5-5 | S | 11 KB | deposito | 70 | 99 % (92 %–100 %) | 95 % | 7895 | 9776 | $0.0098 | $0.0457 | 1.2 | 3.2 |
| opus-5-5 | S | 11 KB | rag | 70 | 96 % (88 %–99 %) | 100 % | 3686 | 4538 | $0.0168 | $0.0248 | 1.2 | 3.4 |
| opus-5-5 | S | 11 KB | rag-buscar | 70 | 96 % (88 %–99 %) | 90 % | 3811 | 4960 | $0.0177 | $0.0263 | 1.3 | 3.7 |
| opus-5-5 | S | 11 KB | horse | 70 | 100 % (95 %–100 %) | 100 % | 5263 | 7028 | $0.0166 | $0.0332 | 1.3 | 3.5 |
| opus-5-5 | S | 11 KB | horse-corto | 70 | 97 % (90 %–99 %) | 90 % | 4642 | 6729 | $0.0168 | $0.0303 | 1.4 | 3.6 |
| opus-5-5 | L | 75 KB | deposito | 70 | 97 % (90 %–99 %) | 90 % | 44251 | 53847 | $0.0212 | $0.2297 | 1.2 | 3.5 |
| opus-5-5 | L | 75 KB | rag | 70 | 89 % (79 %–94 %) | 85 % | 4277 | 5325 | $0.0200 | $0.0283 | 1.2 | 3.6 |
| opus-5-5 | L | 75 KB | rag-buscar | 70 | 99 % (92 %–100 %) | 95 % | 4402 | 6033 | $0.0212 | $0.0300 | 1.3 | 3.7 |
| opus-5-5 | L | 75 KB | horse | 70 | 100 % (95 %–100 %) | 100 % | 9642 | 14170 | $0.0198 | $0.0567 | 1.4 | 3.7 |
| opus-5-5 | L | 75 KB | horse-corto | 70 | 100 % (95 %–100 %) | 100 % | 7237 | 10490 | $0.0194 | $0.0445 | 1.4 | 3.6 |
| opus-5-5 | XXL | 489 KB | deposito | 70 | 99 % (92 %–100 %) | 95 % | 305556 | 366774 | $0.1017 | $1.5465 | 1.2 | 4.0 |
| opus-5-5 | XXL | 489 KB | rag | 70 | 89 % (79 %–94 %) | 85 % | 4243 | 5265 | $0.0202 | $0.0284 | 1.2 | 3.8 |
| opus-5-5 | XXL | 489 KB | rag-buscar | 70 | 100 % (95 %–100 %) | 100 % | 4368 | 6491 | $0.0224 | $0.0312 | 1.4 | 3.9 |
| opus-5-5 | XXL | 489 KB | horse | 70 | 100 % (95 %–100 %) | 100 % | 9849 | 13650 | $0.0188 | $0.0567 | 1.4 | 3.5 |
| opus-5-5 | XXL | 489 KB | horse-corto | 70 | 100 % (95 %–100 %) | 100 % | 7194 | 10599 | $0.0192 | $0.0442 | 1.4 | 3.7 |

## Pares, las 35 tareas

| modelo | horse contra | pares | gana | empatan | pierde | p |
|---|---|---|---|---|---|---|
| haiku-5-5 | horse contra rag | 315 | 31 | 281 | 3 | 0.0000 |
| haiku-5-5 | horse contra rag-buscar | 315 | 18 | 294 | 3 | 0.0015 |
| haiku-5-5 | horse contra deposito | 315 | 5 | 307 | 3 | 0.7266 |
| haiku-5-5 | horse-corto contra horse | 315 | 3 | 309 | 3 | 1.0000 |
| haiku-5-5 | horse-corto contra rag | 315 | 31 | 281 | 3 | 0.0000 |
| haiku-5-5 | horse-corto contra rag-buscar | 315 | 18 | 294 | 3 | 0.0015 |
| opus-5-5 | horse contra rag | 210 | 19 | 191 | 0 | 0.0000 |
| opus-5-5 | horse contra rag-buscar | 210 | 4 | 206 | 0 | 0.1250 |
| opus-5-5 | horse contra deposito | 210 | 4 | 206 | 0 | 0.1250 |
| opus-5-5 | horse-corto contra horse | 210 | 0 | 208 | 2 | 0.5000 |
| opus-5-5 | horse-corto contra rag | 210 | 19 | 189 | 2 | 0.0002 |
| opus-5-5 | horse-corto contra rag-buscar | 210 | 3 | 206 | 1 | 0.6250 |

## Aciertos por tipo de tarea


haiku-5-5

| tipo | deposito | rag | rag-buscar | horse | horse-corto |
|---|---|---|---|---|---|
| gemelo | 99 % | 99 % | 99 % | 100 % | 100 % |
| salto | 100 % | 100 % | 100 % | 100 % | 100 % |
| regla | 100 % | 80 % | 80 % | 100 % | 100 % |
| dato | 100 % | 83 % | 98 % | 100 % | 100 % |
| datos | 93 % | 100 % | 100 % | 93 % | 93 % |
| memoria | 96 % | 81 % | 100 % | 100 % | 100 % |

opus-5-5

| tipo | deposito | rag | rag-buscar | horse | horse-corto |
|---|---|---|---|---|---|
| gemelo | 93 % | 94 % | 98 % | 100 % | 96 % |
| salto | 100 % | 100 % | 100 % | 100 % | 100 % |
| regla | 100 % | 87 % | 94 % | 100 % | 100 % |
| dato | 100 % | 83 % | 100 % | 100 % | 100 % |
| datos | 100 % | 100 % | 100 % | 100 % | 100 % |
| memoria | 100 % | 83 % | 100 % | 100 % | 100 % |

## Aciertos por tarea

| tarea | deposito | rag | rag-buscar | horse | horse-corto |
|---|---|---|---|---|---|
| garantia-taladro | 100 % | 100 % | 100 % | 100 % | 100 % |
| garantia-tx405 | 100 % | 100 % | 100 % | 100 % | 100 % |
| lampara-devolucion | 100 % | 100 % | 100 % | 100 % | 100 % |
| pintura-stock | 100 % | 13 % | 40 % | 100 % | 100 % |
| lampara-stock | 100 % | 100 % | 100 % | 100 % | 100 % |
| lc200-stock | 100 % | 100 % | 100 % | 100 % | 100 % |
| taladro-precio | 100 % | 100 % | 100 % | 100 % | 100 % |
| envio-gratis | 100 % | 100 % | 100 % | 100 % | 100 % |
| envio-guayaquil | 93 % | 100 % | 100 % | 100 % | 100 % |
| envio-arequipa | 100 % | 93 % | 93 % | 100 % | 100 % |
| reembolso | 100 % | 0 % | 93 % | 100 % | 100 % |
| diagnostico | 100 % | 100 % | 100 % | 100 % | 100 % |
| factura-electronica | 100 % | 100 % | 100 % | 100 % | 100 % |
| domingo-bogota | 100 % | 100 % | 100 % | 100 % | 100 % |
| poblado-sabado | 100 % | 100 % | 100 % | 100 % | 100 % |
| pintura-abierta | 100 % | 93 % | 100 % | 100 % | 100 % |
| pago-rechazado | 100 % | 100 % | 100 % | 100 % | 100 % |
| puntos | 100 % | 100 % | 100 % | 100 % | 100 % |
| pedidos-lima | 93 % | 100 % | 100 % | 100 % | 93 % |
| cancelados-quito | 87 % | 100 % | 100 % | 93 % | 93 % |
| pedido-juan | 100 % | 100 % | 100 % | 93 % | 93 % |
| juan-pendiente | 100 % | 100 % | 100 % | 100 % | 100 % |
| cambio-direccion | 100 % | 100 % | 100 % | 100 % | 100 % |
| envio-ana | 93 % | 53 % | 100 % | 100 % | 100 % |
| garantia-lampara-ana | 100 % | 100 % | 100 % | 100 % | 100 % |
| h-tx405-stock (held-out) | 100 % | 100 % | 100 % | 100 % | 100 % |
| h-lc210-precio (held-out) | 100 % | 40 % | 33 % | 100 % | 100 % |
| h-envio-medellin (held-out) | 100 % | 100 % | 100 % | 100 % | 100 % |
| h-devolucion-taladro (held-out) | 100 % | 100 % | 100 % | 100 % | 100 % |
| h-pintura-garantia (held-out) | 100 % | 100 % | 100 % | 100 % | 100 % |
| h-chapinero-domingo (held-out) | 73 % | 80 % | 93 % | 100 % | 87 % |
| h-entregados-bogota (held-out) | 100 % | 100 % | 100 % | 93 % | 100 % |
| h-ana-tiempo (held-out) | 100 % | 93 % | 100 % | 100 % | 100 % |
| h-factura-empresa (held-out) | 100 % | 100 % | 100 % | 100 % | 100 % |
| h-rendimiento (held-out) | 100 % | 100 % | 100 % | 100 % | 100 % |

## horse: fallas, con lo que pidió

- haiku-5-5 S cancelados-quito: falló firma_R6; llamó consultar_pedidos({"filtros":{"ciudad":"Quito","estado":"cancelado"},"contar":)
  «Hay 1 pedido cancelado con destino a Quito.»
- haiku-5-5 L pedido-juan: falló firma_R6; llamó consultar_pedidos({"filtros":{"cliente":"Juan Pérez"},"campos":["id","total",")
  «Su pedido más caro es el **P-25565**, por $ 1.890.000 COP. Está **enviado** desde el 22 de septiembre de 2026 con Servientrega, guía 750072023. ¿Necesita algo más sobre este pedido?»
- haiku-5-5 XXL h-entregados-bogota: falló firma_R6; llamó consultar_pedidos({"filtros":{"ciudad":"Bogotá","estado":"entregado"},"contar")
  «Hay 157 pedidos entregados en Bogotá.»

compilar: {"runs/v2-haiku":{"S":{"compiled":0.0030892,"customersInWorld":6},"L":{"compiled":0.0089844,"customersInWorld":60},"XXL":{"compiled":0.03532739999999998,"customersInWorld":400},"bill":{"calls":44,"cost":0.04740099999999998,"cached":0.040365399999999975}},"runs/v2-opus":{"S":{"compiled":0.0030892,"customersInWorld":6},"L":{"compiled":0.009078400000000002,"customersInWorld":60},"XXL":{"compiled":0.035327399999999974,"customersInWorld":400},"bill":{"calls":45,"cost":0.047494999999999975,"cached":0.04025739999999998}},"runs/v21-haiku":{"S":{"compiled":0.0042467999999999985,"customersInWorld":6},"L":{"compiled":0.015304200000000004,"customersInWorld":60},"XXL":{"compiled":0.06770219999999999,"customersInWorld":400},"bill":{"calls":49,"cost":0.08725319999999999,"cached":0.08104339999999999}},"runs/v21-opus":{"S":{"compiled":0.0042417999999999996,"customersInWorld":6},"L":{"compiled":0.015312700000000012,"customersInWorld":60},"XXL":{"compiled":0.06770219999999998,"customersInWorld":400},"bill":{"calls":52,"cost":0.08725669999999999,"cached":0.08031519999999998}}}
gasto en tareas: $28.32
