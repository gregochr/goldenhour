# Same-day low-cloud downgrades: when a later run on the day cuts an earlier rating for horizon low cloud, does ERA5 agree?

**Status:** pre-registered 2026-12-16, before any data for it was pulled; reviewed the same day (§9). Measurement only: no network beyond the
owner's export, no Anthropic spend, no production change. The verdict lines in §4 are fixed here. If a definition must
change once the builder meets the data, the change is written into this file and dated *before* the verdict is run.

## 1. Trigger

**Copt Hill, 16 December sunset** (`far-cloud-p1-plan.md` §22, third observed outcome):
- The 05:00 T+0 run read the cone at 21% under a full canopy and rated it **4★**.
- The 13:16 T+0 run, about 2h20 before sunset, read the cone at **81%**. Weather triage stood the slot down before
  Claude saw the canopy, and that is what was served at the event.
- The owner watched it light at about 4★.
- The slot has exactly two T+0 runs, 05:00 and 13:16 (owner query, 2026-12-16). So under §3, E is the 05:00 run and L
  is the 13:16 run.

`late-downgrade-plan.md` §11 found no flaw when the latest T+0 run is compared with the latest T+1 run, but it never
compared two T+0 runs. Its data ended in early December. Under its pairing, the 16 Dec slot *would be* "rating
unchanged": the latest T+1 run (15 Dec 21:04) and the latest T+0 run (16 Dec 13:16) were both stand-downs.
This plan makes the missing comparison: an earlier same-day run against the run served at the event.

## 2. Question

Among slots where the run served at the event (the latest T+0 run) rated lower than the T+0 run before it **and**
read clearly more horizon low cloud, how often does ERA5 side with the earlier run? Is that more than ERA5's general
disagreement with the forecast explains?

## 3. Definitions (fixed)

Everything is as `late-downgrade-plan.md` §3 and §10, with one change: the pair.
- **L, the served run:** the latest eligible run with `days_ahead = 0`.
- **E, the earlier run:** the latest eligible run with `days_ahead = 0` and a `forecast_run_at` at least **2 hours**
  before L's. The gap keeps two runs of one scheduler pass from pairing.

A slot needs both. In late-downgrade's definitions, E takes T+1's place and L takes T+0's. The following carry over
unchanged:
- the stand-down-as-1 rule and ineligible ratings;
- the cone and far variables and their ERA5 columns, with ERA5 read from L's row;
- the 20-point driver rule, D and U, siding and ties;
- the three level bands and `S = a − u_w`;
- the 1% ERA5-mismatch stop, the bootstrap (5-day blocks, 2,000 draws, 3 and 7 as sensitivity);
- the count gates (D at least 30 slots on 10 dates, U at least 20 on 8);
- the ordered verdict table with strict bounds.

**The overwrite subset (O).** D slots where E was **rated 3 or more** and L was **stood down on low cloud**. This is
the 16 Dec shape: a worthwhile rating erased before Claude saw the sky.

**Its mirror (O′).** U slots where E was **stood down on low cloud** and L was **rated 3 or more**. O sits in the
high cloud bands, where §18's over-read is worst. O′ absorbs that the same way U absorbs it for D.

## 4. Pre-registered tests and verdicts

**Primary:** `a`, `S` and the verdict exactly as `late-downgrade-plan.md` §4, on the E → L pairs.

**O, pre-registered but subordinate:** `S_O = a_O − u′_w`.
- `a_O` is the share of O slots where ERA5 sides with E.
- `u′_w` is the share of O′ slots where ERA5 sides with L, level-matched to O's band mix as in late-downgrade §4.
- It is printed with its Wilson and 5-day block intervals, bootstrapped jointly with O and O′ on the same days.
- Gates: O needs at least 30 slots on at least 10 dates; O′ needs at least 20 slots on at least 8 dates.
- It produces no verdict of its own. Its job is to size any follow-on rule, and it is read only as described in §6.
  `a_O` alone is printed but never gates anything, because ERA5's bias alone can push it above 50%.

**Sensitivities** (printed, never changing the verdict):
- a rise threshold of 30;
- decisive siding only;
- a gap between E and L of 4 hours or more, instead of 2 hours or more;
- E as the *first* eligible T+0 run at least 2 hours before L, instead of the latest;
- only pairs where neither E nor L is a stand-down. After 2026-11-16 a D can come from L crossing the 60% line
  alone, so D and U may differ in their share of stand-downs;
- without 2026-10-15;
- without 2026-12-16 (the trigger);
- cone driver only, far driver only.

## 5. Splits (descriptive)

The late-downgrade splits, plus:
- E's run time and L's run time (UTC buckets as `late-downgrade-plan.md` §10);
- L's lead to the event (under 3 h, 3–6 h, over 6 h);
- whether the cone reading swung by 40 points or more across all of the slot's T+0 and T+1 runs (the 16 Dec signature).

A split with fewer than 10 slots prints its count and no rate. **No follow-on plan may be justified by a split.**
The 40-point swing split, the 4-hour sensitivity and the O definition all come from one evening, so they describe;
they never decide.

**Selection into pairs.** Only slots with a second T+0 run at least 2 hours before the served run are paired. The
script reports paired slots against slots with a single T+0 run, by event, month and L's run time. The verdict covers
sunsets only, unless sunrise pairs pass the count gates on their own; the report says which.

## 6. What each verdict leads to

- **Any verdict but LATE-RISE FLAW:** recorded here and in `far-cloud-p1-plan.md` §22. Nothing changes.
- **LATE-RISE FLAW, with O and O′ through their gates and S_O's block lower bound above 0:** a separate plan, reviewed before
  any code, to size a rule. The candidates are named here and not chosen:
  - a triage stand-down may not replace a same-day rating unless the horizon reading has held across the slot's runs;
  - a slot rated at T+0 that a later run stands down on low cloud goes to Claude instead of triage.

  Either one spends Claude calls, so the follow-on plan sizes the cost as §19 did. Any prompt change also waits for
  the owner's Haiku 4.5 Sky Eval.
- **LATE-RISE FLAW with O or O′ failing its gate, or S_O's bound at or below 0:** recorded, with a note to re-run
  once more winter data exists.

## 7. Limits

Those of `late-downgrade-plan.md` §6 apply. In addition:
- **Same-day pairs depend on the run schedule.** Sunsets usually have a morning and an afternoon T+0 run. Sunrises
  may have no second T+0 run more than 2 hours before the event, so sunset may dominate.
- **The trigger date is in the window,** hence the sensitivity without it.
- **ERA5 for 16 Dec arrives about six days after the event,** and only once the verification backfill has run. Before
  exporting, check that `GET /api/admin/cloud-verification` (or the slot's `cloud_verification` row) shows 16 Dec
  verified. A calendar date is not proof.

## 8. Build (Sonnet writes; the owner runs the export)

1. `scripts/far-cloud-p1/latedown.py` gains `--same-day [--min-gap-hours 2]`. It reuses every definition and
   statistic, pairs E and L as §3, labels its output "earlier T+0" and "served T+0", and adds O, the new splits and
   the new sensitivities. It writes `out/sameday.md` and `out/sameday_slots.csv`. The trigger printout is Copt Hill
   2026-12-16 SUNSET; it lists every T+0 run for the slot, then E, L and whether the slot is in D and in O. The
   default mode's output does not change; the existing tests stay green unchanged. The pairing, the labels, the CSV
   column names, the trigger slots and the trigger-date sensitivity become parameters of the existing functions:
   `latest_by_lead`, `build_pairs`, `trigger_lines` and the `TRIGGER_DATES` sensitivity. The run list in §5's
   selection report is a same-day version of `missing_t0_lines`.
2. Tests in `scripts/far-cloud-p1/tests/test_latedown.py` cover:
   - the E/L pairing, including the 2-hour gap, a slot with one T+0 run and the first-run sensitivity;
   - O and O′ membership;
   - their gates and `S_O`;
   - the new sensitivities;
   - a 16 Dec-shaped fixture landing in D and O.
3. Once 16 Dec is verified (§7), the owner reruns `export_forecasts.sql` and runs
   `python3 latedown.py p1_forecasts.csv --out out/ --same-day`. The result goes into a new section here, verdict first.

## 9. Review record (2026-12-16)

One adversarial review before any data was pulled. Every finding is folded in:
- **O had no control.** Its 50% bar could pass on ERA5's bias alone. O now has the mirror set O′, and gates on
  `S_O`, level-matched.
- **§1 misstated the record.** It cited §22 before the third case merged (#2265), and called the slot "rating
  unchanged" in a run that predates it. Both are corrected.
- **E was not shown to be the 05:00 run.** §1 now lists the slot's two T+0 runs, and the first-run sensitivity is
  added.
- **Selection into pairs was named but not reported.** The script now reports it, and the verdict is scoped to sunsets
  unless sunrise passes the gates on its own.
- **The 60% line can make a D by itself.** A no-stand-down sensitivity is added.
- **Forking paths:** no follow-on plan may rest on a split.
- **The build:** the functions that need parameters are named, and the ERA5 wait is gated on verification, not a date.
- **Codex (PR #2267):** the verdict was labelled sunsets only while sunrise pairs still fed it; when sunrise fails its own gates, sunrise slots are now left out of the verdict, subsets, sensitivities, splits and CSV.
- **Codex (PR #2267):** the S_O reading ignored the 5% dropped-draw rule and a missing point estimate; it now applies both, as the primary verdict does.

## 10. Result (2026-12-22)

The owner ran `latedown.py --same-day` on 2026-12-22, once 16 Dec was verified in ERA5. The export had 205,145
rows, giving 17,914 pairs, of which 17,806 were sky locations. 2,642 pairs had no ERA5 for the driver.

**Verdict: ERA5 DISAGREES BOTH WAYS (row 7).**

| quantity | value | B 5-day |
|---|---|---|
| a: D slots where ERA5 sides with E | 1542/2031 = 75.9% | [68.4%, 82.6%] |
| u: U slots where ERA5 sides with L (raw) | 1006/1260 = 79.8% | — |
| S = a − u_w, level-matched | −3.6 points (u_w 79.5%) | [−10.1, +4.3] |
| a_O (printed only) | 233/318 = 73.3% | [59.5%, 85.8%] |
| S_O = a_O − u′_w | −3.3 points (u′_w 76.5%) | [−18.6, +14.4] (drop 0.5%) |

- **Gates.** D 2,031 slots on 80 dates; U 1,260 on 72; O 318 on 46; O′ 195 on 37. All met. ERA5 stability: 0 of
  15,697 pairs.
- **Reading.** ERA5 sides with the run that had less low cloud, whichever run that was: the earlier run in D
  (76%), the later run in U (80%). That is ERA5's lower low-cloud reading, not a fault in the afternoon run. The
  late rise is no worse than the late fall, within 10 points. S_O is not positive.
- **Sensitivities.** Every one reads row 7: rise 30, decisive siding, gap ≥4 h, first-run E, no stand-down,
  without 2026-10-15, without 2026-12-16, cone only, far only.
- **Scope.** Sunsets only: no sunrise slot has two T+0 runs. 26,194 sky slots had a single T+0 run and 7,555 had
  no eligible T+0 run, so they are not paired.
- **The trigger slot.** Copt Hill, 16 Dec: E 05:00 rated 4★ (cone 21, far 39), L 13:16 a stand-down (cone 81,
  far 74), ERA5 cone 43, far 7. It is in D (ERA5 sides with E) and in O. It is a real case of the pattern, and a
  typical one.
- **Descriptive only, deciding nothing:**
  - "phantom" within D (forecast ≥60 at L, ERA5 under 20) is 25.2% (514/2041);
  - under 3 h lead, a = 66.7% against u = 79.9%;
  - from 2026-11-16 (the 60% line), a = 68.6% and u = 71.8%.
  No follow-on plan may rest on a split (§5).

**Decision.** Nothing changes, per §6. The same-day flip on 16 Dec is not evidence of a fault in the afternoon run.
The afternoon run moves away from ERA5 no more often when it adds cloud than when it removes it. Both studies,
day-before (`late-downgrade-plan.md` §11) and same-day, now read row 7.
