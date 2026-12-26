# Plan: should storm surge and big seas move the coastal star?

**Status: dry run done 2026-12-26. Recommendation: do not build; awaiting the owner's decision.** Follows
`tide-water-level-plan.md`, which is built and scores the astronomical tide only.

The owner's question: should storm surge and big seas be part of the coastal score, not only shown beside it?

## 1. Today

- **Tide** moves the star: `TideVisitor` gives 5, 4, 3 or 1, and `RatingCombiner.clampTideEffect` keeps the result within
  one star of the **sky**, above it only when the sky is 4★ or better.
- **Surge moves no star.** `CoastalPromptBuilder` tells Claude to score the sky "exactly as inland" and to treat surge as
  foreground and safety. The stored figure is for the next high tide after the event, not for the light.
- **Big seas moves no star.** `BigSeasRule` (waves of 3 m or more, period of 8 s or more, within 60° of the way the structure
  faces) puts chips on the map for seven structures.

## 2. The rules tested

- **Surge:** add the surge at the event to the tide height, then rank it against the past year of tide-only levels, as the tide
  does now. More water helps a high-water place and hurts a low-water one.
- **Big sea:** at the seven structures, a qualifying sea at the light scores the water 5, as a spring tide does, tested both with
  and without the event being within 90 minutes of high water.

## 3. Results

**Data.** The tide dry run's export: 4,711 scored slots at 61 places, 4 October to 27 December 2026, with the tide rule as
shipped. Hourly pressure, wind and waves came from Open-Meteo's archives at each place's coordinates; wind and
pressure went through `StormSurgeService`'s formula with the V60 and V138 parameters. Analysis script not committed.

**Big seas: no star moves.**

| Waves at least | Slots with a big sea at the light, any tide | Within 90 min of high water | Stars moved |
|---|---|---|---|
| 2.0 m | 9 | 3 | 0 |
| 2.5 m | 3 | 1 | 0 |
| 3.0 m (today's rule) | 2 | 1 | 0 |
| 3.5 m | 0 | 0 | 0 |

These are of the 641 scored slots at the seven structures. Every one of the nine had a 2★ or 3★ sky, so there was nothing to lift.
Across the past year, all seven together had 56 sunrises or sunsets with a big sea at 3.0 m, 23 of them within 90 minutes of
high water: about three a year for each structure, before asking for a good sky.

**Surge: 11 stars of 4,711 move, and more go down than up.**

- Four go up, all 2★ to 3★. Seven go down: five 3★ to 2★, and two 4★ to 3★, at low-water places (Sandsend, Boggle Hole).
- The middle half of surges is between -0.12 m and +0.09 m; the largest was 0.42 m. It passed 0.3 m on five dates.
- Doubling the uncalibrated wind factor (0.5 to 1.0) moves the same number of stars.
- The formula has never been compared with measured water; the weekly gauge check covers the astronomical tide only.

**Limits.** One autumn, and a calm one for these structures. Slots stood down before scoring are not in the export. The archives
are close to the forecast made on the day, so this shows how often, not how early it would have been known.

## 4. Recommendation

**Leave both as they are: facts beside the star, not part of it.** Big seas is a reason to go in its own right, and the chip
says so without waiting for a good sky. A lift would add a migration, a second path to the star, warning rules and
safety wording for nothing this autumn. Surge would move about one star in 400, mostly down, on an untested formula.

**Look again if** a stormier season gives several big seas at the light under a 4★ sky, or the surge
formula is checked against tide gauges and found good.

## 5. If it is ever built

Found in review, and easy to get wrong:

- **The cap is measured from the sky, not from today's star.** A missed tide under a 4★ sky is 3★; a big sea scoring 5 would
  make it 5★, a two-star jump. The owner should choose that knowingly.
- **One water score, never a second visitor.** The cap applies only to exactly one sky and one water score, and would switch off
  without warning.
- **Safety words go to every role.** The star moves for Lite readers too, so "watch from high ground, not the pier" cannot be
  Pro only. A surface that cannot show it does not show the lift.
- **Warnings change after scoring.** A Met Office wind warning issued later must be able to withdraw the lift.
- **Seaham North Pier wants the tide off its rocks**, so a big sea at high water is a different picture from the one its tide
  settings describe. That needs deciding first.
- King and spring stay lunar. Surge and waves never feed those labels, and the sky prompt does not change.
