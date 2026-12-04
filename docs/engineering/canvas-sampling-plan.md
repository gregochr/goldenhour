# Canvas sampling: which Open-Meteo cells should a rating read?

**Status:** revised after adversarial review, 2026-12-02 (§6). **Measurement first.** Nothing in production scoring
changes until a phase's pre-registered rule says so, and any prompt change then waits for the owner's Haiku 4.5
Sky-Rating Eval (CLAUDE.md step 6). Owner request: "anything that might improve forecasts is interesting".
**Funding:** Open-Meteo's free tier only (owner, 2026-12-02); a paid tier is a last resort (CS4).

**Reuses:** `scripts/far-cloud-p1/` (`canvas.py`, `lowdeck.py`, `openmeteo.py`, `geometry.py`, `stats.py`, their
tests), `scripts/model-disagreement/`, the ERA5 `cloud_verification` table, `outcome_rating` ("How was it?").

---

## 1. Trigger

Caw Gap, sunset Saturday 2026-12-05, seen on 2026-12-02 (a T+3 forecast): 4★ "Worth it", while the place panel's
new sky block read "Cloudy at sunset", LOW 77 / MID 0 / HIGH 0 for the cell overhead. Strictly this is the
**overhead low deck** question (F8 below), not the canvas question; Q0 covers it, and the owner records Caw
Gap's outcome on 5 December with "How was it?".

The owner then asked:
1. Is one cell at 226 km enough? Why not the 113 km three-cell pattern?
2. Should overhead also be sampled more widely, as "the cell overhead plus a canvas of cells toward the sun"?

## 2. What a rating reads today (verified against the code)

Per place and event (`OpenMeteoService.fetchDirectionalCloudData`, `DirectionalSamplingGeometry`):

| Sample | Cells | Use |
|---|---|---|
| Overhead (observer) | 1 | **In every prompt** (`PromptBuilder` user message, `Cloud: Low/Mid/High`); the clear-sky rule's "on both horizons **and overhead**" (#2048); the no-directional fallbacks (`PromptBuilder` CLEAR SKY CAP, `WeatherTriageEvaluator`); the briefing heuristic; the sky symbol |
| Solar cone at 113 km | 3 (azimuth, ±15°), **averaged** | The main light-blocker and horizon-canvas reading |
| Far at 226 km | 1 | **Soften only**: THIN STRIP; FAR CORRIDOR ALSO CLOUDY carries no penalty |
| Antisolar | 1 | Canvas on the opposite horizon |

⚠️ `reference/pipeline.md`'s "Claude scores with directional cloud only" means the separate observer-only *basic
tier* was removed, not that the observer cell left the prompt. CS0 rewords it.

Settled, not reopened:
- **Cone structure** (persist the cone's min/max/spread): measured and shelved, `cloud-approach-veto-fix.md`
  §9–§10 (over 33k rows the error does not concentrate on gapped skies).
- **The far point never escalates.**
- **A far fan:** dropped. Its flanks would sit inside one ~31 km ERA5 cell and share the far point's model bias.
  A range test, if ever, is the physics review's single 319 km data-only point (`adversarial-solar-cloud-physics-review.md` §4).

## 3. Hypothesis and what can judge it

**The photographic canvas is mostly mid and high cloud between overhead and roughly 75 km toward the sun; the
113 km cone's mid/high is a horizon sliver of it.** A 4 km deck stands 8.98° above the horizon at 25 km, 4.35° at
50 km and 1.52° at 113 km (with curvature). On file: F5 (`far-cloud-p1-findings-2026-10-22.md`: same far deck
behind a 2★ and a 4★ evening, ERA5 overhead 2/16/8 against 2/100/84), F7 (ERA5 confirms the forecast's "clear
overhead" in 62 of 137 weak-canvas gos), F8 (a phantom overhead low deck on 13.0% of 29,305 verified slots).

⚠️ **ERA5 cannot separate overhead from the 25–75 km transect.** Its ~31 km cell makes ERA5 "overhead" already an
area mean over roughly the first transect cell, the reason the far fan was dropped. So ERA5 cuts are
**descriptive**, and the judge of every decision rule below is the **outcome ratings** (`outcome_rating`, any Pro or
Admin reader; the export carries no `user_id`). Their count sets this programme's power: the owner reports
`SELECT count(*), count(DISTINCT date) FROM outcome_rating` before CS1 runs.

## 4. Phases

One PR per phase (CLAUDE.md). Scripts are code: **a Sonnet agent writes them in its own worktree**, with tests in
the style of `scripts/far-cloud-p1/tests`. New scripts live in `scripts/canvas-sampling/` (not `canvas`, which
clashes with `far-cloud-p1/canvas.py`) and import from `far-cloud-p1` rather than copy. The owner runs the exports
and Open-Meteo pulls (this session reaches neither production nor open-meteo.com). Analysis counts **dates**, not
slots.

### CS0 — fix the record (docs only)

Reword `reference/pipeline.md` line 9 and `architecture-decisions.md` "Directional cloud sampling": the observer
cell is in every prompt and in the clear-sky rule.

### CS1 — free re-cuts of stored data (no fetch, no Claude spend)

Tooling: `scripts/canvas-sampling/` (`export_canvas.sql`, `cs1.py`, README runbook). Owner count on 2026-12-03:
11 ratings on 8 dates (8 date-events), so Q2 is inconclusive until 15 rated dates.

A new `scripts/canvas-sampling/export_canvas.sql` (the shared `export_forecasts.sql` stays unedited): the columns
`export_forecasts.sql` has, plus `far_solar_cloud_250hpa` and `far_solar_cloud_200hpa`, plus `days_ahead`. Extend
`canvas.py` / `lowdeck.py` where they already compute a quantity; cite them where they already answer it.

- **Q0 Overhead low deck under a go.** Forecast observer low ≥ 60 with a 4–5★ rating, by lead (T+0 … T+3):
  count, dates, ERA5 observer low, and every outcome rating among them. Descriptive.
- **Q1 Overhead canvas error.** Forecast observer `max(mid, high)` against ERA5 `max(observer_mid, observer_high)`,
  latest run per T+0/T+1 slot: bias, MAE, phantom and missed canopy rates (≥ 50 vs < 20), by event and rating band.
  Descriptive.
- **Q2 Does overhead canvas predict the outcome better than the cone's?** The pre-registered test.
  - Truth: outcome ratings with a star (a null star is 'didn't see it'; the `seen` tag is what was seen, recorded, not a filter), good = ≥ 4★, bad = ≤ 2★, 3★ excluded, one vote per date-event (the mean
    of that event's ratings, then classed).
  - Predictors: ERA5 `max(observer_mid, observer_high)` and ERA5 `max(horizon_mid, horizon_high)`; then the same
    pair from the forecast.
  - Statistic: ΔAUC = AUC(overhead) − AUC(cone), 95% interval by `stats.moving_block_bootstrap` over dates,
    block length 3 days, 2,000 resamples, seed 20261202.
  - **Pass:** ΔAUC ≥ 0.10 with the interval's lower bound > 0, on ≥ 15 rated dates with ≥ 5 in each class.
    Anything else, including too few dates, is **inconclusive, which counts as a fail for sequencing**.
  - Also reported (decides nothing): the same comparison on ERA5 truth, and whether the effect is monotone (F5's
    good evening was 100/84 overhead, so "more canvas, better sky" is not assumed).
- **Q3 Unused far columns.** Forecast far mid/high and the dark-hour trio against ERA5's matches: bias and MAE.
  The eight far pressure levels have no ERA5 match: report what they add beyond far mid/high (their agreement,
  and whether they separate Q2's good and bad events). Q3 gates CS4a.
- **Q4 Swept azimuth.** Cone low error (forecast against ERA5 `horizon_low_cloud`) by latitude band and month. Split by season, observer control, event, sea/land and more: `scripts/canvas-sampling/q4split.py`. Whether the summer gap is the model or ERA5: `scripts/canvas-sampling/summer_models.py` (multi-model Historical Forecast against ERA5; owner runs the fetch from the Mac).
  Descriptive.

### CS2 — finish the low-cloud model-disagreement Phase 1

Already planned (`low-cloud-disagreement-plan.md` §3; Phase 0 passed 2026-11-30; tooling #2036). It targets the
19 November false clear, which more cells of the same model would not catch. Run in this order so its result is
known before any capture is designed.

**Result (2026-12-04): INCONCLUSIVE, closed.** The replay matched production on 68.3% of units (needs 70%), and
precision (45%, lower bound 30%, needs 50%) and "it matters" (lower bound 4.0%, needs 5%) failed with every
minimum met. No capture plan follows. Details: `low-cloud-disagreement-plan.md` §3, "Phase 1 result".

### CS3 — archive transects (owner runs; only after a Q2 pass)

`case.py` is a single-case tool (about 200–250 weighted calls a case: three hours, 17 points, ERA5, four models,
pressure levels), so it is not used for sampling. A new batch runner (Sonnet builds; reuses `openmeteo.py` and
`geometry.py`): event hour only, `best_match` only, cells at 0, 25, 50 and 75 km on the event's azimuth, about 4
forecast calls a case plus the archive. Cases: every rated date-event, plus a date-stratified sample of CS1's
gos and 1–2★ slots, n fixed in the CS3 PR from the owner's per-day budget (about 600 weighted calls a day for
owner-run pulls). Test: Q2's statistic and rule with the predictor "mean `max(mid, high)` over 0–75 km" against the
cone's.

The archive stitches 0–6 h leads (production's T+0 is up to ~17 h old) and Previous Runs serves no per-layer
cloud, so a CS3 pass is an **upper bound** and only justifies CS4b, never a prompt change.

### CS4 — prospective capture, data only (recorded, never prompted)

- **CS4a, deck height at the cone (gated on Q3 showing the far levels add something).** Pressure-level cloud
  stays a **separate best-effort request**, never added to the shared cloud request (`OpenMeteoClient`
  `PRESSURE_LEVEL_CLOUD_PARAMS`: "never alongside CLOUD_ONLY_PARAMS, so a refusal cannot touch directional cloud";
  `far-cloud-capture-plan.md`: a widened shared request could fail fleet-wide). A copy of
  `fetchPressureLevelCloudBatch` for the de-duplicated cone-centre cells costs about one weighted call per cell per
  cycle (estimate ~570 a day; the owner confirms from the usage line, including whether pressure-level variables
  weigh as variables). Funding as CS4b's. One migration (about six nullable INTEGER columns), proven in CI;
  `CloudPointCache` grows. An invariance test proves no prompt builder or triage reads them. Before building, the
  owner probes the archive once with `models=era5` for pressure-level cloud; if it still returns null the capture
  is verified by outcome ratings only.
- **CS4b, a 25 and 50 km transect (only after a CS3 pass).** About +570 weighted calls a day per extra point per
  event after de-duplication; today's headroom is about 0 to 1,350. Recorded, never prompted, verified by outcome
  ratings only (ERA5 columns would duplicate the observer and cone readings, §3).
- **Funding (owner, 2026-12-02): free tier only.** Offsets first: sharing cells between near transect points and
  the observer fetch; capturing for fewer events (T+0/T+1 only, or only slots that reach Claude); one fewer cycle.
  A paid tier only if captured data shows real skill and no free offset covers it.

### CS5 — use it (prompt or triage change)

Only on measured skill from CS4's data against outcome ratings, and only through the owner's Haiku 4.5
Sky-Rating Eval. Not designed here.

## 5. Owner inputs

1. The outcome-rating count (§3), and Caw Gap's 5 December outcome.
2. The exports and pulls (CS1, CS3, the `models=era5` probe).
3. CS4's free-tier offset, if reached.

## 6. Adversarial review (2026-12-02), applied

An approach review and a plan review (both Fable, read-only) found, and this revision fixes:
- The observer cell is a live rating input (it is in every prompt); cone min/max/spread was already shelved; a
  far fan cannot be judged by ERA5.
- CS4a's "free variables" contradicted the recorded separate-request safety rule and its fold arithmetic failed;
  now a separate best-effort request with its cost stated, gated on Q3.
- CS1's decision rule was undefined; now ΔAUC on outcome ratings with a fixed bootstrap and thresholds.
- ERA5 cannot separate overhead from 25–75 km; ERA5 is descriptive, outcome ratings judge.
- The trigger is a T+3 overhead low deck, not canvas; Q0 added.
- Q3 needed two pressure-level columns the shared export lacks; a new export.
- `case.py` is single-case; a cheap batch runner instead.
- Process: Sonnet writes the scripts with tests; `scripts/canvas-sampling/` avoids a name clash.

## 7. Results

### Q4 summer low-cloud bias: model or ERA5? (`summer_models.py`, run 2026-12-03)

**Why it was run.** Q4 and `q4split.py` found production's cone low cloud reads far above ERA5 in summer (May–August
+35.7 points, against +13.0 the rest of the year), with 87% of summer cone readings at 80–100. Land, sea, coast,
sunrise and timing did not explain it, so the question was whether the forecast model over-calls or ERA5 under-calls.

**Sample.** 160 T+0 slots (120 summer, 40 September–November) on 134 dates. Six models from Open-Meteo's Historical
Forecast API, read at the observer and at ERA5's centre horizon sample point, against ERA5 fetched at the same point
(`models=era5`). Bias in points; 95% interval by moving-block bootstrap over dates (3-day blocks, 2,000 draws, seed
20261202). Cost 2,240 weighted calls from the owner's Mac, so production's allowance was untouched.

Summer cone low-cloud bias against point ERA5:

| source | bias | 95% interval | readings 80–100 |
|---|---|---|---|
| `best_match` = `ukmo_seamless` (identical rows) | +21.4 | [+16.0, +27.3] | 64% |
| `icon_eu` | +13.5 | [+9.9, +18.0] | 42% |
| `meteofrance_arpege_europe` | +5.1 | [−0.8, +11.9] | 46% |
| `gfs_global` | +2.1 | [−6.9, +11.6] | 48% |
| `ecmwf_ifs025` | −14.1 | [−18.6, −9.6] | 12.5% |
| production stored (3-cell mean, T+0) | +29.4 | [+23.7, +35.5] | 87.5% |
| point ERA5 itself | — | — | 32% |

In the rest of the year every model's cone bias is near zero or negative (UKMO −0.5). At the observer, UKMO reads about
+10 in both seasons.

**Reading (descriptive; decides nothing).**
- Production's `best_match` is the Met Office model at these places.
- The summer cone over-call is **mainly a UKMO effect**: about 20 points above the mean of the other four models.
  ERA5 sits mid-pack, so it is not the outlier. ECMWF IFS reads below ERA5, which shares ECMWF's cloud scheme.
- Production's stored values add about 8 points more than the archive's single point (+29.4 against +21.4). Production
  rates from a run up to ~17 h old and averages three cells; the archive stitches 0–6 h leads.
- **Caveat on the reference.** The stored verification (`OpenMeteoArchiveApi`) sends no `models` parameter, so it reads
  the archive's default product, not `models=era5`. At the same observer point the two differ by MAE 20.6 points (r
  0.68), so the earlier Q4 and `q4split.py` sizes are against that default: the direction holds, the size is softer.
  Point cloud is noisy throughout (every source's MAE is 17–33 points).

**Consequence.** No rating or prompt change: there are no summer outcome ratings to judge whether the over-call
costs ratings, and none can exist before summer 2027. CS2 measured the opposite error (UKMO clear, a deck
happened) and closed inconclusive, so a UKMO summer over-call would need its own study. Revisit with summer 2027
outcome ratings.
