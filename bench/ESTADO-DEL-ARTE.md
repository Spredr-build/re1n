# Dónde entra horse: lo que publicaron otros (al 3 de diciembre de 2026)

Para cada trabajo: qué dice, si nuestras mediciones coinciden y qué podemos tomar de él. Las cifras marcadas «según
un resumen» no se verificaron contra el paper original.

## Mapa

| Enfoque | Quién | Qué cuesta | Relación con horse |
|---|---|---|---|
| Meter todo en el prompt | Uso común; «The Token Tax of Epistemic Accuracy» (arXiv 2606.20898) | Crece con todo lo que se sabe | Nuestro rival «depósito» |
| RAG | Estándar de la industria; Contextual Retrieval de Anthropic | Arranque chico y plano | Nuestro rival «rag» |
| RAG agéntico (el modelo busca más) | SagaScale (arXiv 2601.09723), Claude Code | Algunas vueltas más | Nuestro rival «rag-buscar»; horse lo incluye |
| Memoria de hechos | Mem0, Zep, «Beyond the Context Window» (arXiv 2603.04814) | Escribir cuesta una vez; leer, poco | horse consolida la memoria al escribir |
| Cómputo en los ratos libres | Letta, «Sleep-time Compute» (arXiv 2504.13171) | Se paga antes de la pregunta | Es el compilador de horse |
| Entrenar la memoria | Cartridges (Stanford, ICLR 2026), MeMo (arXiv 2605.15156, ICML 2026) | Entrenar por cada corpus | Hoy no se puede con Claude por API |

**Dónde queda horse:** RAG agéntico, más lo que se compila en los ratos libres:
- una nota por archivo que viaja con cada pedazo;
- las preguntas que responde cada archivo, sumadas a la búsqueda;
- las reglas recordadas junto al dato;
- la memoria consolidada;
- un prefijo fijo en caché.

Ninguna pieza es nueva. Lo que sí es nuestro es tenerlas juntas y por defecto en el lugar donde corre el agente, y no encender nada sin medirlo.

## Trabajo por trabajo

**Meter todo contra RAG: «The Token Tax of Epistemic Accuracy» (arXiv 2606.20898).**
- **Qué dice,** según un resumen: el contexto largo acertó 73,1 % contra 65,4 % de RAG semántico, a unas 26 veces el costo por consulta.
- **Coincide** con la v2: meter todo acierta tanto como lo mejor, y con el caché frío cuesta 27 veces más que horse en XXL.

**Memoria de hechos contra contexto largo: «Beyond the Context Window» (arXiv 2603.04814).**
- **Qué dice:** el contexto largo recuerda mejor los hechos en LongMemEval y LoCoMo, pero su costo crece con cada pregunta. Con 100.000 tokens, la memoria se vuelve más barata a partir de unas 10 preguntas.
- **Qué tomamos:** la forma de contar el costo, con un punto de equilibrio. Hay que calcularlo para horse: cuántas tareas paga el compilador.

**RAG agéntico contra RAG simple: SagaScale (arXiv 2601.09723).**
- **Qué dice:** con novelas completas, el RAG agéntico le gana al simple en casi todos los modelos, y el contexto largo no tiene ventaja.
- **Coincide** con la v2: rag-buscar le gana a rag, y horse queda cerca de rag-buscar.

**Contextual Retrieval (Anthropic, 2024).**
- **Qué dice:** antes de indexar cada pedazo, se le antepone un contexto corto. Las búsquedas fallidas bajan un 49 %, y un 67 % con reranking. Un crítico señala que mide una métrica estrecha.
- **Qué tomamos:** horse-3 ya muestra la nota del archivo en cada pedazo, pero no la indexa. Indexarla es barato y es lo siguiente que conviene probar.

**Sleep-time compute (Letta y Berkeley, arXiv 2504.13171).**
- **Qué dice:** pensar antes de que llegue la pregunta reduce unas 5 veces el cómputo en el momento de la pregunta, con el mismo acierto. Ayuda más cuanto más predecibles son las preguntas.
- **Qué tomamos:** es la justificación del compilador. Para preguntas muy frecuentes, se podrían precompilar respuestas, no solo notas.

**Cartridges (Stanford, ICLR 2026).**
- **Qué dice:** entrenan un caché KV chico por cada corpus. Igualan a meter todo con 38,6 veces menos memoria y 26,4 veces más rendimiento.
- **Qué tomamos:** con un modelo de API no se puede tocar el caché KV. Su equivalente práctico es el caché de prompt, que ya usamos. Es una pista para el día en que spredr sirva modelos propios.

**MeMo (arXiv 2605.15156, ICML 2026).**
- **Qué hace:** entrena un modelo chico, de 1.5B a 14B parámetros, con preguntas y respuestas generadas a partir del corpus. El modelo principal, congelado, le hace subpreguntas.
- **Lo que dicen los resúmenes:** con Qwen 32B como modelo principal gana HippoRAG2, que es un RAG; con Gemini 3 Flash, MeMo gana por poco. Las cifras del post que circula («53,6 % contra 23,2 %», «−6,2 % con ruido») no las pude verificar en el paper.
- **Qué tomamos:** no el entrenamiento, que exige un modelo propio por corpus, sino su protocolo: partir la pregunta en subpreguntas atómicas y buscar cada una. Se puede probar sin entrenar.

**Benchmarks de memoria (LongMemEval, LoCoMo).**
- **Qué dicen:** las cifras de 2026 (Mem0 92,5–94,4 %, Zep 71–95 %) las reporta cada proveedor, con configuraciones distintas, y no son comparables entre sí.
- **Qué tomamos:** correr horse en un benchmark público sería la mejor forma de compararnos fuera de nuestro banco. LongMemEval-S tiene unos 115.000 tokens de historia por pregunta, así que es caro: hay que presupuestarlo.

## Lo que hace RAG para acertar (investigado el 3 de diciembre, para no reinventar)

| Patrón | Qué hace | Evidencia | Para Rein |
|---|---|---|---|
| Pedazo chico para buscar, grande para leer (small-to-big, parent document, sentence window) | Se busca con pedazos chicos, que son precisos, y al modelo se le muestra el pedazo con sus vecinos o su sección | Patrón estándar de LangChain y LlamaIndex; la evidencia publicada es floja | Coincide con nuestros datos: RAG con pedazos grandes le gana a RAG con pedazos chicos 18 a 10 en LongBench, con la misma búsqueda. Rein busca y muestra pedazos de 900 caracteres |
| Más contexto (top-k o presupuesto mayor) | Más pedazos por pregunta | Los estudios fijan 256 a 512 tokens y k de 4 a 10, sin un barrido claro | Rein lee unos 4.000 tokens reales; nunca barrimos el presupuesto |
| Diversidad (MMR) | Cada pedazo elegido descuenta su parecido con los ya elegidos | DF-RAG: hasta 4 % sobre RAG simple | Para varios documentos. 4 % está por debajo del ruido que podemos ver con 45 preguntas |
| Varias consultas fusionadas (RAG-Fusion, RRF) | Se busca con variantes de la pregunta y se fusionan los rankings | DMQR-RAG: varias consultas suelen ganarle a una | Buscar cada opción por separado es la versión sin modelo |
| Búsqueda híbrida (BM25 + embeddings) y reranking | Dos búsquedas fusionadas y un modelo que reordena | Mejora el recall; el reranking mejora los primeros puestos | Pide un proveedor de embeddings o un modelo que reordene: dependencia y costo por tarea |

Fuentes: [LongBench v2](https://arxiv.org/pdf/2412.15204), [Best practices de RAG](https://arxiv.org/html/2501.07391v1),
[DF-RAG](https://arxiv.org/html/2601.17212v1), [DMQR-RAG](https://arxiv.org/html/2411.13154v1),
[Parent document retriever](https://python.langchain.com/docs/how_to/parent_document_retriever),
[Pedazo chico, contexto grande](https://barkingiguana.com/writing/parent-document-retrieval-small-chunks-big-context/),
[BM25S](https://arxiv.org/abs/2407.03618).

## Qué probar para mejorar horse

En orden de costo, de menor a mayor. Cada uno se preregistra antes de correrlo, como la v2 y la v3.

1. **Contextual BM25:** indexar también la nota compilada de cada archivo. Casi gratis.
2. **Subpreguntas al estilo MeMo, sin entrenar:** el modelo parte la pregunta y busca cada parte. Hay que medir si gana aciertos en las preguntas de varios saltos y cuántas vueltas suma.
3. **Respuestas precompiladas** para las preguntas más frecuentes (sleep-time). Hay que medir el ahorro y el riesgo de respuestas viejas.
4. **El punto de equilibrio del compilador:** cuántas tareas paga lo que cuesta compilar.
5. **Un benchmark público de memoria** (LongMemEval) y un RAG con embeddings como rival. Los dos necesitan presupuesto; el segundo, además, otro proveedor.

## Fuentes

- [The Token Tax of Epistemic Accuracy](https://arxiv.org/pdf/2606.20898)
- [Beyond the Context Window](https://arxiv.org/abs/2603.04814)
- [SagaScale](https://arxiv.org/pdf/2601.09723)
- [Evaluating Memory in LLM Agents via Incremental Multi-Turn Interactions](https://arxiv.org/pdf/2507.05257)
- [Contextual Retrieval, Anthropic](https://anthropic.com/research/contextual-retrieval)
- [Crítica a Contextual Retrieval](https://medium.com/almond-ai/responding-to-anthropics-contextual-retrieval-for-rag-apps-why-context-is-not-all-you-need-af503985aa55)
- [Sleep-time Compute](https://arxiv.org/html/2504.13171v1)
- [Letta: sleep-time compute](https://letta.com/blog/sleep-time-compute)
- [Cartridges (arXiv)](https://arxiv.org/abs/2506.06266)
- [Cartridges (blog de Hazy Research)](https://hazyresearch.stanford.edu/blog/2025-06-08-cartridges)
- [MeMo (arXiv)](https://arxiv.org/abs/2605.15156)
- [MeMo (repositorio)](https://github.com/arunv3rma/MeMo)
- [Resumen crítico de MeMo](https://levelup.gitconnected.com/i-read-the-paper-that-was-supposed-to-kill-rag-it-didnt-671fd8eda116)
- [MarkTechPost sobre MeMo](https://www.marktechpost.com/2026/05/26/memo-a-modular-framework-for-training-a-dedicated-memory-model-on-new-knowledge-without-modifying-llm-parameters/)
- [Mem0 (arXiv)](https://arxiv.org/pdf/2504.19413)
- [Benchmarks de memoria de Mem0](https://mem0.ai/blog/ai-memory-benchmarks)
- [Estado de la memoria de agentes, 2026](https://dev.to/gaurav_dadhich/the-state-of-ai-memory-in-2026-claimed-vs-observed-1n94)
