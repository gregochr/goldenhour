# canvas-sampling CS1: owner runbook

Phase CS1 of `docs/engineering/canvas-sampling-plan.md`: free re-cuts of stored forecasts, ERA5 verification and
outcome ratings. Python 3 standard library only; it imports the loader, slot builder and statistics from
`../far-cloud-p1`. No network, no Claude spend. CSVs and `out/` are not committed (`.gitignore`).

Inputs and `out/` must sit under the directory you run `cs1.py` from; any other path is rejected.

Inputs and `out/` must sit under the directory you run `cs1.py` from; any other path is rejected.

## 1. Export (on the production host, read-only)

```bash
cd scripts/canvas-sampling
docker exec -i goldenhour-db psql -X -U goldenhour -d goldenhour -v ON_ERROR_STOP=1 -f - < export_canvas.sql > canvas_forecasts.csv
docker exec -i goldenhour-db psql -X -U goldenhour -d goldenhour -v ON_ERROR_STOP=1 -f - < ../far-cloud-p1/export_outcome_ratings.sql > outcome_ratings.csv
```

Copy both CSVs next to this README on the machine that runs the analysis.

## 2. Check the headers

```bash
head -1 canvas_forecasts.csv | tr ',' '\n' | grep -n 'far_solar_cloud_\(250\|200\)hpa\|loc_tide_types'
head -1 outcome_ratings.csv
```

`far_solar_cloud_250hpa` and `far_solar_cloud_200hpa` must be present and `loc_tide_types` must be the last
column. `outcome_ratings.csv` must read `location_id,event_date,event_type,rating,seen,forecast_rating` (`rating` is
empty for "didn't see it"; `seen` is a tag such as COLOUR, MIST, INVERSION or FLAT, kept as a label and never a filter).

## 3. Run

```bash
python3 cs1.py canvas_forecasts.csv --ratings outcome_ratings.csv --out out/
```

## 4. Outputs

`out/cs1.md` is the report (input counts, date span, verified share, then Q0 to Q4). Small CSVs per question sit
beside it: `q0_by_lead.csv`, `q0_ratings.csv`, `q1_overhead_error.csv`, `q2_units.csv`, `q3_far.csv`,
`q3_levels.csv`, `q4_cone_low.csv`.

Q2 is the pre-registered test and its verdict needs at least 15 distinct rated dates, with at least 5 good and 5 bad date-events;
below that it prints INCONCLUSIVE with the reason (inconclusive counts as a fail for sequencing). The ERA5 pair
decides; the forecast pair is reported alongside and decides nothing. Q3 gates CS4a. Every rate in the report is
accompanied by its distinct-date count: the analysis counts dates, not slots.

## Q4 split (summer low-cloud bias)

```bash
python3 q4split.py canvas_forecasts.csv --out out/
```

Writes `out/q4split.md` and `out/q4split.csv`: CS1's Q4 cone low-cloud bias split by season (summer is May to
August) and then by observer control, event, region, coastal, azimuth band, sea or land at the ERA5 sample point
(a coarse embedded coastline, roughly +-10 km near coasts), ERA5 cone min/max, lead and forecast level. It prints no
verdict. Same inputs-under-the-working-directory rule as `cs1.py`.

## Tests

```bash
cd scripts/canvas-sampling && python3 -m unittest discover -s tests -q
```
