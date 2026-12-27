# Late low-cloud downgrades: when the morning run cuts a rating for horizon low cloud, does ERA5 agree?

**Status:** pre-registered 2026-12-12, before any data for it was pulled; reviewed the same day (§9). **Run 2026-12-13: ERA5 DISAGREES BOTH WAYS, no late-run flaw, nothing changes (§11).** Measurement only: no network beyond the
owner's export, no Anthropic spend, no production change. The verdict lines in §4 are fixed here and are not moved
after the numbers are seen. If the definitions in §3 turn out to need changing once the builder meets the data, the
change is written into this file and dated *before* the verdict script is run, with the reason.

## 1. Trigger

Two sunrises the owner watched, both recorded in `far-cloud-p1-plan.md` §22:

| Slot | T+1 run | T+0 run | ERA5 along the sun line | What was seen |
|---|---|---|---|---|
| Copt Hill, 30 Nov sunrise | 3★, "thin strip (73% at 113 km, just 2% beyond)" | 2★, "low cloud at the solar horizon still sits at 60%" | 5–16% low cloud at 100–200 km | about 3★ |
| Bamburgh Castle, 5 Dec sunrise | 4★ (fiery 62, golden 58) | 3★ (45/45), "far corridor of 98% low cloud" | 45–67% at 150–250 km, where the models had 85–100% | better than 3★ (owner and a local photographer) |

In both, the morning run (T+0) dropped a star and named horizon low cloud as the reason, and ERA5 sides with the
earlier, kinder run. ⚠️ The two are not the same shape. At Bamburgh the far corridor's low cloud is what the T+0 run
cited. At Copt Hill the *cone* reading **fell** (73% at T+1, 60% at T+0). What changed was the far reading behind it:
the T+1 run had 2% beyond, which made it a THIN STRIP and softened the penalty, and the T+0 run lost that label. The
T+0 far value is not in hand. So Copt Hill qualifies under §3 only if its far reading rose by at least 20 points. The
script prints whether each trigger slot qualifies (§8). §18 already measured that the forecast over-reads horizon low cloud
(phantom deck on about 14% of cone slots, mean error +24 pp against ERA5). What two cases cannot tell us is whether
the *late revision* is the problem: whether a T+0 run that raises the low cloud and cuts the rating is more often wrong
than right. Two cases are also selected (the owner looked because the sky was better than forecast), and both are
coastal North Sea mornings in winter, where a stratus bias in the models is plausible.

## 2. Question

Among slots where the T+0 run rated lower than the T+1 run **and** read clearly more horizon low cloud, how often does
ERA5 side with the T+1 run's low cloud? And is that more than ERA5's general disagreement with the forecast would
produce on its own?

## 3. Definitions (fixed)

**Data.** A fresh run of `scripts/far-cloud-p1/export_forecasts.sql` on the Mac mini (the owner runs it, as for §18),
so that November and December are in it. ERA5 lags about six days and `cloud_verification` is filled by the backfill,
so the newest week will have no ERA5 row; such slots are dropped and counted, never imputed.

**Population.** Sky locations (`premise.is_sky_location`), SUNRISE and SUNSET, rows eligible as in
`premise.build_slots` (run before the event, batch state null or SCORED). `build_slots` itself keeps only the latest
run per slot, so `latedown.py` reuses its eligibility filter, not the function. Per (location, date, event):

- the **T+1 run** is the latest eligible run with `days_ahead = 1`;
- the **T+0 run** is the latest eligible run with `days_ahead = 0`.

A slot needs both. Every engine is kept (batch, sync, triage). Who gets a T+0 row is itself selected: a slot is
re-run only when the scheduler re-ran it (cache caps, stability skips and deferrals may leave no T+0 row). So the
script reports the slots that have a T+1 run and no T+0 run, by event and month, and each pair's lead hours. Older
rows with a null `far_solar_low_cloud` are counted separately.

**Rating of a run.** `rating` when it was prompted. A run stood down by weather triage rule 1 (the `HIGH_CLOUD`
reason whose message names low cloud, as `lowdeck.py` classifies it) counts as **1** for this study, because a
stand-down on low cloud is the strongest form of the same downgrade. A run triaged for any other reason, or prompted
with no rating, makes the slot ineligible (counted).

**The two low-cloud variables, each with its ERA5 reference.**

| Variable | Forecast column | ERA5 column |
|---|---|---|
| cone (113 km, the rating gate) | `solar_low_cloud` | `cv_horizon_low_cloud` |
| far (226 km) | `far_solar_low_cloud` | `cv_far_low_cloud` |

ERA5 is read from the T+0 run's `cloud_verification` row. Both runs verify the same location, date and event hour, so
the two rows should match. Each run has its own row; they can differ through a bad join or through preliminary ERA5
data revised between backfill runs. The script counts pairs where they differ by more than 5 points on the driver
variable. **If that is more than 1% of eligible pairs, the script stops** and prints the pairs instead of a verdict.

**Rise.** `d_cone = T0.solar_low_cloud − T1.solar_low_cloud`, `d_far` likewise. A slot's **driver** is the variable
with the larger rise (cone on a tie). A slot whose driver has a null forecast or null ERA5 value is ineligible (counted).

**Late low-cloud downgrade (D).** rating(T0) < rating(T1) and the driver rose by **at least 20 points**.

**Late low-cloud upgrade (U), the mirror.** rating(T0) > rating(T1) and the driver *fell* by at least 20 points
(here the driver is the variable with the larger fall). U exists only as the control in §4.

**Who ERA5 sides with.** On the driver variable, with E the ERA5 value: ERA5 **sides with T+1** when
`|T1 − E| < |T0 − E|`, **with T+0** when `|T0 − E| < |T1 − E|`. An exact tie is reported and left out of the
denominator. Because the two forecasts differ by at least 20 points, ties should be rare.

**Phantom (descriptive only).** As §18: driver forecast ≥ 60 at T+0 and ERA5 < 20.

## 4. Pre-registered tests and verdicts

**A, the owner's question.** `a = share of D slots where ERA5 sides with T+1.` If the late downgrade were right as
often as wrong, `a` would be 50%.

**S, the ERA5-bias control.** §18's +24 pp means ERA5 reads less low cloud than the forecast in general. A constant
under-read would make ERA5 side with whichever run is *lower*, which in D is always T+1. The mirror set U, where the
lower run is T+0, absorbs that: under a pure ERA5 under-read, ERA5 sides with the lower run about equally often in D
and in U. So

`S = a − u`, where `u = share of U slots where ERA5 sides with T+0` (the lower run in U).

S near 0 means "ERA5 just reads less low cloud than both runs" (the §18 finding again). S above 0 means late *rises* in
low cloud are disproportionately wrong compared with late falls: a fault in the late revision itself. S below 0 means
the late run is the better one in both directions.

**Level-matching S.** The forecast's bias against ERA5 is not constant: §18's phantom deck is worst where the forecast
is high, and the 0–100 scale clips. So which run ERA5 sides with depends on how high the pair sits, and a raw `a − u`
cancels the bias only if D and U have the same mix of levels. Each slot is therefore banded by the pair's mean,
`(T0 + T1) / 2`, into **0–40, 40–70 and 70–100**. The S used for the verdict is
**`S = a − u_w`**, where `u_w` is U's per-band rate weighted to D's band mix. A band with D slots and no U slot
makes S unavailable (read as U failing its gate). The raw `a − u` and both band histograms are printed beside it.

**Intervals.** Every interval is a 95% date-block bootstrap (`premise.block_rate` / `stats.bootstrap_counts_ex`,
5-day moving blocks, 2,000 draws), with 3- and 7-day blocks as sensitivity. Wilson intervals are printed beside them
as a floor on the width, as in `lowdeck.py`. S is bootstrapped jointly (D and U resampled on the same days, `u_w`
recomputed in each draw). A draw is **dropped** when it holds no D slot, or, for S, when a band holding D slots
holds no U slot.

**Count gates.** D needs at least **30 slots on at least 10 distinct dates**. U needs at least **20 slots on at least
8 distinct dates** for S to be read.

**Verdicts.** Exactly one is printed, with its reason. The rows are tried **in order** and the first that holds wins.
"Above 50%" and "below" are strict: a bound of exactly 50% (or exactly 0 for S) is neither.

| # | Verdict | Condition |
|---|---|---|
| 1 | **INCONCLUSIVE (counts)** | D fails its gate |
| 2 | **INCONCLUSIVE (draws)** | more than `stats.MAX_DROPPED_FRACTION` (5%) of the draws for `a` were dropped |
| 3 | **NO FLAW** | upper bound of `a` below 50%: the late downgrade sides with ERA5 more often than not |
| 4 | **INCONCLUSIVE** | the interval of `a` includes 50% |
| 5 | **A ONLY** | (lower bound of `a` above 50% from here on) U fails its gate, S is unavailable, or more than 5% of S's draws were dropped: the late downgrade disagrees with ERA5, but the control cannot be read. Reported, not acted on |
| 6 | **LATE-RISE FLAW** | lower bound of S above 0 |
| 7 | **ERA5 DISAGREES BOTH WAYS** | upper bound of S below **+0.10**: the late rise is no worse than the late fall, within 10 points; the §18 bias, not a late-run fault |
| 8 | **A, CONTROL INCONCLUSIVE** | anything else (S's interval includes 0 and reaches +0.10 or more) |

Only **LATE-RISE FLAW** leads to a next step (§7). No verdict here changes the prompt, triage or any rating.

**Sensitivity, printed beside the verdict, never changing it:**
- rise threshold 30 points instead of 20;
- "decisive" siding only (the winning run closer by at least 10 points; others left out);
- without 2026-10-15 (the densest single date in §18) and without the two trigger dates (30 Nov, 5 Dec), so the
  result does not rest on the cases that prompted it;
- cone driver only, far driver only.

## 5. Splits (descriptive; no verdict, no multiple-testing correction because nothing is decided on them)

For D, and for U beside it: **triage era**, before and from 2026-11-16 (`CloudVerificationService.TRIAGE_60_ROLLOUT`;
from then a T+0/T+1 cone reading over 60%, not 80%, stands the slot down, so in the later era a rise across 60 alone
makes a D through the triage-as-1 rule and the "rating fell" condition adds nothing); the run times of the T+1 run
(the evening refresh against a daytime run); coastal (`loc_is_coastal_tidal`) against inland; sunrise against sunset; month, with
November–December as its own row (§18's data ended 15 October); driver cone against far; the T+0 run's evaluation
model; whether the T+0 run was a triage stand-down or a prompted rating; whether ERA5 had a canopy overhead
(observer mid or high ≥ 60, `lowdeck.CANOPY_MIN`). Also, for context: the size of D against all slots with both runs,
the phantom share within D, and how far the rating fell (1 star, 2 or more, or to a stand-down).

A split with fewer than 10 slots prints its count and no rate.

## 6. Limits, written down before the result

- **ERA5 is a reanalysis, not an observation** (~31 km grid). It is a better-informed model, not the sky. A verdict
  here says "the late run moved away from ERA5", never "the sky was better than forecast". Only "How was it?" ratings
  answer that, and there are too few to test.
- **ERA5 is one hour slot.** Both runs and ERA5 are read at the slot `findBestIndex` scored; a deck that arrived or
  cleared within the hour is not seen.
- **Shared bias.** Where ERA5 and the forecast models share a low-stratus bias (the North Sea in winter is the
  suspected case), the comparison flatters both runs equally and pushes `a` toward 50%. A NO FLAW on the coast in
  winter is therefore weaker than one inland.
- **The rating fell for a reason we infer.** D requires both a lower rating and a rise of at least 20 points, but the
  run may have cut the rating for something else (mid cloud, rain). The summary text is not parsed; the split by
  whether the T+0 run was a stand-down is the cleanest subset.
- **Slots are not independent.** Many places share a weather situation on a date, which is why the date-block
  bootstrap and the distinct-date gates exist.

## 7. What each verdict leads to

- **Any verdict but LATE-RISE FLAW:** recorded in this file and in `far-cloud-p1-plan.md`.
  Nothing changes. The two cases stay as anecdotes.
- **LATE-RISE FLAW:** a separate plan, reviewed before any code, to size a remedy. The candidates are known from the
  far-cloud work and are not chosen here: a late-run rule that a rise in horizon low cloud alone does not cut a
  rating below the previous run's, or carrying the T+1 reading into the T+0 user message. Any prompt change also waits
  for the owner's Haiku 4.5 Sky Eval, and the far-reading rule in `architecture-decisions.md` (the far reading may
  soften and must never confirm) still holds.

## 8. Build (Sonnet writes; the owner runs the export)

1. `scripts/far-cloud-p1/latedown.py`: reads the export (`premise.load_rows`), builds the T+0/T+1 pairs, prints the
   verdict table, the sensitivities and the splits to `out/latedown.md`, and writes the D and U slots to
   `out/latedown_slots.csv` for case-by-case reading. It also prints, for the two trigger slots (Copt Hill
   30 Nov sunrise, Bamburgh Castle 5 Dec sunrise), their T+0 and T+1 values and whether each qualifies as D. No
   network, no spend. The constants in §3 and §4 are module-level and named after this plan's terms.
2. `scripts/far-cloud-p1/tests/test_latedown.py`: synthetic rows covering every verdict row in order, the
   triage-as-1 rule, the tie rule, the driver choice, the band weighting, the dropped-draw rule, the ERA5-mismatch
   stop at 1%, and the ineligible counts.
3. While there: `lowdeck.py`'s method note says the triage rule fires "on a cone reading above 80%". Since 2026-11-16
   it is 60% at T+0/T+1 (80% for a thin strip). Correct the note (text only; §18's numbers predate the change).
4. The owner reruns `export_forecasts.sql` on the Mac mini and runs `python3 latedown.py p1_forecasts.csv --out out/`.
   The result is pasted into a new section of this file, verbatim, verdict first.

## 9. Review record (2026-12-12)

One adversarial review before any data was pulled. It found seven problems; all are fixed above:
- S did not cancel a bias that depends on cloud amount. S is now level-matched in three bands.
- The verdict table claimed "the §18 bias" on any S interval touching 0. It also left dropped draws and exact
  bounds undefined, and the order of its rows was unstated. The table is now ordered, adds
  "A, CONTROL INCONCLUSIVE", and states the 5% dropped-draw rule and the strict bounds.
- The near-term triage line moved from 80% to 60% on 2026-11-16. This is now a split, and lowdeck's stale note is
  queued for correction.
- Copt Hill's cone fell between the runs. §1 now says so, and the script tests both trigger slots.
- Which slots get a T+0 run is selected. The missing T+0 runs and the lead hours are now reported.
- `build_slots` keeps only the latest run, so the plan reuses its filter, not the function.
- The ERA5-mismatch stop had no number. It is now 1% of eligible pairs.

## 10. Build notes (2026-12-12, before any data was run)

`latedown.py` fills these gaps in §3–§5. None moves a threshold, a definition or a verdict row:
- **A variable with a null forecast at either run** has no rise, so it cannot be the driver. Those slots are counted
  as "null far".
- **The count gates count non-tie slots**, the same slots `a` and `u` are computed from. This is the conservative
  reading. Ties are printed separately.
- **The level bands** are [0, 40), [40, 70) and [70, 100], taken on the mean of the driver's two forecasts.
- **The triage era** is keyed on the T+0 run's date, as `CloudVerificationService` keys on the run date.
- **The T+1 run time** is bucketed (UTC): evening 18:00–23:59, overnight 00:00–05:59, daytime 06:00–17:59.
- **The ERA5-mismatch stop** fires strictly above 1% of eligible pairs. Eligible means sky, usable ratings, a
  forecast driver, and a T+0 ERA5 value on it. On a stop the script writes the list of pairs and exits 3.
- **When S is unavailable**, its interval from the surviving draws is still printed with the drop share. The
  verdict reads it as row 5.

## 11. Result (owner, 2026-12-13): ERA5 DISAGREES BOTH WAYS. No late-run flaw; nothing changes

The run used a fresh `export_forecasts.sql` (189,509 rows, data to early December). It took the default 2,000 draws
and seed 20261014. The ERA5 stability check passed: 1 of 33,928 eligible pairs. Below are the verdict, headline and
sensitivities verbatim. The full report is `out/latedown.md` on the owner's machine.

> ## Verdict: ERA5 DISAGREES BOTH WAYS (row 7)
>
> the upper bound of S (-4.2 points) is below +10: the late rise is no worse than the late fall, within 10 points.

| quantity | value | B 5-day | B 3-day | B 7-day |
|---|---|---|---|---|
| a: D slots where ERA5 sides with T+1 | 3191/4643 = 68.7%, W 68.7% [67.4%, 70.0%] | [61.5%, 76.9%] | [61.7%, 76.1%] | [61.4%, 76.9%] |
| S = a - u_w, level-matched (points) | -9.5 (u_w 78.2%) | [-14.3, -4.2] | [-14.2, -4.4] | [-14.0, -4.5] |

- Raw u (U slots where ERA5 sides with T+0, the lower run in U): 1980/2541 = 77.9%. Raw a - u: -9.2 points.
- Gates: D 4643 slots on 77 dates; U 2541 slots on 77 dates. Ties: D 26, U 5.

| case | D | a | U | u_w | S points | S B 5-day | would read |
|---|---|---|---|---|---|---|---|
| rise threshold 30 instead of 20 | 3585 | 69.0% | 1792 | 79.3% | -10.3 | [-16.3, -3.6] | row 7 |
| decisive siding only (closer by at least 10 points) | 4260 | 69.5% | 2359 | 80.2% | -10.7 | [-16.1, -4.9] | row 7 |
| without 2026-10-15 | 4563 | 68.4% | 2521 | 78.0% | -9.6 | [-14.3, -4.3] | row 7 |
| without 2026-11-30 and 2026-12-05 | 4561 | 68.5% | 2509 | 78.6% | -10.1 | [-15.2, -4.7] | row 7 |
| cone driver only | 2801 | 66.1% | 1521 | 78.9% | -12.7 | [-18.5, -6.2] | row 7 |
| far driver only | 1842 | 72.7% | 1020 | 77.7% | -5.0 | [-11.5, +2.1] | row 7 |

**The trigger slots (verbatim):**

> - Copt Hill: rating T+1 3 (prompted), T+0 2 (prompted); cone T+1 73, T+0 60, ERA5 (T+0 row) 20; far T+1 2, T+0 92, ERA5 (T+0 row) 2. **Qualifies as D: yes** (driver far, ERA5 sides with T1)
> - Bamburgh Castle: rating T+1 1 (stand-down), T+0 3 (prompted); cone T+1 68, T+0 11, ERA5 (T+0 row) 81; far T+1 95, T+0 98, ERA5 (T+0 row) 100. **Qualifies as D: no** ()

**Reading.**
- When the two runs differ by 20 points or more, ERA5 mostly sides with whichever run reads less low cloud. That
  holds for late rises (68.7%) and late falls (78%) alike. This is §18's over-read, and it hits both runs.
- Level-matched, a late rise is wrong *less* often than the control predicts. S's whole interval is below zero, and
  every sensitivity reads the same row.
- **Copt Hill** is a real D: the far reading went from 2 to 92 against ERA5's 2. It is a phantom far corridor of the
  §18 kind, not a late-run kind.
- **Bamburgh** is not a D. The latest T+1 run was a triage stand-down (cone 68 over the 60% line), so the T+0 3★ was
  an upgrade (a U slot). The blank "()" is the printout lacking a reason for a U slot, a display bug only. §22's 4★
  was an earlier T+1 run.

**Splits, descriptive.**
- In Nov–Dec, ERA5 sides with T+1 in 58.5% of D and with T+0 in 61.5% of U. December alone is 44.4% and 50.6%. In
  winter the runs and ERA5 are near a coin toss either way, as §6 expected under a shared stratus bias.
- With an evening T+1 run (the current schedule) the shares are 61.3% and 63.7%.
- Triage stand-down downgrades: 62.5%. Prompted downgrades: 73.4%.

**Decision (§7).** Nothing changes. A MOGREPS-UK ensemble recorder, which the owner checked on 2026-12-13 (Open-Meteo
serves 3 members with low cloud and no archive), is not pursued on this result.
