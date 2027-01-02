# Evidence published on the website

Every result, chart or capture on the public site that reports what PhotoCast's own checks found is listed here:
where it came from, when, and what it does and doesn't show. Add an entry before anything new is published
(see `website-editorial-guide.md`, "Forecast verification is part of the identity"). When a result is updated,
replace the entry rather than adding a second one.

## Behind the forecast: "Could PhotoCast look further ahead?" (`landing/how-its-built.html#how-far-ahead`)

**What it shows.**
- The average absolute difference in low cloud at sunrise and sunset, past forecast against ERA5, by days ahead. In
  percentage points for days 0 to 6: 25.5, 25.7, 24.4, 24.9, 29.3, 30.8, 33.6. A forecast for another day in the same
  month (same viewpoint and event) differs by 42.0. A recorded measurement, no longer
  shown on the page (removed 2027-01-01 at the owner's request: it needed explaining and added little).
- The step from day 3 to day 4 is +4.4 (95% +1.8 to +6.7). The steps within days 0 to 3 all straddle zero.
- "What I hadn't expected was that even a single word would be wrong most of the time. By the final forecast on the day,
  only 309 of 762 hints still held. Of the 308 that originally said 'promising', just 89 held." The early-look check's screen-level
  answers for days 4 to 6, sunrise and sunset added. "Held" means the same word came out on outcome A, the page's "final
  forecast on the day". "The standard I'd set beforehand" is the pass mark in `early-look-check-plan.md` section 5.

  | Word | Shown | Held on the final forecast | Held on ERA5 |
  |---|---|---|---|
  | Promising | 308 | 89 | 126 |
  | Unclear | 314 | 153 | 110 |
  | Grim | 140 | 67 | 74 |
  | Overall | 762 | 309 | 310 |

- The page says "poor" for the check's "Grim".
- The hint held no more often against ERA5 (310 of 762).
- These counts are forecast answers, not events: one sunrise or sunset counts at up to three leads. The 308 and 89
  "Promising" answers cover 254 and 73 distinct sunrises or sunsets.
- Supporting the FAQ's "A forecast can still change as the day gets closer" (not a sentence on this page):
  `vs_same_day` in `by-day.json`. In
  percentage points for days 0 to 6: 18.9, 21.5, 27.0, 29.1, 32.7, 35.4, 37.0 (day 0 is the 00 UTC run against the
  same-day forecast).
- The different-day figure of 42: `reference_vs_era5` in `by-day.json`. A recorded measurement, no longer shown on the
  page (removed 2027-01-01 at the owner's request: it needed explaining and added little).

**Source.** `scripts/measurements/early-look/leads.py` over the archived Open-Meteo runs of the check in
`early-look-check-plan.md`: 127 runs (every second day from 2026-04-02), 20 viewpoints in four northern England
regions, both events, target dates 2026-04-02 to 2026-12-24. 131 runs were planned; 4 were not in the archive
(11 June, 21 September, 1 October and 6 December). Its output is `evidence/forecast-by-day-2026-12-31/by-day.json`.
The 309 and 762 and the per-word table are the `hint` block of `by-day.json`. The 308 and 89 also appear in
`check-results.json` in the same folder (`score.py`'s results, run 2026-12-31). The plan for this page is
`forecast-horizon-story-plan.md`.

**"The recorded weather" on the page** is ERA5, a reconstruction built afterwards from observations and a weather model. The
graph is headed "How far the low-cloud forecast was from the recorded weather, on average". The caption's "60% low cloud
was forecast, but the recorded weather shows 35%" is a worked example of a gap of 25, not a measured case.

**The graph.** Two drawings of the same data (a wide one and a phone one; `docs/design/forecast-horizon/`): a path whose
height is the `vs_era5` gap on a zero-based axis, through each of the seven values (26, 26, 24, 25, 29, 31, 34 printed),
solid for days 0 to 3 and dotted and hatched beyond. A dashed line for the different-day figure (41.97, printed 42)
was removed on 2027-01-01 at the owner's request: it needed explaining and added little. The curve between the points
is smoothing only. The photographer is illustration, not a measurement. `landingForecastHorizon.test.js` pins the numbers and heights to `by-day.json`.

**The sample.** The page prints, in the paragraph introducing the comparison, that it covers 20 viewpoints across
northern England. These are on record here but no longer printed on the page (the closing note was removed 2027-01-01 at
the owner's request): 127 archived forecasts, taken every second day; target dates 2 April to 24 December 2026; sunrise
and sunset, but not January to March; and that the recorded weather is partly an estimate too, so not all of the gap is
necessarily a mistake in the forecast.

**What it does not show.**
- How accurate PhotoCast's ratings are. Ratings themselves were not tested, only the weather forecast they start from.
- January to March, which the archive does not contain.
- Anything about settled days only: PhotoCast rates days two and three only when the weather is settled, and these
  figures cover every day.
- A pre-registered result. The by-day comparison is exploratory, worked out after the pre-set check.
- Ground truth. ERA5 is a coarse reconstruction of the weather, so part of the difference on every day is between two
  estimates.
- An independent test of the 308 and 89: they compare against the same-day forecast, which comes from the same model
  family as the early one.
- A steady forecast bias. The forecast's average low cloud falls between one and two days ahead (48.9 to 41.4) while
  ERA5 stays at 43 to 44, so its offset changes from +5.5 to -2.3 points. The cause is not confirmed (possibly a change
  of weather model within `best_match`). Correlation with ERA5 is also flat to three days ahead and then falls (.584,
  .565, .568, .558, .422, .380, .306 for days 0 to 6), so the finding does not rest on the average gap alone. These
  offset and correlation figures come from the review's independent recalculation, not from `leads.py`.

## Behind the forecast: "A second opinion on low cloud" (`landing/how-its-built.html#second-opinion`)

**What it shows.**
- 43 test days, 15 November to 27 December 2026 (`low-cloud-blend-plan.md` §3: test days from 15 November, 43 of
  them to 27 December), and 55 airports' reports at sunrise and sunset.
- 859 "newly let through": the Met Office forecast alone was over the 60% rule and the four-model blend was not.
  The blend was right on 582 and the Met Office on 277. "About one in three of those second opinions was wrong" is
  277 of 859, and is about this direction only.
- 786 "newly stood down": the blend alone was over the rule. The blend was right on 494, across the same 55
  airports. Near our own places (10 airports) the figure was 54%; that was noticed after the result, so it is a
  lead and not a finding (`low-cloud-blend-at-our-places-plan.md` §11).

**Source.** `scripts/low-cloud-blend/data-cone/result.md`, "Flips";
`low-cloud-blend-at-our-places-plan.md` §10. `landingSecondOpinion.test.js` pins 859, 582, 494, 786, 55 and 43 to
that file.

**What the counts are.**
- 859 and 786 count looks, not distinct sunrises or sunsets: one event can count at each look made for it.
- The viewpoints are made up, each 113 km from its airport so that the middle horizon point lands on it. These are
  not PhotoCast's places.
- The truth is broken or overcast cloud below 1,500 m, or fog, at the airport. "Right" means that the forecast was
  right about low cloud being there or not. It says nothing about stars or colour.
- The flips are counted under the plain 60% rule, without the thin-strip exemption the app also applies.
- The test days are the ones the blend had already passed on directly over the airports, so this shows that the gain
  survives the app's geometry, not that it repeats on fresh days.

**Why airports and not ERA5.** ERA5 is ECMWF's model, and ECMWF is one of the four (`low-cloud-blend-plan.md` §2).

**What the app does.**
- Only the let-through half is shipped. The 17% fewer wrong calls counts both directions, so it is not used.
- Rain or poor visibility can still rule a place out.
- Where the four forecasts are unavailable, the single forecast decides alone; the page's "where all four are
  available" covers this. That is any point read south of 50°N, in the south-east corner or from 1.6°E
  (`low-cloud-blend-rescue-plan.md` §2), which means many east coast sunrises (they look up to 226 km out over the
  North Sea), not only the far south, and also a missing model.

**Switched on** 1 January 2027 (v2.48.1).

**To update.**
- January's weather scores both halves, with marks fixed beforehand (`low-cloud-blend-fresh-days-plan.md` §3).
  After 30 January 2027 the last paragraph ("I'm checking it again on January's weather") must be replaced with the
  result, whichever way it goes, and the paragraph on leaving ruling out aside re-read against it.
- If the second opinion is switched off, rewrite the last three paragraphs.

## Behind the forecast: "From the field to the forecast" (`landing/how-its-built.html#field-to-forecast`)

**What it shows.**
- The Sky Eval fixture `steel-rigg-24oct-worth-going`.
- Rated by Sonnet 5.5 in the four scheduled weekly runs of 3, 10, 17 and 24 November 2026: 8 assessments a run,
  32 in all, every one 4 stars.
- The chart plots those four runs.

**Provenance of the case.**
- The inputs are production's stored request for `forecast_evaluation` id 119939: Sonnet 5.5, batch near-term run of
  2026-10-24 02:44 UTC, for the Steel Rigg & Winshield Crags sunrise at 06:56 UTC.
- `SteelRiggPromptFidelityTest` and `SkyRatingEvalPortedFixtureFidelityTest` pin the fixture to that text.
- Production rated it 4★ on all four runs that night.
- The owner was there, photographed it (`landing/field-steel-rigg.webp`, also on the home page) and rated it
  "a solid 4", which is the expected rating.
- The fixture joined the Sky Eval on 2026-11-02 (#1605); it was a prompt regression case from 2026-10-24 (#1336).

**Source of the results.** These are the owner's production captures of 2026-11-29, kept in
`evidence/sky-eval-2026-11-29/`.

The Fixtures grid (`fixtures-grid-sonnet-5-5.webp`, cropped to the panel) shows Sonnet 5.5's last 7 runs with
Steel Rigg's history open:
- The last four columns are the scheduled weekly runs, with no "·m" mark.
- Each column starts a new version (gold lines).
- No cell shows a miss count or a failed call (×).
- Every case's "Last 4" reads 100%.

The Runs tab (`run-2026-11-03.png`, `-10`, `-17`, `-24`) has one capture per WEEKLY session, all Tuesdays at
03:00 UTC. In every one, the Sonnet 5.5 row shows `10×8`, 100% in band, 0 / 0 below and above, status Done, and
no error line:

| Date | Version | Sonnet 5.5 run |
|---|---|---|
| 3 Nov | `f09f769` | #65 |
| 10 Nov | `9427d77` | #68 |
| 17 Nov | `72dddd1` | #71 |
| 24 Nov | `1118989` | #74 |

Each version's commit is a release promotion: v2.36.5, v2.39.6, v2.39.10 and v2.41.1. These are four different
releases, not consecutive ones (about 20 releases fall between them), so the page says "four different versions".

Why that adds up to 32 of 32:
- A failed or unreadable call counts as an attempted non-pass (`SkyRatingEvalService.Aggregate.recordFailure`).
  So 100% of 10×8 means all 80 assessments in each run were within range, and Steel Rigg's 8 each week were all 4.
- That is **32 of 32 for Steel Rigg**, and 32 of 32 for each of the other nine cases, which is the table's "All
  within range".

The same captures show other models' results for context only; the page doesn't publish them. In the four runs:
- Haiku 4.5 was in band 96.3%, 91.3%, 98.8% and 100%.
- Haiku 5.5 was in band 90%, 90%, 86.3% and 90%.

**What it does not show.**
- Live forecast accuracy.
- How other models rated the case.
- Which of the night's four forecast runs the home page's two forecast screenshots come from (they are genuine, but
  not necessarily run 119939).

## Behind the forecast: the ten-case table (`landing/how-its-built.html#more-than-colour`)

**What it shows.**
- Every Sky Eval fixture (all ten, not a selection) in plain English.
- For each: its expected rating range from `SkyRatingEvalFixtures`, and how the day turned out as recorded in the
  fixture or regression-test documentation.
- Sonnet 5.5's result over the same four weekly runs: "All within range". The source is the same capture, where
  every fixture shows 100% in "Last 4" with no misses or failed calls.

**Where each real day's inputs came from** (reviewed 2026-11-29). The page says "for five of them, the check uses
exactly the forecast PhotoCast received at the time" (10 Mar, 7 Apr, Low Hauxley, Steel Rigg and Copt Hill 2 Dec). For the other
four (5, 11 and 15 March and the horizon strip, all from March) it says "I can't show that every figure is what PhotoCast received: some were put together afterwards
to match the day":

| Case | Source of the inputs |
|---|---|
| 10 Mar | Production `forecast_evaluation` record |
| 11 Mar | The 13:45 forecast production rated 4★, plus approaching-cloud figures (solar trend, upwind sample) added in `46fcd2932` on 2026-03-12, after the event, when that feature was built |
| 7 Apr | Production record id 3284 (Haiku, generated 6 Apr 20:45 UTC) |
| Low Hauxley | Production record id 86677 |
| Steel Rigg | Production record id 119939 |
| Copt Hill 2 Dec | Production record id 199369 (Sonnet 5.5, batch near-term run of 2026-12-02 13:23 UTC); not yet in a weekly check |
| 5 Mar | Built in `2ec0e791b` by `generate-regression-fixture.sh`, which pulls Open-Meteo `past_days` data after the event, so not PhotoCast's own forecast |
| Horizon strip | Hand-written round figures in `310c1ceff` (2026-03-19), the commit that introduced the 226 km far sample, which production could not have sent before |
| 15 Mar | Source not recorded (`5f70e7d8e`) |

The St Mary's 10 March observed rating was revised by the owner from 3★ to 4★
on 2026-03-12 (`46fcd2932`); the page uses 4★.

**Other models.** The page says the far-term model (Haiku 4.5, which rates days two and three) "stayed within range
on between 91% and 100% of its assessments" in the same four runs: 96.3%, 91.3%, 98.8% and 100%, from the same
Runs captures.

**Re-check when the Models screen changes.** "Sonnet 5.5, the AI model that rates the forecasts for today and
tomorrow" and "the model that rates the forecasts two and three days ahead" come from the database
`model_selection` rows (Near-Term and Far-Term lanes). If those change, the page's wording changes with them.

**Known caveats, stated on the page.**
- Two ranges (11 and 15 March) allow 3 stars although the evenings were worse. This is by design since the
  2026-08-18 veto demotion (`veto-demotion-plan.md`).
- ⚠️ The "horizon strip" case (`copt-hill-16mar-horizon-strip`) is named 16 March, but its data and its original
  2026-03-19 regression test give an event time of 18 March 18:11. Its inputs are round figures, and it was not
  stated to come from a production record, unlike the other real days. The page shows it as "March 2026" until the
  owner confirms the date and where the figures came from.

## The engineering behind PhotoCast: the Sky Eval chart (`landing/engineering.html#testing`)

**What it shows.** The Operations view's Sky Eval chart, "Ratings within expected ranges", as the owner captured it
in production on 2026-11-30, after v2.43.0 (`b14c`, which carries the #2019 rename) was deployed. Published as
`landing/engineering-sky-eval-chart.webp`, converted without cropping from the original, which is kept with a
Haiku 4.5 Fixtures capture in `evidence/sky-eval-2026-11-30/`. It sits beside the "Testing the model, not just the
code" bullet.

**Checked before publishing.** The capture is the chart panel only: no browser chrome, account, controls beyond the
chart's own model chips, costs or configuration. The version labels are short release-commit hashes, already public.

**Consistent with the other evidence.** Sonnet 5.5 at 100% and Haiku 4.5 at 96.3%, 91.3%, 98.8% and 100% across the
four weekly runs of November match the Runs captures of 2026-11-29. The Haiku 4.5 Fixtures capture shows every one of
its misses in those runs (3, 7, 1, 0) is on the constructed `far-corridor-blanket-canvas` case, all rated above range.

**What it does not show.** Live forecast accuracy. The caption says so.
