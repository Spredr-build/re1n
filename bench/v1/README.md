# horse-project v1 (3 de diciembre de 2026), congelada

Todo lo que produjo la primera tesis, tal como quedó: el código con el que se corrió y calificó (`src/`), cada
respuesta guardada (`results/*/runs.jsonl`, con sus logs), el análisis (`results-final.md`, `figures.json`), la tesis
limpia (`RESULTS.md`) y su página (`thesis.html`). No se edita: la v2 vive aparte y no recalifica estos números.

Para reproducir el análisis desde esta carpeta:

```sh
node src/analyze.mjs results/results-v2-haiku results/results-v2-opus results/results-v2-opus-hoy --drop=cotizacion --set=dev
```

Gasto de la v1: $49,33.
