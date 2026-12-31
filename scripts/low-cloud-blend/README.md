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

## The fresh days (`fresh.py`)

Plan: `docs/engineering/low-cloud-blend-fresh-days-plan.md` (marks fixed before any fresh day existed). No Open-Meteo API calls.
From a clean clone, in `scripts/low-cloud-blend/`:

```bash
python3 -m venv /tmp/blendvenv && /tmp/blendvenv/bin/pip install -r requirements.txt
P=/tmp/blendvenv/bin/python
$P -m unittest discover -s tests -t .     # offline
$P fresh.py rehearse                      # the marks on the old test days; writes nothing
# from 29 January 2027
$P fresh.py collect                       # rerun until it says "done" (each run stops within about 9 minutes)
# from 30 January
$P fresh.py observe                       # writes nothing until 50 airports hold 28 January; try another day
$P fresh.py counts                        # counts only
# only if counts says SHORT (from 13 February)
$P fresh.py collect --extended            # rerun until "done"; 1 January to 11 February
$P fresh.py observe && $P fresh.py counts
# once
$P fresh.py score                         # data-fresh/result.md
```

Commit `data-fresh/` afterwards. Raw downloads go to `cache/fresh/` (ignored by git).

Readings of the plan that the code fixes:

- A short 28 days writes no result: `score` asks for the extension. Still short at 11 February writes "not enough data".
- `observe` will not run before two days after the last day, or after 15 March (the answer is then "not enough data").
- A minimum, a mark's share or a gain exactly at its figure meets it; a lower bound must be above its figure.
- Another region counts in mark 3 when 30 or more of its slots are let back in.
- A resample holding no flipped slot counts as a share of zero.
- No report from 31 December can serve 1 January: every first-day event is hours after midnight (`observe` checks).
