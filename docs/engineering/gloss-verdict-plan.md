# Briefing text: describe the verdict readers see

Owner go-ahead: 2026-12-24 ("just crack on").

## 1. The fault

`BriefingGlossService.buildUserMessage` sent `region.verdict()`, the weather screen's verdict. Readers see
`region.displayVerdict()`, which follows the ratings once enough places are rated. The prompt calls a STANDDOWN region
poor, so a region rated well could carry a text calling it poor.

Seen live: Lake District sunrise, 2026-12-24, 59 of 61 places rated, average 3.8, shown as "worth it", text
"Conditions are poor across the region". Over 17 stored briefings (28 Nov to 24 Dec, 680 region texts), counting only
regions whose verdict the ratings set:

| Weather screen, then shown | Regions |
|---|---|
| STANDDOWN, WORTH_IT | 10 |
| STANDDOWN, MAYBE | 47 |
| GO, STAND_DOWN | 7 |
| MARGINAL, STAND_DOWN | 33 |

All 10 "worth it" regions had a gloomy headline. Haiku 4.5 wrote nine of them, so the fault predates the move to
Haiku 5.5 (thinking).

A region with no rated place never shows its text: `BriefingHonestyFilter` replaces it when it is served.

## 2. The change (`BriefingGlossService` only)

"The ratings set the verdict" means: the region has a voting average, and `sampleSufficient` or `forcedSample` is true.
This is the rule `BriefingRegionJudgement.freshVerdictOf` applies.

1. `verdict` is `region.displayVerdict()`. Null falls back to `DisplayVerdict.resolve(null, region.verdict())`.
2. Ratings set the verdict: leave out `goCount` and `marginalCount`, which are the weather screen's.
3. They did not: keep those counts and leave out every `claude*` field and `lowCoverage`, so a handful of ratings
   cannot argue with the verdict shown.
4. `clearAllLayers` is false whenever the shown verdict is WORTH_IT, at any coverage. The existing rule for an average
   of 3.5 or more with normal coverage is then covered by this one.
5. Prompt: one rule per shown verdict, in place of the STANDDOWN paragraph; the verdict rule wins over the others.
6. Prompt: never write tonight, this evening, today or tomorrow. The model is not told what day it is.
7. Post-processing: drop a half that contains a verdict code as a whole word, case-sensitive (`WORTH_IT`,
   `STAND_DOWN`, `UNRATED`, `AWAITING`, `MAYBE`). Lower-case and sentence-case words survive. `GLOSS_VERSION` goes
   to 3.

Unchanged: ratings, verdicts, the honesty filter, the serve-time rule that drops a text when the verdict moves, the
frontend, the model setting, the database. The cloud medians still come from the screen's GO slots when there are any.

## 3. Proof before merge

Replay through the branch's own class on `HAIKU_55_T`, against the replay of the old prompt: all stored inputs once,
plus every WORTH_IT region and every GO or MARGINAL region shown as STAND_DOWN three times. Read by hand:

- no WORTH_IT text calls the event poor or claims a clear path the figures do not support;
- no STAND_DOWN text is optimistic;
- no STANDDOWN-to-MAYBE text calls it poor or strong;
- a sample of 40 UNRATED texts makes no quality claim.

Headlines over 7 words at most 4%, dangling at most 1%. Unsupported percentages, leaks and missing texts no worse than
the old replay. Day words on later days under 1%.
