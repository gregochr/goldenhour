# Plan: rate the water at the light, not the time of high water

**Status: APPROVED 2026-12-25 with the 25% line only; building.** The dry run is done (§7). The owner's test for
the change was "only if it makes the big tides be high longer". The 25% line does that; the 60% line does not (§3), so it
was dropped.

The owner, on St. Mary's Lighthouse, Sunday 27 December sunrise (4★ sky served as 3★, "tide badly timed
−1", during a king tide run): a big spring tide, even on the wane, can be higher than a typical high tide,
so is the clock test "high water within an hour of the light" the right one?

## 1. Today

- `TideFactDeriver` sets `tideAligned` when the wanted extreme is within half the blue + golden hour span
  of the event (about 42 to 60 minutes at St. Mary's), and `widenedAligned` within 60 minutes more.
- `TideVisitor` scores 5 (aligned, spring or king), 4 (aligned), 3 (widened only) or 1 (missed);
  `RatingCombiner.clampTideEffect` turns that into the star (`tide-lift-plan.md`).
- `BriefingSlotBuilder` separately overrides the slot's verdict to STANDDOWN whenever `tideAligned` is
  false, **including the widened band** (unless the weather had already stood it down), so the slot counts as non-viable in the region roll-up.

Neither test looks at how much water there is. Size matters only after the timing has passed.

## 2. What the modelling showed

A harmonic model of the Tyne (approximate constants, 2026) reproduced both high-water times on the owner's
screenshot within 6 minutes; its ranges are up to about 10% small. It is evidence for the shape of the
rule, **not** for production numbers. That is P0's job.

- **Sunday 27 sunrise is a mid-tide.** High water about 05:27, low about 11:29, sunrise 08:31. Three hours
  from high water the tide's size cancels out: a 2.5 m and a 5.5 m range differ by about 3 cm.
- **The owner's instinct holds nearer high water.** A 5.0 m range stays above a typical high-tide *peak*
  for about 1h35 either side. Of 103 events with that much water, 37 were not counted as aligned.
- **Averaging the water over an hour either side changes nothing**: the same band on all 730 events. Use
  the level at the event.

| St. Mary's, 730 modelled events | Now | §3 rule (pooled sample, floors on) |
|---|---|---|
| Good | 112 | 201 |
| Neutral | 137 | 237 |
| Poor (docked) | 481 | 292 |

Under §3 Sunday sunrise ranks top 56%: neutral, so 4★. The chat figures that preceded this plan (184 / 254 / 292)
ranked sunrises against sunrises and had no floors.

## 3. The rule (as approved)

**Level.** Water height at the event, cosine-interpolated between the stored extremes either side of it.
Both must be real rows, of opposite kinds, no more than 9 hours apart; otherwise there is no level.

**Rank.** Percent of the past 365 days' sunrises and sunsets, pooled, at the same place whose level was at
or above this one (`top N%`). For a place that wants low water: at or below. Fewer than 600 usable
sample events means no rank.

**Good water** (`tideGood`) is the one new fact: `tideAligned` **or** rank at most 25.

| Tide | Test | Tide score | Verdict |
|---|---|---|---|
| Good | `tideGood` | 5 if spring or king, else 4 | weather decides |
| Near miss | not good, but widened-aligned | 3, as today | STANDDOWN, as today |
| Poor | the rest | 1, as today | STANDDOWN, as today |

- **The timing test stays**, so nothing scores lower than today. Test that on the tide score **and the final star**.
- **`RatingCombiner` does not change.** The 5★-sky, near-miss case still gives 4★.
- **No rank**: today's timing rule alone. No tide data: abstain, as now.
- The rank applies to HIGH and to LOW wants. **MID** keeps its timing test. With several wants, any good one is enough. A
  place that wants all three is always good. **A place that wants HIGH and LOW stays on timing**: one of its two ranks
  is always inside 50%, so the test would be far too easy.
- **King and spring stay lunar.** The rank is a *size at this moment* and must never feed the king label
  or the hot topics (`architecture-decisions.md`, "Two tide axes").

**Why 25% and not 60%.** Average minutes each side of high water above each line, St. Mary's, past year:

| Tides | 25% line | 60% line |
|---|---|---|
| Biggest 10% (4.6 m) | 122 | 199 |
| Middle 10% (3.3 m) | 88 | 203 |
| Smallest 10% (1.7 m) | 0 | 221 |

### Decisions

- **D1** — 25% only. The neutral line is dropped, and with it D2 and D3: near misses are scored and stood down as today.
- **D4** — the extra 5★ are accepted.
- **D5** — `tideMatch` moves to water level. For a HIGH or LOW want with a rank: when `tideGood`, the larger of today's
  time figure and `100 − rank`; otherwise `100 − rank`. So 75 or more means good water and less means not. Without a rank, and for MID,
  HIGH + LOW and any-tide places, it stays as it is.
- The plain height is ranked, with no 29-day mean (§7, check 2).

## 4. P0 — the dry run (done; written against the earlier 25% and 60% proposal)

In this section and §7, D1 to D5 mean the original questions: the two lines, neutral costing nothing, neutral not standing a
slot down, more 5★, and the match figure.

**Step 1, owner:** run the export below on the production host. It is one read-only transaction that writes three CSV
files to the current directory: the coastal places and their wants, about 15 months of tide extremes (the 90 days, plus the year each is ranked against), and the
last 90 days' scored sunrise and sunset rows. It contains no user data. Attach the files to the session.

```sql
-- psql, from the directory the files should land in
BEGIN TRANSACTION READ ONLY;
\copy (SELECT l.id, l.name, l.lat, l.lon, r.name AS region, l.enabled, l.tide_lat, l.tide_lng, string_agg(t.tide_type, '|' ORDER BY t.tide_type) AS wants FROM locations l JOIN location_tide_type t ON t.location_id = l.id LEFT JOIN regions r ON r.id = l.region_id GROUP BY l.id, l.name, l.lat, l.lon, r.name, l.enabled, l.tide_lat, l.tide_lng ORDER BY l.id) TO 'tide_places.csv' CSV HEADER
\copy (SELECT location_id, event_time, type, height_metres, fetched_at FROM tide_extreme WHERE event_time >= now() - interval '460 days' ORDER BY location_id, event_time) TO 'tide_extremes.csv' CSV HEADER
\copy (SELECT DISTINCT ON (fe.location_id, fe.target_date, fe.target_type) fe.location_id, fe.target_date, fe.target_type, fe.solar_event_time, fe.forecast_run_at, fe.scored_at, fe.app_build, fe.rating, fe.sky_rating, fe.tide_aligned, fe.tide_state, fe.next_high_tide_time, fe.next_low_tide_time FROM forecast_evaluation fe WHERE fe.target_type IN ('SUNRISE', 'SUNSET') AND fe.target_date >= current_date - 90 AND fe.rating IS NOT NULL AND fe.sky_rating IS NOT NULL AND EXISTS (SELECT 1 FROM location_tide_type t WHERE t.location_id = fe.location_id) ORDER BY fe.location_id, fe.target_date, fe.target_type, fe.forecast_run_at DESC) TO 'tide_scored.csv' CSV HEADER
COMMIT;
```

**Step 2, session:** a throwaway Python script in the scratchpad applies §1 and §3 to the export. It is
analysis, not product code, and is not committed; its results are recorded in §7.

**Trust checks, reported before any result:**

1. **Old rule reproduces production.** Recompute the current star from `sky_rating` for rows scored by a build
   that has the tide clamp (v2.42.5 or later, by `app_build`, else `scored_at` from 2026-11-29) and compare with the
   stored `rating`. Below 98% agreement (bluebell places left out), stop and explain the difference first.
   Tide refreshes replace stored extremes, so a row may have been scored on older tides: split mismatches into
   "the tide moved" (the row's own `tide_aligned` or tide times differ from the recomputed ones) and "the rule is wrong".
   Rows with no `sky_rating` are not exported, so the report covers batch-scored slots only.
2. **Heights share a zero.** WorldTides rows carry no datum, and ten places changed tide source in the
   autumn (`tide-source-integrity-plan.md`; borrowed points differ by up to 0.05 m). A range is immune to
   a step; a height rank is not. For each place compare monthly mean level with the same month's step at
   its neighbours, and flag any excess over 0.10 m. If a flagged step moves bands, the rule must rank
   height above a rolling 29-day mean instead, and P0 is re-run that way.
3. **Coverage.** Places with fewer than 600 usable sample events, by name: they would keep today's rule.

**The report:**

- Per place: good / neutral / poor over the past year, now and under §3.
- Every scored slot of the last 90 days whose star would move, old → new, with date, event, time from
  high or low water, level and rank. The 5★ gains (D4) and 5★-sky changes (D2) are listed separately.
- How many missed-tide slots become neutral or good, by region: the upper bound on lifted stand-downs (D3).
- The totals at 20 / 25 / 30% × 50 / 55 / 60 / 65%, so D1 is chosen from a table.
- St. Mary's, 24 to 29 December, by name.
- Low-water places on their own, because the mirror rule has not been modelled at all.

**Gate: the owner reads the report and settles D1 to D5, or stops here.**

## 5. Build

One PR per phase, each from updated `main`, built by Sonnet and reviewed per `CLAUDE.md`. P1 to P3 must
ship in the **same release**: between them the star, the verdict and the words would disagree.

**P1 — the level and the rank (no behaviour change).** A pure level-and-rank class and a component holding each place's year
sample in a `DayScopedMemo`, evicted through `TideService.onTideExtremesChanged`. One extremes query per place per day,
never per slot; injected `Clock`. Reuse `TideCurveCalculator`'s interpolation formula, not its synthetic gap-filling points.
`TideDerivation` gains `tideGood` and the nullable rank; nothing reads them yet. Tests: cosine midpoint; the 9-hour gap; missing
neighbour; 599 and 600 samples; ranks 25 and just over; LOW mirror; each want set; a clock-change day; eviction.

**P2 — star, verdict and served facts.** `TideContext` carries `tideGood`; `TideVisitor` scores from it and its clauses stop
claiming a time; `BriefingSlotBuilder` stands down on not good. `tideMatch` per D5. `tideGood` is served beside `tideAligned`,
which **keeps its timing meaning**. Like `tideAligned` it is a Pro fact, nulled for Lite. Regenerate `CachePayloadGoldenMasterTest`
only if its fixtures really change. No prompt change, no migration. Stored ratings move when a slot is next evaluated.

| Backend reader | Change |
|---|---|
| `tideFitPhrase` (`TideWording`), `tideShortfall` (`BriefingSlotTideFacts`) | no "wants …" miss and no shortfall when good |
| `ForceEvalHeadlineSelector`, Ask (`AskPickOrder`, `LookUpPlaceTool`, prompt text) | read `tideGood` |
| `AskThreadContext`, `StubSpotsScript` | "not the water it wants" only when not good |
| Flags "Tide aligned" / "Tide not aligned" | aligned stays timing; not aligned only when not good. `BriefingRoleShaper.MATCH_FLAGS` strips exact strings: any reworded flag is added there |

**P3 — the client.**

| Reader | Change |
|---|---|
| `placeCard.starBreakdown` | keyed off `tideGood`; good but not on the light keeps "the tide it wants +1" |
| Map dim, chip and tier (`mapTideFit.tierOf`), label tiebreak (`mapLabels.js`) | match is `tideGood`; good off the light needs a heading that does not say it lands on the light |
| `bestReachLine` | its tide mark follows `tideGood`; its words must not name a state the water is not in |

P3 gets the UI review cadence and screenshots. Each phase updates the reference docs it touches
(`ratings-stores.md`, `map-tab.md`, `api-endpoints.md`, `architecture-decisions.md`). Check the public guide for a sentence that states the old rule,
under `website-editorial-guide.md`.

**Untouched:** hot topics, tide runs, Coming up, `tideOnTheLight`, surge.

**Rollback:** revert P2 and P3; there is no data to unwind, and ratings return as slots are re-evaluated.

## 6. Risks

| Risk | Answer |
|---|---|
| A height step in the stored rows skews the rank | P0 check 2; the 29-day-mean fallback |
| Stars inflate | P0 listed every rise; with the 25% line only, 40 of 4,711 move |
| "Good" is judged on water alone, but access differs (St. Mary's causeway) | Out of scope; the wants stay the owner's setting |
| Ranking against sunrises and sunsets favours whichever light gets the high water | Intended: the question is whether this is good water for a shoot here |

## 7. Results (P0 run 2026-12-25)

61 coastal places; 4,711 batch-scored slots, 4 October to 27 December 2026. "Now" is today's rule recomputed for
every slot, so rows scored before the November clamp are compared fairly.

**Trust checks**

1. **Passed.** Today's rule reproduces the stored star on 1,512 of 1,512 rows scored since the clamp.
2. **Flagged, then measured as harmless.** Eleven places drift over 0.10 m against the roster (the ten that changed tide source, up to
   0.175 m, and Seaton Sluice, 0.115 m). Ranking above a 29-day mean instead changes the band on 1.1% of their events
   (1.9% at the other places) and 2 of their 823 stars. §4 says any moved band forces the fallback; at this
   size it is not worth it, and the mean would also erase real seasonal water. **Recommendation: keep the plain height.**
3. **Passed.** 706 to 727 usable sample events at every place.

**Who it affects.** 16 places want any tide and one wants MID only: unchanged. Good / neutral / poor, past year:

| Wants | Places | Now | New |
|---|---|---|---|
| HIGH | 22 | 15 / 17 / 68% | 27 / 32 / 41% |
| LOW | 5 | 11 / 13 / 76% | 25 / 33 / 41% |
| LOW + MID | 13 | 38 / 38 / 24% | 52 / 24 / 24% |
| HIGH + MID | 4 | 41 / 41 / 18% | 52 / 29 / 18% |

**Stars.** 395 of 4,711 move (8.4%), all up, none down: 2★ to 3★ 282, 3★ to 4★ 94, 4★ to 5★ 16, 3★ to 5★ 3. The
mean goes from 2.44 to 2.52. By want: HIGH 305, LOW 77, LOW + MID 13, HIGH + MID 0.

**The lines (D1).** 20, 25 and 30% give the same stars, because the slots that gain a fifth star all ranked in the top 15%.
The neutral line does the work:

| Neutral line | Stars that move | Poor, past year |
|---|---|---|
| 50% | 247 | 40% |
| 55% | 326 | 37% |
| 60% | 395 | 34% |
| 65% | 445 | 31% |

"Poor" here covers the 44 places whose wants the rank can change.

**D2.** No slot in the period had a 5★ sky, so it has no measured effect.

**D3.** Of 2,585 slots with a missed tide, 1,478 (57%) would no longer be stood down for it: 794 are near misses today, 684 newly
better than poor. An upper bound: the weather may stand some down anyway.

**D4.** 5★ goes from 56 to 75. All 19 are **low-water** places at sunrise in a spring or king tide: 10 on 26 October,
2 on 8 November, 7 on 24 December. Three jump two stars (3★ to 5★): Boggle Hole, Seaham Chemical Beach and Shippersea Bay.

**St. Mary's.** 17 of 99 scored slots move, each by one star. This run, on real tides:

| Event | High water off by | Level rank | Now | New |
|---|---|---|---|---|
| Thu 24 sunrise | 5h32 | top 98% | poor | poor |
| Thu 24 sunset | 22 min | top 1% | good | good |
| Fri 25 sunrise | 4h41 | top 92% | poor | poor |
| Fri 25 sunset | 23 min | top 1% | good | good |
| Sat 26 sunrise | 3h51 | top 72% | poor | poor |
| Sat 26 sunset | 1h09 | top 4% | neutral | good |
| **Sun 27 sunrise** | 3h02 | **top 50%** | poor, 3★ | **neutral, 4★** |
| Sun 27 sunset | 1h56 | top 17% | neutral | good |
| Mon 28 sunrise | 2h12 | top 33% | poor | neutral |
| Mon 28 sunset | 2h43 | top 42% | poor | neutral |
| Tue 29 sunrise | 1h20 | top 19% | neutral | good |
| Tue 29 sunset | 3h33 | top 58% | poor | neutral |

**With the 25% line only (as approved).** 40 of 4,711 stars move, all up: 2★ to 3★ 18, 3★ to 4★ 3, 4★ to 5★ 16, 3★ to 5★ 3.
436 slots are no longer stood down for the tide (41 poor and 395 near misses). Sunday 27 sunrise stays 3★: it is a mid-tide.

**What this does not show.** It shows which stars move, not whether the new star is the better one. Only photographs
from those mornings, or outcome ratings, can say that.
