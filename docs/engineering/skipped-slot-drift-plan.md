# Skipped-slot drift: a rating kept beside fresh stand-downs

**Status:** plan, 2026-12-17, revised after adversarial review (§10). A and B have been live since v2.45.1 (2026-12-17). Four parts:

| Part | What | Claude spend | What readers see |
|---|---|---|---|
| **A. Stopgap** (one PR) | A place whose rating was carried forward is never named as a pick when a place within 5 km stands down on low cloud | none | the star stays; it is no longer a numbered pick or a Best |
| **B. Capture** (one PR) | Store the triage inputs on every disposition | none | nothing |
| **C. Measurement** | Pre-registered; **script built** (`scripts/far-cloud-p1/drift.py`, `export_dispositions.sql`); **first run 2026-12-29: INCONCLUSIVE (§11)**; one rerun on day 42, 2027-01-27, then stop | none | nothing |
| **D. Trigger** | Named only; a separate reviewed plan if C says so | some | — |

**Cut-off for the rerun, fixed 2027-01-01 before its data is seen:** it uses only slots whose skip and next look both come before either low-cloud blend is switched on (`low-cloud-blend-all-days-plan.md` §4).

A and B are independent and can merge in either order. C needs B to be live. D needs C's verdict. A is removed or
kept by D's plan, never silently.

**Owner rule:** changes only on proof. A is a stopgap against a harm the owner has already seen (§1); it changes
no rating and no stand-down. The capture and the measurement decide everything else.

---

## 1. Trigger: Hadrian's Wall, 18 Dec 2026 sunset (seen 17 Dec afternoon)

On 17 Dec the map showed **Housesteads Fort 4★, numbered pick #2** for Friday's sunset, beside Hotbank Crags,
Peel Crags and Cawfields, all stood down for low cloud. It is the third time neighbours on the Wall have
disagreed; the first, Caw Gap on 2026-10-16, led to `same-cell-rating-spread-plan.md` and the neighbour guard.
The owner's point: **visible inconsistency erodes confidence in every rating on the screen**, whichever one is
right.

The `forecast_evaluation` rows (T+1):

| Place | 05:01 run: rating (cone, far) | 13:14 run |
|---|---|---|
| Housesteads Fort (55.011, -2.328) | 4★ (38, 50) | no row |
| Hotbank Crags (54.992, -2.356) | 4★ (33, 50) | HIGH_CLOUD, cone 71 |
| Peel Crags (54.992, -2.356) | 4★ (33, 50) | HIGH_CLOUD, cone 71 |
| Cawfields (54.995, -2.389) | 4★ (33, 50) | HIGH_CLOUD, cone 71 |
| Caw Gap (54.997, -2.424) | 3★ (37, 79) | no row |
| Walltown Crags (54.989, -2.509) | 3★ (38, 26) | no row |

The rows in `forecast_run_disposition` for the 13:16 cycle:

| Place | Disposition | Detail |
|---|---|---|
| Hotbank, Peel, Cawfields | `SKIPPED_TRIAGED` | Solar horizon low cloud 71% — sun blocked |
| Housesteads, Caw Gap, Walltown | `SKIPPED_NO_REFRESH_NEEDED` | tonight's evening refresh re-rates it |

Steel Rigg & Winshield Crags and Cuddy's Crags matched neither query (their stored names differ). They are not in
this record.

## 2. What the code does (checked by review, §10)

- **Every skipped place is fetched and triaged afresh.** `ScheduledBatchCollector.collect` prefetches weather and
  cloud points. `ScheduledBatchPass` classifies stability in its constructor. `placeTriaged` then runs
  `triageCandidate`, `skipIfTriaged`, `admit` (the `IntradayEligibilityPolicy` SETTLED skip), `deferToEvening`,
  then the lane. A skip saves only the Claude call.
- **Housesteads, Caw Gap and Walltown passed triage at 13:16.** Their own fresh cone was under the line. The line
  is 60% at T+0/T+1 and 80% for a thin strip (`WeatherTriageEvaluator`, `DirectionalCloudData.isThinStrip`).
  `deferToEvening` then set them aside: a T+1 slot that already holds a live rating, when the evening refresh
  (about 21:00) is due, at any stability.
- **Why the 4★ kept serving.** A deferral writes no `forecast_evaluation` row, so the 05:01 `cached_evaluation`
  wins `EvaluationViewService.cachedWins`. Retraction covers only `SKIPPED_STABILITY`
  (`ForecastRunDispositionRepository`, `ratings-stores.md`). Nothing at serve time checks a rating's age.
- **The neighbour guard cannot see it.** A stood-down neighbour has no `skyRating`, so it is no witness
  (`NeighbourOutlierGuard`).
- **Nearby places triage differently because each samples its own cone.** The points are offset from each place's
  coordinates and deduplicated by Open-Meteo cell (about 2 km), so two nearby cones can straddle a deck edge.
- **The fresh readings of a skipped slot are thrown away.** Triage reads them and stores nothing. `slot_atmosphere`
  has no cloud columns, and the evening run overwrites it. Whether Housesteads' 13:16 cone was 40 or 59 is
  unknowable today.

## 3. Part A: the pick stopgap (one PR)

**Rule.** At serve time, inside `NeighbourOutlierGuard`, mark a slot `neighbourOutlier: true` when all of these
hold:
1. It is a regioned, non-canopy SUNRISE/SUNSET slot with a `skyRating` of at least 3. These are the guard's
   existing candidate rules.
2. Its `disposition` (the serve-time `LatestDisposition`) is `SKIPPED_NO_REFRESH_NEEDED`. Its rating was carried
   forward from an earlier run, not made by the latest look.
3. At least **one** other slot in the same window (date and target type) within the guard's `radius-km` (5) has
   a latest disposition of `SKIPPED_TRIAGED` **for low cloud** (`triage_reason` HIGH_CLOUD, the "Solar horizon
   low cloud" rule; not visibility, not rain).

No height condition, unlike the existing rule. A low deck at the solar horizon is the same deck whatever the
viewer's height within 150 m, and the existing rule's height match is there for ratings, not stand-downs.

**Effect.** It reuses the existing mark, so every consumer the guard already has follows with no change:
- `PlanWindowProjector.topSlot` never names it;
- Ask's `isPickEligible` refuses it;
- the area outlook's `topRating`;
- the client's picks (`windowFirstSpots`, `windowFirstCards`, `planConflicts`, `mapDoor`);
- the map's numbered picks, which are Ask's `askPicks` and so follow `isPickEligible`;
- `BriefingVersion`, so the ETag moves when a mark changes.

The star stays everywhere. On 17 Dec, Housesteads would have kept its 4★ on the map and not been pick #2. So would
Caw Gap's 3★, if Cawfields (about 2.3 km) counted.

**What the code needs** (checked against the code in a third review, §10):
- **The disposition is already there.** `ServedBriefingAssembler.reEnrichVerdicts` stamps `BriefingSlot.disposition`
  (`stampDispositions`) before the honesty filter, and the guard runs after it. Nothing moves. The new pass reads
  `slot.disposition()` directly. It must not look the disposition up again: the stamp is keyed by name, the
  guard by id.
- **The neighbour list.** The existing pass builds its entries only from slots with a `skyRating`, so stood-down
  slots never enter it. The new pass needs its own list of low-cloud stand-downs, and it must be taken **before**
  the honesty filter. That filter empties every region in which no place is rated, which would drop exactly the
  regions that stood down entirely. Take it from the assembler's pre-filter slots: regioned, non-canopy, with a
  location id and a known point. Hand it to the guard beside the filtered briefing.
- **`lowCloud`.** `LatestDisposition` gains `lowCloud`, folded in `EvaluationViewService`'s `DispositionRows.accept`
  from the row's `detail`, exactly as `lowVisibility` is (`isLowVisibilityReason`, ANDed across tied rows). Rule 1
  writes **two** texts, "Solar horizon low cloud N% — sun blocked" and "Low cloud cover N% — sun blocked"
  (`WeatherTriageEvaluator`, inline today). Make their prefix and suffix constants, add
  `WeatherTriageEvaluator.isLowCloudReason` matching both, and round-trip test it the way the visibility check is
  tested.
- **Both skips.** `SKIPPED_NO_REFRESH_NEEDED` is written by the evening deferral **and** by the intraday SETTLED
  skip (`IntradayEligibilityPolicy`). The rule covers both, deliberately: each carries a rating forward unseen.
  Fix the stale `DispositionCategory` Javadoc ("not used yet").
- **Fails open, as the guard already does.** If two tied rows disagree, the slot gets no `latestBySlot` entry and
  is neither candidate nor neighbour. A neighbour's `SKIPPED_TRIAGED` comes from the latest non-cached
  disposition. `SKIPPED_CACHED` is excluded from "latest", so it can't mask one. Once the evening `EVALUATED` row
  lands, the candidate's mark clears.
- **The candidate floor** is the guard's configurable `min-rating` (3), not a hard-coded 3.
- **Config.** `NeighbourGuardProperties` gains a nested `carriedForward.enabled`
  (`photocast.neighbour-guard.carried-forward.enabled`), default `true`, documented in `application-example.yml`.
  Rolling back is `false` and a restart. The main switch, checked first, disables both rules.
- **Logging.** `NeighbourOutlierGuard.Result` keeps a flagged set per rule, and `NeighbourGuardLog.Basis` carries
  both counts, so a change in either is logged. The per-slot INFO line adds a reason word (`carried-forward`),
  with ids and ints only.
- **Wording.** Every surface that explains a held-back pick says today that the place is "rated well above the
  places beside it". That is false under this rule: the neighbours are unrated. The texts are
  `AskThreadContext.HELD_BACK_MARK`, `PlaceMatching.statusReason`, `RankSpotsTool`'s note and
  `AskAnswerValidator.HELD_BACK_SUMMARY`. Reword them all to the one wording the Ask prompt already uses: "out of
  line with the places beside it". It is true under both rules, so the mark stays one boolean and no reason has
  to travel. These are Ask tool-result and validator strings, so the PR adds the `run-prompt-regression` label as
  its last step. If any prompt-regression assertion quotes the old text, **stop and ask the owner**: never change
  those assertions.

**Tests.**
- The rule's three conditions, one at a time.
- A visibility or rain stand-down does not count.
- A neighbour at 5.1 km does not count.
- A carried-forward slot with no stood-down neighbour is not marked.
- A freshly rated slot (disposition `EVALUATED`) beside a stand-down is not marked: that is a fresh disagreement
  on fresh data, which the map should show.
- Rolling back the switch.
- The 17 Dec layout as a fixture: Housesteads marked, Hotbank, Peel and Cawfields untouched.
- The coverage rules: per class, line 95%, branch 90%.

**What changes for readers.** At most, a place stops being a numbered pick or a Best for the hours between an
afternoon skip and the evening refresh. Nothing is hidden, and no star changes.

**Cost.** One more boolean in an existing query. No Claude calls and no Open-Meteo calls.

**Reference docs.** Update `plan-tab.md` (neighbour guard) and `ratings-stores.md`, if the disposition fold is
described there, in the same PR.

## 4. Part B: capture (one PR)

Store the triage inputs on the disposition row of every candidate that was triaged.

- **Migration.** Take the next free number from the tree. Add nullable `INTEGER` columns `solar_low_cloud`,
  `far_solar_low_cloud` and `low_cloud` to `forecast_run_disposition`. They are `INTEGER`, not `SMALLINT`: prod
  runs `ddl-auto: validate`, and `INTEGER` matches `forecast_evaluation`'s columns, which are copied from the same
  ints with no rounding. Write it for Postgres and prove it in CI's Testcontainers job.
- **`CandidateDisposition`** gains three nullable `Integer` fields. Keep a seven-argument convenience constructor
  that defaults them to null, so the 11 existing construction sites compile unchanged. Fill them only where triage
  has run:
  - `ScheduledBatchPass`: `SKIPPED_TRIAGED` (`skipIfTriaged`), the SETTLED skip (`admit`), `deferToEvening`, and
    the submitted path (via `ScheduledTaskFactory.includeDisposition`). `admit`, `deferToEvening` and
    `includeDisposition` do not take the pre-evaluation result today, so thread it through.
  - `BatchRetryService.recordRetryTriage`: a second triage path, with the result already in scope.
  - `ScheduledBatchEvaluationService.rewriteForFailures`: it rebuilds dispositions for `SUBMISSION_FAILED` and
    partial failures, and must copy the three fields.
  - A triage exception caught in `place` has no result, so it stays null.
- **The values.** The cone is `directionalCloud().solarLowCloudPercent()`; `directionalCloud()` is nullable, so it
  stays null without one. Far is `farSolarLowCloudPercent` (nullable). Observer is the low cloud of `CloudData`.
- **Persisting.** `ForecastDispositionService.persist` maps the fields onto `ForecastRunDispositionEntity`. The
  entity is insert-only. No API field and no UI: the breakdown DTO is built field by field, so nothing leaks.
- **Javadoc.** Update the `CandidateDisposition` `@param` list and the entity field docs, and fix the stale
  `ForecastPreEvalResult` comment ("null if triaged"; it is not).
- **Tests.**
  - Each disposition kind with values.
  - Null `directionalCloud`; null far.
  - The pre-triage null path.
  - The `rewriteForFailures` copy.
  - The retry-triage path.
  - An entity round-trip.
  - The migration test.
  - Coverage per class for `ScheduledBatchPass`, `ScheduledBatchEvaluationService`, `ForecastDispositionService`
    and `BatchRetryService`.
- **Retention** stays at 30 days (`ForecastDispositionService.RETENTION_DAYS`). C's export must run inside it.
- **Cost.** No Claude or Open-Meteo calls: the values are already in memory. The one existing row per candidate
  per cycle gets three columns wider.

## 5. Part C: measurement (pre-registered)

**When it runs.** On the first day both gates below are met, and never before the 10th distinct date of B's data.
Day 1 is the first date with a non-null cone in `forecast_run_disposition`. The stopping rule is fixed here, so
there is no peeking. "Both gates" is read as every count gate: population, steady and drifted (`drift.py`'s `stopping_state`). If the gates are not met by day 28 (inside retention), the verdict is INCONCLUSIVE (counts).
It may be rerun once, from a fresh export on day 42, with the earlier export kept and joined. No other rerun.

**Data.** Two read-only exports, taken the same day:
- `export_forecasts.sql`, as for `latedown.py`;
- a new `export_dispositions.sql`, with every `forecast_run_disposition` row and its three new columns.

Join on `location_id`, never on the name. Rows with a null id are dropped and counted. All timestamps are
compared as naive UTC: `created_at` is a database default, so the export converts it.

**Unit.** One row per slot (location, date, target type): the **first** qualifying skip of that slot. A later skip
of the same slot is not a new observation. The date-block bootstrap then resamples whole days.

**Population.** Sky locations (`premise.is_sky_location`), SUNRISE and SUNSET. A qualifying skip is a disposition
`SKIPPED_NO_REFRESH_NEEDED` (SETTLED or evening deferral) with a non-null fresh cone, where:
- the **served row** is the latest `forecast_evaluation` row for the slot with a rating, `forecast_run_at` before
  the disposition, and a non-null cone. A null-cone served row is dropped and counted. The stored rating stands
  in for what readers saw in `cached_evaluation`;
- there is **no** null-rating triage row for the slot between the served row and the disposition;
- the served rating is 3★ or more.

**Drift.** `drift = fresh cone − served row's cone`, in points. A slot is **drifted** at `drift ≥ 20` (cloudier).
It is **steady** at `|drift| < 20`. A slot that fell by 20 or more (`drift ≤ −20`) is the **mirror**, reported
separately; it is the control for ERA5 below.

**Bands.** The fresh cone is banded 0–40, 40–50 and 50–60. A thin strip, whose line is 80, adds a 60–80 band. The
steady slots are weighted to the drifted slots' band mix, so the comparison holds cloud level fixed. Without
that, cloudier slots would be stood down more by mechanics alone.

**Outcome (deciding): the next run.** The next `forecast_evaluation` row for the slot after the disposition,
usually the evening refresh:
- **downgraded** if it is a low-cloud stand-down (`triage_reason` HIGH_CLOUD with the low-cloud message) or a
  rating at least 1★ below the served rating;
- **excluded and counted** if it is a stand-down for another reason (visibility, rain);
- **excluded and counted** if no later row exists.

This says only "the next look disagreed with what was served", never "the served rating was wrong". That is the
right counterfactual for a re-rate trigger, which is what D would build.

**Numbers reported.**
1. `p_drift` = drifted / population, with Wilson and 5-, 3- and 7-day block bootstrap intervals
   (`scripts/far-cloud-p1/stats.py`, 2000 draws, seed 20261217).
2. `p_down|drift`, `p_down|steady,w` (band-weighted), and `Δ_w = p_down|drift − p_down|steady,w`, with intervals.
   The raw `Δ` is printed beside them.
3. **Harm per day:** drifted-and-downgraded 3★+ slots per day, and the hours each served stale (from the
   disposition to the next row).
4. The neighbour split (descriptive). Among the population, slots with a low-cloud `SKIPPED_TRIAGED` within 5 km
   in the same cycle (the cases A marks). For those, their drift distribution and downgrade rate.
5. **ERA5 (cross-check, never deciding).** On drifted slots, the share where ERA5 (`cloud_verification`, the cone)
   sides with the fresh cone rather than the served cone. The same share on the mirror slots is the control for
   ERA5's known under-read, so read the difference. ERA5 is a ~31 km reanalysis, not an observation.
6. **Context:** the drift distribution over every triaged slot with a 3★+ served row, stand-downs included, so the
   truncation at 60 is visible. Drifts that crossed the line leave through triage and never reach the population.

**Gates.**
- Population: at least 150 slots on at least 10 dates.
- Drifted: at least 30 slots on at least 8 dates.
- Steady: at least 60 slots.
- Bootstrap: more than `stats.MAX_DROPPED_FRACTION` (5%) of draws dropped (no drifted slot, or an empty matched
  band) is INCONCLUSIVE (draws).

**Verdict** (rows tried in order; bounds are strict: a bound exactly at a bar meets neither side):
1. **INCONCLUSIVE (counts)** when a population or steady gate is not met.
2. **INCONCLUSIVE (draws)** when the dropped-draw rule fires.
3. **RARE** when harm per day's 5-day upper bound is below 1 (fewer than one drifted-and-downgraded 3★+ slot a
   day), whatever the drifted gate says.
4. **INCONCLUSIVE (drifted)** when the drifted gate is not met and row 3 did not fire.
5. **DRIFT MATTERS** when `Δ_w`'s 5-day lower bound is above 0 **and** `p_down|drift`'s 5-day lower bound is above
   40% (a re-rate would change most drifted slots).
6. **DRIFT HARMLESS** when `Δ_w`'s 5-day upper bound is below 0, or `p_down|drift`'s upper bound is below 40%.
7. **INCONCLUSIVE** otherwise.

**Sensitivities (printed beside, never deciding):**
- drift bars 15 and 30;
- SETTLED skips only, and evening deferrals only;
- sunsets only;
- same evaluation model at the served row and at the next row (`evaluation_model`), since a model change confounds
  star changes;
- 3- and 7-day blocks.

**Splits (descriptive).** Month, region, lead (T+0 / T+1).

**No follow-on plan may be justified by a sensitivity or a split.**

**Script.** `scripts/far-cloud-p1/drift.py`, stdlib only, reusing `stats.py` and `premise.py`, with the same
`--out` confinement as `latedown.py`. It refuses to print a verdict before the stopping rule allows. It is built
and reviewed before any B data exists. It is tested on synthetic fixtures: every verdict row, the band weighting,
the first-skip unit and the exclusions.

## 6. What each verdict leads to

- **RARE or DRIFT HARMLESS.** Recorded here. Nothing more is built, and the afternoon skips stay as they are. The
  owner decides whether A stays, on C's neighbour-split numbers (item 4).
- **INCONCLUSIVE.** Recorded here. The one rerun on day 42, then stop.
- **DRIFT MATTERS.** A separate reviewed plan for D. It weighs the cheap option first: extend A's hold-back from
  "beside a stand-down" to "own cone drifted", with no Claude call. Only then a re-rate, costed as `p_drift` × the
  skipped volume (about 65 skips a day, `intraday-settled-refresh-plan.md` §5). If ERA5 (item 5) disagrees with
  the fresh cone on drifted slots, that argues for the hold-back over the re-rate, since drift that is model
  jitter would make a re-rate spend for nothing.

## 7. Part D (named, not planned)

A drift trigger in `ScheduledBatchPass`. A slot that would be skipped (SETTLED or evening deferral) is either held
back from picks, or sent to Claude, when its fresh cone has risen by at least the bar since the served row. The
choice, the bar and the cost come from C. Its plan also says whether A is retired (subsumed) or kept.

## 8. What this plan does not do

- It does not change triage, the 60% or 80% lines, or the prompt.
- It does not hide a star, change a rating or retract anything.
- It does not shorten the evening deferral, add a serve-time age rule, or touch the SETTLED policy.
- It does not treat a fresh rating beside a fresh stand-down as wrong: that is a real deck edge, and the map
  should show it.

## 9. Build order and gates

Each part follows CLAUDE.md's workflow:
- Sonnet builds in a worktree;
- the backend ladder must pass, including `clean verify` with the integration exclusion and the checkstyle
  budget;
- a `changelog.d/` entry;
- a ready PR;
- CI green and Codex 👍 on the head;
- a squash merge.

A and B are separate PRs. B's migration is proven only in CI. C's script is a third PR, built after B merges and
before its data is due.

## 10. Review record

Two adversarial reviewers read the first draft, one on the code and one on the measurement.

**Code review:**
- **Order confirmed.** Stability is classified in the `ScheduledBatchPass` constructor, not the collector.
- **The triage line was wrong as stated:** it is 80% for a thin strip.
- **Gaps fixed in §4:**
  - the parameters `admit`, `deferToEvening` and `includeDisposition` would need;
  - `rewriteForFailures` dropping the fields;
  - `BatchRetryService.recordRetryTriage` as a second triage path;
  - the `persist` mapping;
  - the 11 construction sites (a convenience constructor);
  - `SMALLINT` against `Integer` under `ddl-auto: validate` (now `INTEGER`);
  - the stale Javadoc;
  - the coverage branches.
- Retention (30 days), retraction scope and the like-for-like units were confirmed.

**Measurement review:**
- `Δ > 0` was near-guaranteed by mechanics, so it is now band-matched (`Δ_w`).
- `Δ > 0` alone was too weak to act on, so a 40% bar on `p_down|drift` was added.
- There was no gate on the drifted group; one was added, with a draws row.
- The next run is a forecast. The claim is now limited, with ERA5 added as a cross-check and a mirror control.
- "Served" was underspecified. Now pinned: id join, intervening triage, null cones, UTC, and one row per slot.
- "Downgraded" was not pinned. Now pinned: reasons, missing next rows, and a model-change sensitivity.
- The selection is truncated at 60, so the drift distribution over triaged slots is reported as context.
- RARE was not tied to harm, so it is now harm per day.
- The blocks were short, so 3- and 7-day blocks and Wilson intervals were added.
- Strict-bound wording.
- An empty sensitivity was dropped.
- The stopping rule is fixed, not a calendar date.
- The rerun is fixed at day 42.
- D now weighs the cheap option first.

**Part A review (third reviewer, after the restructure):**
- **Confirmed:**
  - the disposition is stamped before the guard runs;
  - `SKIPPED_CACHED` cannot mask the latest disposition;
  - the mark clears once the evening run evaluates;
  - every consumer follows the existing mark;
  - the config binding is simple.
- **Fixed in §3:**
  - the neighbour list must come from the pre-honesty-filter slots;
  - two low-cloud texts, so `isLowCloudReason` matches both;
  - the SETTLED skip shares the category;
  - the stale enum Javadoc;
  - per-rule logging;
  - four held-back texts would have been false, so they are reworded to "out of line with the places beside it",
    with the Ask regression label;
  - two more consumers listed;
  - `min-rating` is configurable.
- **Accepted risk:** a neighbour's stand-down from an older cycle still counts until that slot is looked at again.

**Restructure (owner, 2026-12-17).** The owner noted that visible inconsistency erodes confidence. A
neighbour-triggered re-rate was considered as Phase 1 and dropped. It would mostly duplicate a drift trigger, and
where the place had not drifted it would spend a Claude call and return the same star. The free pick stopgap
(A) was added instead. The order was set as capture, then measurement, then trigger, with the stopping rule
replacing a padded three weeks.

## 11. Result, first run (2026-12-29): INCONCLUSIVE

The owner ran `drift.py` on day 13 of B's data (day 1 = 2026-12-17), with every count gate met.

**Verdict: INCONCLUSIVE (row 7).**

| Quantity | Value | 5-day blocks | What a verdict needed |
|---|---|---|---|
| Population | 1,656 slots, 12 dates | | ≥150 on ≥10: met |
| Drifted / steady / mirror | 258 (12 dates) / 1,182 / 216 | | ≥30 on ≥8, ≥60: met |
| `p_drift` | 15.6% | [11.4%, 18.5%] | |
| `p_down` given drift | 48.4% (118/244) | [30.3%, 61.1%] | above 40% to matter, below 40% to be harmless |
| `p_down` steady, band-weighted | 43.2% | [36.3%, 51.6%] | |
| `Δ_w` | **+5.2 points** | **[−8.5, +11.9]** | above 0 to matter, below 0 to be harmless |
| Harm per day | 9.83 slots | [5.74, 14.50] | upper bound below 1 for RARE |

- **Reading.** Drifted slots are common, so RARE is ruled out. The next look downgraded them a little more often than steady
  slots at the same cloud level, but the interval spans 0. Most of the downgrading happens without drift: 40.1% of steady
  slots (436/1,086, unweighted) were downgraded too.
- **Staleness.** A drifted slot that was then downgraded had been served for a median of 7.8 h, afternoon to evening refresh.
- **Neighbour split (A's cases).** 65 of 1,656 slots had a low-cloud stand-down within 5 km in the same cycle; 16 had
  drifted, and 9 of those were downgraded. Too few to judge A.
- **ERA5 (never deciding).** It sides with the fresh cone on 47.8% of drifted slots (66/138) and 37.7% of the mirror (23/61).
- **Sensitivities.** None decides. `Δ_w` runs from +6.6 (evening deferrals only) to −5.8 (drift bar 30, interval
  [−18.9, −3.6]), so a larger rise did not mean more downgrades.
- **Scope.** All of it is T+1 in December; 1,643 of the 1,656 are evening deferrals.

**Two notes on the report.**
- *49,076 disposition rows were dropped for a null `location_id`.* In the code, a null id is written only where triage never
  ran (`BriefingCandidateCollector`: past dates, cached regions, unknown names). Those rows carry no cone, so none can be a
  qualifying skip.
- *Item 6 (context) is not usable for `EVALUATED` rows.* Its "served row" is the latest rated row before the disposition,
  which for an evaluated slot appears to be the row that same run wrote, so drift reads about 0 (0 of 466 at ≥20). Skips
  write no row, so the population and the verdict are not affected.

**Next, per §6.** One rerun on **day 42, 2027-01-27**, joined to this export, then stop. Dispositions are pruned at 30 days, so
that day's export reaches back only to about 28 December: the 29 December export must be kept, and the rerun must not slip
by more than a day. Until then nothing changes: A stays on and D is not planned.
