# Low-cloud disagreement: would "the other models see a low deck" have caught the forecast's false clears?

**Status: CLOSED 2026-12-04.** Phase 1 was INCONCLUSIVE on its alignment gate, and criteria 1 and 2 failed as well (§3, "Phase 1 result"). Revised after adversarial review, 2026-11-28 (§7). **Measurement only.** Nothing in production
changes; no migration, no prompt change, no Claude spend (Open-Meteo calls only, run by the owner: this
session cannot reach open-meteo.com). Phase 0 is a **feasibility** check; Phase 1, the sizing study, runs
only if Phase 0 shows the replay reproduces production. A pass leads to a separate capture plan, never
straight to a prompt or rating change.
**Reuses:** `scripts/model-disagreement/` (`md_common.py`, shared cache and budget) and
`scripts/far-cloud-p1/` (`openmeteo.py`, `geometry.py`, `slots.py`, `stats.py`, `export_forecasts.sql`).
Neither is edited.
**Sibling:** `model-disagreement-sizing-plan.md` (mid/high cloud; it put low cloud out of scope).

---

## 1. Trigger and what we know

**19 Nov 2026 sunset, Copt Hill** (and Penshaw, Angel): forecast 4★ BEST BET; the owner saw a flat grey lid
(1★). Production's T+0 run (collected 13:33 UTC; `forecast_run_at` is the weather collection time,
`ForecastService.buildEntity`) stored overhead low 5 and 113 km cone low 8, after a forecast low trend of
69 → 8. ERA5 (`cloud_verification`) had **100** overhead and **82** at the cone (60–95)
(`far-shut-canvas-plan.md` §5 A0).

Open-Meteo's historical-forecast archive for that sunset (owner, 2026-11-28; 16:00 UTC, low cloud):

| Model | Observer | Cone (az−15, az, az+15) |
|---|---|---|
| `ukmo_seamless` = `best_match` (this cell) | 73 | 49 / 2 / 73 |
| `icon_seamless` | 100 | 14 / 42 / 83 |
| `gfs_seamless` | 98 | 100 / 100 / 100 |
| `meteofrance_seamless` | 100 | 100 / 100 / 100 |
| `ecmwf_ifs025` | 100 | 87 / 36 / 52 |

**Limits of this evidence.**
- **Not lead-fair.** The archive stitches each model's latest runs, so it partly reflects runs made after
  13:33; even UKMO's archive (73) differs from what production stored (5). The fair question is what each
  model said in the runs available at 13:33. Open-Meteo's Single Runs API answered `run=` requests for all
  six models (`md_probe.py`, 2026-11-28); what those runs contain is unverified (§2).
- **n = 1**, and frontal: 19 Nov also had an 86–88% mid deck, so GFS's "low" (whose band reaches ~640 hPa)
  may partly be that mid deck.
- **A free signal already existed on 19 Nov** (production's earlier-afternoon trend showed 69% low), but it
  has no skill in general (below).

**The free baseline, measured (production, 2026-11-28, all verified T+0 slots, latest run before the event).**
P = stored cone low < 20 and overhead low < 30; Y = ERA5 max(observer, cone) low ≥ 60; free flag =
`solar_trend_earliest_low_cloud ≥ 60` or `upwind_current_low_cloud ≥ 60`.

| | Sunrise | Sunset |
|---|---|---|
| P (clear-low calls) | 2,396 | 1,660 |
| Y (decked by ERA5) | 202 (8.4%) | 71 (4.3%) |
| Y forecast ≥ 4★ | 46 | 21 |
| Distinct Y dates | 28 | 12 |
| Free flag precision (vs base rate) | 7.9% (8.4%) | 6.0% (4.3%) |
| Free flag recall / flag rate | 21% / 23% | 39% / 28% |

- **The problem is real:** about 1 in 12 clear sunrise calls and 1 in 23 clear sunset calls were decked.
- **The stored fields have no skill**: the free flag's precision is at the base rate. A disagreement signal is
  the remaining candidate, and criterion 6 (§3) is kept so this stays true on the sample.
- **Y is concentrated on about 40 dates** (fronts deck many locations at once), so the effective n is dates,
  and a random sample of units would spend most of the budget on non-Y dates (§3 sampling).

---

## 2. Phase 0: feasibility (owner runs; about 200 weighted calls, measured, one UTC day)

Phase 0 decides only whether a lead-fair replay **reproduces production**. It is not a test of the
hypothesis: 19 Nov is reported as a worked example and cannot pass or fail the idea.

**Models.** Replay pinned component models, not `*_seamless` blends (a seamless model stitches domain
models with different run cycles, so "its run" is ill-defined) and never `best_match` (a blend, not a run).
Candidate set, each confirmed or replaced in step 1: UKMO UK 2 km (`ukmo_uk_deterministic_2km`, the
alignment model), ICON-D2 or ICON-EU, AROME France, GFS global, ECMWF IFS 0.25°. Seamless values are kept
only as a cross-check.

1. **Run cycles and retention.** Copy each model's stated run hours from its Open-Meteo model page into this
   plan. Probe only the 2–3 candidate runs around 13:33 on 19 Nov, plus **one run per month back to
   2026-02-01** for each model (retention). Months a model does not serve are excluded from Phase 1's
   population (stated in the report).
2. **Latency.** If Open-Meteo's per-model metadata (`/data/<model>/static/meta.json`,
   `last_run_initialisation_time` and `last_run_availability_time`) exists, poll it a few times over two
   days and take the median gap; otherwise use the documented delay. The **conservative latency = that
   figure + 1 h** is the primary and is written here before any replay value is printed. The +3 h
   sensitivity is reported.
3. **Lead-fair run per (model, unit):** the latest run with init + conservative latency ≤ `forecast_run_at`
   **whose hours include the production slot hour** (short-range runs that end early are skipped, not
   counted as abstentions).
4. **Alignment (the gate).** For **10 dated T+0 units across at least 4 months** (owner's locations and
   others, chosen by fixed seed from the export, any stored values), the UK 2 km lead-fair run against
   production's stored `low_cloud` and floor-mean cone low: **mean absolute error ≤ 15 points on each, and
   at least 8 of 10 within 20 points on both.** On a miss, a pre-registered diagnosis runs once (the
   adjacent run each side, and the slot hour ± 1 h) and is reported; the gate is then re-evaluated once
   with the best-fitting rule, which Phase 1 must then use.
5. **Real cost.** Record Open-Meteo's measured usage before and after; Phase 1's day estimate uses that
   factor, not P1's formula (P1 met the free limit near 600 weighted calls/day).
6. **Worked example, descriptive:** each model's lead-fair low cloud for 19 Nov at Copt Hill.

**Phase 0 passes** when step 4 holds and at least three of the four non-UKMO models serve lead-fair runs for
most sampled months. Otherwise record what failed and close: no fair replay exists.

---

### Phase 0 result (owner, 2026-11-30): PASSED

- **Models and settings** (now committed in `scripts/model-disagreement/ml_models.json`, all verified): UKMO UK
  2 km (alignment; archived Single Runs are 3-hourly, 10:00 and 11:00 unserved on 19 Nov), **ICON-EU** in place of
  ICON-D2 (D2's domain does not cover the whole Copt Hill cone), AROME France, GFS global, ECMWF IFS 0.25°.
  Latency from Open-Meteo's `meta.json` (one reading each): UKMO 4.4 h, ICON-EU 3.5 h, AROME 3.9 h, GFS 6.8 h,
  ECMWF 8.5 h.
- **Retention:** every model serves April to November 2026; **February and March are excluded** from Phase 1.
- **Alignment:** the primary rule (latency + 1 h) missed, 7 of 10 within 20 (MAE 14.1 overhead, 10.8 cone): it
  chose runs older than production used. The one-shot diagnosis picked **the next run on the cycle**: 8 of 10
  within 20, MAE 13.8 and 7.6, **pass** (at the margin). Misses: 14 Nov sunrise overhead (stored 69, replay 14),
  20 Nov sunrise cone (stored 70, replay 37).
- **How the fitted rule is applied (decided before any Phase 1 data):** the "next run" rule describes how fresh
  production's **UKMO** data was, so it applies to the alignment model only. **The three voters keep the
  conservative latency + 1 h**: giving them fresher runs could only flatter SL2.
- **Cost:** about 227 weighted calls by P1's formula for all of Phase 0 (the free tier's real count was not read).
- **19 Nov worked example** (descriptive), runs available before the 13:33 collection: AROME 06:00 **L = 100**,
  GFS 00:00 **L = 100**, ICON-EU 09:00 L = 57, so **SL2 would have fired**. UKMO's 06:00 run already had L = 70
  (production stored overhead 5, cone 8, presumably from the 09:00 run). ECMWF 00:00 L = 70.

## 3. Phase 1: sizing (only if Phase 0 passes). Pre-registered before any data is pulled

**Unit.** One row per (location_id, target_date, target_type) at T+0: the latest run before
`solar_event_time` (ties by id), `batch_state` NULL or SCORED, from `export_forecasts.sql` (unchanged), with
`cv_observer_low_cloud` and `cv_horizon_low_cloud` non-null, in a month every voter serves.

**Population P (a forecast "clear low" call):** stored `solar_low_cloud < 20` and `low_cloud < 30`. 19 Nov at
the three home locations is excluded (worked example). (16 and 20 Nov are not in P: stored overhead 88 and
81.)

**Outcome Y (a deck happened):** `max(cv_observer_low_cloud, cv_horizon_low_cloud) ≥ 60`. ERA5's
verification hour is checked against the production slot hour; units where they differ by more than an
hour are reported and excluded.

**Model value.** For model m's lead-fair run at the slot hour: `L_m = max(obs_low, sum(cone_low) // 3)`;
m votes only if the observer and all three cone points are non-null. ECMWF is fetched at the **observer
only** (descriptive, below), to save budget.

**Signal.** `SL2` = at least two of **ICON, AROME, GFS** with `L_m ≥ 60`, all three voting. The three share
inputs and physics, so 2-of-3 is not independent confirmation.

**Baselines (pre-registered, free, from stored columns):**
- `B_trend`: `solar_trend_earliest_low_cloud ≥ 60` (19 Nov's shape: a deck forecast earlier that afternoon).
- `B_upwind`: `upwind_current_low_cloud ≥ 60`.
- `B_any` = either.

**Decision (pooled sunrise + sunset, T+0).** Bounds are one-sided 95% from a 5-day moving-block bootstrap by
calendar day, 2,000 draws (as built: see "Bootstrap, as built" below); the flag rate is a point estimate.
**Pass needs all of:**
1. **It matters:** P(Y | P, stored rating ≥ 4★), lower bound ≥ **5%** (false clears under a forecast that
   would send the reader out).
2. **Precision** P(Y | SL2), lower bound ≥ **50%**.
3. **Separation** P(Y | SL2) − P(Y | ¬SL2), lower bound ≥ **+20 pp**.
4. **Recall** P(SL2 | Y), lower bound ≥ **30%**.
5. **Flag rate** P(SL2) ≤ **20%**.
6. **Beats the free baselines:** among units `B_any` does not flag, separation of SL2 has a lower bound
   **> 0** (SL2 catches decks the stored fields miss).
7. Separation holds within month (Mantel–Haenszel over months with ≥ 5 SL2 units, adjacent months pooled to
   reach 5), lower bound > 0.

**Minimum counts, else inconclusive:** ≥ 30 units in each of SL2 and ¬SL2, ≥ **20 distinct dates** in SL2,
≥ 20 Y units, ≥ 15 Y units rated ≥ 4★. Inconclusive is its own outcome.

**Sampling by date (amended 2026-11-28 after the free baseline, §1).** Dates are the sampling unit:
- **Stratum Y-dates:** every date with at least one Y unit in P, all its P units at the owner's three home
  locations plus up to **8** other P units drawn by fixed seed (Y and non-Y alike, as they fall).
- **Stratum clear-dates:** a fixed-seed random sample of the other dates, **2 for every Y-date**, matched on
  event and month, with the same per-date draw.
- Every metric is **weighted back** by the inverse of each stratum's sampling fraction (dates) and each
  date's within-date fraction (units), so precision, separation, recall and flag rate estimate P's values.
  The block bootstrap resamples dates within stratum. Weighted counts never reach `stats.wilson`.
- Minimum counts are on **unweighted** sampled units and dates.
- **Voter swap (2026-12-02, before any outcome data):** AROME France's domain ends near 55°N, so the first Phase 1
  fetch failed for the northern locations. ARPEGE Europe (`meteofrance_arpege_europe`, 0/6/12/18 UTC runs, latency
  3.8 h from `meta.json`, 102 h range, domain 20–72°N) replaces it as the third voter. Only the 19 Nov worked
  example had used AROME; SL2's rule (≥ 2 of 3 voters at L ≥ 60) is unchanged.
- **Bootstrap, as built (2026-11-30, before any Phase 1 data; four Codex rounds on #2036):** dates are resampled
  **within sampling stratum only**, over each stratum's own distinct sampled dates in calendar order across all
  months (a sunrise and a sunset on one date are one unit), by a circular moving-block bootstrap with block length
  `max(1, min(5, n // 2))` truncated to n, so every draw keeps each stratum's date count, never draws an empty
  calendar day and is never degenerate for n ≥ 2. Each drawn date keeps its month, so criterion 7 still reads
  per-month totals. **Added guard:** fewer than 10 sampled dates in either stratum gives INCONCLUSIVE (too few
  dates for a date-level bound). Resampling within (stratum, month) was rejected: groups of ~5 dates made the
  bounds collapse to the point estimates.
- **As built (2026-11-30):** a sampling "date" is a (calendar date, event) cell; clear-dates are drawn within each
  (event, month) group that has a Y-date, so clear cells in a group with no Y-date are not covered and the weights
  estimate P without them (`ml_sample.py` lists them as NOT COVERED, and a group short of 2 clear cells per Y-date
  as SHORTFALL). "Stars" is `sky_rating`, falling back to `rating`. Owner outcome ratings are not in the export,
  so that descriptive row is not produced.

**Power, before fetching.** `ml_sample.py` simulates the weighted bounds with date-level resampling at true
precision 0.6, 0.7 and 0.8 for the drawn sample, and prints the expected fetch days from Phase 0's measured
cost. It stops for the owner's `--go`. Rough guide: ~40 Y-dates and ~80 clear-dates at up to ~10 units each,
about 1,000 units at ~16 weighted calls (UK 2 km and three voters at 4 points, ECMWF at 1), less after
grid-cell sharing (units on one date share runs and many cells): roughly two to four weeks on the free tier,
or a commercial key. If the power table shows criteria 2–4 unreachable, **stop there** and record "not
powered" rather than fetch.

**Descriptive only, never able to turn a fail into a pass:** `SL2+E` (ECMWF observer as a fourth voter,
optimistic: ERA5 is ECMWF's reanalysis); `Y80`; lead bands (< 6 h, 6–12 h, > 12 h); per-model tables;
observer-vs-observer and cone-vs-cone tables (an overhead lid and a blocked horizon are different failures);
readouts split by ERA5 mid ≥ 60 vs < 60 (is SL2 detecting low cloud or a frontal regime?); precision and flag
rate within stored ≥ 4★; owner outcome ratings inside SL2 ∩ ≥ 4★ with their n; the reverse error (stored
overhead ≥ 60, ERA5 < 30; 20 Nov's shape).

**One extension at most:** if inconclusive, the owner may extend once, by sampling further clear-dates at
the same ratio and the new Y-dates verified since, and the decision is evaluated once more. No threshold is retuned.

**Outcomes.** Pass → a capture plan (record the voters' low cloud at runtime as data only, with its
Open-Meteo cost; then a separate plan for any use). Fail or not powered → record here and in
`claude-cost-ledger.md`; close. Inconclusive → record with the power table.

### Phase 1 result (owner, 2026-12-04): INCONCLUSIVE, closed

Run from the owner's Mac (`ml_sample.py`, `ml_fetch.py`, `ml_size.py`): P = 3,909 units (267 Y, 6.8%); a sample
of 501 units on 35 Y-date and 28 clear-date cells; about 6,465 weighted calls over two fetches on 2026-12-04,
every (model, run) served. Clear-date shortfalls in five (event, month) groups were drawn in full, so their weights
are exact; 85 units sat in groups with no Y-date (not covered, as built).

**Verdict: INCONCLUSIVE, "replay does not reproduce production".** The UKMO next-run rule was within 20 points of
production on both points for 342 of 501 units (68.3%; the bar is 70%; October 60.8%). MAE overhead 12.0, cone 10.1.

**Criteria 1 and 2 also failed, with every minimum count met**, so the result would have been FAIL with full alignment:

| # | criterion | point | one-sided 95% lower bound | needs | holds |
|---|---|---|---|---|---|
| 1 | It matters: P(Y \| P, stored ≥ 4★) | 8.5% | 4.0% | ≥ 5% | no |
| 2 | Precision P(Y \| SL2) | 45.0% | 30.1% | ≥ 50% | no |
| 3 | Separation | +40.7 pp | +25.0 pp | ≥ +20 pp | yes |
| 4 | Recall P(SL2 \| Y) | 49.9% | 30.4% | ≥ 30% | yes |
| 5 | Flag rate | 8.8% | – | ≤ 20% | yes |
| 6 | Separation where `B_any` does not flag | +70.9 pp | +56.8 pp | > 0 | yes |
| 7 | Mantel–Haenszel within month | +41.0 pp | +25.2 pp | > 0 | yes |

Minimums: 68 SL2 and 424 not-SL2 units, 24 SL2 dates, 69 Y units, 23 Y units rated ≥ 4★ (all met).

**Not extended.** Precision is below 50% as a point estimate, so the one permitted extension could not plausibly
lift its lower bound to 50%, and it would not repair the alignment gate.

**Descriptive only (cannot change the verdict; any of these is a new pre-registered plan on new data, never a
re-cut of this one):**
- The signal is real but noisy: precision 45% against a 7.9% base rate, and it catches decks the stored trend
  and upwind fields miss (criterion 6).
- It is better outside fronts: with ERA5 mid < 60, precision 62.9% at a 5.2% flag rate; with mid ≥ 60, 27.0%.
- ARPEGE Europe alone (L ≥ 60): precision 49.4%, recall 42.1%, flag rate 6.7%, close to the three-model vote.
- Horizon agreement (2 of 3 cone lows ≥ 60 against ERA5 horizon low ≥ 60): precision 70.6%, recall 75.0%, but a
  1.9% flag rate.
- UKMO itself flags almost nothing here (precision 11%), as expected: P is UKMO's own clear calls.
- 19 November: SL2 fires at Copt Hill, Penshaw, Lambley, Walltown and Simonside (GFS and ARPEGE at L ≥ 69).

**Outcome.** No capture plan. Recorded in `claude-cost-ledger.md` ("Rejected or shelved"). No Claude spend was
involved; the Open-Meteo calls came from the owner's Mac, not production's allowance.

---

## 4. Build (Sonnet writes; the owner runs the network steps)

**Two PRs.** Phase 0 first: `ml_common.py`, `ml_probe.py`, their tests and the README section. The Phase 1
scripts are built only after Phase 0 passes, from this plan as then amended.

In `scripts/model-disagreement/`, Python 3 standard library only. `md_*.py`, `md_common.py` and
`scripts/far-cloud-p1/` are **not edited**.

- **`ml_common.py`**: imports `md_common` (which appends P1 to `sys.path`; never `insert(0)`). Defines
  `SingleRunsClient(om.Client)`: a `get(model, run, coords, hourly, forecast_days)` that builds
  **single-coordinate cache URLs with `run=`** on the Single Runs host, chunks up to 20 coordinates per live
  request, and reuses the parent's cache read/write, live-call, budget and node-cacheable helpers. Those
  helpers are private, so a test pins their signatures. (Rejected: patching `om.HOSTS` at runtime, or
  smuggling `&run=` inside `models=`.) Also the lead-fair run rule, the model table (run hours, latency) and
  the raw-row lookup that carries `low_cloud`, `cv_observer_low_cloud` and the baseline columns, which
  `md_common.row_to_unit` drops.
- **`ml_probe.py`** (Phase 0): retention and candidate-run probes, latency metadata if present, the
  alignment gate with its one diagnosis, measured cost, the 19 Nov worked example.
- **`ml_sample.py`**: dedup to units, population P, the date-stratified sample with its weights and fixed
  seed, the date-level power table and day estimate; stops for `--go`.
- **`ml_fetch.py`**: one request per (model, run) chunk, resumable from the shared cache; an unserved
  (model, run) is recorded in `out/ml_unserved.json` and skipped on resume (error nodes are never cached).
  **Never on the same UTC day as a P1 or `md_fetch.py` fetch.**
- **`ml_size.py`**: verification-hour check, then §3, writing `out/ml_report.md`.
- **Tests** (`tests/`, no network; new helpers `ml_`-prefixed, e.g. `ml_fake.py`, so they do not shadow the
  existing `helpers.py`, `model_fake.py`, `fixture_tools.py`): lead-fair choice (latency, a run that ends
  before the slot is skipped, none qualifies); `ml_probe` and `ml_fetch` build byte-identical cache URLs;
  `L_m` floor mean and max; not voting on a null point; SL2 needs three voters; baselines and criterion 6;
  each criterion passing, failing and falling to inconclusive on each minimum; the date-stratified weights
  recover a known population rate on a synthetic export; the unserved-skip file; the
  pinned parent helper signatures.
- **Gates (local):** `python3 -m unittest discover -s tests` here and in `scripts/far-cloud-p1`. Changelog
  entry. README section (runbook).

---

## 5. Limits

- **ERA5 is not observation**: a ~31 km reanalysis that under-reads scattered low cloud (20 Nov), with a low
  band topping near 800 hPa while some models' low bands reach higher. "Deck" ≥ 60 is a proxy for a lid,
  not for colour.
- **Latency is estimated**; the conservative primary and the alignment gate are the guards.
- **The voters are correlated** and can share a regime error.
- **Replay ≠ runtime**: a capture plan must re-size the signal prospectively before any use.
- **False alarms are not costed here**: a flag would demote some good evenings; the flag-rate cap bounds it.

## 6. Out of scope

Any production code, prompt or rating change; switching `best_match`; T+1 and later; the far 226 km point;
mid/high cloud (the sibling plan).

---

## 7. Review record (2026-11-28)

Two read-only reviewers (study design; tooling and data source). The tooling reviewer could not reach
open-meteo.com, so every API claim stays unverified until Phase 0. Changes from the draft:
- **Phase 0 relabelled feasibility**: a single case could not gate the hypothesis. Alignment over 10 units
  across months with an MAE floor (the in-P "within 15 points" check passed almost automatically), a
  pre-registered one-shot diagnosis, measured cost, retention per month, ~200 calls stated.
- **Pinned component models**, not seamless blends; `best_match` never replayed; the lead-fair run must
  cover the slot hour; conservative latency as the primary.
- **Free baselines added** (stored trend and upwind low cloud) with a criterion that SL2 must beat them.
- **Counts moved to the minimums** (a thin sample is inconclusive, not a fail); "it matters" is a bounded
  rate within ≥ 4★; ≥ 20 distinct dates; a clustered power table and a "not powered" stop.
- **Descriptive guards** for GFS's mid contamination, layer matching, verification hour, forking paths
  (descriptive outputs can never flip a fail) and one pre-sized extension.
- **Free baseline measured** (§1): no skill (precision at the base rate); Y on ~40 dates, so Phase 1 samples
  by date with weights instead of by unit.
- **Tooling**: `SingleRunsClient` in `ml_common.py` (the shared client cannot send `run=` or reach the Single
  Runs host), the unserved-skip file, the raw-row lookup, `ml_`-prefixed test helpers, byte-identical URLs.
