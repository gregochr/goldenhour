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

## Part A at our own places (`cone_*.py`)

Plan: `docs/engineering/low-cloud-blend-at-our-places-plan.md` sections 2, 3 and 8. Production's geometry, hour
and whole-number means at made-up viewpoints whose middle horizon point is an airport. Small results in
`data-cone/`, raw downloads in `cache/cone/` (GHCNh files in `cache/cone/obs/`).

```bash
$P cone_extract.py viewpoints             # where to stand, and the grid cells needed
$P cone_extract.py fetch                  # rerun until "remaining: 0"
$P cone_extract.py bucket                 # Met Office hourly runs (afternoon look)
$P cone_extract.py assemble               # forecasts.csv.gz
$P cone_observe.py                        # observations.csv.gz
$P cone_extract.py proofs                 # spot checks against the bucket and brute-force cells
$P cone_score.py tune                     # tuning days only: choice.json
$P cone_score.py stats                    # forecast-only shares and unit counts
$P cone_score.py test                     # once, after review: data-cone/result.md
```

Readings of the plan that the code fixes:

- Event times and azimuths are solar-utils 2.1.0's own (ported), not `far-cloud-p1/sun.py`, at the viewpoint.
- Exact coordinates are read: production requests the first exact coordinate seen in each 0.1 degree cell.
- The table is described at the top of `cone_score.py`.
- Without fog: the same blend and tables, with the own line re-fitted without fog on tuning days.
- A thin strip is stood down only above 80 (the exemption variant, shown only).
- ICON cells are searched in double precision. `grids.native_nearest` given the stored float32 coordinates
  picks a neighbouring cell for one of the first test's 55 airports.

## Part B at our own places (`ours_*.py`)

Plan section 4. Private inputs (`forecasts.csv.gz`, `ratings.csv`) go in `cache/ours/`, which git ignores;
`data-ours/` holds totals and twenty flips only. The table of rated slots stays in `cache/ours/rated.md`.

```bash
$P ours_extract.py prepare                # grid cells for every stored run's points
$P ours_extract.py index                  # run lists up to 30 December (starts from any copied runs_*.json)
$P ours_extract.py fetch                  # rerun until "remaining: 0"
$P ours_extract.py bucket                 # Met Office hourly runs, where newer
$P ours_extract.py assemble               # cache/ours/replay.npz
$P ours_extract.py obs                    # airport reports near our middle points
$P ours_report.py                         # data-ours/report.md and stats.json
```

`prepare` needs `cache/cone/icon_coords.npz` (copied, or written by `cone_extract.py`). Readings of the plan:
a stored run's look is its UTC hour (before 11 overnight, before 18 afternoon, else evening); a run counts as
available 15, 45 or 75 minutes before the stored run's time (rounded down to 5 minutes), and the margin with
the best match to the stored values is used; points come from each place's own coordinates.
