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

## More models (`more_*.py`)

Plan: `docs/engineering/low-cloud-more-models-plan.md`, step M1. Forecasts only. Results in `data-more/`, raw downloads in `cache/more/`.
The source archive deletes its oldest day daily, so the committed tables are the record.

```bash
$P more_extract.py stations               # Irish airports meeting Part A's rule: data-more/stations_ie.csv
$P more_extract.py viewpoints             # their made-up viewpoints
$P more_extract.py index                  # run lists and when each run was available
$P more_extract.py fetch                  # rerun until "remaining: 0" (about 80 GB read; --groups uk first)
$P more_extract.py bucket                 # Met Office hourly runs (Irish, afternoon look)
$P more_extract.py assemble               # forecasts_uk/_ie.csv.gz, runs.csv.gz, extract_stats.json
$P more_extract.py proofs                 # grid_proofs.json; takes over 9 minutes, run in the background
```

`forecasts_uk.csv.gz` holds only the new models, row for row with `data-cone/forecasts.csv.gz` (the four current ones).
`forecasts_ie.csv.gz` holds all eight. No cached file of the cone run is needed; `cache/cone/` gets the ICON coordinates and bucket lists.

Readings of the plan that the code fixes:

- A model is present in a unit only with all four points; otherwise its cells and run are blank.
- DMI: nearest cell in projected metres. ECMWF 9 km: Open-Meteo's own nearest point on the O1280 grid (distance in plain degrees).
- Run availability and rounding are Part A's. Between steps AIFS and AIGFS (six-hourly) follow Open-Meteo's
  cubic Hermite (Catmull-Rom) curve held within 0 to 100, checked against its API on 2027-01-01 (AIFS exact, AIGFS
  93%); every other model, including the three-hourly ECMWF 0.25 degrees of "Now", is linear.
- ECMWF 9 km files (about 600 MB) are read by range through a 32 KB block cache, never downloaded whole; the others are downloaded whole.
- ECMWF 9 km stores `pressure_msl` in pascals (only the proofs read it).
- Irish airports are scored apart and take no part in choosing (plan §6).


### The scorer (`more_score.py`, plan §3 to §6)

```bash
$P more_score.py tune                     # tuning days, forecasts only: data-more/tables.json
$P more_score.py power                    # choosing days, forecasts only: data-more/power.json
$P more_score.py choose --rehearse        # the whole choice on shuffled (fake) truth; writes nothing
$P more_score.py choose                   # once, after review and merge: data-more/choice.json, choice.md
$P more_score.py prove --form all         # or rescue, as January allows; once: data-more/proof/result.md
```

`prove` reads three files that M4 collects into `data-more/proof/`, each covering every station, date, event and look
of the window (`--start`, default 1 January 2027, 42 days):

| File | Columns |
|---|---|
| `forecasts.csv.gz` | as `data-cone/forecasts.csv.gz` |
| `forecasts_new.csv.gz` | as `data-more/forecasts_uk.csv.gz`, from `more_extract`'s assemble |
| `observations.csv.gz` | `cone_observe.HEADER`, a row for every station, date and event |

M4 downloads the airport reports once, when 50 airports hold the last day; `prove` does not check that.

Readings of the plan that the code fixes:

- Every set is translated by its own table, the models shown alone and Now with AIGFS too. "Now" keeps Part A's table.
- The 98% step and the 3% cut compare wrong calls with the blend deciding; rescue form only drops candidates (step 1).
- "Scored days" are dates with at least one scored unit.
- `prove` takes only the form January's result allows, and refuses if January did not pass or had not enough data.
- Since `choose` records the hashes of `more_score.py`, `cone_score.py`, `blend_score.py` and `cone_common.py`,
  `prove` refuses if any of them changes afterwards.
- A rehearsal shuffles the choosing days' reports between all their units.

## Two and three days ahead (`twoday_*.py`)

Plan: `docs/engineering/two-day-low-cloud-plan.md`. Measurement only. The data come from public buckets; the only
Open-Meteo API use is `twoday_live.py`'s small forecast-only check (180 point-models).
Small results in `data-twoday/`, raw downloads in `cache/twoday/`. The source archive deletes its oldest day daily,
so the committed tables are the record.

```bash
$P twoday_observe.py download             # airport files; writes the window (data-twoday/window.json)
$P twoday_extract.py index                # viewpoints, cells, run lists and each run's own times
$P twoday_extract.py fetch                # rerun until "remaining: 0"
$P twoday_extract.py assemble             # forecasts.csv.gz, runs.csv.gz, extract_stats.json
$P twoday_observe.py build                # observations.csv.gz
$P twoday_live.py request && $P twoday_live.py compare   # live_proof.json (180 point-models; once)
$P twoday_extract.py proofs               # proofs.json: cells, the live check, the 10 km grid, direct reads
$P twoday_score.py stats                  # unit and missing counts only
# after review, in this order
$P twoday_score.py tune                   # tuning days only: data-twoday/choice.json
$P twoday_score.py cause                  # once: cause.md (plan section 4)
$P twoday_score.py test                   # once: result.md (plan section 5)
# only after a pass, on or after 30 January (writes data-twoday/january/)
$P twoday_observe.py download --january && $P twoday_extract.py index --january
$P twoday_extract.py fetch --january      # rerun until "remaining: 0"
$P twoday_extract.py assemble --january && $P twoday_observe.py build --january
$P twoday_score.py test --january         # if it asks to extend: repeat from download with --extended on download
```

`index` refuses cached cells or point values made for another last day or cell rule: delete `cells_*.npz` and
`pts/` in `cache/twoday/` (keep `runs_*.json`).

### What was ported from Open-Meteo, and what the live check showed

Source at `open-meteo/open-meteo` commit `cb8253f6`; file and line citations are at the top of `twoday_cells.py` and
`twoday_curve.py`.

- Cell: the default `cell_selection=land` for every model (the model's elevation file, the 90 m Copernicus DEM, a
  3x3 search; ten nearest points on ICON's grid). The live check agreed on 36 of 36 cells for each of the five
  models, and on the target elevation.
- Filling: the 10 km model and ECMWF use a four-point cubic held to 0..100. **ICON-EU's low cloud is filled
  linearly** in the source (`Icon/IconVariable.swift:343-350`), and the live values agree (mean gap 0.19, at most
  0.33; the cubic would be out by 1.5, at most 7.7). The plan's section 3 names ICON-EU under the curve: the code
  follows the source. ARPEGE and the 2 km model are hourly over the hours used.
- Values (live against archived runs): exact on the steps; between them within 1 for the 10 km model, ICON-EU and
  ECMWF. Replies are in `cache/twoday/live/`.

Readings of the plan that the code fixes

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

## More models (`more_*.py`)

Plan: `docs/engineering/low-cloud-more-models-plan.md`, step M1. Forecasts only. Results in `data-more/`, raw downloads in `cache/more/`.
The source archive deletes its oldest day daily, so the committed tables are the record.

```bash
$P more_extract.py stations               # Irish airports meeting Part A's rule: data-more/stations_ie.csv
$P more_extract.py viewpoints             # their made-up viewpoints
$P more_extract.py index                  # run lists and when each run was available
$P more_extract.py fetch                  # rerun until "remaining: 0" (about 80 GB read; --groups uk first)
$P more_extract.py bucket                 # Met Office hourly runs (Irish, afternoon look)
$P more_extract.py assemble               # forecasts_uk/_ie.csv.gz, runs.csv.gz, extract_stats.json
$P more_extract.py proofs                 # grid_proofs.json; takes over 9 minutes, run in the background
```

`forecasts_uk.csv.gz` holds only the new models, row for row with `data-cone/forecasts.csv.gz` (the four current ones).
`forecasts_ie.csv.gz` holds all eight. No cached file of the cone run is needed; `cache/cone/` gets the ICON coordinates and bucket lists.

Readings of the plan that the code fixes:

- A model is present in a unit only with all four points; otherwise its cells and run are blank.
- DMI: nearest cell in projected metres. ECMWF 9 km: Open-Meteo's own nearest point on the O1280 grid (distance in plain degrees).
- Run availability, interpolation in time (six-hourly for AIFS and AIGFS) and rounding are Part A's.
- ECMWF 9 km files (about 600 MB) are read by range through a 32 KB block cache, never downloaded whole; the others are downloaded whole.
- ECMWF 9 km stores `pressure_msl` in pascals (only the proofs read it).
- Irish airports are scored apart and take no part in choosing (plan §6).


## Two and three days ahead (`twoday_*.py`)

Plan: `docs/engineering/two-day-low-cloud-plan.md`. Measurement only. The data come from public buckets; the only
Open-Meteo API use is `twoday_live.py`'s small forecast-only check (180 point-models).
Small results in `data-twoday/`, raw downloads in `cache/twoday/`. The source archive deletes its oldest day daily,
so the committed tables are the record.

```bash
$P twoday_observe.py download             # airport files; writes the window (data-twoday/window.json)
$P twoday_extract.py index                # viewpoints, cells, run lists and each run's own times
$P twoday_extract.py fetch                # rerun until "remaining: 0"
$P twoday_extract.py assemble             # forecasts.csv.gz, runs.csv.gz, extract_stats.json
$P twoday_observe.py build                # observations.csv.gz
$P twoday_live.py request && $P twoday_live.py compare   # live_proof.json (180 point-models; once)
$P twoday_extract.py proofs               # proofs.json: cells, the live check, the 10 km grid, direct reads
$P twoday_score.py stats                  # unit and missing counts only
# after review, in this order
$P twoday_score.py tune                   # tuning days only: data-twoday/choice.json
$P twoday_score.py cause                  # once: cause.md (plan section 4)
$P twoday_score.py test                   # once: result.md (plan section 5)
# only after a pass, on or after 30 January (writes data-twoday/january/)
$P twoday_observe.py download --january && $P twoday_extract.py index --january
$P twoday_extract.py fetch --january      # rerun until "remaining: 0"
$P twoday_extract.py assemble --january && $P twoday_observe.py build --january
$P twoday_score.py test --january         # if it asks to extend: repeat from download with --extended on download
```

**Not done here, and owed before any scoring (plan section 3):** the one live `best_match` check against both Met Office
models, and the check that Open-Meteo fills the 10 km model's three-hour gaps linearly. Both need the Open-Meteo API.

Readings of the plan that the code fixes (where it left something open, the closest to `cone_score.py`):

*Data*

- Last day: 28 December (plan section 3), and `download` stops unless 50 airports hold a report dated that day or
  later. For January the report must be dated after the last day.
- A look for lead L is on the UTC day L days before the event: Durham sunrise (the ported solar-utils) minus 255 minutes.
- A run's times come from its own file; it is available at the later of `created_at` and the file's timestamp.
- Each point takes its own cell for each model; `cells.csv.gz` lists it beside the nearest one, and
  `cell_stats.json` counts the points whose cell differs.
- The 2 km model is chosen at leads 2 and 3 only so that the scorer can assert there is none (also checked against
  the whole run list).

*Question 1*

- Every airport and event from 9 October with G2, G1 and U1, with or without a report; the shown figures that need
  truth use the units with a usable report.
- "Same start time": the newest start both the 2 km and 10 km models have usable at the T+1 look. "Thinned": the 10 km
  run's values at UTC multiples of three only, filled by the same cubic (made in `assemble`, `glob_thin_*`), then
  rounded. "On a three-hourly step": event hour divisible by 3.
- Intervals are the 2.5 and 97.5 percentiles. Seed 20261231 (both questions).
- "Jump under 3" is the estimate. Cancelling parts are said whenever, in the "no average jump" row, either part is 3 or
  more in size with its interval clear of 0. "Model above freshness by interval" is the interval of model minus freshness.
- The share over 60 uses the same thresholds in percentage points.

*Questions 2 and 3*

- Tables: tuning units with all four models at that lead and U1, reports not needed. Own lines: tuning units with all
  four models and a report (a call is value at or over the line). Test units do not need U1; the "still open on the 2 km
  model" column uses those that have it.
- "Fewer, with the lower bound above zero": the percent fall in wrong calls is above 0 and so is its 5th percentile.
  Harm: the 5th percentile of the extra errors is above 0. Sunrise and sunset checks count all wrong calls of that event.
- "Blocked units" are units observed low; "test days" are days holding a unit.
- "Weak" is a gain at 60 with its lower bound above zero that misses any rule asked of that fix, rule 1's 10% included.
- Without fog: the same tables, the own line re-fitted without fog on tuning days.
- 02:50: shown for both questions, with the same tables and lines (no refit).
- `test` refuses to run until `cause` has. Dropped units are counted by reason in `cause.md` and `result.md`.
- January: only a fix that passed in autumn can be printed as PASS. Nothing is fitted. It needs an autumn pass and an unchanged `choice.json`. If 1 to 28 January meets the
  minimums (counted at T+2) only those days are scored, even if more were collected.

## The far point, two and three days ahead (`twoday_far.py`)

Step T0 of `docs/engineering/low-cloud-blend-all-days-plan.md`. Forecasts only: no observation or ERA5 file is opened,
nothing is scored, and **the far tables have had no skill test**. Same airports, days, looks, run choice, land-cell
rule and gap rules as the cone extraction, at the far point (226 km).

```bash
$P twoday_far.py index      # copies the run lists from the cone extraction's cache (read only), chooses the cells
$P twoday_far.py fetch      # rerun until "remaining: 0"
$P twoday_far.py assemble   # far-forecasts.csv.gz, far-cells.csv.gz, far-stats.json (counts only)
$P twoday_far.py fit        # far-choice.json; reads only the committed files
$P twoday_far.py vectors    # java-vectors.json, cases for the Java tests
$P twoday_far.py proofs     # far-proofs.json
```

- Caches: `--cache` (default `/home/user/goldenhour-twoday-far-cache`) and `--from-cache`, which is never written.
- `far-forecasts.csv.gz`: one row per airport, event and lead. Lead 1 holds the 2 km model only (the target); leads 2
  and 3 hold the four blend models only. A blank value under a run means the model had no value; a blank run means none
  was usable.
- `far-choice.json`: for leads 2 and 3, blend at that lead to the 2 km far value one day ahead, fitted with
  `cone_score.fit_table` on tuning units that have all four models and the target. The far point is one point, so
  there is no cone mean. Its `tuning_days` counts days with such a unit; `choice.json` counts days with a cloud report.
- `java-vectors.json`: member order is Met Office, ICON, ARPEGE, ECMWF. The lead 1 tables are `data-cone/choice.json`'s.
- `choice.json` and every other file already in `data-twoday/` are read only.
