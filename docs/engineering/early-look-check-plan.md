# Early look: do days 5 to 7 carry a usable signal?

**Status: run 2026-12-31. Neither word passed, so Early look is shelved (owner). Result at the end of §8.** The plan was
written before any T+4 to T+6 cloud value was scored. Measurement only: no app change, no
Anthropic spend, no production access. Screen design: `docs/design/early-look/BRIEF.md` and the Claude Design handoff.
The rules (§3) and pass mark (§5) are fixed here. A change after this point is dated in §8 with its reason; none may be
made after the scoring script has printed a result.

## 1. Question
Early look would show, for T+4 to T+6, one of **Promising / Unclear / Grim** per sunrise and sunset. The owner's framing
(2026-12-31): it is **only a heads-up to the user**. So it may be wrong often, but it must beat knowing the time of year,
and it must rarely point the wrong way.

## 2. Data (Open-Meteo, free tier)
| Role | API | Request |
|---|---|---|
| Early forecast | `single-runs-api`, `models=best_match` | the 00 UTC run of every **second** day from 2026-04-02, `forecast_days=7`; use days +4, +5, +6 |
| Outcome A, "same-day forecast" | `historical-forecast-api`, best match | 2026-04-02 to the last target date |
| Outcome B, ERA5 | `archive-api`, `models=era5` | same dates; about six days behind |

Last run: the latest whose T+6 date has ERA5. Hourly low, mid and high cloud, precipitation, visibility, humidity (no
visibility or humidity in ERA5). Every second day because neighbouring days share weather, and it halves the calls.
Budget: about 6,000 weighted calls, paced under 450 a minute, hard stop at 7,500. Measured 2026-12-31: these three hosts
share one per-minute counter and the live forecast API has its own. The daily counters were not visible.
Raw responses are cached outside the repo; a rerun fetches nothing already held.

**Points: five per region**, public viewpoints spread over the area, plus for each region and event one point 113 km
toward the sun from the region's mean position, snapped to 0.25 degrees. For the early forecast its azimuth is that of
the T+5 date; for outcomes, that of the target date. Production samples about 60 places a region with a sunward point
each; this is a coarse stand-in.

- Northumberland & Tyneside: Bamburgh 55.609,-1.709; Dunstanburgh 55.489,-1.594; Sycamore Gap 55.003,-2.374;
  Kielder 55.233,-2.598; Tynemouth 55.018,-1.419
- North York Moors & Coast: Whitby 54.488,-0.607; Saltburn 54.585,-0.974; Roseberry Topping 54.505,-1.107;
  Sutton Bank 54.238,-1.212; Ravenscar 54.399,-0.490
- The Lake District: Derwentwater 54.577,-3.145; Wastwater 54.443,-3.301; Ullswater 54.575,-2.880;
  Langdale 54.447,-3.080; Coniston 54.350,-3.075
- The Yorkshire Dales: Malham 54.073,-2.158; Ribblehead 54.210,-2.370; Aysgarth 54.293,-1.985; Reeth 54.390,-1.943;
  Bolton Abbey 53.984,-1.888

## 3. Rules (fixed)
**Point verdict:** the briefing's chain as in `BriefingSlotBuilder.judge` and `BriefingVerdictEvaluator`, thresholds
copied and cited, tide left out: base check, mid cloud, building trend, clear sky (with the sunward-canvas exception),
horizon low cloud. Event hour by `TimeSlotUtils.findBestIndex`. Result GO, MARGINAL or STANDDOWN.

**Region answer:** Promising when at least 3 of 5 points are GO; Grim when at least 4 of 5 are STANDDOWN; else Unclear.
**Screen answer** (what the design shows): Promising when any region is Promising; Grim when all four are Grim; else
Unclear. This is deliberately stricter than the cards: `rollUpVerdict` calls a region GO when 20% of its viable places are
GO. Agreement with that looser rule is reported as a secondary figure only.
**Missing values:** all requests use `timezone=UTC` and values are picked by timestamp. A point is missing when low cloud,
rain, visibility or humidity is missing (B: low cloud or rain), or when its sunward low cloud is missing. Missing mid or
high cloud counts as 0, as in `HourSample.at`. A region needs all five points and a screen all four regions. The missing
share is printed by lead before scoring; over 10% at any lead stops the run.
**Strict variant** (reported, never swapped in to rescue a failure): Promising needs 5 of 5 GO, Grim needs 5 of 5.

**Outcome A:** Good, Middling and Bad are the same region (or screen) rule applied to the same-day forecast.
**Outcome B:** region score = 100 - max(mean overhead low cloud, sunward low cloud), set to 0 when 3 or more points have
over 0.5 mm rain or at least 80% mid cloud. Bad is a score at or below the 33rd percentile and Good a score above the 67th
of that region's scores for that event type (sunrise or sunset). The actual shares are printed; if either falls outside 25
to 42%, B is unusable for that event and the result is "cannot be judged". Thirds avoid the known +25 point offset between forecast and ERA5 low cloud.
Screen level B: the best region's score, in thirds. B measures a clear path for the light, not colour.

## 4. Statistics
Sunrise and sunset separately, T+4 to T+6 pooled, then each lead. **Lift** of a word = share of Good (or Bad) among the
answers that show it, minus the share among answers **in the same calendar month and lead that do not show it**. Month and
lead cells are weighted by how many times the word shows in them; a cell with no answers on the other side is left out
and counted. That is "beating the time of year". 95% intervals: 2,000 block-bootstrap draws over blocks of seven
consecutive target dates, each date keeping its month, everything recomputed per draw. Region level pools the four regions
and resamples whole dates. Also reported: how often each word shows, results by month and region, and a persistence
baseline (the day-0 answer from the same early run, never the outcome).

## 5. Pass mark (fixed), at screen level, separately for sunrise and sunset
**Promising passes** when all hold:
- (a) lift in Good on A is at least 15 points and its interval is above 0;
- (b) lift in Good on B has an interval above 0;
- (c) at least 50% of Promising answers are Good on A;
- (d) no more than 25% of Promising answers are Bad on A, and that share is below the one where Promising is not shown.

**Grim passes** on the same four tests with Good and Bad swapped.
**Useful:** the words that pass cover at least 25% of answers. A word shown under 20 times is "not enough data". If the
outcome's overall share on A is above 80%, that word "cannot be judged": there is no room to beat it.

| Result, per event | Recommendation |
|---|---|
| Both pass and useful | build the design for that event |
| Only one word passes, and useful | show that word, Unclear otherwise; go back to design |
| Neither passes, not useful, or cannot be judged | do not build for that event |
| Only sunrise or only sunset passes | back to design: a row for that event alone |
| A lead fails (a) or (b), shown at least 20 times | end the row before that lead |
| Region level Promising fails (a) or (b) | drop the region name from Promising |

## 6. What this cannot say
A and the early forecast come from one model family, so A is kind; B is the independent check, and measures cloud only.
Neither is a Claude rating or a photographer's view. Nine months hold no January to March. Five points are not a region.

## 7. Files
`scripts/measurements/early-look/`: `fetch.py`, `score.py`, tests, README. Solar times reuse `scripts/far-cloud-p1/sun.py`.

## 8. Changes and result

**2026-12-31, after one adversarial review and before any data was fetched for scoring.** Eight findings, all adopted: the
comparison now excludes the word's own answers and is weighted by showings (the first wording could show a lift with no
skill); 50% precision floor; ties and shares in B; missing values; the decision table per event; the stricter-than-cards
rule stated; persistence taken from the early run itself.

**2026-12-31, code reviewed, fetch running, nothing scored.** Readings confirmed for points the plan left open: a sample
needs the early answer, A and B; a missing hour in the building-trend window makes the point missing; missing sunward mid
or high means "no canvas", as in production; persistence uses the run's own T+5-azimuth sunward points; the strict variant
tightens the forecast answer only; percentiles are interpolated; screen shares gate the screen verdict and pooled region
shares gate the region name; test (d)'s second half is compared within month and lead; blocks overlap; a word that cannot
be judged does not stop the other passing; both passing under 25% cover means do not build; the lead cut applies to words
that passed pooled. The tool's cost estimate is 7,482 because it counts the long requests at full weight; the headers
measured beforehand put the real figure near 5,600.

### Result (run once, 2026-12-31): do not build

145 requests, 5,467 weighted calls. 127 of 131 early runs available (3.1% missing at every lead), 381 answers per event.
B was usable for both events. Screen level, T+4 to T+6 pooled; "otherwise" is the same month and lead without the word.

| Event, word | Shown | Right on A | Otherwise | Lift on A (95%) | Lift on B (95%) | Wrong way on A | Result |
|---|---|---|---|---|---|---|---|
| Sunrise, Promising | 34% | 28.5% | 17.2% | +11.3 (+0.2 to +21.8) | +15.8 (+2.5 to +25.3) | 18.5% | fails (a), (c) |
| Sunrise, Grim | 20% | 48.1% | 23.0% | +25.0 (+12.6 to +37.4) | +19.1 (+6.7 to +29.7) | 9.1% | fails (c) |
| Sunset, Promising | 47% | 29.2% | 26.0% | +3.2 (-7.4 to +14.5) | +3.9 (-10.0 to +18.6) | 23.6% | fails (a), (b), (c) |
| Sunset, Grim | 17% | 47.6% | 34.7% | +12.9 (-4.0 to +27.2) | +19.8 (+1.7 to +34.2) | 22.2% | fails (a), (c) |

- **Sunrise Grim is a near miss, not a pass.** It passes all four tests at +4 and +5 taken alone (23 and 24 showings) and
  fades at +6. Even if it had passed pooled, it covers 20% of answers, under the 25% needed to be useful. Picking those two
  leads now would be choosing after seeing the numbers; it would need fresh data.
- **The strict variant does not pass either:** sunrise Promising is right 42.9% of the time, shown 9% of the time.
- **Region level:** Promising fails for both events, so naming a region is not supported. Sunrise Grim passes all four
  tests region by region (right 69.9%, otherwise 48.9%, shown 42.5%); reported only, since the pass mark is at screen level.
- **Persistence** (today's answer carried forward) fails too, so the forecast does hold some signal, just not enough.
- Limits as in §6. The coarse sampling could hide some skill; it does not explain sunset Promising being near zero.
