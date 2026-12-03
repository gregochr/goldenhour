### Added — canvas sampling: multi-model check of the summer low-cloud bias

`scripts/canvas-sampling/summer_models.py` samples summer and autumn slots, fetches Open-Meteo Historical Forecast low, mid and high cloud for six models at the observer and at ERA5's own horizon sample point, and reports each model's bias against ERA5 so the owner can tell a model over-call from an ERA5 under-call. It is budgeted and resumable, refuses to fetch without `--go`, and reports no verdict.
