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

## Summer low-cloud bias across models (`summer_models.py`)

Is the summer over-forecast (cone low cloud far above ERA5) the model over-calling, or ERA5 under-calling? This
fetches Open-Meteo's Historical Forecast for six models (`best_match`, `ukmo_seamless`, `icon_eu`,
`meteofrance_arpege_europe`, `ecmwf_ifs025`, `gfs_global`) at the observer and at ERA5's own horizon sample point, and
compares each with ERA5 fetched at that same coordinate (archive API, `models=era5`, same hour), never with the stored
`cv_horizon_low_cloud`, which is a mean over three cone bearings. `sample` and `fetch` print the Historical Forecast and the
archive request counts separately. The sample is T+0 only: Historical Forecast is stitched short-lead
forecasts, so it matches a T+0 forecast, not T+1.

**Run the fetch from the Mac, not the production host.** The host shares production's 10,000/day Open-Meteo
allowance by IP. Never run it on the same UTC day as another study's fetch; the default cache
(`../far-cloud-p1/cache/`) holds one weighted-call counter for every study. About 160 slots x 2 points x 6 models is
roughly 1,900 weighted calls, so expect several days at about 600 a day (`--max-calls`, default 600; it resumes from
the cache).

```bash
python3 summer_models.py probe canvas_forecasts.csv        # about 6 calls: which models serve low/mid/high
python3 summer_models.py sample canvas_forecasts.csv --out out/   # no network; prints the projected weighted calls
python3 summer_models.py fetch --out out/ --go                    # refuses without --go; re-run daily to resume
python3 summer_models.py report --out out/                        # out/summer_models.md, no verdict
```

Defaults: `--summer 120` slots from May to August, `--rest 40` from September to November, at most `--per-date 2`
slots a date, seed 20261202. Inputs and `out/` must sit under the directory you run from; the cache may also sit
under `scripts/`. A model that errors or answers null is reported and dropped for the run, never fatal.

## Tests

```bash
cd scripts/canvas-sampling && python3 -m unittest discover -s tests -q
```
