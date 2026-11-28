# Low-cloud disagreement: would "the other models see a low deck" have caught the forecast's false clears?

**Status:** draft, 2026-11-28. **Measurement only.** Nothing in production changes; no migration, no prompt
change, no Claude spend (Open-Meteo calls only). Phase 0 is one case on the free tier; Phase 1 is a sizing
study that runs only if Phase 0 passes. A pass here leads to a separate capture plan, never straight to a
prompt or rating change.
**Reuses:** `scripts/model-disagreement/` (`md_common.py`, the six-model list, the shared cache and budget)
and `scripts/far-cloud-p1/` (`openmeteo.py`, `geometry.py`, `slots.py`, `stats.py`, `export_forecasts.sql`).
Neither is edited.
**Sibling:** `model-disagreement-sizing-plan.md` (the same question for mid/high cloud; it put low cloud
out of scope).

---

## 1. Trigger and what we know

**19 Nov 2026 sunset, Copt Hill** (and Penshaw, Angel): forecast 4★ BEST BET; the owner saw a flat grey lid
(1★). Production's T+0 run (collected 13:33 UTC; `forecast_run_at` is the weather collection time,
`ForecastService.buildEntity`) stored overhead low 5 and 113 km cone low 8, a "clearing" trend 69 → 8.
ERA5 (`cloud_verification`) had **100** overhead and **82** at the cone (60–95). Recorded in
`far-shut-canvas-plan.md` §5 A0.

Open-Meteo's historical-forecast archive for the same sunset (owner, 2026-11-28, `md_probe.py` plus a
cache read; 16:00 UTC slot, low cloud):

| Model | Observer | Cone (az−15, az, az+15) |
|---|---|---|
| `ukmo_seamless` = `best_match` | 73 | 49 / 2 / 73 |
| `icon_seamless` | 100 | 14 / 42 / 83 |
| `gfs_seamless` | 98 | 100 / 100 / 100 |
| `meteofrance_seamless` | 100 | 100 / 100 / 100 |
| `ecmwf_ifs025` | 100 | 87 / 36 / 52 |

**What this does and does not show.**
- The four non-UKMO models all had a deck overhead; three of four had most of the cone decked.
- **It is not lead-fair.** The archive stitches each model's latest runs, so its 16:00 values come from
  runs made after 13:33. Even UKMO's archive (73 overhead) disagrees with what production stored (5) from
  an earlier UKMO run. The fair question is what each model said **in the runs available at 13:33**.
  Open-Meteo's Single Runs API serves `cloud_cover_low/mid/high` for all six models (`md_probe.py`,
  2026-11-28), so a lead-fair replay is possible.
- **n = 1.** The opposite error also occurred: 20 Nov, forecast 81% overhead low, ERA5 2%
  (`overhead-low-deck-plan.md` §1).

---

## 2. Phase 0: lead-fair replay of the trigger (owner runs; a few dozen calls)

A new script `scripts/model-disagreement/ml_probe.py`:
1. **Run discovery.** For each model, request the Single Runs API for candidate run times on the event day
   and the day before (every hour 00–23 for UKMO and ICON, 00/06/12/18 for the rest) at one point, and
   record which `run=` values are served. Cache results; print the served run hours per model.
2. **Lead-fair run per model.** The latest served run whose initialisation time + the model's
   **pre-registered availability latency** is ≤ production's `forecast_run_at`. Latencies are read from
   Open-Meteo's model documentation pages at the start of Phase 0 and written into this plan **before the
   replay values are printed**. A sensitivity run adds +3 h to every latency.
3. **Values.** Low/mid/high at the observer and the three 113 km cone points (`geometry.cone_points`), at
   the production slot hour (`slots.find_best_index`), for 16, 19 and 20 Nov sunsets at Copt Hill.

**Alignment check (read first).** UKMO's lead-fair Single Run must reproduce production's stored values:
for 19 Nov, overhead low within 15 points of 5 and cone floor-mean low within 15 points of 8. If it does
not, the replay is not reproducing what production saw; Phase 0 stops and records the mismatch (the
latency guess or the run choice is wrong).

**Phase 0 passes** if the alignment check holds and, on 19 Nov, at least two of ICON, GFS and Météo-France
have `L_m ≥ 60` in their lead-fair runs (§3 definition). It fails if fewer than two do (the disagreement
existed only in later runs, and a runtime check at 13:33 could not have seen it). Record either way. 16 and
20 Nov are worked examples, not criteria.

---

## 3. Phase 1: sizing (only if Phase 0 passes). Pre-registered before any data is pulled

**Unit.** One row per (location_id, target_date, target_type) at T+0: the run with the greatest
`forecast_run_at` before `solar_event_time` (ties by id), `batch_state` NULL or SCORED, triaged rows kept,
from `export_forecasts.sql` (unchanged). Requires a `cloud_verification` row with non-null
`cv_observer_low_cloud` and `cv_horizon_low_cloud`.

**Population P (a forecast "clear low" call).** Stored `solar_low_cloud < 20` **and** stored
`low_cloud < 30`. Excluded and shown as worked examples: 16, 19 and 20 Nov at the three home locations.

**Outcome Y (a deck happened).** `max(cv_observer_low_cloud, cv_horizon_low_cloud) ≥ 60`.
Descriptive: Y split by stored rating (≤ 3 vs ≥ 4); `Y80` (≥ 80); owner outcome ratings with their n.

**Model value.** For model m's lead-fair run at the production slot hour:
`L_m = max(obs_low, sum(cone_low) // 3)`, integer floor mean as in production's cone. m **votes only if
the observer and all three cone points are non-null**; otherwise not voting, never 0.

**Signal.** `SL2` = at least two of **ICON, GFS, Météo-France** have `L_m ≥ 60`, all three voting. Units
with fewer than three voters are reported separately and never decide.
- **ECMWF is excluded from the decision** for the sibling plan's reason: ERA5 is ECMWF's reanalysis, so IFS
  agrees with it partly for reasons that are not skill. It is reported alone and as a fourth voter
  (`SL2+E`), labelled optimistic. (A production flag could still use ECMWF; this is about evaluating it.)
- **Null comparator:** UKMO's own lead-fair run with `L ≥ 60` (it should be near-silent in P; if it fires on
  ≥ 30 units, the replay is misaligned and the study is inconclusive).

**Alignment gate over the sample.** Across P, UKMO's lead-fair overhead low is within 15 points of the
stored `low_cloud` in ≥ 70% of units. Below that, the replay does not reproduce production and the result
is **inconclusive**, whatever the metrics say.

**Decision (pooled sunrise + sunset, T+0).** 5-day moving-block bootstrap by calendar day, 2,000 draws,
blocks resampled within month (`stats.py`); one-sided 95% bounds. **Pass needs all of:**
1. **It matters:** P(Y) in P ≥ **5%**, and ≥ **15** Y units rated ≥ 4★ (false clears that sent the reader
   to a 4★ or better forecast).
2. **Precision** P(Y | SL2), lower bound ≥ **50%**.
3. **Separation** P(Y | SL2) − P(Y | ¬SL2), lower bound ≥ **+20 pp**.
4. **Recall** P(SL2 | Y), lower bound ≥ **30%**.
5. **Flag rate** P(SL2) ≤ **20%** (a flag that fires on one in five clear calls is noise, whatever it
   catches).
6. Separation holds within month (Mantel–Haenszel, lower bound > 0).

**Minimum counts**, else **inconclusive**: ≥ 30 units in each of SL2 and ¬SL2, ≥ 10 distinct dates in
SL2, ≥ 20 Y units. Inconclusive is its own outcome.

**Lead bands** (descriptive): lead = `solar_event_time − forecast_run_at` in < 6 h, 6–12 h, > 12 h. A signal
that works only at < 6 h is reported as such; production's T+0 sunrise runs are mostly the overnight run.

**Secondary (descriptive, no decision):** the reverse error (stored `low_cloud ≥ 60`, ERA5 overhead < 30;
20 Nov's shape) with `SL2_clear` = at least two of the three have `L_m < 20`; and the per-model tables.

**No threshold is retuned after the data is seen.**

**Outcomes.**
- **Pass** → a capture plan: record the three models' low cloud at runtime as data only (extra Open-Meteo
  calls per location per run, sized and costed there), then a separate plan for using it (a prompt label,
  a confidence marker or a star cap), each with its own review.
- **Fail** → record here and in `claude-cost-ledger.md`; close.
- **Inconclusive** → record with the power table; the owner decides whether to extend.

---

## 4. Build (Sonnet writes; the owner runs the network steps)

In `scripts/model-disagreement/`, Python 3 standard library only, new scripts prefixed `ml_` (no collision
with `md_*` or P1's names). `md_common.py`, `md_*.py` and `scripts/far-cloud-p1/` are **not edited**;
imports by unique module names, `sys.path.append` only.

- **`ml_probe.py`** (Phase 0): run discovery, the lead-fair choice, the three worked cases, the alignment
  check and the Phase 0 verdict. Latencies come from a small table in the script, copied from this plan.
- **`ml_sample.py`** (Phase 1): dedup to units, filter to P, T+0 only, stratified proportional to month
  within event, fixed seed; prints the funnel, the expected fetch days against the observed ~600 weighted
  calls/day, and a simulated power table; stops for the owner's `--go` before writing a fetch list.
- **`ml_fetch.py`**: one Single Runs request per (model, run), many coordinates per request, deduplicated
  by `geometry.grid_key`; resumable from the shared cache; stops cleanly at the budget. **Never run on the
  same UTC day as a P1 or `md_fetch.py` fetch.**
- **`ml_size.py`**: the alignment gate first, then §3, writing `out/ml_report.md`.
- **Tests** (`tests/`, no network, a fake provider that switches on `models=` and `run=`): lead-fair run
  choice (latest run with init + latency ≤ collection time, none when no run qualifies); `L_m` floor mean
  and the max; not voting on a null point; SL2 needs three voters and excludes ECMWF; the alignment gate;
  each decision criterion passing, failing and falling to inconclusive on each minimum count; the
  worked-example exclusion.
- **Gates (local):** `python3 -m unittest discover -s tests` in this directory and in
  `scripts/far-cloud-p1`. Changelog entry. README section 10 (runbook: probe, then the sizing steps).

---

## 5. Limits

- **ERA5 is not observation**, and it under-reads scattered low cloud (20 Nov). "Deck" at ≥ 60 on a ~31 km
  cell is a proxy for a lid, not for colour.
- **Latency is assumed**, not observed; the alignment checks are the guard, and the +3 h sensitivity shows
  how much it matters.
- **Layer bands differ by model** (GFS low reaches higher), so `L_m ≥ 60` means different things per model.
- **Production runtime ≠ replay**: a capture plan must re-size the signal prospectively before any use.
- **Cost of a flag is not measured here**: false alarms would demote good evenings; the flag-rate cap and
  separation bound it, the capture plan must measure it.

## 6. Out of scope

Any production code, prompt or rating change; switching `best_match`; T+1 and later; the far 226 km point;
mid/high cloud (the sibling plan).
