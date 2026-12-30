# Low-cloud blend test

Plan (pre-registered): `docs/engineering/low-cloud-blend-plan.md`. Measurement only. Public buckets only, no
Open-Meteo API calls. Forecasts and observations are never written to the same file.

```bash
python3 -m venv /tmp/blendvenv && /tmp/blendvenv/bin/pip install -r requirements.txt
P=/tmp/blendvenv/bin/python
# Paths are fixed: results in data/, raw downloads in cache/ (ignored by git), GHCNh UK 2026 psv files in cache/obs/.

$P observe.py --download                   # B2: stations.csv, observations.csv.gz
$P extract.py index                        # B1: which runs exist and when each was available
$P extract.py fetch                        # rerun until "remaining: 0"
$P extract.py bucket                       # Met Office hourly runs (afternoon look)
$P extract.py assemble                     # forecasts.csv.gz, runs.csv.gz
$P proofs.py                               # grid orientation
$P report.py                               # data/report.txt (counts and base rates only)
$P -m unittest discover -s tests -t .      # offline

$P blend_score.py tune                     # tuning days only: data/choice.json
$P blend_score.py test                     # once: data/result.md
```

The source archive deletes its oldest day daily, so `index` and `fetch` cannot be repeated later for the same
days: the committed `data/` tables are the record. `index` keeps what it has already cached in `cache/`.

## Readings of the plan that the code fixes

- A forecast calls low cloud when its value is at or above its fitted line; "ours at 60%" is over 60.
- Candidate and best-single ties go to the first listed: mean of five, mean without GFS, Met Office half, single.
- Unusable reports are dropped first, then the nearest remaining airport report within 40 minutes is used.
- Visibility is the prevailing (first) group. Without fog, a fog-only report with no cloud layer is left out.
- Rule 4 has seven checks against the Met Office point at its own line: missed, false, each event, each look.
  Harm means the one-sided 95% lower bound of the extra errors is above zero.
- The no-fog verdict keeps the chosen candidate and uses lines fitted without fog on tuning days.
- Every model, and the 10 km mean, must be present for a unit to count.
