# Backend technical debt: the plan

**Status: draft 1, 2026-12-25.** Surveyed at `ec1ab62c`. Every figure is that commit's. No code has changed. It continues
Phase 4 of `code-quality-plan.md`, which took the count of findings from 515 to 208.

**In short:**

- **Today:** 135 files hold 208 findings against six limits.
- **Two limits measure the wrong thing here.** The length limit counts mandatory Javadoc: 35 of the 52 "long" files have
  under 500 lines of code. The fan-out limit counts annotations and JDK types: 25 of its 45 findings go when it does not.
- **Correct those limits first (one PR): 208 falls to 146**, and what is left is worth a look.
- **Then about 36 PRs bring 146 to 34.** Those 34 stay for good, each named with its reason and a ceiling (§4).
- **No behaviour changes.** Existing tests pass unedited, except where a method's parameters change (§7).
- **Three or four PRs can be built at once.** Merges are one at a time.
- **The owner decides six things** (§9). The first two settle the shape of the rest.

---

## 1. What was measured

| limit | findings today | after T0 | kept for good |
|---|---|---|---|
| File length, 500 lines | 52 | 17 | 3 |
| Fan-out, 25 other classes | 45 | 20 | 16 |
| Path count (NPath), 200 | 57 | 57 | 7 |
| Branch count (cyclomatic), 12 | 33 | 31 | 2 |
| Parameters, 7 | 16 | 16 | 6 |
| Method length, 60 lines | 5 | 5 | 0 |
| **Total** | **208** | **146** | **34** |

- **Change is uneven.** The 135 files took 1,301 changes in six months (a commit counts once per file, merges left out).
  30 files changed twice or less.
- **The busiest:** `BriefingService` 55, `BriefingSlot` 35, `AskTools` 34, `PlanWindowProjector` 31, `AskPromptBuilder` 30,
  `PromptBuilder` 28, `ForecastController` 27, `ForecastResultHandler` 26. Most of these are long only through Javadoc, or
  busy because they are the right place for the change. **Of the files worth splitting, the busiest are** `BriefingService`
  55, `PipelineOrchestrator` 25, `ClaudeAskEngine` 25, `EvaluationViewService` 24, `AskSnapshotBuilder` 21,
  `ComingUpAssembler` 19, `DynamicSchedulerService` 19, `BatchResultProcessor` 18 and `LocationService` 18.
- **The budget has a hole.** It counts findings, not sizes. A file already over a limit can grow from 1,100 lines to 3,000
  and the budget stays green. An exemption without a ceiling would make that permanent.

## 2. Which limits are wrong

| limit | verdict | what to do |
|---|---|---|
| File length | **Wrong.** `backend/checkstyle.xml` makes Javadoc compulsory, then this rule counts it. The frontend's rule skips comments and blank lines | Count code lines, still 500. Checkstyle 9.3's rule cannot skip comments, so `checkstyle_budget.py` counts them |
| Fan-out | **Half wrong.** Spring, JPA, Lombok and JDK names are not coupling anyone can remove | Leave out annotations and `java.*` types (`excludedPackages`); keep 25 |
| Branch count | Nearly right. A `switch` used as a table counts once per row | Set `switchBlockAsSingleDecisionPoint`; keep 12 |
| Path count | Right at 200. It misleads only on a flat list of guards or bands | Keep; exempt those by name |
| Parameters | Right at 7, except for `@Query` methods, which need one per column | Keep; exempt five |
| Method length | Right | Keep |

**If the owner says no to this,** every "Limit (T0)" row in §3 becomes a permanent exemption instead. The other batches stand,
but a new class must then stay under 500 lines with its Javadoc, so B1 and some others need one more class.

## 3. Every file, and its verdict

**Findings:** L = physical lines (code lines); F = fan-out today (after T0; "ok" means it no longer breaks the limit);
C = branch count; N = path count; P = parameters; M = method lines. **Changes** = six months / since 10 October. A file that was
renamed or moved shows only its history since. Paths are under `backend/src/main/java/com/gregochr/goldenhour/`.
**Totals:** 36 files need only T0, 76 have something to fix, 23 are kept as they are.

**`client/`**

| file | findings | changes | verdict | batch |
|---|---|---|---|---|
| `NoaaSwpcClient` | L 893 (525); N 450 `parseViewline` | 6 / 3 | Fix. Move the ten parse methods to `NoaaSwpcParser`; `parseViewline` becomes named steps. | B2 |
| `OpenRouteServiceClient` | C 13 `probe`; N 480 `probe` | 2 / 1 | Fix. `probe`: move the row check and the "snapped" list to helpers. | A11 |

**`config/`**

| file | findings | changes | verdict | batch |
|---|---|---|---|---|
| `AppConfig` | F 26 (ok) | 14 / 4 | **Limit (T0).** Its fan-out is annotations and JDK types. | T0 |
| `RewindFilter` | N 301 `doFilterInternal` | 2 / 0 | **Keep.** A flat list of guards; their order is the behaviour. | — |

**`controller/`**

| file | findings | changes | verdict | batch |
|---|---|---|---|---|
| `AccountController` | N 772 `deleteAccount` | 1 / 1 | **Keep.** A flat list of guards on account deletion; their order is security behaviour. | — |
| `AdminRunsController` | F 26 (ok) | 5 / 5 | **Limit (T0).** Its fan-out is annotations and JDK types. | T0 |
| `AuthController` | L 710 (409); F 32 (ok) | 12 / 10 | **Limit (T0).** Its code is under 500 lines; only Javadoc takes it over. Its fan-out is annotations and JDK types. | T0 |
| `ForecastController` | F 36 (ok) | 27 / 9 | **Limit (T0).** Its fan-out is annotations and JDK types. | T0 |
| `GlobalExceptionHandler` | F 31 (26) | 18 / 15 | **Keep.** One handler per exception type; that is its job. | — |
| `SchedulerController` | F 30 (ok); C 14 `baseDto` | 6 / 6 | Fix `baseDto`: an `orEmpty` helper for the null-to-blank lines. Fan-out: T0. | A11 |
| `StatusController` | F 29 (ok) | 4 / 2 | **Limit (T0).** Its fan-out is annotations and JDK types. | T0 |
| `UserSettingsController` | F 26 (ok) | 16 / 10 | **Limit (T0).** Its fan-out is annotations and JDK types. | T0 |

**`entity/`**

| file | findings | changes | verdict | batch |
|---|---|---|---|---|
| `ForecastEvaluationEntity` | F 28 (ok) | 10 / 6 | **Limit (T0).** Its fan-out is annotations and JDK types. | T0 |
| `LocationEntity` | L 533 (208) | 19 / 10 | **Limit (T0).** Its code is under 500 lines; only Javadoc takes it over. | T0 |

**`model/`**

| file | findings | changes | verdict | batch |
|---|---|---|---|---|
| `BriefingRegion` | L 999 (293) | 19 / 12 | **Limit (T0).** Its code is under 500 lines; only Javadoc takes it over. | T0 |
| `BriefingSlot` | L 1078 (319) | 35 / 19 | **Limit (T0).** Its code is under 500 lines; only Javadoc takes it over. | T0 |
| `DrivePoint` | C 15 `parse`; N 448 `parse` | 1 / 1 | Fix. `parse`: an `inRange(lat, lon)` test; the refusal order stays. | A11 |
| `SeaState` | N 256 `fromHs` | 1 / 0 | **Keep.** A band ladder that reads as a table. | — |
| `SkyCondition` | C 23 `of`; N 442,368 `of` | 2 / 2 | **Keep.** A band ladder that reads as a table; splitting it hides the order. | — |

**`repository/`**

| file | findings | changes | verdict | batch |
|---|---|---|---|---|
| `AppUserRepository` | L 1004 (298); P 8 `applyCredentialChange` | 17 / 12 | Length: T0. **Keep** the parameters: one per bound column of a scoped write. | — |
| `AskLogRepository` | P 8 `insertRow` | 1 / 0 | **Keep.** One parameter per bound column. | — |
| `OutcomeRatingRepository` | P 13 `insertRow`; P 13 `updateRow`; P 13 `updateRating` | 6 / 6 | **Keep.** One parameter per bound column (three queries). | — |

**`service/`**

| file | findings | changes | verdict | batch |
|---|---|---|---|---|
| `AsOfEventResolver` | C 14 `resolveSlots`; N 284 `resolveSlots` | 1 / 1 | Fix. `resolveSlots`: the two lookups, then one method per slot. The three memos go in a small holder. | A8 |
| `AstroConditionsService` | L 521 (338) | 3 / 1 | **Limit (T0).** Its code is under 500 lines; only Javadoc takes it over. | T0 |
| `AuthenticationService` | C 16 `login`; N 1,800 `login` | 9 / 6 | Fix `login` alone: unlocked check, fallback budget, password check. Keep the timing order. | C4 |
| `BigSeasBuilder` | C 14 `buildOrThrow`; N 880 `buildOrThrow` | 2 / 2 | Fix. `buildOrThrow`: served dates, then qualifying members, then lead days. | A6 |
| `BluebellConditionService` | N 240 `buildSummary` | 1 / 0 | Fix. `buildSummary`: one method for the light clause and one for the rain clause. | A8 |
| `BriefingEvaluationService` | L 1002 (482); F 35 (ok); N 308 `logEvaluationDeltas` | 12 / 4 | Length and fan-out: T0. Fix `logEvaluationDeltas` in place: one method builds one delta row. | A8 |
| `BriefingService` | L 1105 (605); F 64 (49) | 55 / 16 | Fix the length (three classes, §5). **Keep** the fan-out: it wires the build together. | C5 |
| `BriefingSlotBuilder` | F 30 (26) | 20 / 9 | Fix. T0 leaves its fan-out at 26, one over. A10 takes it under. | A10 |
| `CloudPointCacheReader` | M 66 `fetchDirectionalCloudDataFromCache`; P 9 `fetchCloudApproachDataFromCache` | 5 / 3 | Fix. Pass the existing `ApproachQuery`; the cone and far-point reads move out. | A12 |
| `CloudVerificationService` | L 1215 (492) | 19 / 7 | **Limit (T0).** Its code is under 500 lines; only Javadoc takes it over. | T0 |
| `CoverageReasons` | C 21 `of`; N 4,560 `of` | 3 / 3 | Fix. `of`: count into a small tally record; the rules then read the tally. | A8 |
| `CycleLocationOutcomeResolver` | N 216 `resolve` | 2 / 1 | Fix. `resolve`: move the three fold loops and the unlogged-batch check out. | A8 |
| `DynamicSchedulerService` | L 1166 (644); F 39 (ok, 25) | 19 / 16 | Fix. Three classes out (§5). | C2 |
| `EvaluationViewService` | L 1939 (787); F 31 (26) | 24 / 8 | Fix. Three classes out (§5); the statics others call stay as one-line delegates. | C7 |
| `ForecastCycleWatchdog` | L 516 (343); F 27 (ok) | 7 / 7 | **Limit (T0).** Its code is under 500 lines; only Javadoc takes it over. Its fan-out is annotations and JDK types. | T0 |
| `ForecastDataAugmentor` | F 32 (26) | 12 / 10 | **Keep.** A line of enrichment steps, one collaborator each (26). | — |
| `ForecastService` | L 591 (346); F 39 (32) | 23 / 13 | Length: T0. **Keep** the fan-out: a line of steps, one collaborator each. | — |
| `GridCellBackfillJob` | N 288 `runScheduled` | 4 / 2 | Fix. `runScheduled`: move the fetch for one place and the closing report out. The early stop stays in the loop. | A7 |
| `HotTopicSimulationService` | L 525 (365) | 8 / 5 | **Limit (T0).** Its code is under 500 lines; only Javadoc takes it over. | T0 |
| `ImoCalendarParser` | C 13 `firstTime`; N 211 `firstTime` | 1 / 1 | Fix. `firstTime`: one method reads the minutes from a match, or null. | A7 |
| `ImoCalendarRefreshService` | F 30 (ok) | 2 / 2 | **Limit (T0).** Its fan-out is annotations and JDK types. | T0 |
| `JobRunService` | L 711 (382) | 14 / 8 | **Limit (T0).** Its code is under 500 lines; only Javadoc takes it over. | T0 |
| `KingTideHotTopicStrategy` | L 510 (276); F 33 (28) | 14 / 4 | Fix. Shared tide-topic code to `TideTopicSupport`; Spring already borrows it from King. | B3 |
| `LitePickShaper` | F 29 (26) | 3 / 3 | **Keep.** It must name every served type it strips (26). | — |
| `LocationFailureService` | L 670 (369) | 4 / 3 | **Limit (T0).** Its code is under 500 lines; only Javadoc takes it over. | T0 |
| `LocationService` | L 1038 (561) | 18 / 14 | Fix. Field rules to `LocationFields`; every write stays. | C1 |
| `MarineClient` | C 19 `peakInWindow`; N 2,754 `peakInWindow` | 5 / 4 | Fix. `peakInWindow`: choosing the hour (inside the window, else the midpoint) moves out. | A6 |
| `MarineWaveRefreshService` | P 8 `collect` | 7 / 5 | Fix. `collect`: a private record for one fetch pass (time, existing rows, output). | A6 |
| `NameNamespaceGuard` | N 234 `areaNameClash` | 2 / 2 | Fix. `areaNameClash`: one method each for areas, locations and aliases, in today's order. | A8 |
| `OpenMeteoArchiveClient` | N 435 `fetchArchiveBatch` | 3 / 1 | Fix. `fetchArchiveBatch`: move the one-chunk case and the failure text out. The annotated method stays on the bean. | A11 |
| `OpenMeteoClient` | L 936 (510) | 19 / 17 | **Keep** (510 code lines). Its retry methods work only on the bean; `code-quality-plan.md` §5.1 decided this. | — |
| `OpenMeteoResponseParser` | L 552 (302); N 204 `extractComfortHours` | 9 / 2 | Length: T0. Fix `extractComfortHours`: the hour index, then one method per reading. | A11 |
| `OpenMeteoService` | P 9 `fetchCloudApproachDataFromCache`; P 9 `fetchCloudApproachData` | 14 / 10 | Fix. Both methods take the existing `ApproachQuery`. | A12 |
| `OutcomeRatingService` | C 13 `rate`; N 1,024 `rate` | 2 / 2 | Fix. `rate`: move the two request checks, the two date checks and the reply out. | A13 |
| `OutcomeRatingStore` | P 8 `upsert`; P 9 `upsert`; P 10 `upsert` | 3 / 3 | Fix. Two `upsert` overloads have no main caller and go; the third takes a record. | A13 |
| `PlanWindowProjector` | L 956 (420) | 31 / 18 | **Limit (T0).** Its code is under 500 lines; only Javadoc takes it over. | T0 |
| `RegionDriveDurationService` | N 512 `refreshForRegion` | 4 / 3 | Fix. `refreshForRegion`: building the usable rows moves out. | A7 |
| `RegionService` | C 18 `setBase`; N 432 `setBase` | 4 / 3 | Fix. `setBase`: checking the request gives a small record; the write order stays. | A8 |
| `RunCostProfileService` | C 15 `tabOf`; N 1,296 `tabOf` | 4 / 4 | Fix. `tabOf`: an `isForecastCall` test and a `cycleReference` method. | A2 |
| `RunProgressTracker` | L 543 (321) | 9 / 4 | **Limit (T0).** Its code is under 500 lines; only Javadoc takes it over. | T0 |
| `SchedulerJobCatalogue` | L 551 (375) | 9 / 9 | **Limit (T0).** Its code is under 500 lines; only Javadoc takes it over. | T0 |
| `ServedBriefingAssembler` | F 29 (ok) | 17 / 11 | **Limit (T0).** Its fan-out is annotations and JDK types. | T0 |
| `SkyRatingEvalBatchService` | F 27 (ok); C 13 `reconcilePendingBatches`; N 1,440 `reconcilePendingBatches` | 8 / 4 | Fix. `reconcilePendingBatches`: move the orphan pass and the closing report out. Fan-out: T0. | A14 |
| `SkyRatingEvalOverviewService` | L 902 (720); F 53 (45); N 425 `versionInfo` | 5 / 5 | Fix the length and `versionInfo` (three classes, §5). **Keep** the fan-out, down from 45 to about 31. | B7 |
| `SkyRatingEvalService` | L 726 (452); F 28 (ok); P 8 `persistResult` | 16 / 9 | Length and fan-out: T0. Fix `persistResult` (a record). | A14 |
| `SnowStateRefreshJob` | F 29 (ok); N 366 `doRun` | 4 / 4 | Fan-out: T0. Fix `doRun`: move the failure report (used twice) and the row building out. | A7 |
| `SolarOffsetTrigger` | N 288 `fireFor` | 1 / 1 | Fix. `fireFor`: reading the event, then the sane-range test. | A7 |
| `SpringTideHotTopicStrategy` | M 63 `detect` | 15 / 4 | Fix `detect`: one method builds one day's topic, on the code shared with King. | B3 |
| `StormSurgeFactsBuilder` | N 576 `attach` | 6 / 0 | Fix. `attach`: one method each for the wave, surge and wind facts. | A5 |
| `SurgeCurveService` | C 15 `refresh`; N 970 `refresh` | 3 / 0 | Fix. `refresh`: one method builds one location's days. | A5 |
| `TideAlmanacSource` | C 21 `toEvent`; N 336 `toEvent` | 5 / 2 | Fix. `toEvent`: a helper for the sunrise and sunset facts. Keep the key order. | A5 |
| `TideFactDeriver` | C 14 `derive`; M 70 `derive` | 5 / 3 | Fix. `derive`: the height tests against the stored stats move to a small record. | A5 |
| `TideService` | L 740 (248); F 35 (ok) | 19 / 10 | **Limit (T0).** Its code is under 500 lines; only Javadoc takes it over. Its fan-out is annotations and JDK types. | T0 |
| `UserFavouritesService` | L 503 (332) | 4 / 4 | **Limit (T0).** Its code is under 500 lines; only Javadoc takes it over. | T0 |
| `UserService` | L 553 (283); F 26 (ok) | 9 / 7 | **Limit (T0).** Its code is under 500 lines; only Javadoc takes it over. Its fan-out is annotations and JDK types. | T0 |
| `UserSettingsService` | L 701 (253) | 16 / 7 | **Limit (T0).** Its code is under 500 lines; only Javadoc takes it over. | T0 |
| `WildlifeComfortRefreshJob` | M 68 `doRun` | 6 / 5 | Fix. `doRun`: move the fetch and its logging out, and the writes for one hide. The `running` field stays. | A7 |
| `WindowTideRollupBuilder` | L 509 (262) | 8 / 2 | **Limit (T0).** Its code is under 500 lines; only Javadoc takes it over. | T0 |
| `WorldTidesIngestionService` | L 957 (513); F 26 (ok) | 9 / 7 | Fix. Comparison and fetch windows out. Fan-out: T0. | B5 |

**`service/ask/`**

| file | findings | changes | verdict | batch |
|---|---|---|---|---|
| `AskAnswerValidator` | L 695 (368) | 17 / 10 | **Limit (T0).** Its code is under 500 lines; only Javadoc takes it over. | T0 |
| `AskCompanionLine` | C 14 `apply`; N 288 `apply` | 1 / 1 | Fix. `apply`: an `isUsable` test and a `tooLong` test. | A3 |
| `AskPromptBuilder` | L 655 (403) | 30 / 26 | **Limit (T0).** Its code is under 500 lines; only Javadoc takes it over. | T0 |
| `AskReadyFreshness` | C 17 `check`; N 2,592 `check` | 11 / 5 | Fix. `check`: move the "best bet moved" test and the "windows changed" test out. The order of the tests stays. | A3 |
| `AskReadyPrecompute` | F 31 (ok) | 8 / 7 | **Limit (T0).** Its fan-out is annotations and JDK types. | T0 |
| `AskReadyStore` | P 8 `upsert` | 4 / 3 | Fix. `upsert` takes a record. | A4 |
| `AskService` | L 662 (388); F 48 (42) | 17 / 10 | Length: T0. **Keep** the fan-out: the one entry point that ties Ask together (42). | — |
| `AskSnapshot` | L 1511 (551) | 25 / 20 | **Keep** (551 code lines). One data model that is read together. | — |
| `AskSnapshotBuilder` | L 770 (503); F 52 (43) | 21 / 16 | Fix the length (two classes). **Keep** the fan-out: it must name every input (about 33 after). | B9 |
| `AskTools` | L 1212 (345); F 29 (27) | 34 / 27 | Length: T0. **Keep** the fan-out: one entry per tool (27). | — |
| `AskWindowId` | N 244 `parse` | 3 / 2 | **Keep.** A short parser; each check rejects one bad shape. | — |
| `CaffeineAskAnswerCache` | C 16 `store`; N 1,200 `store` | 4 / 2 | Fix. `store`: one `isStorable` test. The simulation test stays just before the write. | A3 |
| `ClaudeAskEngine` | L 797 (519); F 66 (54) | 25 / 18 | Fix the length (two classes). **Keep** the fan-out: it adapts the SDK (about 43 after). | B8 |
| `KeywordAskIntentMatcher` | C 15 `placeNames`; N 308 `placeNames` | 5 / 2 | Fix. `placeNames`: use the `addName` it already has; the blank rule is the same. | A3 |
| `ReadyIntentRules` | N 576 `nextWindowSubjects` | 6 / 3 | Fix. `nextWindowSubjects`: the phrase table moves to its own method. | A3 |

**`service/ask/tools/`**

| file | findings | changes | verdict | batch |
|---|---|---|---|---|
| `PlaceMatching` | N 300 `matchPlace` | 2 / 2 | Fix. `matchPlace`: choosing the best alias moves out. | A3 |

**`service/aurora/`**

| file | findings | changes | verdict | batch |
|---|---|---|---|---|
| `AuroraForecastRunService` | L 711 (315); F 35 (27) | 13 / 4 | Length: T0. **Keep** the fan-out: a line of steps (27). | — |
| `AuroraOrchestrator` | L 580 (271) | 6 / 4 | **Limit (T0).** Its code is under 500 lines; only Javadoc takes it over. | T0 |
| `AuroraStateCache` | L 632 (252); P 9 `become` | 5 / 2 | Length: T0. **Keep** `become` (9): it is private and writes the whole state under the lock. | — |
| `ClaudeAuroraInterpreter` | L 563 (368) | 5 / 3 | **Limit (T0).** Its code is under 500 lines; only Javadoc takes it over. | T0 |

**`service/batch/`**

| file | findings | changes | verdict | batch |
|---|---|---|---|---|
| `AnthropicBatchClient` | L 523 (210) | 3 / 0 | **Limit (T0).** Its code is under 500 lines; only Javadoc takes it over. | T0 |
| `BatchResultProcessor` | L 954 (586); F 29 (ok) | 18 / 9 | Fix. Two classes out (§5). Tried for real: §10. Fan-out: T0. | B1 |
| `BatchRetryService` | F 26 (ok) | 9 / 4 | **Limit (T0).** Its fan-out is annotations and JDK types. | T0 |
| `BatchSubmissionService` | M 64 `submit` | 4 / 1 | Fix. `submit`: saving the tracking row and linking the job run get one method each. The save stays first. | A9 |
| `ForceEvalHeadlineSelector` | C 17 `selectForceEvalKeys`; N 804 `selectForceEvalKeys` | 5 / 2 | Fix. `selectForceEvalKeys`: one method builds a region's cell; one caps the keys. | A9 |
| `ForceSubmitBatchService` | C 14 `submitJfdiBatch`; N 252 `submitJfdiBatch` | 9 / 2 | Fix. `submitJfdiBatch`: one method builds one task, or none. | A9 |
| `ScheduledBatchEvaluationService` | L 1295 (623); F 43 (35) | 16 / 6 | Fix the length (three classes, §5). Fan-out lands at 26: move one more type or **keep**. | C3 |

**`service/ci/`**

| file | findings | changes | verdict | batch |
|---|---|---|---|---|
| `CiSpendPollService` | L 820 (621); F 51 (41); C 14 `processAttempt` | 2 / 2 | Fix the length and `processAttempt` (two classes). **Keep** the fan-out, down from 41 to about 28. | B6 |
| `CiUsageArtifactReader` | N 432 `validate` | 1 / 1 | Fix. `validate`: the header checks (schema, suite, run) move out. | A11 |

**`service/comingup/`**

| file | findings | changes | verdict | batch |
|---|---|---|---|---|
| `ComingUpAssembler` | L 1455 (990); F 35 (28) | 19 / 16 | Fix. Four classes out, in three PRs (§5). | B4 |
| `ComingUpWarningMerger` | N 216 `merge` | 6 / 6 | Fix. `merge`: reading the served warnings and building the entries get one method each. | A1 |
| `SurpriseScore` | N 256 `gapWordFromDays` | 3 / 1 | **Keep.** A band ladder that reads as a table. | — |

**`service/evaluation/`**

| file | findings | changes | verdict | batch |
|---|---|---|---|---|
| `AuroraResultHandler` | N 755 `processBatchResponse` | 6 / 3 | Fix. `processBatchResponse`: choosing the candidates and scoring the viable places move out. | A9 |
| `BriefingGlossService` | L 693 (463); F 27 (ok) | 23 / 13 | **Limit (T0).** Its code is under 500 lines; only Javadoc takes it over. Its fan-out is annotations and JDK types. | T0 |
| `EvaluationServiceImpl` | F 35 (29) | 19 / 7 | **Keep.** A front door over the evaluators (29). | — |
| `ForecastResultHandler` | L 924 (440); F 38 (33) | 26 / 11 | Length: T0. **Keep** the fan-out: moving the canopy code out leaves it at 32, so nothing is gained. | — |
| `MetricsLoggingDecorator` | P 9 `logApiCall` | 6 / 4 | Fix. `logApiCall` takes one outcome record. | A14 |
| `PromptBuilder` | L 1186 (762) | 28 / 14 | **Keep** (762 code lines). Nearly half are prompt text. One prompt, read as one. | — |
| `PromptUtils` | C 14 `balancedObjectAt`; N 485 `balancedObjectAt` | 1 / 0 | **Keep.** A character scanner; its state does not split well. | — |
| `SlotAtmosphereWriter` | C 15 `write`; N 8,192 `write` | 11 / 6 | Fix. `write`: one method per group of columns. The transaction stays on `write`. | A10 |
| `SupersedingDispositionService` | C 13 `supersededLocations`; N 480 `supersededLocations` | 3 / 1 | Fix. `supersededLocations`: next trigger per place, then latest row per place. | A9 |

**`service/pipeline/`**

| file | findings | changes | verdict | batch |
|---|---|---|---|---|
| `PipelineOrchestrator` | L 1412 (735); F 42 (28) | 25 / 15 | Fix the length (three classes, §5). Fan-out lands at 27: **keep**. | C6 |

**`service/runs/`**

| file | findings | changes | verdict | batch |
|---|---|---|---|---|
| `AdminRunsService` | F 28 (ok); N 320 `list` | 4 / 4 | Fan-out: T0. Fix `list`: collecting the runs, then building the items, then the page. | A2 |
| `CycleFactsLoader` | N 384 `load` | 1 / 1 | Fix. `load`: one method each for the notes, the run ids and the members. | A2 |
| `RunClassifier` | C 18 `jobName` | 4 / 4 | **Limit (T0).** `jobName` is one switch used as a table. | T0 |
| `RunsCallsService` | C 14 `purpose` | 1 / 1 | **Limit (T0).** `purpose` is one switch used as a table. | T0 |
| `RunsLoader` | F 27 (ok); N 288 `evalRow` | 2 / 2 | Fan-out: T0. Fix `evalRow`: the status, its note and its tone become a small record. | A2 |
| `ScheduledFiresLister` | C 13 `rows`; N 241 `rows` | 2 / 2 | Fix. `rows`: one method adds one fire and its children. | A2 |

**`service/warnings/`**

| file | findings | changes | verdict | batch |
|---|---|---|---|---|
| `WarningFeedParser` | N 384 `parseFeature` | 2 / 2 | Fix. `parseFeature`: the identity and status checks, then the geometry, move out. | A1 |
| `WarningOverlay` | N 248 `overlayRows` | 2 / 2 | Fix. `overlayRows`: one method finds one row's warning ids. | A1 |
| `WarningPollingJob` | C 13 `runPoll`; N 1,440 `runPoll` | 3 / 3 | Fix. `runPoll`: the snapshot step and the closing report move out. The epoch bump keeps its place. | A1 |
| `WarningRegions` | C 14 `of`; N 234 `of` | 2 / 2 | Fix. `of`: an `isShown(region)` test; the totals get their own method. | A1 |

**`util/`**

| file | findings | changes | verdict | batch |
|---|---|---|---|---|
| `EclipseCalculator` | N 288 `visibleMaximumT` | 2 / 0 | Fix. `visibleMaximumT`: move the coarse scan and the bisection to one method each. | A11 |
| `PointSnowpack` | C 14 `compute`; N 608 `compute` | 1 / 1 | Fix. `compute`: move the missing-hour count and the melt step out. Keep the order of the arithmetic. | A11 |
**After T0 the committed files are the truth** (`backend/checkstyle-metrics-budget.json`, `-sizes.json`,
`-exemptions.json`). Some fan-out figures in this table are one off from them.

## 4. The permanent exemptions

34 findings in 30 files, named in §3 as **Keep**. T0 records each in a file the script reads
(`backend/checkstyle-metrics-exemptions.json`: file, limit, reason, ceiling). A ceiling is today's value, or the value after its
batch, plus about a tenth. Going over it fails the build. A new exemption, or a higher ceiling, needs the owner.

| why it stays | findings |
|---|---|
| It exists to join many parts: a front door, an adapter, or a line of steps with one collaborator each | 16 fan-out |
| One text or one data model, read as a whole: `PromptBuilder`, `AskSnapshot`; and `OpenMeteoClient`, whose retry methods must stay on the bean | 3 length |
| A flat list of guards or bands, or a scanner: `SkyCondition`, `SeaState`, `SurpriseScore`, `AskWindowId`, `PromptUtils`, `RewindFilter`, `AccountController` | 7 path, 2 branch |
| One parameter per database column (five repository methods), and `AuroraStateCache.become`, a private write of the whole state | 6 parameters |

**What a split did not fix.** I tried each fan-out fix on a skeleton. `BriefingService`, `ClaudeAskEngine`,
`AskSnapshotBuilder`, `ForecastResultHandler` and `SkyRatingEvalOverviewService` stay well over 25 whatever moves, because their
constructors alone name most of the types. New Spring beans would hide the number, not the coupling, so the plan does not add them.

## 5. The batches

**T0 goes first and alone.** Then the A batches and the B batches run side by side. The C batches come last, in this order.
Each batch is one PR unless it says otherwise. No two batches touch the same source file or the same test class; the exceptions
are in "waits for". **"2 lenses"** means equivalence and tests. **"Full"** means about six lenses plus refuters.

**T0: correct the limits.** `checkstyle-metrics.xml`, `checkstyle_budget.py`, the exemptions file, its shell tests,
`dev-and-testing.md` and `code-quality-plan.md` §6. The tests must prove four failures: a file over its ceiling, a stale
exemption, an exemption with no reason, and a comment-only line that must not count. Risk low. Size small. 2 lenses.

### A. Small methods (14 PRs, low risk unless marked)

Technique: named private methods in the same class, or a private record. No new beans. Size: under 300 changed lines each.
**Tests first** lists what to check or add before the code moves; each mutant named must fail a test.

| batch | files | tests that must exist first, with mutants | risk | review |
|---|---|---|---|---|
| A1 Warnings | `WarningFeedParser`, `WarningOverlay`, `WarningPollingJob`, `WarningRegions`, `ComingUpWarningMerger` | A failed snapshot then a good update; bump the epoch when nothing was stored; clear the pending flag too early | medium | 2 |
| A2 Runs screen | `AdminRunsService`, `CycleFactsLoader`, `RunsLoader`, `ScheduledFiresLister`, `RunCostProfileService` | One row per tab; swap two `tabOf` tests; drop the running cycle that is out of range. `RunsLoader` is tested only through other classes: add its own | low | 2 |
| A3 Ask rules | `AskCompanionLine`, `AskReadyFreshness`, `CaffeineAskAnswerCache`, `KeywordAskIntentMatcher`, `ReadyIntentRules`, `PlaceMatching` | Two stale reasons at once (the first must win); store a personal answer under the shared key. No test names `PlaceMatching`: add a test class | medium: a wrong key shows one reader's answer to another | 2, plus a privacy lens |
| A4 Ready store | `AskReadyStore`, and its caller `AskReadyPrecompute` | Swap two same-typed values in the record | low | 2 |
| A5 Tide and surge | `TideAlmanacSource`, `TideFactDeriver`, `StormSurgeFactsBuilder`, `SurgeCurveService` | Golden almanac event with its key order; make the height test greater-or-equal | medium | 2 |
| A6 Seas | `BigSeasBuilder`, `MarineClient`, `MarineWaveRefreshService` | No hour inside the window (the midpoint rule); two equal peaks (the first wins) | low | 2 |
| A7 Refresh jobs | `SnowStateRefreshJob`, `WildlifeComfortRefreshJob`, `GridCellBackfillJob`, `SolarOffsetTrigger`, `ImoCalendarParser`, `RegionDriveDurationService` | Fetch fails, write fails, short reply; drop one outcome report; keep going after the failure limit | medium: scheduled | 2 |
| A8 Regions and rules | `RegionService`, `NameNamespaceGuard`, `CoverageReasons`, `AsOfEventResolver`, `CycleLocationOutcomeResolver`, `BluebellConditionService`, `BriefingEvaluationService` | Every `CoverageReason` at its boundary; a name that clashes twice. `NameNamespaceGuard` has no test class of its own: add one | medium | 2 |
| A9 Batch building | `BatchSubmissionService`, `ForceEvalHeadlineSelector`, `ForceSubmitBatchService`, `SupersedingDispositionService`, `AuroraResultHandler` | The tracking row fails to save (must throw); the job run fails (must not throw); the cap falls inside a cell | medium: paid batches | 2 |
| A10 Slot atmosphere | `SlotAtmosphereWriter`, `BriefingSlotBuilder` | A second write with each group absent: surge goes to null, aerosol, weather and comfort keep their old values. Mutant: clear any other group | medium | 2 |
| A11 Clients and sums | `OpenRouteServiceClient`, `OpenMeteoArchiveClient`, `OpenMeteoResponseParser`, `DrivePoint`, `EclipseCalculator`, `PointSnowpack`, `CiUsageArtifactReader`, `SchedulerController` | Golden numbers for the two calculators; JSON of `baseDto` | low | 2 |
| A12 Cloud approach | `OpenMeteoService`, `CloudPointCacheReader`, `CloudAugmentation` | Swap latitude with longitude, and event time with current time | low | 2 |
| A13 Rating store | `OutcomeRatingService`, `OutcomeRatingStore` | Each write mode; swap the rating with the seen tag. The migration test runs only in CI | medium | 2 |
| A14 Sky eval runs | `SkyRatingEvalService`, `SkyRatingEvalBatchService`, `MetricsLoggingDecorator` | One orphan and one failing batch in the same tick | low | 2 |

### B. Big classes, plain moves (11 PRs)

Technique: package-private helpers, built inside the existing constructor. The public class keeps its name, constructors and bean.
Lines are code lines from the skeletons, as "what leaves; what stays".

| batch | what moves | lines | tests that must exist first, with mutants | risk | review |
|---|---|---|---|---|---|
| B1 `BatchResultProcessor` | `ForecastBatchPass`; `BatchResultRouter` (parse the id, route, find the place) | 361 together; 259 | The 87 tests there already. Mutants: replace instead of merge for bluebell; skip the flush after a stream failure | medium | 2 |
| B2 `NoaaSwpcClient` | `NoaaSwpcParser` | 277; 271 | Its four test classes call the parse methods, so one-line delegates stay | low | 2 |
| B3 King and Spring tide | `TideTopicSupport` | 143; 154 | Golden topics for both strategies. Mutant: test height for the king label | low | 2 |
| B4 `ComingUpAssembler`, 3 PRs, in order: coincidence, tide, sky | `CoincidenceMerger`, `TideEntryEnricher`, `SkyEntryEnricher`, and `StagedEntry` | 268, 231, 225, 59; 292 | A golden feed as JSON, with a merged pair, all eclipse kinds and a king tide. Mutant: swap the merge host | medium | 2 |
| B5 `WorldTidesIngestionService` | `TideSourceComparison`, `TideFetchWindows` | 91, 61; 395 | Existing diff and merge tests. Mutant: compare the raw source | low | 2 |
| B6 `CiSpendPollService` | `CiSpendStore`, `CiRunReader` | 215, 169; 284 | Failure half-way through a poll keeps the rows already stored | low | 2 |
| B7 `SkyRatingEvalOverviewService` | `SkyEvalHistory`, `SkyEvalStats`, `SkyEvalRuns` | 195, 174, 143; 277 | Golden JSON of the overview | low | 2 |
| B8 `ClaudeAskEngine` | `QuestionWindows`, `AskToolCalls` | 90, 96; 355 | Existing wire and latch tests; the request JSON byte for byte. **Waits for A4** (shared test class) | medium: paid calls | 2, plus a prompt lens |
| B9 `AskSnapshotBuilder` | `AskNightsBuilder`, `LaterWindows` | 128, 128; 302 | Golden snapshot JSON | medium | 2, plus a prompt lens |

### C. The riskiest, last (10 PRs)

| batch | what moves | lines | tests that must exist first, with mutants | risk | review |
|---|---|---|---|---|---|
| C1 `LocationService` | `LocationFields` (checks and field rules) | 254; 327 | One test per scoped write, read back from the database. Mutant: use `save` for `enabled` | medium-high | full |
| C2 `DynamicSchedulerService` | `JobFireRecorder`, `ConfigGatedJobs`, `ScheduleChanges` | 100, 69, 83; 441 | The 14 test classes that build it. Mutants: record the finish before the outcome; skip the orphan sweep | medium-high | full |
| C3 `ScheduledBatchEvaluationService`, 2 PRs | `SubmissionDispositions` and `ScheduledBuckets`; then `AuroraBatchSubmitter` | 174, 202, 101; 212 | One bucket fails and one succeeds; the running flag is freed after a throw | high: paid batches | full |
| C4 `AuthenticationService.login` | Nothing leaves the class | — | Locked, unknown name, wrong password, disabled account, a stored value no password can match, and a spent fallback budget, each counting the password checks. Mutants: skip either dummy check; record a failure before the loop ends | high: security | full, with a security lens |
| C5 `BriefingService` | `ServedBriefingFlight`, `SimulatedEclipseOverlay`, `BriefingBulkResolvers` | 79, 48, about 35; about 470 | Two callers at once share one build; an epoch bump during a build; the served JSON | high: every page load | full |
| C6 `PipelineOrchestrator`, 2 PRs | `CycleBatchWaiter`; then `CycleRetry` and `CycleFinisher` | 122, 127, 91; 463 | Resume after a restart in each phase; a timeout; an abort that schedules a retry. Mutant: dispatch the tail before the run is finished | high | full |
| C7 `EvaluationViewService`, 2 PRs | `ServeTriageLoader` and `LocationViewMerger`; then `RatingResolution` | 198, 104, 130; 405 | Golden served rows for each retraction and freshness case. Mutant: let arrival time beat submission time | highest: every rating shown | full |

**Order by value:** B1, B4, B8 and B9 first, then A9, A3 and A5, then the rest of A and B. C4 may move earlier if the
security review is free. **If the work must stop early, stop after B:** 102 of the 112 fixes are in, and the ten left are the risky ones.

## 6. What a batch could break, and the rule

| invariant | where | rule |
|---|---|---|
| Wire format | A1, A2, A5, A11, B3, B4, B7, B9, C5, C7 | Golden JSON before the move, through the real Jackson 3 mapper. No record that is served changes its fields or their order |
| Column-scoped writes | A8, A13, C1 | The repository call stays in the service, with the same arguments. Helpers check and compute; they never save |
| Transactions | A10, A13, B5, C1 | `@Transactional` works only through the bean. Annotated methods stay public on it. A helper never carries the annotation |
| Self-calls | C6 | Its retry calls the cycle methods on itself. Pass a callback to the same instance; do not route it through the proxy, which would change what runs |
| Retry, breaker, rate limiter | A6, A11, A12 | Annotated methods stay on the bean and are called through it, as today |
| Scheduling | A7, C2 | Job keys, `@PostConstruct` registration and outcome reports stay in the bean, in the same order |
| Threads and locks | C3, C5, C6 | The lock, the flag and its `finally` move together or not at all. The epoch is read at the same point |
| Submission order | A8, A9, B1, C7 | Writes are ordered by submission, never arrival. The instant is passed on, never taken again |
| Epoch bumps | A1, A7, A8, C1 | Same place, same condition |
| Prompt text | B8, B9, A12 | No prompt string, tool text or schema moves. Compare the request JSON byte for byte. Never touch a prompt-regression assertion |
| Migrations | none | No batch adds or edits one |
| Log lines | B1, B2, C2, C3 | About 41 test classes listen to a class's logger by name. A moved line keeps the host's logger |
| Fields read by name | A7, C3, C5 | Tests read `servedMemo`, `cache`, `running`, `forecastBatchRunning` and `auroraBatchRunning`. In C5 `servedMemo` moves, so either it stays or that one test is edited and listed |
| Null and evaluation order | all | An extracted method must not work out a value the old code skipped. Guards run in today's order |

## 7. Rules for every batch

1. `code-quality-plan.md` §3 and `shell-app-split-plan.md` §4 apply. Move code; do not improve it. A fault found on the way
   gets its own PR.
2. **Tests first.** Add the missing tests against today's code, run the named mutants, then move.
3. **Existing tests stay unedited.** The exception is a changed parameter list (A4, A12, A13, A14): change only the call, and
   list each edit in the PR. #2088 did this across 25 test classes.
4. **Constructors stay.** Tests build these classes directly.
5. **New classes go in the same package.** The mutation workflow is split by package.
6. Before a batch starts, find its lines again and check the open PRs. **#2355 (sky ratings without a headline) is open** and
   changes `EvaluationViewService`, `AskPromptBuilder`,
   `AskTools` and `PromptBuilder`. Only C7 here touches one of them, so C7 waits for it.

**Shared files, and how to avoid conflicts**

| file | rule |
|---|---|
| `checkstyle-metrics-budget.json` | Never merge by hand. Merge `main`, run `./mvnw checkstyle:check@metrics`, then `checkstyle_budget.py write`. Only neighbouring rows conflict |
| Exemptions file (T0) | Only the batch that owns a row edits it |
| `changelog.d/` | One file per PR |
| Reference docs | Each batch edits only lines that name its own classes. If two open PRs touch one file, the later one merges `main` |
| This plan's log (§11) | One row per PR, added last |

## 8. The proof for each batch

1. **The budget falls.** `write` lowers it, `check` passes, and the PR states the sum before and after. A new class adds no row.
2. **Coverage per class:** 95% lines and 90% branches, for each new class too. A helper that leaves its host can drop below the
   gate alone, so check it before the review.
3. **Changed lines:** 90%, with `diff-cover`.
4. **Equivalence.** For a move: compare the old and new bodies after normalising indentation, names and qualifiers, and put
   what is left in the PR. For a rewritten method: a table of inputs run against the old and new versions in a scratch copy.
5. **Goldens** are written on the old code and pass unedited on the new.
6. **Mutants:** the ones named in §5, run in a separate worktree and restored with `cp`; then the mutation tool on the new classes.
7. The full local gate, then CI. Testcontainers tests run only there.
8. **Eight batches touch a path that asks for the paid prompt check:** A3, A4, B8 and B9 (Ask); A9, A10, A11 and A14 (sky).
   `scripts/prompt-regression-paths.sh` says which. The `run-prompt-regression` label goes on last and never blocks a merge.
   No batch changes the sky prompt, its user message or the schema, so none waits for the owner's Sky Eval.

**How many PRs:** 1 + 14 + 11 + 10 = 36, plus one that closes the series: **37**. Expect 33 to 42, as some will merge and some
will split. **How many at once:** three or four builds. More would only queue, because merges are one at a time. **CI took 11 to
18 minutes** on today's runs, so 37 PRs need at least 7 to 11 hours of CI in a row, and about double if each has one
round of fixes. Reviews come on top.

## 9. Decisions for the owner

**Decided by the owner, 2026-12-25:** 1, 2 and 3, yes. The owner also asked for several builders at once (5). Decision 4 is the planner's:
yes, each edit listed in its PR.

| # | question | recommendation |
|---|---|---|
| 1 | Correct the length, fan-out and `switch` rules (§2)? | **Yes.** It removes 62 findings that no change to the code should remove |
| 2 | Keep an exemptions list with ceilings (§4)? | **Yes.** It also closes the hole in the budget |
| 3 | Accept the 34 named exemptions? | **Yes.** The ones to look at are `PromptBuilder`, `AskSnapshot`, `AskService` and `BriefingService` |
| 4 | May four batches edit existing tests, where only a call changes? | **Yes**, each edit listed in the PR |
| 5 | May batches be built side by side? `CLAUDE.md` step 7 says one phase after another | **Yes** for A and B. **No** for C: one at a time |
| 6 | Fix the quiet files too (30 changed twice or less in six months)? | **Yes, but only inside the A batches.** They are cheap there. On their own they would not repay a PR |

## 10. The review of this plan

I read all the flagged methods in some 55 files, and the outlines and call graphs of the 20 largest classes. I split 17
classes into skeletons and measured them. I then did one split for real, in a throwaway worktree.

**The real one: `BatchResultProcessor`.** `ForecastBatchPass` became its own class. It compiled, and all 156 tests in that class's
suites and `ForecastResultHandlerTest` passed with no test edited. It still broke formatting rules, and was thrown away.

**What the review changed:**

- **Skeletons flatter fan-out.** B1's new class measured 20 on paper and 27 for real, because it had been a nested class. B1 now
  moves two classes; without the routing methods the pass measures 21. Expect other new classes to land one to three higher.
- **`BriefingService` lost a step.** A class for the build run would itself have a fan-out of 32. Three small classes clear the
  length without it. Two are not enough: that leaves 502 lines.
- **`ForecastResultHandler` moved from "fix" to "keep".** Its split left the fan-out at 32.
- **The one-line techniques were re-read against the code,** and about half were rewritten. The first draft had described some
  methods wrongly.
- **Three splits clear the length but not the fan-out by a little:** `PipelineOrchestrator` 27, `CiSpendPollService` 28,
  `ScheduledBatchEvaluationService` 26. Moving one more type may do it. If it does not read better, keep the exemption.

**What I did not check:**

- No split but B1's has been compiled. None has been through the full gate.
- No mutant has been run. The ones in §5 are proposals, and some tests they need may already exist.
- Coverage of the new classes alone is not measured.
- I did not start the application, so proxies and scheduling were checked by reading only.
- `BriefingBulkResolvers` and `BatchResultRouter` are estimates, not skeletons.
- "Same test class" was checked by class name and constructor calls, not by running the batches together.
- Test sources, scripts, SQL and the frontend are out of scope. So is any debt these six limits do not see.

## 11. Log

| date | batch | PR | findings before → after | notes |
|---|---|---|---|---|
| 2026-12-25 | plan | — | 208 | Survey at `ec1ab62c` |
| 2026-12-25 | B4 part 1 | #2552 | 112 → 111 | `CoincidenceMerger` and `StagedEntry`. Until part 3 the merger and the assembler import each other's helpers. Part 2 ends that: `tideFacts` and `eventWaterFacts` go to `TideEntryEnricher`, and `parseDate`, `peakDateOf`, `datesOf`, `nb`, `regionScopeFact` and the shared constants to a small package-private `EventFacts`. It also points `ComingUpAssemblerLabelsTest` at the merger and deletes the two delegates. The golden feed alone misses some cases (ties, two runs for one supermoon, blank partner title), so run the existing Coming up tests with it |
| 2026-12-25 | B9 | #2551 | 85 → 84 | `AskNightsBuilder` and `LaterWindows`; fan-out 43 → 35, exemption ceiling 44 → 38. Golden snapshot JSON passed unedited after the move |
| 2026-12-25 | B8 | PR #2558 | 84 → 83 | `QuestionWindows` and `AskToolCalls`. The tool-input converter stays in the engine: its two defensive branches put `AskToolCalls` under the per-class coverage gate. Engine fan-out 44, ceiling 53 → 49 |
| 2026-12-25 | B4 part 2 | PR #2561 | 83 → 82 | `TideEntryEnricher` (the tide entries, their fact rows, and the superlative and threshold passes) and `EventFacts` (event types, date readers and labels, `regionScopeFact`, `withoutKeys`, `isTideRun`, so that neither the merger nor the tide code refers back to the other). `ComingUpAssembler` no longer breaks the length limit. Seen on the way, not fixed: only the two bar reads degrade, so a peak, statistics or run-peak history read that throws for an eligible tide run fails the whole feed |
| 2026-12-25 | B1 | PR #2563 | 82 → 81 | `BatchResultProcessor` split into `ForecastBatchPass` and `BatchResultRouter`; tests added for stored counts, tokens and flushes |
| 2026-12-25 | A1 | PR #2568 | 81 → 74 | Warnings: named private methods in the five classes; no new class, no exemption. Characterisation tests first (`overlayRows` had only its empty case). Old and new outputs match over generated feeds, documents, polls, rows and regions; `meta` and `byFamily` key order varies per JVM (`Map.copyOf`), so compare those with keys sorted |
| 2026-12-25 | A2 | PR #2573 | 74 → 67 | Runs screen: private methods and records only, no new classes, no exemptions. `RunsLoader` has its own test class (`RunsLoaderTest`, the sky eval rows) and `AdminRunsServiceQueriesTest` pins the query order, including the running cycle that started before the range (its facts are loaded but no served field shows them, so only a call check catches dropping it). JSON from the old and new code over 150 generated data sets was identical |
| 2026-12-25 | A7 | PR #2575 | 67 → 60 | Refresh jobs. All seven findings were private method extractions; no new class, no exemption. `WildlifeComfortRefreshJob` gained a private `ForecastFetch` record (responses or the failure), so a null reply and an exception with no message behave as before. `SolarOffsetTrigger` keeps the reading of the event in `fireFor` and moves offset, clamp and sane range to `fireAt`. Old against new: 4,000 generated scenarios each for the wildlife, grid cell and region drive services and 1,500 for snow (same calls, log lines, reports and exception types), every day of 2027 and 2028 for the trigger, 40,000 generated texts for the parser |
| 2026-12-25 | A6 | PR #2581 | 60 → 55 | Seas: private methods and one private record (`EventPass`), no new classes, no exemptions. Old and new code agree on results, log lines and call order over generated inputs (40,000 peak windows, 6,000 big-seas builds, 4,000 refresh passes). The `anyInside` flag in `peakHourIndex` cannot change a result with an hourly series. Seen, not changed: a NaN wave height, which the API does not send, would hold the peak if it came first |
| 2026-12-25 | A8 | PR #2585 | 55 → 45 | Regions and rules: private methods and records only, no new classes, no exemptions. `NameNamespaceGuard` has its own test class now. Old and new code gave the same results, exceptions, collaborator calls and log lines on 41,128 generated cases. Seen on the way, not fixed: a quoted `"NaN"` in `PUT /api/regions/{id}/base` reaches the save; separate fix |
| 2026-12-25 | B4 part 3 | PR #2600 | 45 → 45 | `SkyEntryEnricher` (the sky types and the unrecognised-type fallback); `isMinorMeteor` to `EventFacts`; the assembler's partner staging and entry list became two private methods. `ComingUpAssembler` had no finding left to remove, so the sum does not move. The sky code writes no log line, so it takes no logger. Old and new code agree on JSON, errors, log lines and calls over 20,000 generated feeds. Seen, not changed: an event with a null type fails the whole feed with a bare `NullPointerException` (no source sends one) |
| 2026-12-25 | A13 | PR #2590 | 45 → 40 | Rating store. `rate`: private methods for the two request checks, the two date checks and the reply. The store keeps one `upsert(RatingWrite)`; the eight- and nine-argument overloads had no main caller. One new record, no exemption. `OutcomeRatingWriteModesTest` goes through `rate` and the real store, so it passed unedited across the change. Old against new on H2: 6,000 generated requests, identical results, exceptions, collaborator calls, log lines and stored rows. H2 has no pairing CHECK, so the 409 on real SQL and the Postgres insert race are proven only by `OutcomeRatingMigrationTest` in CI |
| 2026-12-25 | B3 | PR #2606 | 40 → 38 | `TideTopicSupport` holds what the two tide strategies share; `SpringTideHotTopicStrategy.detect` builds a day in `dayTopic`. `Alignment` stays a record in `KingTideHotTopicStrategy`, and one-line delegates stay there, because the existing tests name them. Golden topics pass on the old and new code; old and new agreed on topics, JSON, exceptions, calls and log lines over 60,000 generated cases. The uncalled `isPerigeanSpring` and `isSpringNotKing` were deleted: once the shared code left, they alone put both classes under the per-class coverage gate, and the pom already held a lowered floor for the second, now removed |
| 2026-12-25 | A12 | PR #2607 | 38 → 34 | Cloud approach: both approach methods and the reader's take `DirectionalCloudFetcher.ApproachQuery`; `CloudPointCacheReader` gains private `coneCloud`, `farSolarCloud`, `coneTrend`, `upwindSample` and two records. The reader's cone loop stays one cell at a time, so a broken cell before a missing one still warns. Old and new matched over 160,000 generated calls (results, exceptions, log lines, client and job-run calls, the built user message) |
| 2026-12-25 | B2 | PR #2605 | 34 → 32 | `NoaaSwpcParser` takes the parse methods and `viewlineSummary`; the client keeps one-line delegates, so its four test classes are unedited. The two Kp readers share one row loop; `parseViewline` is named steps. `NoaaSwpcFeedRepliesTest` pins value, age and log line per feed and reply shape. Old against new: 240,000 generated parses, broken ones included, identical. Seen, not fixed: an empty list, header row or renamed column is a readable reply, so it replaces a good cached value with nothing; a legacy array row after object rows is skipped as the header |
| 2026-12-25 | B5 | PR #2609 | 32 → 31 | `TideFetchWindows` and `TideSourceComparison`; `FetchWindow` and a one-line `resolveFetchWindow` stay on the service, where tests use them. No test calls WorldTides. Old and new code gave the same requests, calls, rows, results, exceptions and log lines on 8,000 generated cases. Seen, not fixed: a 200 answer with an empty list deletes the stored forward window; a backfill keeps asking for every remaining chunk after a rate-limit answer; a metrics write that throws after a merge reports the fetch as failed |
| 2026-12-26 | A11 | PR #2620 | 31 → 20 | Clients and sums: private methods only, no new classes or exemptions. Golden figures for the eclipse and snowpack sums and golden scheduler JSON written on the old code. Old and new code agreed over 56,500 generated cases |
| 2026-12-26 | B6 | PR #2624 | 20 → 18 | `CiSpendPollService` split: `CiRunReader` (GitHub reads, call budget) and `CiSpendStore` (writes, pricing). Fan-out 41 → 27, exemption ceiling 42 → 29. Old against new over 8,000 generated cases: no difference |
| 2026-12-26 | B7 | PR #2631 | 18 → 16 | `SkyRatingEvalOverviewService` split into `SkyEvalHistory`, `SkyEvalStats` and `SkyEvalRuns`; fan-out 45 -> 27, exemption ceiling 44 -> 29. Golden JSON, call order and log lines recorded on the old class; old and new agree on 20,000 generated histories |
| 2026-12-26 | A10 | PR #2640 | 16 → 13 | Slot atmosphere: `write` has one private method per column group, the transaction stays on `write`. `BriefingSlotBuilder`'s tide snapshot load moved to `BriefingSlotTideFacts` (fan-out 26, now within 25). No new class, no exemption. Old and new agree on 20,000 slot and 20,000 write cases |
| 2026-12-26 | A14 | PR #2646 | 13 → 9 | Sky eval runs: orphan reclaim and tick report into private methods; new package-private record `SkyEvalReply` for `persistResult` (nested it put the service's fan-out over 25); private `CallReport` for `logApiCall`. Old and new code agree on calls, stored rows, exceptions, log lines and reports over 11,500 generated cases. Seen, not fixed: a batch result repeated, or with a run index outside 1..N, is stored and counted again. `MetricsLoggingDecorator` is never built in production (its only caller passes no job run), so it goes next |
| 2026-12-26 | C1 | PR #2656 | 9 → 8 | `LocationService` 561 code lines. `LocationFields` (static, package-private, no logger) takes the field checks, the new-entity building and the heights, tide point and drive point rules; every repository call, the name and region checks, the mist-prone log line and all after-commit work stay in the service. Old and new code agreed on 16,000 generated requests against H2 (results, rows, calls in order, exceptions, log lines); the first run missed a planted fault because it rarely restated a stored floor or tide point, so the generator was biased to. An independent review compared 912,000 more. 43 of 45 mutants caught at first, then one more after a new pin; the last is equivalent (`isFinite` in `isValidCoordinate`). Seen, not fixed: `add` does not range-check elevation, and it looks up and saves the name untrimmed while the clash guard and `update` trim it |
| 2026-12-26 | C4 | PR #2657 | 8 → 6 | `AuthenticationService.login` split into private steps plus a private `PasswordCheck` record; nothing left the class. New `AuthenticationServiceLoginStepsTest` pins the call order, encoder calls, messages, log lines and the lock edges on the real limiter. Old and new agree over 326,000 generated sign-ins across the builder and two independent reviews |
| 2026-12-26 | C2 | PR #2660 | 6 → 5 | Scheduler: package-private `JobFireRecorder`, `ConfigGatedJobs` and `ScheduleChanges`, built in the constructor; no exemption. Every job-config save, the fire wrapper and the lock stay in the service, which is at 486 code lines, 14 under the limit. If it needs room again, the three read-only cycle questions (`isJobActive`, `otherCycleJobDueWithin`, `firesLaterTodayUk`) can leave together. Old and new agree on calls, stored rows, exceptions and log lines over 40,000 generated sequences, and over 900,000 more in review |
| 2026-12-26 | C3 | PR #2662 | 5 → 4 | `ScheduledBatchEvaluationService` 623 → 345 code lines. Package-private `SubmissionDispositions` (206: what happened to each candidate, the pre-fetch calls) and `ScheduledBuckets` (117: which buckets a cycle submits, their outcomes and log lines), neither a bean. Both running guards, their `finally` blocks and every submission stay in the service. Old and new agree on stored rows, submissions, exceptions and log lines over 20,000 generated runs, and over 150,000 and 170,000 more in review; 44 planted faults caught. A test releases up to four starts together for 300 rounds per door and exactly one gets in each time. **Part 2 (`AuroraBatchSubmitter`) dropped:** the service is well under the limit, and the aurora flag, its `finally` and the submission would have to move together for no gain. The fan-out exemption stays, with its ceiling 36 → 35 |
| 2026-12-26 | C2 follow-up | PR #2665 | — | Scheduler: changes to one job happen one at a time, and a paused job no longer fires after an overlapping change. `JobTurns` holds one turn per job; the three read-only cycle questions left for `CycleJobQuestions` to make room |
| 2026-12-26 | C5 | PR #2666 | 4 → 3 | `BriefingService` 605 → 437 code lines, no exemption for its length. Package-private, none a bean: `ServedBriefingFlight` (the 30-second memo and the shared build), `SimulatedEclipseOverlay`, `BriefingBulkResolvers`. The build lock, the cache and the epoch stay in the service, read at the same points. Fan-out 49 → 45, its ceiling 50 → 49. `BriefingServiceServingPinTest` pins the served JSON and the shared build. Old and new agree over 9,000 sequences and 800 threaded ones; 40 planted faults caught |
| 2026-12-26 | C6 | PR #2668 | 3 → 2 | `PipelineOrchestrator` 736 → 466 code lines. Package-private `CycleBatchWaiter` (78: waiting for a cycle's batches, and its deadline), `CycleRetry` (182: the retry of failed requests and the budget it needs) and `CycleFinisher` (106: how a cycle ends, and the alerts it raises); fan-out stays 27. 55,000 generated cycle histories identical, old beside new. Two known faults were pinned as they are, and are fixed next: a failed read during the wait ends the cycle, and a timetabled cycle that finds the submission guard held is dropped. |
| 2026-12-26 | C6 follow-up | PR #2677 | — | A failed poll no longer fails a paid wait, to the same deadline. A timetabled cycle that finds the submission guard held waits up to ten minutes (`CycleGuardWait`, package-private), then is recorded as FAILED and the admins are told. A cool-off retry armed by "Run now" is skipped once a batch button has submitted. |
