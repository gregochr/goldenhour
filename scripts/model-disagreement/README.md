# Model-disagreement sizing runbook (owner)

Does "other models see cloud" predict the mid and high cloud that `best_match` (UKMO-led) misses? This sizes
it on the forecast history we already hold, against ERA5, and ends in **pass / fail / inconclusive**.
Plan: [docs/engineering/model-disagreement-sizing-plan.md](../../docs/engineering/model-disagreement-sizing-plan.md).
Read-only: no production code, no migration, no Claude spend. Run everything from this directory. Outputs land
in `out/`; `*.csv`, `out*/` and `cache/` are git-ignored (the export holds production data).

It reuses `../far-cloud-p1/` (`openmeteo.py` cache and budget client, `geometry.py`, `slots.py`, `stats.py`,
`export_forecasts.sql`) and never edits it.

## 0. Prerequisites

- Python 3, standard library only. Nothing to install.
- Network to open-meteo.com for `md_probe.py` and `md_fetch.py` only. `md_sample.py` (until `--go`) and
  `md_size.py` touch no network.
- SSH access to the production host for the export (`<host>` below, e.g. `gregochr@<host>`).
- **One cache, one budget.** The scripts default to P1's `../far-cloud-p1/cache/`, so a single weighted-call
  counter covers both studies. **Never run this and a P1 fetch on the same UTC day.** If you hold a commercial
  Open-Meteo key, export it in your shell; never paste it into a file or onto a command line.

## 1. Export (read-only SQL; run once)

P1's export, unchanged. It carries every column needed:

```
ssh gregochr@<host> 'docker exec -i goldenhour-db psql -X -U goldenhour -d goldenhour -v ON_ERROR_STOP=1 -f -' \
  < ../far-cloud-p1/export_forecasts.sql > md_forecasts.csv
head -1 md_forecasts.csv        # starts evaluation_id,location_id,target_date,...
```

A psql error stops the export; an empty CSV means it failed. Do not commit the CSV.

## 2. T0: probe (a few calls)

```
python3 md_probe.py --no-wait
```

Defaults reproduce the 31 Oct 2026 Angel of the North sunset (`--lat --lon --az --date --event-time --type`
change it). It sends one single-model request per model (`ukmo_seamless`, `best_match`, `icon_seamless`,
`gfs_seamless`, `meteofrance_seamless`, `ecmwf_ifs025`) for low/mid/high and 700/500/300 hPa at the observer and
the three cone points, prints which are served and the cone value M per model, and records whether the Single
Runs API serves the layer bands (record only).

- Every model must serve low/mid/high (`[PASS]`); an unserved pressure level only costs `S2-PL` that model.
- **Real cost.** The weighted-call number it prints is P1's assumed formula and ignores `models`. Read
  Open-Meteo's usage (dashboard or response headers) **before and after** the run, and note the measured
  factor (real calls / printed calls). It goes into step 3 as `--call-weight`.

## 3. T2: sample (stops for your go)

```
python3 md_sample.py md_forecasts.csv --n 300 --call-weight <measured factor>
```

Deduplicates to units (latest pre-event run per location, date, type and lead), filters to the population,
and prints the funnel, the strata, the **expected fetch days** against the observed ~600 weighted calls per
day (`--daily-calls`), and a **simulated power table**. It then **stops, writing nothing**. Rough guide before
T0: about 18 calls per unit before grid-cell deduplication, so 600 units is about 18 days and 300 about 9.

Read the days and the power table. If you accept them, re-run the same command with `--go`:

```
python3 md_sample.py md_forecasts.csv --n 300 --call-weight <factor> --go     # writes out/fetch_list.csv
```

The sample is T+0 only, drawn proportionally to month within event with a fixed seed. The fetch list also
carries the 31 Oct trigger and the training cases (`role=worked`) for the worked-example table.

## 4. T3: fetch (resumable; takes days)

```
python3 md_fetch.py out/fetch_list.csv --budget <real daily limit> --no-wait
```

One request per model, grouped by date, deduplicated by date and 0.1 degree cell. It stops cleanly at the
budget, an hourly cap or a rate limit (`BUDGET REACHED`, exit 2): run the **same command** after 00:00 UTC and
it carries on from the cache. `--dry-run` prints what would go live. Add `--observer` last, and only if budget
allows (the observer-point secondary needs it; then pass `--observer` to `md_size.py` too).

## 5. T4: size (no network)

```
python3 md_size.py md_forecasts.csv --list out/fetch_list.csv        # add --observer if you fetched them
```

Writes `out/report.md` (the dedup counts and funnel, the **alignment control first**, the decision table
for the lead-fair population P' with full P beside it, lead bands, per-model, `S1`/`S3`/`S2`-without-GFS/`S2+E`/
`S2-PL` tables, outcome variants, baselines, the observer secondary, the worked examples, and the notes where
the plan was silent) and `out/units.csv` (one audit row per unit). A unit whose model never reached the cache is
"not voting", never 0, so a half-finished fetch gives an honest, smaller report.

## 6. Tests (no network)

```
python3 -m unittest discover -s tests
(cd ../far-cloud-p1 && python3 -m unittest discover -s tests)      # P1 must still pass
python3 -m py_compile *.py
```

`tests/fixtures/export_small.csv` is a synthetic export; `python3 tests/fixture_tools.py --csv
tests/fixtures/export_small.csv --cache /tmp/md-cache` fills a cache from it through the real scripts and the
model-switching fake, so `md_size.py` can be exercised end to end without the network.

## 7. Send back to Claude

- `out/report.md` (it holds no production identifiers beyond location names and dates).
- The measured cost factor from step 2, and anything `md_probe.py` marked `FAIL` or `INFO` about unserved models.
- The number of days the fetch actually took.

A **pass** means "write the capture plan" and is an upper bound (the comparators run at a short stitched lead,
plan section 3). A **fail** is recorded in the plan and `architecture-decisions.md`. **Inconclusive** is its
own outcome: it comes with the power table, and you decide whether to extend the sample.

## 10. Low-cloud disagreement, Phase 0 (owner)

Plan: [docs/engineering/low-cloud-disagreement-plan.md](../../docs/engineering/low-cloud-disagreement-plan.md)
section 2. Phase 0 asks only whether a lead-fair replay (Open-Meteo's Single Runs API, pinned component
models) reproduces what production stored. It is a feasibility gate, not a test of the idea. About **200
weighted calls** in all. ⚠️ **Never run these on the same UTC day as a P1 or `md_fetch.py` fetch** (one shared
cache and one budget counter, but the free daily limit is Open-Meteo's, not ours). Read Open-Meteo's usage before
and after each step: the weighted-call count the scripts print is P1's assumed formula, not the real cost.
Run from this directory; outputs go to `out/` (gitignored). No Claude spend.

1. **Export** (reuse P1's, read-only; run on the MacBook from this directory, it reaches the production host
   over SSH, as in section 1):
   ```
   ssh gregochr@<host> 'docker exec -i goldenhour-db psql -X -U goldenhour -d goldenhour -v ON_ERROR_STOP=1 -f -' \
     < ../far-cloud-p1/export_forecasts.sql > ml_forecasts.csv
   head -1 ml_forecasts.csv
   ```
2. **Fill and verify `ml_models.json`** from each model's page on Open-Meteo: run hours, latency (hours from run
   initialisation to availability), forecast length (`max_forecast_h`), and the exact model id. Every value
   ships as `"verified": false` and the ids are best guesses. Edit, then set `verified` to `true`.
   Add `fallback_ids` for a voter whose first id is unserved (for example `icon_eu` for `icon_d2`).
3. **Latency metadata** (free; run it a few times over two days and take the median gap; it is unverified that
   the file exists, "not available" is a valid answer):
   ```
   python3 ml_probe.py meta
   ```
4. **Retention** (one point; per model one run per month since 2026-02, plus the runs around 13:33 on 19 Nov):
   ```
   python3 ml_probe.py retention --lat 54.8381965 --lon -1.4466344
   ```
   Writes `out/ml_retention.json`. Months a model does not serve are excluded from Phase 1.
5. **Alignment gate** (10 T+0 units over at least 4 months, chosen by seed 20261128; UK 2 km lead-fair run
   against the stored `low_cloud` and cone; MAE <= 15 on each and >= 8 of 10 within 20 on both; on a miss the
   one-shot diagnosis runs and the gate is re-evaluated once):
   ```
   python3 ml_probe.py align ml_forecasts.csv
   ```
   Prints PASS or FAIL and writes `out/ml_align.md`. Add `--dry-run` first to see the weighted calls.
6. **Worked example, 19 Nov Copt Hill** (descriptive only; it can neither pass nor fail the idea):
   ```
   python3 ml_probe.py case --lat 54.8381965 --lon -1.4466344 --az 236 --date 2026-11-19 \
     --event-time 15:58:01 --collection 13:33
   ```

Every path you pass (`--models`, `--out`, `--cache`, the export CSV) must resolve inside `scripts/` (symlinks and
`..` are resolved first); anything else is refused with exit 2 before anything is read or written. `--models` must
be an existing `.json` file and the export an existing `.csv` file.

Every subcommand takes `--dry-run`, `--no-wait`, `--budget` (default 600) and `--cache` (default the shared P1
cache). A spent budget or a rate limit stops it cleanly with exit 2; re-run to resume from the cache.

**Paste back:** the terminal output of steps 3 to 6, `out/ml_align.md` and `out/ml_retention.json`, the filled
`ml_models.json`, and Open-Meteo's measured usage before and after each step (the real weighted cost).
Tests: `python3 -m unittest discover -s tests` (the `test_ml_*` files are Phase 0's and Phase 1's, all offline).

### Phase 1 (owner)

Plan: section 3 of the same plan. Phase 0 passed, so `ml_models.json` is now the verified set (UKMO 2 km aligns,
ICON-EU, ARPEGE Europe and GFS vote, ECMWF observes; ARPEGE Europe replaced AROME France on 2026-12-02 because AROME's domain ends near 55N). Sampling is by **date** (Y-dates plus two clear-dates for each),
every metric is weighted back to the population, and the decision is the plan's seven criteria with their minimum
counts: a thin sample is INCONCLUSIVE, not a fail. Run from this directory; no Claude spend; outputs go to `out/`.
⚠️ **Never run `ml_fetch.py` on the same UTC day as a P1 or `md_fetch.py` fetch** (it prints a reminder and the
weighted calls already used today).

1. **Re-export** (reuse P1's, read-only, as in step 1 of Phase 0; it must include the newest days):
   ```
   ssh gregochr@<host> 'docker exec -i goldenhour-db psql -X -U goldenhour -d goldenhour -v ON_ERROR_STOP=1 -f -' \
     < ../far-cloud-p1/export_forecasts.sql > ml_forecasts.csv
   ```
2. **Sample** (offline, no network; stops without `--go`). Read the funnel, the strata, the **expected fetch days**
   and the **power table** (criteria 2 to 4 at true precision 0.6, 0.7, 0.8). If criteria 2 to 4 are unreachable
   at every precision, stop and record "not powered" instead of fetching:
   ```
   python3 ml_sample.py ml_forecasts.csv
   python3 ml_sample.py ml_forecasts.csv --go        # writes out/ml_fetch_list.csv
   ```
   Add `--daily-calls N` if Phase 0's measured real cost differs from P1's formula (default 600 weighted calls a day).
3. **Fetch, daily, until done.** Each run spends at most `--budget` (default 600) weighted calls, then stops
   cleanly with exit 2 (also on a rate limit); run it again on the next UTC day and it resumes from the cache.
   A (model, run) that Open-Meteo does not serve goes into `out/ml_unserved.json` and is skipped from then on.
   `--dry-run` shows the calls without spending any. Read Open-Meteo's usage before and after each day.
   ```
   python3 ml_fetch.py out/ml_fetch_list.csv
   ```
   It is done when a run exits 0 and writes a complete `out/ml_values.csv` (a stopped run writes a PARTIAL one).
4. **Size** (offline). Checks the ERA5 verification hour, the alignment over the whole sample (UKMO next-run rule;
   below 70% within 20 the verdict is INCONCLUSIVE, "replay does not reproduce production"), then the seven
   criteria, the minimum counts and the descriptive tables:
   ```
   python3 ml_size.py out/ml_fetch_list.csv out/ml_values.csv ml_forecasts.csv
   ```
   Prints `VERDICT PASS|FAIL|INCONCLUSIVE: <why>` and writes `out/ml_report.md`.

All paths (`--models`, `--out`, `--cache` and every CSV) must resolve inside `scripts/`, as in Phase 0; anything else
is refused with exit 2.

**Paste back:** the terminal output of steps 2 to 4 (the funnel, days, power table and the verdict line),
`out/ml_report.md`, `out/ml_unserved.json` if it exists, and Open-Meteo's measured usage per fetch day.
