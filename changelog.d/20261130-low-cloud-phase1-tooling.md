### Added — low-cloud disagreement Phase 1 tooling

`scripts/model-disagreement/` gains the Phase 1 sizing scripts for the low-cloud study (measurement only; no
production, prompt, migration or Claude change): `ml_sample.py` (date-stratified sample with inverse weights, funnel,
fetch-day estimate and power table, stops for `--go`), `ml_fetch.py` (resumable fetch of UKMO's lead-fair and next
runs plus the three voters and ECMWF at the observer, unserved runs skipped), `ml_size.py` (verification-hour and
alignment checks, the seven pre-registered criteria with minimum counts, a descriptive section that cannot change
the verdict) and shared `ml_study.py` / `ml_stats.py`. `ml_models.json` now holds the owner-verified values (ICON-EU
replaces ICON-D2). README section 10 has the owner's runbook. Offline tests only.
