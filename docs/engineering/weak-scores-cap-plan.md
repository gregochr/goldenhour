# Plan: a sky with two Weak scores is not Worth it

**Status: APPROVED and BUILT, 2026-12-31 (V252). The owner chose to build it on judgement, before the data could decide (§11).**
Phase 0 is read-only: `weak-scores-cap.sql`, run on production by the owner.

## 1. The problem, as seen

Little Langdale Tarn, sunrise on Fri 1 Jan 2027, seen at 06:22 on 31 Dec: **Worth it**, with **Red Sky Weak** and
**Golden Hour Weak**. The sentence: "Solar horizon low cloud has cleared to 18% under a thick mid and high canvas, so
light should reach the cloud, but the upwind cloud bank at 100% could drift back in, so the timing is the risk."

Weak is under 55 out of 100 on both scales. The owner did not believe the word.

**Likely cause as first drafted (the first bullet proved wrong, see §9), from `PromptBuilder.SYSTEM_PROMPT` (not yet checked against the production row; query 0 does that):**
- Solar low cloud under 20% with thick mid cloud is "RATE 4 (not 3, not 5)", and muted colour "do[es] NOT drop it to 3".
  18% is just inside.
- An upwind bank with no `[BUILDING]` trend moves only the scores. Forecast to clear by the event, it costs `fiery_sky` up
  to 25 points; forecast to stay (50% or more), it caps `fiery_sky` at 25 and `golden_hour` at 30. Neither mentions the
  rating. Golden Hour being Weak too points to the second case, or to muted light.
- The 3★ cap needs `[BUILDING]` **and** upwind cloud of 60% or more. This horizon was described as clearing.

So the risk reaches the scores and the sentence, but not the star.

## 2. What was decided before, and what this would change

`star-score-coherence-plan.md` (owner, 2026-11-27) decided that the star and the scores must agree, that **the scores
follow the star**, and that there is **no code-side check**. A general prompt rule was then built and withdrawn, because
it made Haiku 4.5 worse in both directions; §9 there names a code-side check as the route if this came back.

This plan reopens the last two decisions for one direction only: a 4★ or 5★ sky with both scores Weak.
The prompt is not touched, so there is no Sky Eval gate and `prompt_hash` does not change.

**Evidence so far:**
- Against a cap: St Mary's, 10 Mar 2026. Clear low cloud under a thick canvas, 4★ seen. Its regression bounds allow a 4★
  with both scores as low as 30, so the cap could have marked down a good morning.
- Against a cap: the combined approach signal is real but weak (+3.7 points of observed cloud over 8,945 pairs,
  `cloud-approach-veto-fix.md`). An upwind bank alone may be no better a guide.
- For a cap: only the clash itself. Copt Hill, 11 Mar 2026 (4★ forecast, about 2★ seen) looks similar, but it had
  `[BUILDING]` as well, so today's prompt already holds it at 3.

So either half could be the wrong one. If these mornings turn out well, the star is right and the **scores** are too low.
That is why the measurement comes first.

## 3. Phase 0: measure (no code)

The owner runs `weak-scores-cap.sql` on production and pastes the output. It takes the newest run available before each
event over the last 30 days (stand-downs and stability retractions respected, as `AsOfEventResolver` does), and sets aside
mornings the calculators mark for mist or an inversion. It reports:

| Query | Answers |
|---|---|
| 0 | What Claude was sent for Little Langdale Tarn, and so whether §1 is right |
| 1 | How often a Worth it sky has both scores Weak, by model |
| 2 | Whether they are the thick-mid rule, the upwind bank, or something else |
| 3 | Observed horizon low cloud: weak 4s against sound 4s, 5s and 3s, compared date by date |
| 4 | "How was it?" ratings for the same groups |
| 5 | How many region windows would lose some or all of their Worth it skies |
| 6 | Twenty to read by hand, with the headline and sentence that would sit under "Maybe" |

**When.** Queries 0, 1, 2, 5 and 6 are useful today. Queries 3 and 4 cannot decide yet: both batches moved to Haiku 5.5
(thinking) on 2026-12-23 and reanalysis lags about 6 days. Ten verified dates cannot exist before about 8 January, and
only if every date has a weak 4. Sonnet 5.5's rows are shown beside it as support, never pooled. Haiku 4.5 is ignored.

**Rule for deciding, fixed before the numbers are seen.** `HAIKU_55_T` rows only; take the first line that applies.
"Enough ratings" is 10 or more for weak 4s, over at least 5 dates. People's ratings outrank reanalysis, because
reanalysis sees whether the horizon was open and not whether the colour was muted.

| # | Result | Then |
|---|---|---|
| 1 | Enough ratings, mean 3.0 or less | Build phase 1 |
| 2 | Enough ratings, mean 3.5 or more | The star is right. Do not cap; plan a fix to the scores |
| 3 | Fewer than 10 shared dates against sound 4s in query 3 | Too early. Re-run in two weeks |
| 4 | Weak 4s seen at least 10 points cloudier than sound 4s, and nearer to the 3s than to the sound 4s | Build phase 1 |
| 5 | Anything else | Undecided. Bring it to the owner: agreement on the card may be reason enough (§7 D1) |

## 4. Phase 1: the cap (one PR, only if §3 says build)

**The rule.** When Claude's sky rating is 4 or 5, and `fiery_sky` and `golden_hour` are both present and both under 55,
the sky rating becomes 3. A missing score never caps. Nothing is ever raised.

**Not capped:** a star earned by the foreground, which is not sky colour. Read from the calculators' own values in
`slot_atmosphere`, never from Claude's echo: `inversion_score` is optional in Claude's output and offered at every place,
so it can be missing where it matters or present where it does not.
- `inversion_score` of 7 or more, the level at which the prompt shows the inversion block; or
- a sunrise at a `mist_prone` place with `mist_potential` LIKELY.

Known gaps, accepted: an inversion contradicted by its measured reversal is still exempt; coastal mist (LIGHT) and ordinary
thin mist are not exempt. Query 1 counts the coastal ones. No `slot_atmosphere` row means no exemption.

**Where.** A small pure class, `WeakScoresCap`, called in `ForecastResultHandler.buildResult` on the scored branch, before
`ratingCombiner.combine`, through the existing `SunsetEvaluation.withRating`. One place, so the tide rule, `skyRating`,
`cached_evaluation`, `forecast_score` and `forecast_evaluation` all get the same star. Because it runs before the tide,
a spring tide cannot lift a capped sky back to Worth it (the tide lifts only a 4★ sky). Woodland places are untouched.

**One way back to 4.** In bluebell season an open-fell place averages the sky with the flowers
(`BriefingEvaluationService.recombineBluebell`), so a capped 3 with a bluebell 5 is Worth it beside two Weak words. Accepted:
the flowers earned it, as mist does. A test records it as intended.

**Keep Claude's own number.** One migration adds nullable `forecast_evaluation.sky_rating_uncapped`, written only when the
cap fires and set to null otherwise, so a re-processed result leaves nothing stale. `scoreEvaluationRow` must be passed the
original star. A result with no evaluation row is capped but not recorded. Without the column a capped 3 cannot be told from a real 3, and the cap could never be measured. It is not served.

**Switch.** `photocast.weak-scores-cap.enabled`, default true. Off is the rollback; it affects new results only.

**One threshold in two places.** The client cuts Weak at 55 through `starFromScore`; the backend gets a constant of 55.
Each side's
test at 54 and 55 names the other. Nothing fails across the two, so the comment is the only link.

**What a reader sees.** The card says Maybe, with the same two words and the same sentence. Claude wrote that sentence for
a 4, so query 6 checks whether they read badly under "Maybe". Claude's headline reaches Ask, and code cannot tell
whether it sells the trip, so a capped result always drops it.

**Knock-on effects to state in the PR:**
- "How it's changed" may show a slip that is the new rule, not the weather, on the first run after deploy.
- Region counts, Best picks, Ask and the neighbour guard all see the lower star. That is intended.
- Calibration has a break at the deploy date; `app_build` marks it.
- The Sky Eval and prompt regression tests call Claude's parser directly, so they keep testing Claude's own star.

## 5. Tests

- `WeakScoresCapTest`: 54/54 capped, 55/54 and 54/55 not; 5★ goes to 3★; 3★ and below untouched; either score null not
  capped; inversion 6.9 capped and 7.0 not; mist LIKELY exempt only at sunrise and only at a `mist_prone` place; POSSIBLE,
  FOGBOUND, NONE and no row not exempt; an inversion score echoed by Claude alone does not exempt.
- `ForecastResultHandlerTest`: a capped inland sky serves 3★ and a capped coastal sky with a spring tide serves 3★; the
  cache, the row and `forecast_score` agree; the headline is null; `sky_rating_uncapped` is set when capped and cleared
  when not; no evaluation row still caps; switch off changes nothing.
- `BriefingEvaluationServiceTest`: a capped 3 and an open-fell bluebell 5 give 4, as intended.
- An integration test for the migration, proven in CI.
- `verdictWord.test.js` already pins 54 and 55 on both scales: add a comment there naming the backend constant.

## 6. Not in this plan

- Any prompt change, including the thick-mid "RATE 4" rule.
- The opposite clash (Poor with a Strong score).
- "High confidence": it is worked out for the region, mostly from how near the date is, and says nothing about one place.
  It made this card read more certain than it was, so it deserves its own look.

## 7. Owner decisions

- **D1.** Reopen "no code-side check" and "the scores follow the star" for this one case? *Recommended: yes, if §3 supports it.*
- **D2.** Cap every both-Weak sky, or only those with an upwind bank of 60% or more? *Recommended: every one, because the
  clash a reader sees is the same; revisit after query 2.*
- **D3.** Exempt mist and inversion mornings? *Recommended: yes, as in the 2026-11-27 ruling Q2.*

## 8. Review record, 2026-12-31

Two read-only reviewers. **Code:** the exemption moved from Claude's echo to `slot_atmosphere`; the open-fell route, the
headline rule, the raw-star plumbing and the existing frontend test were added. **Evidence:** v1's rule could not be
evaluated (models pooled, no dates column), overlapped itself, compared slot averages, and picked an older star where a
stand-down had replaced it; Copt Hill was dropped as support. Checked and sound: `buildResult` is the only route from
Claude's sky star to a stored one, and the Sky Eval does not pass through it.

The SQL was run on PostgreSQL 16 with this repository's migrations applied (all but the V183 backfill, which needs Flyway's
own table) and invented rows, including a stand-down and a retraction. It has not been run on production.

**Separate defect to check:** `forecast_evaluation.inversion_score` may never be stored for batch rows. The PENDING row is
saved with an all-null inversion, which Hibernate reloads as null, and `scoreEvaluationRow` fills it only when it is not
null. Confirmed on production, 2026-12-31: 0 of 23,010 sky-scored rows in 30 days carry one.

## 9. Phase 0 result, 2026-12-31 (owner-run on production)

**Decision: line 3, too early.** Haiku 5.5 (thinking) has weak 4s on one past date only (24 Dec, 22 slots), so one shared
date against sound 4s; the rule needs 10. No weak 4 has a "How was it?" rating on either model.

| | Haiku 5.5 (thinking) | Sonnet 5.5 (support only) |
|---|---|---|
| Worth it skies with both Weak | 22 of 226 (9.7%) | 52 of 544 (9.6%) |
| Dates | 1 | 4 |
| Observed low cloud, weak 4s minus sound 4s | −1.9 (1 date) | **+15.0**, spread 16.1 (4 dates) |
| Observed low cloud, weak 4s minus 3s | −2.1 | +9.2 |

- Sonnet's figure leans towards the cap but is four dates with a spread as large as the difference, and even there the
  weak 4s averaged 31% observed low cloud, which is not a blocked horizon.
- The effect would be small: 2 of 18 region windows lose some Worth it skies and none loses all.
- At about one date a week, ten dates will take a couple of months, not two weeks. Ratings could settle it sooner.
- The headlines already hedge ("timing is the risk", "soft", "muted") and would read acceptably under "Maybe".

**Little Langdale Tarn (row 252406, run of 31 Dec 05:14 UTC): 4★, Red Sky 45, Golden Hour 50.** What §1 got wrong: mid cloud
at the horizon was 65%, so the thick-mid "RATE 4" rule (over 80%) did not apply. The upwind bank was 100% now and 0% at the
event, the "clears" case, which costs Red Sky 15-25 points and leaves the star alone. Two other things in the message:

- **`[CLEARING]` was wrong for this morning.** Low cloud at the horizon ran 59, 0, 3, 18: it cleared three hours early and
  was coming back. `SolarCloudTrend.isClearing()` compares only the first and last hours, so it printed "low blocker
  dropping into the event", and the system prompt tells Claude that label means the picture "is trustworthy". It ignores
  the hours between, and no test covers a rebound. How often this happens, and whether it moves the star, is not measured.
- **Low cloud was 64% at 226 km**, which no rule uses when the 113 km horizon is clear. That question was closed on
  2026-11-28 (`far-shut-canvas-plan.md`) and is not reopened here.

## 10. The `[CLEARING]` rebound, measured 2026-12-31 (`clearing-rebound.sql`, owner-run)

**Decision: no fix for the rebound.** §9 suspected the label because low cloud was coming back by sunrise.

- It happens: 142 of 847 labelled slots (17%) had low cloud back by 10 points or more; 52 of 376 on Haiku 5.5 (thinking).
- It does not raise the star. Against labelled skies that stayed clear, at the same forecast low cloud, the stars are
  level (Haiku, 0-19%: 3.77 on 2 dates against 3.66 on 5; 20-39%: 3.09 against 3.07).
- It does not predict a cloudier horizon. Under 40% forecast low cloud, observed cloud beat the forecast for rebounds
  (−2 to −11 points, 3 to 6 dates) and fell short of it for skies that stayed clear (+9 to +16, 10 to 11 dates).

**Open, not shown:** labelled skies rate higher than unlabelled ones at the same forecast low cloud (Haiku, 0-19%: 67% Worth
it against 34%), yet their horizons came out no clearer (observed 25% against 27%). The prompt says the label is not a
rating lever and that it marks the picture as trustworthy. The groups are not alike: the label needs mid or high cloud,
and the unlabelled group includes bare blue skies held to 3. Only a comparison at equal mid and high cloud could tell.

## 11. Owner decision, 2026-12-31: build now

Phase 0 landed on line 3 of §3's rule, "too early", and the rule was **set aside, not met**. Ten dates would take a couple
of months, and the owner seldom goes out to rate mornings, so waiting would mostly have meant never deciding. **Nothing
here shows that the cap makes forecasts more accurate.** The grounds are:
- the card contradicts itself, against the 2026-11-27 decision that the star and the scores agree;
- a wrong Worth it costs a long drive, while a wrong Maybe leaves the place on the map with the same explanation;
- it is small (about one Worth it sky in ten; 2 of 18 region windows lost some, none lost all) and has an off switch.

D1, D2 and D3 are all yes: every both-Weak sky, except mist and inversion mornings.

**As built, beyond §4:** a failed `slot_atmosphere` read leaves the star alone; `WeakScoresCap` is a component, because it
reads that table, with the threshold rule as a pure static method.

**Checking it later needs no ratings.** From V252 a capped row is `sky_rating_uncapped IS NOT NULL`. `weak-scores-cap.sql`
reads Claude's own star through that column, so it can be re-run as it is. If capped skies
prove as clear as sound 4s over ten dates, turn the cap off and look at the scores instead.

## 12. Weak with Moderate, measured 2027-01-01: not capped

Owner-run on production. Of 355 Worth it skies on `HAIKU_55_T` (14 days back and the days ahead), 55 had a Strong score,
152 both Moderate, 125 Weak + Moderate and 23 both Weak.

Observed horizon low cloud of 60% or more, each date counted once, over 30 days:

| Model | Weak + Moderate | Compared with |
|---|---|---|
| Haiku 5.5 (thinking) | 0% (49 slots, 2 dates) | Maybe 43% (3 dates) |
| Sonnet 5.5 | 23% (11 dates) | both Moderate 10% (11 dates), Maybe 24% (15 dates) |

Capping Weak + Moderate would take some Worth it skies from 31 of 40 region windows, and all of them from 9. Two dates
is too few to decide for the current model. **Re-measure from mid-January.** Until then the place card gives its written
reason before the words (`verdict-words-plan.md` R7).
