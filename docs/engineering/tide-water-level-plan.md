# Plan: rate the water at the light, not the time of high water

**Status: P0 (the dry run) DONE 2026-12-25, results in §7; no rating has changed. P1 to P3 wait for the owner's
answers to D1 to D5.**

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

## 3. The rule

**Level.** Water height at the event, cosine-interpolated between the stored extremes either side of it.
Both must be real rows, of opposite kinds, no more than 9 hours apart; otherwise there is no level.

**Rank.** Percent of the past 365 days' sunrises and sunsets, pooled, at the same place whose level was at
or above this one (`top N%`). For a place that wants low water: at or below. Fewer than 600 usable
sample events means no rank.

**Band.**

| Band | High- or low-water place | Tide score | Effect on the star | Verdict |
|---|---|---|---|---|
| GOOD | top 25%, or aligned today | 5 if spring or king, else 4 | as today | weather decides |
| NEUTRAL | top 60%, or widened today | 3 | **none: the star is the sky's star** | weather decides |
| POOR | the rest | 1 | at most −1, as today | STANDDOWN, as today |

- **The timing tests stay as floors**, so no slot can score lower than it does now. That is the invariant
  to test, on the tide score **and on the final star**, bluebell places included.
- **No rank** (thin history, missing extremes): today's timing rule alone. No tide data: abstain, as now.
- **MID** keeps its timing test. A place with several wants takes the best band any of them earns. A place
  that wants all three stays GOOD. **A place that wants both HIGH and LOW stays on timing**: its two ranks add up
  to at least 100%, so one is always inside 60% and it could never be POOR.
- **King and spring stay lunar.** The rank is a *size at this moment* and must never feed the king label
  or the hot topics (`architecture-decisions.md`, "Two tide axes").

### Decisions for the owner

- **D1 — the lines, 25% and 60%.** Provisional. By definition 60% leaves up to 40% of events docked, so
  P0 prints the alternatives beside it.
- **D2 — neutral costs nothing.** Today a neutral tide turns a 5★ sky into 4★ (the 5 and 3 row of
  `tide-lift-plan.md` §2). "Neutral" should mean neutral, so this plan makes it 5★.
  Other skies are unaffected. It applies only to a sky + tide pair, inside `clampTideEffect`: the tide must stay a
  peer elsewhere, or an open-fell bluebell place could lose a star. **This reverses part of an approved rule, so it needs a yes.**
- **D3 — neutral no longer stands a slot down.** Otherwise a 4★ place would still count against its
  region. More coastal regions will read Maybe or Worth it. P0 can give only an upper bound, because the
  weather verdict underneath a tide stand-down is not stored.
- **D4 — more 5★.** A spring or king tide 90 minutes from the light can now lift a 4★ sky to 5★. P0 lists
  every one.
- **D5 — the "tide match" figure.** The place card also shows a 0 to 100 match based on time alone, zero at 186
  minutes. A tide two hours away reads 52, possibly beside a GOOD band. Recommendation: re-base it on the rank in P3,
  so the card has one opinion.

## 4. P0 — the dry run (no production code, no deploy, no Claude spend)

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

## 5. Build (only after the gate)

One PR per phase, each from updated `main`, built by Sonnet and reviewed per `CLAUDE.md`. P1 to P3 must
ship in the **same release**: between them the star, the verdict and the words would disagree.

**P1 — the level and the rank (no behaviour change).** A pure `TideLevelRank` (level, rank, band; injected
`Clock`) and a per-place year sample held in a `DayScopedMemo`, evicted through
`TideService.onTideExtremesChanged`. One extremes query per place per day, never per slot. Reuse
`TideCurveCalculator`'s interpolation, but not its synthetic gap-filling points. `TideDerivation` gains
the band. Tests: cosine midpoint; the 9-hour gap; missing neighbour; 599 and 600 samples; rank edges at
25 and 60; LOW mirror; multi-want; a clock-change day; fixtures taken from P0's output.

**P2 — star and verdict.** `TideContext` carries the band; `TideVisitor` scores from it and its clauses
stop claiming a time; `RatingCombiner` leaves the sky's star alone at tide score 3 (D2);
`BriefingSlotBuilder` stands down on POOR only (D3). Tests: the full sky × band table; the never-lower
invariant across a generated year; regenerate `CachePayloadGoldenMasterTest` deliberately. No prompt
change, no migration. Stored ratings are not rewritten; each slot moves when it is next evaluated.

**P3 — the words and the other readers.** Serve `tideBand` beside `tideAligned`, which **keeps its
timing meaning**: "tide on the light" must stay true when it is printed. `tideBand` is a Pro field:
`BriefingRoleShaper` and the Lite wire null it.

| Reader | Change |
|---|---|
| `placeCard.starBreakdown` | `+1` and `−1` key off the band; "tide badly timed −1" becomes "tide too low −1" or "too high" from the served `tideShortfall`, and "wrong water −1" when that is null; new "the water it wants +1" when good but not on the light |
| `tideFitPhrase` (`TideWording`) and `tideShortfall` (`BriefingSlotTideFacts`) | both open a "wants high water" miss whenever `tideAligned` is false, so a GOOD place would contradict itself: no miss and no shortfall unless POOR |
| `tideMatch` (`TideFactDeriver`, `PlaceScores.jsx`) | per D5 |
| Map dim, chip and tier (`mapTideFit.tierOf`) | miss only on POOR; GOOD off the light needs its own heading |
| Ask (`AskPickOrder`, `LookUpPlaceTool`, prompts), the map label tiebreak (`mapLabels.js`), `ForceEvalHeadlineSelector` | order by band, then by `tideAligned` |
| `AskThreadContext`, `StubSpotsScript` | "not the water it wants" only on POOR |
| `bestReachLine` | draws a tide mark, does not rank by it: the mark follows GOOD, and its words must not name a state the water is not in |
| Flags "Tide aligned" / "Tide not aligned" | aligned stays timing; not aligned only on POOR. `BriefingRoleShaper.MATCH_FLAGS` strips exact strings, so any reworded flag is added there |

P3 is a UI change, so it gets the UI review cadence and screenshots. Update `ratings-stores.md`,
`map-tab.md`, `api-endpoints.md` and `architecture-decisions.md`, and add a superseded note to
`tide-lift-plan.md`. Check the public guide for a sentence that states the old rule, under
`website-editorial-guide.md`.

**Untouched:** hot topics, tide runs, Coming up, `tideOnTheLight`, surge.

**Rollback:** revert P2 and P3; there is no data to unwind, and ratings return as slots are re-evaluated.

## 6. Risks

| Risk | Answer |
|---|---|
| A height step in the stored rows skews the rank | P0 check 2; the 29-day-mean fallback |
| Stars inflate | The never-lower floor means they can only rise, so P0 lists every rise before anything is built |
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

**What this does not show.** It shows which stars move, not whether the new star is the better one. Only photographs
from those mornings, or outcome ratings, can say that.
