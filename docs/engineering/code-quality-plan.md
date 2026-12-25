# Whole-codebase cleanup: measure, gate, decompose

**Status: Phases 1, 1b, 2a–2f-7b, 3a, 4a, 4b, 4d, 4e and 4f landed; Phase 3 (the heat strip, 3b on) and Phase 5 (Stryker survivors) in progress (2026-12-05).** Written against `main` at `026807ea`.

Owner goal (2026-12-04): "really clean up the whole code base". The owner strives for really good clean code; growth in
Ask PhotoCast is accepted as a new feature's growth, the rest is debt to pay down.

This plan does three things, in order: **measure** (so every claim has a number), **gate** (so the debt can only shrink
from here), **decompose** (the hotspots, one per PR, built by Sonnet under the usual review). Each phase PR follows the
protocol in §3 and the owner rule in `CLAUDE.md` ("How every code change is made").

### Phase log

| phase | branch | PR | date | notes |
|---|---|---|---|---|
| plan | `chore/code-quality-plan` | — | 2026-12-04 | Baseline measured (§1). Review: two lenses (gate mechanics; decomposition risk), about 30 charges, all folded in: the ratchet is a **sum** compared with the base branch (§2.3), not a per-file count; `failsOnError` leaks into a second Checkstyle execution; `ParameterNumber` on methods only is 59, not 0; MapView's JSX needs its own phase (§4). |
| 4b (1) | `refactor/scheduler-catalogue-declare-split` | #2063 | 2026-12-04 | `SchedulerJobCatalogue.declare()` split into 18 `declareX()` methods; declaration order pinned by `keys_declarationOrderIsPinned`. |
| 1B | `chore/checkstyle-metrics-budget` | #2065 | 2026-12-04 | Second Checkstyle execution `metrics`, counted budget (sum 515), `ratchet_sum.py` (sum vs base), `hotspots.py`. SonarCloud flagged the CLI path arguments (S8707); stood down on the PR. |
| 1F | `chore/eslint-size-complexity-ratchet` | #2064 | 2026-12-04 | Six ESLint rules at error with a bulk-suppressions file (sum 483), jscpd ceiling 0.5% (baseline 0.43%), directive guard test. Frontend gate is now five commands. |
| CI | `fix/ci-warm-local-dev-maven-cache` | #2067 | 2026-12-04 | Not a phase: the Backend job warms `-Plocal-dev` into the Maven cache (key bumped `-localdev-`), the root cause of the E2E job's Maven Central 429s. |
| 1b | `chore/mutation-workflows-green` | #2069 | 2026-12-04 | PIT plan step: `service.ci` and `service.warnings` had no shard (now shard 5). Stryker plan step: `quietDays.js`, `weekBest.js` matched no shard (now 7 and 10); no Stryker shard had run since 2026-11-25. Shard 2's score (93.3% on 11-11, floor 95; `dialogHistory.js` 82%) is NOT fixed here: it needs a fresh run against today's code, then tests. |
| 4b (2) | `refactor/scheduled-batch-submit-buckets` | #2070 | 2026-12-04 | ScheduledBatchEvaluationService: six identical bucket blocks folded into one loop over buildNonEmptyBuckets; applySubmissionFailures and doSubmitAuroraBatch split into named steps; persistOnOrphan takes the tasks record. Budget 515 → 507. |
| 4b (3) | `refactor/worldtides-ingestion-methods` | #2071 | 2026-12-04 | WorldTidesIngestionService: the forward fetch and the backfill share `toExtremeEntities`/`unusable`/`maskKey`; both split into call, store and failure steps; `recordFetch` takes the `FetchWindow`; `describeSourceChange`'s guards named. Budget 515 → 504. |
| 4b (4) | `refactor/location-service-add-update` | #2072 | 2026-12-04 | LocationService: `add` → validation, `TypeSets`, entity builder; `update` → one `apply*` step per field group, `PreviousPosition`, `propagateUpdate`; the valley-floor and tide-point clear/placement checks named. Budget −9 (515 → 506). |
| 4b (8) | `refactor/forecast-task-collector-prefetch-stage` | #2079 | 2026-12-04 | ForecastTaskCollector, part 1 of 2: the weather pre-fetch stage (`Prefetch`, `prefetchWeather`, `prefetchCloudPoints`, `scheduledPrefetchAbort`), `emptyTasks` and `TriageCounters` leave both collect methods; the per-candidate loop bodies are untouched (part 2). Budget 457 → 457. |
| 4b (9) | `refactor/forecast-task-collector-scheduled-pass` | #2081 | 2026-12-04 | ForecastTaskCollector, part 2 of 2: the scheduled triage loop's body moves into the inner `ScheduledPass` (`laneFor`, `skipIfTriaged`, `admit`, `deferToEvening`, `addWoodland`, `addBluebell`, `addSky`, `finish`); every log line, disposition and tally is unchanged. Budget 457 → 454. |
| 2a | `refactor/mapview-2a-leaf-controllers` | #2073 | 2026-12-04 | Eight Leaflet leaf controllers to `components/map/controllers/`, the filter storage helpers to `utils/mapFilterStorage.js`, `paneIsOffScreen` to `utils/paneIsOffScreen.js`; one test file per new file. MapView.jsx 9,348 → 8,898 lines. Suppressions sum 483 → 483 (MapView.jsx row unchanged: none of the moved code carried a suppression). |
| 4b (5) | `refactor/ask-answer-validator-steps` | #2074 | 2026-12-04 | `AskAnswerValidator.validate` split into named steps (cleanText, noneWhileOffered, unanswerable, turnedDownExit, nothingSurvivesExit, leadMismatch); the 8-parameter overload becomes 6 with `ReadyContext`; `validPicks` per-pick decision extracted. Budget 515 → 510. FileLength row stays (`clean` is called directly by eleven tests). |
| 1b (2) | `fix/stryker-dry-run-map-motion-race` | #2076 | 2026-12-04 | First real Stryker dry run since 11-25 (run 47311731911) failed in every shard on `WindowFirstShellMapMotion.test.jsx`: the transition stub's 0 ms timer raced React's async act. Stub made deterministic. No other racy test found (`mapMotion.test.js` uses a microtask and no `act`; the full dry run passes). |
| 4b (6) | `refactor/ask-prompt-builder-request` | #2078 | 2026-12-04 | AskPromptBuilder: the 7–11-argument `systemPrompt`/`systemPromptBlocks` overloads become one `SystemPromptRequest` record (`of` + `with` methods); the per-question tail split into `append*` helpers. Budget 496 → 489. FileLength row stays (prompt text). |
| 4b (11) | `refactor/prompt-builder-user-message-steps` | #2084 | 2026-12-04 | PromptBuilder: `buildUserMessage` → `appendCoreReadings`, `appendDirectionalCloud`, `appendCloudApproach` (`appendSolarTrend` with `appendTrendDirection`, `appendUpwindSample`), `appendMistTrend`, `appendDustContext`, `appendInversionForecast`, `appendForecastReliability`; user message byte-identical (golden master). Budget 482 → 479. |
| 2c | `refactor/mapview-2c-use-map-filters` | #2080 | 2026-12-04 | Filter state (`activeTypeFilters`, `minStars`, `showUnrated`, `showStandDown`, `darkSkyFilter`) and the two storage keys into `hooks/useMapFilters.js` with named actions; MapView.jsx 8,898 → 8,878 lines; suppressions sum 483 → 483. |
| 4b (10) | `refactor/batch-result-processor-forecast-pass` | #2083 | 2026-12-04 | BatchResultProcessor: `processForecastBatch` → inner `ForecastBatchPass` (`handle` → `recordFailedResult`, `rejectedStopReason`, `parseCustomId`, `route`, `locationOf`, `parseAndSink`; `failStream`, `logErrorSummary`, `complete`), `UsageTotals`, `Routing`; every log line and failure row unchanged. Budget 482 → 479. |
| 4b (7) | `refactor/woodland-user-message-helpers` | #2077 | 2026-12-04 | WoodlandPromptBuilder.buildUserMessage: the null-tolerant formatting ternaries become named helpers; a byte-for-byte golden test (`WoodlandUserMessageGoldenTest`) pins three inputs first. Budget 496 → 495. |
| 4b (13) | `refactor/stub-ask-engine-scripts` | #2089 | 2026-12-04 | StubAskEngine: keyword layer to `StubQuestionWords` (`asksAboutEarlierPicks` split into `pointsBack`/`namesNewPlaces`), the three scripts to `StubSpotsScript` (`askedWindows`, `leadSpots`, `choose`, `quotedWindows`, `framing` split), `StubNightScript`, `StubEventsScript`; `StubFailure` its own file; strings unchanged. Budget 468 → 457. |
| 2d | `refactor/mapview-2d-use-map-measurements` | #2082 | 2026-12-04 | `paneWidth` (ResizeObserver), the two strip heights and the rings toggle into `useMapMeasurements`, `footerLift` and its layout effect into `useFooterLift` (same file; two hooks because the effect's inputs are computed later in the body); MapView.jsx 8,878 → 8,781 lines; suppressions sum 483 → 483. |
| 4a (1) | `refactor/ask-tools-per-tool-classes` | #2086 | 2026-12-04 | AskTools → façade over `tools/AskToolContext` (accumulators, finish/fail/withWarnings, shared helpers) and six tool classes (`ListWindowsTool`, `RankSpotsTool`, `LookUpPlaceTool`, `RankNightSpotsTool`, `HotTopicsTool`, `ComingUpTool`); the pure matching statics to `tools/PlaceMatching` behind shims (pulled forward from PR 2 for FileLength). Also `PlaceSpellings`, `NamedAreaLookup` (look_up_place helpers), `AskPickOrder`, `WarningFactsBuilder`, split out to keep every new file under 500 lines and `AskToolContext` under the fan-out threshold. Public records, constants and the test-visible statics stay on `AskTools`. Budget 457 → 457 (the old `AskTools` rows moved with their methods; the long methods keep their rows in the tool classes for PR 2). |
| 4b (15) | `refactor/dynamic-scheduler-fires-installers` | #2091 | 2026-12-04 | DynamicSchedulerService: fire arithmetic (`calculateNextFireTime`, `scheduleFires`) to `ScheduleFires` split by schedule type; `prepare` and the `Installer` to `ScheduleInstallers` over a `ScheduleSpec` record (the 7-parameter overload gone); `updateSchedule` → `resolveScheduleChange` / `persistScheduleChange`. Messages and ordering unchanged. Budget 468 → 462. |
| 2b | `refactor/mapview-2b-camera` | #2085 | 2026-12-04 | Camera: `HeatBoundsController`, `FlyToController`, `FitBoundsController` to `components/map/camera/`, the geometry helpers to `camera/cameraGeometry.js` (plus a shared `holdUntilResize`), the fly/fit targets, heat-fit nonce, jump-fit sequence, in-flight flag and own-move stamp into `hooks/useMapCamera.js`; one test file per new file. MapView.jsx 8,781 → 8,441 lines; suppressions sum 483 → 481. |
| 2e | `refactor/mapview-2e-use-night-answers` | #2087 | 2026-12-04 | Night answers, fetch layer: `askNightUntilAnswered`, `nightScoresFor`, `mergePreviewRun` and their constants, the aurora/astro answer and retry state, the live aurora scores, the available-dates fetches, the Lite nights poll and the preview runs into `hooks/useNightAnswers.js` (composed of `useLiveAuroraScores`, `useNightAnswer`, `useAvailableNightDates`, `useAuroraNightsServed`, `useNightPreviewRuns`); the heat-point memos stay. MapView.jsx 8,441 → 8,029 lines; suppressions sum 481 → 481. |
| 2f-1 | `refactor/mapview-2f1-footer-toast-pills` | #2090 | 2026-12-04 | JSX: the counts footer, the scored toast (with its `toastGone` fade state and `toastShown` gate) and the two empty pills into `components/map/MapCountsFooter.jsx`, `MapScoredToast.jsx`, `MapEmptyPills.jsx`; §4.1's 2f cluster table added. MapView.jsx 8,029 → 7,884 lines; suppressions sum 481 → 481. |
| 4b (12) | `refactor/job-run-service-call-records` | #2088 | 2026-12-04 | JobRunService: the twelve 9–13-parameter logging overloads → five methods over `model/HttpExchange`, `CallOutcome`, `ModelUsage`, `TargetEvent`; the unused legacy `logApiCall(…, model, targetDate, targetType)` deleted; all callers and 25 test classes updated. Budget 448 → 436. |
| 4a (2) | `refactor/ask-tools-rank-steps` | #2092 | 2026-12-04 | Golden-JSON characterisation tests for all six Ask tools (`AskToolsGoldenJsonTest`, `src/test/resources/ask/golden/`); `rankSpots` and `rankNightSpots` decomposed into named steps, golden files unchanged. Budget 436 → 429 (448 → 441 measured before #2088 landed). |
| 4b (14) | `refactor/forecast-task-collector-region-pass` | #2094 | 2026-12-04 | ForecastTaskCollector, region-filtered admin path: `collectRegionFilteredBatches` → `regionFilteredCandidates`, `RegionPass` record, `admitRegionCandidate`; every log line, call order and the canopy exclusion unchanged. Budget 429 → 426 (448 → 445 measured before #2088 and #2092 landed). |
| 5 (1) | `test/stryker-shards-10-and-4` | #2093 | 2026-12-04 | Stryker shards 10 and 4: 8 and 31 survivors killed with direct util tests (`windowFirstRows`, `weekBest`, `windowFirstStrip`, `windowFirstTopics`; `locationAdmin`, `locationEdit`, `locationSheet`, `jobRunPanel`, `leaveBy`); 58 listed as equivalent. Projected 95.65 → 96.85 (floor 96) and 96.51 → 98.10 (floor 97). Module-level tables are only killable by a test that loads the module inside the test (`vi.resetModules()` + `await import`): `ignoreStatic` activates mutants in `beforeAll`, after a static import has run. |
| 5 (2) | `test/stryker-shards-1-and-5` | #2096 | 2026-12-04 | Stryker shards 1 and 5: 47 and 43 survivors killed with direct util tests (askConversation, auroraRamp, askModel, bigSeas, auroraBannerScores, areaFind, askTypeahead, askNights, askPeek, auroraChipLevel, askMapContext, bigSeasChips; mapMotion, mapCallout, mapDoor, mapEvents, mapLanding, mapLabels, mapChunk, mapDates, mapListReason); the 140 left in those files are listed as equivalent. Projected 94.24 → 96.79 (floor 96) and 93.70 → 95.43 (floor 95). |
| 2f-2 | `refactor/mapview-2f-2-bottom-left-chrome` | #2099 | 2026-12-04 | The viewline offer chip, `MapLegendPanel`, the desktop four-day `MapTopicStrip`, `TideUpsellPopover` and `MapTideStrip` (with `tideStripCollapsed` and `topicStripOpen`) into `components/map/MapBottomLeftChrome.jsx`. |
| 4d (A) | `refactor/openmeteo-cool-off-tracker` | #2100 | 2026-12-04 | §5.1 PR A: `OpenMeteoCoolOff` (cool-off state and decisions) and `OpenMeteoFailures` (static failure classification) out of `OpenMeteoClient`. |
| 5 (3) | `test/stryker-shards-6-and-7` | #2101 | 2026-12-04 | Stryker shards 6 and 7: 54 and 62 survivors killed (fresh-load suites for the module tables, edge cases in the map and plan utils). Projected 94.39 → ~96.54 and 93.41 → ~96.08 (floors 96; shard 7's margin is thin). |
| 4d (B) | `refactor/openmeteo-chunk-runner` | #2102 | 2026-12-04 | §5.1 PR B: `OpenMeteoChunkRunner`, one resilient chunk loop, replaces the briefing and air-quality copies; log and exception text per copy kept exactly. |
| 2f-3 | `refactor/mapview-2f-3-top-right-chrome` | #2103 | 2026-12-04 | Desktop top-right chrome (region jump, List button, colour key, filters) into `components/map/MapTopRightChrome.jsx`; the phone hosts stay in MapView. |
| 2f-4 | `refactor/mapview-2f-4-drilldown` | #2104 | 2026-12-04 | The region and window drilldown panels into `components/map/MapDrilldown.jsx` (`RegionLevel`, `WindowLevel`, `buildRegionPanelSlots`). |
| 2f-5 | `refactor/mapview-2f-5-top-left-chrome` | #2106 | 2026-12-04 | Top-left chrome and the window-control host (portal or inline) into `components/map/MapTopLeftChrome.jsx`. MapView 7,597 lines. |
| 4e (A) | `refactor/forecast-task-collector-scheduled-pass-file` | #2105 | 2026-12-04 | ForecastTaskCollector 1,420 → 596 lines: the scheduled pass into `ScheduledBatchPass` with `ScheduledPassDeps`, `CandidateLane`, `ScheduledTaskFactory`, `LiveRatings`, `TriageCounters`, `EligibilityAggregator`, `BatchTriageSupport`. Move-only, budget held at 418 (fan-out still 44; PR B removes the rows). |
| 5 (4) | `test/stryker-shard-2` | #2110 | 2026-12-04 | Stryker shard 2: 90 survivors killed (`dialogHistoryFresh`, `dialogHistoryEdges`, and table suites for `comingUpFeed`, `cycleView`, `dataDates`). Projected 91.06 → 95.34 (floor 95). Tests only. |
| 2f-6 | `refactor/mapview-2f-6-phone-peek` | #2111 | 2026-12-04 | The phone-only block into `components/map/MapPhonePeek.jsx` and `MapPhonePeekLayers.jsx`. `askSeenError` and `tidePulse` stay in MapView, since a phone-only child would reset them at the 639px crossing. MapView 7,597 → 7,302 lines. |
| 5 (5) | `test/stryker-shard-8-warnings` | #2112 | 2026-12-05 | Stryker shard 8, part 1: 83 survivors killed in `warnings`, `watchedDates`, `warningLens`, `warningWhere`. Tests only. |
| 2f-7a | `refactor/mapview-2f-7a-canvas-layers` | #2113 | 2026-12-05 | Everything inside `<MapContainer>` into `components/map/MapCanvasLayers.jsx` and `MapCanvasControllers.jsx`. No hook moved; MapView passes grouped prop objects. MapView 7,302 → 7,000 lines; suppressions sum unchanged (481). |
| fix | `fix/e2e-further-ahead-min-height` | #2114 | 2026-12-05 | Not a phase. The E2E smoke's date-dependent failure was a real product bug: a short almanac left the page too short to scroll Further ahead to the top. Fixed with a `min-height` on `.wf-sec.wf-further-ahead`. |
| 4e (B) | `refactor/forecast-task-collector-region-path` | #2115 | 2026-12-05 | ForecastTaskCollector 596 → 239 lines: `ScheduledBatchCollector`, `RegionFilteredBatchCollector`, `PrefetchStage`, `CollectorParts` in `service/batch`. Budget 418 → 416. |
| 5 (6) | `test/stryker-shard-8-runs` | #2116 | 2026-12-05 | Stryker shard 8, part 2: 91 of 126 survivors killed in the run, region and lens utils (12 suites); 35 listed as equivalent. Tests only. |
| 3 (heatField) | `refactor/heatfield-split` | #2117 | 2026-12-05 | `heatField.js` into `heatFieldKernel`, `heatFieldMasks`, `heatFieldContours`, `heatFieldDraw`. The contour tables are built once per `linkSegments` call (`caseTables()`) so Stryker's `ignoreStatic` can reach them. Suppressions sum 481 → 468; shard 3 projected 92.83 → 94.60. |
| 2f-7b | `refactor/mapview-2f-7b-status-and-doors` | #2118 | 2026-12-05 | The status line and the Ask doors adapter into `components/map/MapStatusAndDoors.jsx`, and the lens note into `MapLensNote.jsx` (its `onClear` stays in MapView). MapView 7,000 → 6,951 lines. |
| 4f (1) | `refactor/forecast-service-prefetched-inputs` | #2119 | 2026-12-05 | ForecastService takes its prefetched weather, cloud cache, tide snapshot and inversion profiles as one `PrefetchedInputs` record (`NONE` for none). Budget 416 → 413. |
| 5 (7) | `refactor/warning-lanes-row-search` | #2120 | 2026-12-05 | `buildWarningLanes`: the free-row search could only ever pick `floor`, so it takes `floor` directly. A generated-layout invariant test passed on the old code first; 3,000 old-vs-new cases were identical. Stryker on `warnings.js` 90.16 → 92.74. |
| 4f (2) | `refactor/forecast-service-pre-eval-steps` | #2121 | 2026-12-05 | ForecastService's weather-to-triage body becomes named steps (`openSlot`, `fetchWeather`, `augment`, `recordReading`, `triage`) over a private `PreEvalSlot`; one `publishEvent` and one `buildEntity` take the slot. `ForecastServiceStepOrderTest` uses strict stubs with exact values; after Codex's P1 on broad `any()`, three mutations each fail 4 of its 7 tests. Budget −4 (main 406 → 402 after #2123). |
| 3a | `refactor/heatstrip-3a-card-text-utils` | #2122 | 2026-12-05 | `bestReachLine` / `verdictBeyondReach` into `utils/bestReachLine.js` (split under complexity 15, no suppression row) and the area-label tables into `utils/heatAreaLabel.js`. 200,000 seeded old-vs-new cases were deep-equal. Stryker 100.00 and 96.08. WindowFirstHeatStrip 2,602 → 2,155 lines; suppressions sum 468 → 466. ⚠️ A Stryker run killed at a time limit left `// @ts-nocheck` in about 1,575 files; builders now check `git status` after every Stryker run. |
| 4b (16) | `refactor/batch-result-processor-aurora-pass` | #2123 | 2026-12-05 | BatchResultProcessor 1,119 → 910 lines: the aurora path into `AuroraBatchPass` (named steps; `processAuroraBatch` stays as the delegation), and the two nine-way error chains into one `AnthropicErrorKinds` table. `BatchResultProcessorAuroraOrderTest` passed on the old code first. Budget 413 → 406. |
---

## 1. Baseline (main `026807ea`, 2026-12-04)

Measured with the tools Phase 1 commits. Reproduce with the commands in §2 once Phase 1 lands; until then the scratch
commands are in this section's footnotes.

### 1.1 Size (physical lines, `wc -l`; the gated rules in §1.3 skip blanks and comments, so their counts are lower)

| side | files over 500 lines | largest |
|---|---|---|
| frontend `src` (non-test) | 44 | `MapView.jsx` 9,348 · `WindowFirstShell.jsx` 3,428 · `WindowFirstHeatStrip.jsx` 2,602 · `heatField.js` 1,382 · `map/MapLabels.jsx` 1,364 · `map/WindowControl.jsx` 1,327 · `UserSettingsModal.jsx` 1,280 · `App.jsx` 1,191 |
| backend `src/main` | 65 | `ask/AskTools.java` 2,867 · `EvaluationViewService.java` 1,789 · `ask/AskSnapshot.java` 1,482 · `OpenMeteoClient.java` 1,443 · `comingup/ComingUpAssembler.java` 1,437 · `pipeline/PipelineOrchestrator.java` 1,412 · `DynamicSchedulerService.java` 1,320 · `batch/ScheduledBatchEvaluationService.java` 1,268 |

`MapView.jsx` is one component with one export, about 60 props, and 284 hook calls (67 `useState`, 65 `useMemo`,
61 `useEffect`, 48 `useRef`, 18 `useCallback`). It is five times the size of the worst backend class and has had 200
commits since June. It is the programme's first target.

### 1.2 Hotspots (churn × lines, commits since 2026-06-01)

| rank | frontend | commits | lines | backend | commits | lines |
|---|---|---|---|---|---|---|
| 1 | `components/MapView.jsx` | 200 | 9,348 | `service/ask/AskTools.java` | 32 | 2,867 |
| 2 | `components/WindowFirstShell.jsx` | 147 | 3,428 | `service/BriefingService.java` | 60 | 969 |
| 3 | `components/WindowFirstHeatStrip.jsx` | 69 | 2,602 | `service/EvaluationViewService.java` | 24 | 1,789 |
| 4 | `App.jsx` | 97 | 1,191 | `service/pipeline/PipelineOrchestrator.java` | 28 | 1,412 |
| 5 | `components/WindowFirstMapPane.jsx` | 68 | 1,029 | `service/evaluation/PromptBuilder.java` | 31 | 1,074 |
| 6 | `components/map/MapLabels.jsx` | 46 | 1,364 | `model/BriefingSlot.java` | 33 | 991 |
| 7 | `context/WindowFirstBriefingContext.jsx` | 56 | 1,092 | `service/ask/AskSnapshot.java` | 22 | 1,482 |
| 8 | `utils/windowFirstCards.js` | 48 | 1,145 | `service/OpenMeteoClient.java` | 20 | 1,443 |

Churn × size is the standard hotspot heuristic (Tornhill): a big file nobody touches is cheap debt; a big file touched
every week is where the next bug is written.

### 1.3 Complexity and length, counted with the Phase 1 rules

Frontend, ESLint over `src` excluding tests, counts of what each rule would flag today:

| rule | threshold | findings | worst files |
|---|---|---|---|
| `complexity` | 15 | 232 | `utils/heatField.js` 17 · `MapView.jsx` 16 · `WindowFirstHeatStrip.jsx` 11 · `map/MapLabels.jsx` 10 |
| `max-lines-per-function` | 80 (no blanks or comments) | 171 | (same files; `AuroraBanner.jsx` 8 · `utils/mapEvents.js` 8) |
| `max-statements` | 40 | 28 | |
| `max-params` | 5 | 20 | |
| `max-lines` | 500 (no blanks or comments) | 13 | |
| `max-depth` | 4 | 1 | |

Backend, Checkstyle metric checks over `src/main`:

| check | threshold | findings | worst |
|---|---|---|---|
| `NPathComplexity` | 200 | 158 | |
| `CyclomaticComplexity` | 12 | 125 | `AskTools.rankSpots` 64 · `AskTools.rankNightSpots` 56 · `PromptBuilder` 47 · `ForecastTaskCollector` 47 · `AskTools.lookUpPlace` 40 · `AskAnswerValidator` 37 · `LocationService` 36 |
| `FileLength` | 500 | 65 | |
| `ClassFanOutComplexity` | 25 | 57 | |
| `MethodLength` | 60 (no blanks) | 51 | `SchedulerJobCatalogue.declare` 193 · `ScheduledBatchEvaluationService.submitBuckets` 129 · `WorldTidesIngestionService.fetchAndStoreTideExtremesWithOutcome` 110 and `.backfillTideExtremes` 101 |
| `ParameterNumber` | 7, `tokens="METHOD_DEF"` | 59 | `OutcomeRatingRepository` (three 13-parameter queries), `ForecastService` (11). Counted on constructors too it is 199, almost all DTOs and records, so the gate counts **methods only**. |

Backend total with methods-only `ParameterNumber`: **515**. `AskTools.java` alone carries 62 of them. Frontend total,
non-test: **465**; the test tree adds 18 under the test override in §2.1 (`complexity` 7, `max-depth` 3,
`max-params` 8), so the frontend baseline sum is **483** (216 files, 366 file-and-rule rows; measured by 1F).

### 1.4 What is not measured yet

- **Duplication.** jscpd could not be installed in the planning session (jscpd 5 ships platform binaries as optional
  packages, which the sandbox refused). 1F adds it as a pinned frontend devDependency and measured 0.43% of lines
  (521 of 120,365) in 34 clones; the ceiling is set at 0.5%.
- **Mutation score (baseline recorded 2026-12-04, after Phase 1b).** `PIT Mutation Testing` run 47311736748 on main `f376ed0f`: green, five shards at 90 / 89 / 88 / 86 / 88 % killed. `Stryker Mutation Testing` run 47329031581 on main `21b2be8e`: red, nine of ten shards under their floors (`.github/workflows/stryker.yml` matrix): shard 1 94.24 (floor 96), 2 91.06 (95), 3 94.44 (94, passed), 4 96.51 (97), 5 93.70 (95), 6 94.39 (96), 7 93.41 (96), 8 90.81 (97), 9 92.91 (96), 10 95.65 (96). The floors are never lowered: the survivors are killed with better tests, one shard (or two small ones) per PR, planned from the per-shard survivor inventory as a Phase 5 once the Phase 2–4 decompositions that touch `utils/` have landed (a decomposition can only add survivors; the kills come after it).

Footnotes (scratch commands used for §1): frontend counts came from an ESLint API script over `src/**/*.{js,jsx}` with
the §1.3 rules at `warn`, skipping paths matching `.test.` or `/test/`; backend counts from `maven-checkstyle-plugin`
3.6.0 run from a scratch pom over `backend/src/main/java` with the §1.3 modules; hotspots from
`git log --since=2026-06-01 --name-only` joined to `wc -l`.

---

## 2. Phase 1: gates and measurement (two PRs, no behaviour change)

Goal: make the §1.3 numbers **unable to grow** and **easy to shrink**, in CI, with no change to production code.
Two PRs because they touch different toolchains: **1B** (backend budget, the shared ratchet script, the hotspot script)
merges first; **1F** (frontend rules, suppressions, jscpd) uses the shared script and rebases onto 1B.

### 2.1 Frontend (PR 1F): ESLint rules with a bulk-suppressions file

Add to `frontend/eslint.config.js`, at `error` (bulk suppressions count only severity-2 messages; a later `warn`
would make every entry "unused" and fail lint), in the existing `src/**/*.{js,jsx}` block:

```js
complexity: ['error', 15],
'max-lines': ['error', { max: 500, skipBlankLines: true, skipComments: true }],
'max-lines-per-function': ['error', { max: 80, skipBlankLines: true, skipComments: true }],
'max-statements': ['error', 40],
'max-depth': ['error', 4],
'max-params': ['error', 5],
```

In the existing `src/test/**/*.{js,jsx}` block (every test lives there; 941 files, none colocated; `src/test/e2e/**`
is in scope of `eslint src` too) switch `max-lines`, `max-lines-per-function` and `max-statements` **off** (a `describe`
block is one long function by design) and keep `complexity`, `max-depth` and `max-params`.

Baseline the debt with ESLint 10.15's bulk suppressions: run `npx eslint src --suppress-all` **once**, in `frontend/`,
and commit `frontend/eslint-suppressions.json` (shape `{file: {rule: {count}}}`, keyed on file, rule and count).
From then on `npm run lint` fails on a violation beyond a file's count (and then reports **every** violation of that
file and rule, not only the new one; the README says so) and fails with exit 2 when a suppression is no longer needed,
which forces every cleanup PR to run `npx eslint src --prune-suppressions` and commit the smaller file. `--max-warnings 0`
and `lint:fix` are unaffected (none of the six rules is fixable).

Rules for the file, written in `frontend/eslint-suppressions.README.md` and `dev-and-testing.md`:
- `--suppress-all` and `--suppress-rule` are never run again except to re-home a **moved** violation: prune first, then
  `--suppress-rule <rule>`, and the sum (§2.3) stays equal. Nothing else may raise a count.
- No inline `eslint-disable` for the six rules. `frontend/src/test/qualityDirectives.test.js` (modelled on
  `controlsStandard.test.js`) scans `src` for a directive naming any of them and fails on the first; today there are none.

Also add `jscpd` pinned at `5.4.3` (a Rust binary via optional platform packages, hence the pin), with
`npm run dup` = `jscpd frontend-relative src --format javascript,jsx --ignore "**/src/test/**" --mode strict
--min-tokens 70 --min-lines 8 --reporters console --threshold <measured, one decimal up>`, run in the Frontend CI job
after lint. A percentage threshold is a **ceiling** (about 0.1% is a hundred lines on this tree), so jscpd is reported
in PR bodies and lowered when a cleanup reduces it, never part of the sum ratchet; it follows the coverage rule, lower
and never raise. `--reporters console` writes no `report/` directory, so nothing to ignore.

### 2.2 Backend (PR 1B): a second Checkstyle configuration with a counted budget

`backend/checkstyle.xml` stays the hard gate it is. Add `backend/checkstyle-metrics.xml` with the §1.3 modules
(`ParameterNumber` with `tokens="METHOD_DEF"`, `MethodLength` with `countEmpty="false"`; **no**
`SuppressWarningsFilter` or `SuppressionCommentFilter`, so `@SuppressWarnings("checkstyle:…")` and `CHECKSTYLE:OFF`
stay inert as they are in the hard gate), run as a second `maven-checkstyle-plugin` execution, `id=metrics`, bound to
`validate` with the existing one. Maven merges the plugin-level `<configuration>` (`failsOnError=true`,
`consoleOutput=true`, the hard-gate `configLocation` and `suppressionsLocation`) into every execution, and
`failsOnError` fails the build before any violation check, so the execution's own configuration must set all of:
`configLocation=checkstyle-metrics.xml`, `suppressionsLocation` empty, `failsOnError=false`, `failOnViolation=false`,
`consoleOutput=false`, `logViolationsToConsole=false`, `outputFile=${project.build.directory}/checkstyle-metrics.xml`,
`cacheFile=${project.build.directory}/checkstyle-metrics-cache` (the two executions must not share the default cache),
`includeTestSourceDirectory=false`. `-Dcheckstyle.*` properties do **not** override the pom's explicit values (a scratch
run with `-Dcheckstyle.config.location` silently ran the hard gate), so local reproduction runs the execution by id,
`./mvnw checkstyle:check@metrics`. Plugin 3.6.0 bundles Checkstyle 9.3 with no override in the pom; it parses the
current tree (the hard gate already does, including the `case Instant instant ->` pattern in `TimestampColumns`), and
a future Java construct it cannot parse breaks both gates alike and gets a `<dependency>` override on the plugin.
Cost: about 15 to 20 s on top of the hard gate's run.

`scripts/quality/checkstyle_budget.py` reads that XML and `backend/checkstyle-metrics-budget.json`, shape
`{"<path from src/main/java/>": {"<CheckSimpleName>": n}}` (the XML carries absolute paths that differ between the
runner and a laptop, and `source` is the fully qualified `...Check` class; the script normalises both). In **check**
mode (CI) it exits non-zero when any `(file, check)` count **exceeds** its budget (a pair not in the budget has budget
0) or when the budget lists a count the result no longer reaches, and names each offending pair. In **`write`** mode
it rewrites the budget from the result, refusing when the new **sum** would exceed the current file's sum, so a cleanup
lowers rows and a pure move re-homes rows at an equal sum, but nothing raises the total. Tests follow the precedent in
`scripts/test/` (`prompt-regression-summary.test.sh`: fixture files, `helpers.sh`): `scripts/test/checkstyle-budget.test.sh`
with fixtures for over budget, stale budget row, `write` lowering, `write` refusing a raise; `run-all.sh` already
runs in CI as `Shell — script tests`. The scripts are `python3 -I`, no pip, as `prompt-regression.yml` already does;
nothing lints `scripts/quality/*.py`, which is accepted. The CI step runs in the Backend job with
`if: always() && needs.changes.outputs.docs_only != 'true'`, guarded on the XML existing (it is written in `validate`,
so it exists whenever compile ran), so a JaCoCo or SpotBugs failure in the same run does not hide a budget regression.

### 2.3 The ratchet: the sum, compared with the base branch (PR 1B, used by both)

Per-file counts stop new debt in any file; they cannot by themselves stop a re-baseline, and they block moves. The
ratchet is therefore the **sum** of counts, enforced by `scripts/quality/ratchet_sum.py --base <file> --head <file>`,
which reads either file shape (the ESLint suppressions' `count` fields or the budget's integers), prints both sums and
exits non-zero when the head's exceeds the base's. A PR-only CI step on each side fetches the base's copy
(`git show origin/$GITHUB_BASE_REF:<path>`; `fetch-depth: 0` is already set) and runs it; a missing base file (the
first PR) passes. `scripts/test/ratchet-sum.test.sh` covers both shapes, equal, lower, higher and missing base.

### 2.4 Hotspot script (PR 1B)

Commit the planning script as `scripts/quality/hotspots.py` (`python3 -I scripts/quality/hotspots.py 2026-06-01`
prints §1.2's two tables). Not run in CI; §6 re-runs it at each release.

### 2.5 Documentation the gates change (each PR edits its side)

- `CLAUDE.md` "The build ladder": the frontend's four commands become five (`npm run dup` after lint), and the backend
  paragraph names the metrics execution and the budget check.
- `docs/engineering/reference/dev-and-testing.md`: the frontend CI order, the backend ladder, the suppressions and budget
  workflow (prune, re-home a move, `write`), the sum ratchet.
- `landing/engineering.html`: the gates table (a row each for the metrics gate and the suppressions ratchet) and its
  "Last checked" date, as `dev-and-testing.md` requires when a gate changes (read `website-editorial-guide.md` first).

### 2.6 Acceptance

- 1B: `./mvnw clean verify` passes on `main` with `target/checkstyle-metrics.xml` written; the budget check passes on
  `main` and fails when one budget row is lowered by one by hand; `write` refuses a hand-raised row; the budget's
  sum is 515; `scripts/test/run-all.sh` passes. No change under `backend/src/main`.
- 1F: `npm run lint` passes on `main` with the suppressions file and fails when one count is lowered by one by hand or
  one entry is deleted; `qualityDirectives.test.js` passes; `npm run dup` passes at its threshold; the suppressions sum
  is 483. No change under `frontend/src` except the ESLint config and the new test file.
- Each PR body reports its sums (and 1F the jscpd percentage) and links this plan.

### 2.7 Phase 1b: mutation workflows green (separate PR)

Repair `pitest.yml`'s shard plan (#1923) and the failing Stryker shard (#1826): diagnose from the two run logs first;
the fix is either shard definitions catching up with moved or new classes, or a floor that a legitimate test change
lowered. Never lower a floor without saying which mutants survive and why. Record both scores in this plan's §1.4
when green.

---

## 3. The protocol every decomposition PR follows

1. **Pure refactor.** No behaviour change, no wire-format change, no copy change, no CSS change. A bug found on the
   way is written up and fixed in its own PR afterwards.
2. **One cluster per PR, at most about 800 lines moved** (smaller still where the six-lens cadence applies). The PR
   names the counts it reduces (ESLint suppressions pruned; budget rows lowered). A move-only PR re-homes rows at an
   **equal** sum (§2.3) and says so; the decomposition PR that follows lowers it.
3. **Characterisation first.** Where the moved unit has no direct tests, write tests against today's behaviour before
   moving it. The existing tests of the host file pass **unchanged**: the planner's check is
   `git diff --stat origin/main -- frontend/src/test` (or `backend/src/test`) showing only **new** files. Nearly every
   `MapView*` suite mocks `react-leaflet` and `leaflet` module-wide, so a component moved under `components/map/` keeps
   seeing the stubs with no path edit; any edit to an existing test is therefore a signal that behaviour moved, and it
   stops the PR.
4. **Coverage floors apply to the new files** (frontend per-file 95/90 from `vite.config.js`, backend per-class 95/90
   from `jacoco:check`, and the changed-lines 90% on both sides, which counts every moved line as added). Extracting
   code is what makes it testable: every new file gets its own test file, and the builder reads the per-file coverage
   report before opening the PR. No new entries in either side's exclusion list (`dev-and-testing.md`: "Do not add a
   file to that list to dodge writing a test").
5. **Sonnet builds in its own worktree (`model: "sonnet"`, never `subagent_type: "fork"`); the planner reviews
   read-only; adversarial review before the PR** (two lenses for a move-only PR; the six-lens UI cadence in
   `dev-and-testing.md` whenever rendering or interaction code moves). Reviewers never write to the working tree.
6. **Invariants are re-read before each PR**: `CLAUDE.md`'s cross-cutting list, `screen-spec.md` for anything on the
   one screen, the phone-only rule, the Dialog/Back rules for anything under `MapView`.
7. **Docs move with code.** Any `docs/engineering/reference/*.md` that names a moved file or function is updated in
   the PR, and the PR adds its `changelog.d/YYYYMMDD-<slug>.md` entry.
8. **Gates before the PR**: the frontend's four commands plus `npm run test:e2e:smoke` for any PR touching `MapView`
   or the shell; the backend build ladder to `clean verify`. **Merge gates** are `CLAUDE.md` steps 5 and 6 (CI green,
   Codex 👍 on the exact head; the `run-prompt-regression` label for any Ask PR, as a smoke).
9. **Never**: change prompt-regression assertions (`backend/src/test/java/.../service/ask/Ask*RegressionTest.java`);
   restore mutated files with `git restore`; disable or skip a test to reach a floor; widen the PR with a feature.

---

## 4. Phase 2: `MapView.jsx` (frontend)

`MapView.jsx` has three parts: module-level helpers (lines 1–1408), the `MapView` function body (1409–7639, about
6,230 lines of hooks and derived state) and the returned JSX (7640–9347, about 1,708 lines). Phases 2a–2e move helpers
and slices of body state into hooks and files under `components/map/`; they remove roughly 1,700–2,300 lines and leave
the component at about 7,000. The JSX and the dialog state that drives it are **Phase 2f**, a child-component split
whose cluster table is written once 2e has landed (its boundaries depend on what state remains). Phase 2 is done when
`MapView.jsx` is under 4,000 lines, no new file is over 800 lines, and every extracted hook has its own test file.

Already extracted and **not to be duplicated**: `components/map/AskCameraController.jsx` (own-move window logic),
`hooks/useAskNights.js` and `hooks/useAuroraScores.js` (night fetches for Ask), `components/map/AttributionToggle.jsx`
with `AttributionToggle.test.jsx` (the model for a controller file and its suite).

| PR | cluster | what moves | destination | lines | risk |
|---|---|---|---|---|---|
| 2a | Leaflet leaf controllers and the filter storage helpers | `ZoomTracker`, `ZoomControlPositioner`, `BoundsTracker`, `SheetDismissOnMapTouch`, `TideUpsellDismissOnMapMove`, `MapBackgroundClickController`, `MapSizeSync`, `CentreOnHomeControl`; `readMapFilter`/`writeMapFilter`/`clearMapFilter`; `paneIsOffScreen` | `components/map/controllers/<Name>.jsx`, one file each with its own test (a `useMap` stub carrying the methods that controller calls; `MapViewSizeSync.test.jsx` explains why the shared stubs leave these inert); `utils/mapFilterStorage.js`; `utils/paneIsOffScreen.js` | ~460 | low: self-contained already; the risk is per-file coverage, met by the dedicated suites |
| 2b | Camera | `HeatBoundsController` with `OPENED_UNSIZED`, `FlyToController`, `FitBoundsController`, `containerIsUnsized`, `destinationPoint`, `lineKmForZoom`, `panelPx`, `homeAndPlacePadding`; body state `flyTarget`, `fitBoundsTarget`, `heatFitNonce`, `jumpFitSeq`, `flyInFlightRef`/`setFlyInFlight`, `stampOwnCameraMove`. **Not** `heatArea` (it is the tab's scope, read by filtering, Ask scoping, reach and the JSX; it stays until 2f) | `components/map/camera/*.jsx` plus `hooks/useMapCamera.js` | ~450 | medium: fit and fly rules are visible behaviour; E2E smoke must stay green; shares `mapPaneRef` and the own-move clocks with 2d's measurements and the dismiss controllers |
| 2c | Filters | `activeTypeFilters`, `minStars` and `showStandDown` (the two read from storage, keys `mapFilterMinStars`, `mapFilterShowStandDown`), `showUnrated`, `darkSkyFilter`. **Not** `warnFilter` (the warning lens, #2017/#2030, not persisted) and not `localTierId`/`driveRelaxedFor`/`travelRanges` (reach state tied to the `reachLens` props) | `hooks/useMapFilters.js` | ~120 | low: test by storage key |
| 2d | Measurements | `paneWidth` (ResizeObserver), `footerLift` (layout effect, `isMobile`-gated), `tideStripHeight`, `topicStripHeight`, `ringsEnabled`. **Not** `openMapMenu`, `panelRegion`, `panelReturnTo` (dialog state under the Dialog/Back rules; Phase 2f) | `hooks/useMapMeasurements.js` | ~150 | medium: phone-only rule; desktop provably unchanged |
| 2e | Night answers, fetch layer only | `nightScoresFor`, `askNightUntilAnswered`, `mergePreviewRun` and their constants; the aurora and astro answer state, the fetch and retry effects, the preview runs, the `useVisiblePoll` Lite path and the retry ladder. **Not** the heat-point memos (they stay in `MapView` and read the hook's outputs) | `hooks/useNightAnswers.js`, stating how it relates to `useAskNights.js` and `useAuroraScores.js` (reuse `askNightUntilAnswered` across them, or say why not) | ~400 | higher: polling and retry with fake timers. Characterisation suites: `MapViewNightScoresLoading`, `MapViewAuroraNight`, `MapViewAuroraLiveFetch`, `MapViewAuroraLiveNight`, `MapViewAstroNightFetch`, `MapViewPastNights`, `MapViewAuroraUnavailableFloor` |
| 2f | JSX and dialog state into child components, along the prop groups (the strips, the Ask hand-off, outcome rating, older day, the menu and panel state) | §4.1 | several PRs | six-lens cadence each |

Order: 2a, 2c, 2d, 2b, 2e, then 2f. Each PR starts from `main` after the previous merged. Reference docs touched:
`map-tab.md`; `ask-photocast.md` and `aurora.md` for 2e.

### 4.1 Phase 2f: the JSX into child components (table written after 2e, from `MapView.jsx` at 8,029 lines)

After 2e the file is: module helpers 1–477, the `MapView` body 478–6321 (5,844 lines, of which 3,230 are doc comments),
the returned JSX 6322–7622 (1,301 lines) and `MapView.propTypes` 7625–8027 (403). The JSX is cut along the chrome
corners and the two overlays, one cluster per PR, in the order below (smallest and desktop-only first; the phone focus
web and the canvas mount order last). Every new file lives under `components/map/`, takes grouped prop objects where
the raw count would pass about 15, and gets its own suite; the pinning suites named are the existing ones that must
pass unchanged (`git diff --stat origin/main -- frontend/src/test` shows only new files).

**What stays in `MapView` through 2f.** `openMapMenu` (the one exclusivity switch: `window`, `filters`, `legend`,
`jump`, `tideUpsell`, `window-panel`, `peek:*`; 85 references, eight effects), `panelRegion`/`panelReturnTo`,
`openWarningId`/`bestBetKey`, the tide-upsell functions, `sheetSection`/`askMode`/`handlePeekPress`, and the Escape
ladder `closeInnerLayer` that reads all of them in one fixed order (`panelRegionRow` → warning → best bet → menu →
callout → topic → warn lens) and is published to the map view through `escapeCloseRef`. Children keep today's
`open`/`onOpenChange` contract, so no dialog behaviour moves. None of the Map's own layers is a Back layer
(`map-tab.md`, "Back and the Map tab"); the only history client in the subtree is `BottomSheet.useBackLayer`, already
inside `RegionsJump`/`FiltersPopover`. The `regionsJumpProps`/`filtersPopoverProps` bundles stay too: the desktop bar
and the phone hosts both spread them.

| PR | cluster | what moves | destination | lines out | pinning suites | risk |
|---|---|---|---|---|---|---|
| 2f-1 | Counts footer, scored toast, empty pills | JSX 7568–7614, 7524–7561, 6827–6849; body `toastShown` memo, `toastGone` state and its 3 s phone fade effect | `MapCountsFooter.jsx`, `MapScoredToast.jsx`, `MapEmptyPills.jsx` | ~140 | `wf-map-counts-footer` in 22 suites (`MapViewHeat`, `MapViewStandDown`, `MapViewShaped`, `MapViewStaleWindow`, `MapViewGlanceToMap`, `MapViewTopicStrip`, `hwEventSweep`, `mapChromeZLadderCascade`…), `photocast-scored-legend` in 5, `wf-map-no-forecast` in 3, `wf-map-no-places` in 1 | low: presentational; the fade class is phone-only by construction |
| 2f-2 | The strips (bottom-left chrome) | JSX 7404–7516 (viewline upsell, `MapLegendPanel`, `MapTopicStrip`, `TideUpsellPopover`, `MapTideStrip`); body `tideStripCollapsed`, `topicStripOpen` (JSX-only state) | `MapBottomLeftChrome.jsx` with `legend`, `topicStrip`, `tideStrip`, `tideUpsell`, `viewlineUpsell` prop objects | ~125 | `wf-map-chrome-bl` in 13 (`MapViewTopicStrip`, `MapViewHeat`, `MapViewTideStripCalloutWiring`, `MapTideLocked`, `viewlineDoorCascade`…), `viewline-upsell` in 4, `MapViewFillerTideStrip` | low–medium: every mount but the upsell chip is `!isMobile`-gated |
| 2f-3 | Top-right chrome (desktop) | JSX 7051–7110 (`RegionsJump`, List button, toolbar cluster, `FiltersPopover`) | `MapTopRightChrome.jsx` | ~60 | `wf-map-chrome-tr` in 13, `map-list-button` in 3, `wf-map-toolbar`/`heat-legend`/`heat-unscored` suites | low: desktop only |
| 2f-4 | The menu and panel state (drilldown) | JSX 6976–7045 (`MapBestBetPanel`, `MapRegionPanel`, `MapWindowPanel`); body `panelLocations`, `regionPanelSlots`, `panelGloss` | `MapDrilldown.jsx` with `region` and `window` prop objects; the state itself stays in `MapView` | ~140 | `MapViewHeat`, `MapPanelsShaped`, `MapTideLocked`, `MapReachScopeWords`, `WindowFirstBriefingPicksLock`, `mapWindowPanelCascade`, `MapViewGlancePanels`; E2E `drilldown-map.spec.js` | medium: Escape rung 1 and `onBack` must keep writing the same two setters; `panelRows` stays `EMPTY_ROWS` when closed (mutation-tested) |
| 2f-5 | Top-left chrome and the window control (+ older day) | JSX 6851–6948 and the `windowControl` element 6106–6221 with its portal; the older-day labels become one `olderDay` prop object shared with 2f-6 | `MapTopLeftChrome.jsx` (and `MapTopLeftRows.jsx` if over 800 lines or 15 props) | ~215 | `wf-map-chrome-tl` in 16, `MapViewOlderDay`, `MapViewFind`, `MapViewWarningLens`, `MapViewTopics`, `MapViewMapScreen`, the `WindowControl*` suites | medium: `createPortal(windowControl, mapScreen.windowSlot)` must keep bubbling into the pane for the `defaultPrevented` Escape check; `MapWarningChips key={activeMapEventId}` and `chromeTlRef` travel verbatim |
| 2f-6 | The Ask hand-off (phone side) and the peek sheet | JSX 7118–7380; body `tideSegment`, `askPlanActions`, `askSeenError`, `askEntryFocusRef`, `tidePulse`, `openAskSection`/`toggleAskSection` (`handlePeekPress`, `handleTideModePress` stay: read by `windowControl`, `statusLine` and the close-gate effect) | `MapPhonePeek.jsx` with `ask`, `tide`, `windows`, `layers` prop objects | ~390 | `wf-map-peek-lay` in 8, `wf-map-peek-tide-mode`, `wf-map-peek-picks`, `wf-map-peek-ground`, `wf-map-peek-bigseas`, `MapPeekAuroraDoor`, `AskPeekChain`, `mapPhoneChromeCascade`; E2E `map-phone-overflow.spec.js`, `back.spec.js` | high: the focus-return web (hidden-chip hosts, `fallbackFocusRef`, `useDialogFocus`); phone-only, so desktop is unchanged by construction; six lenses |
| 2f-7 | The canvas (field layers, camera and dismiss controllers, viewline), then the selection card | (a) JSX 6448–6714 with the `lazy()` declarations; (b) JSX 6716–6804 (`PlaceCard`, `map-status`, `AskPlaceDoors`) | (a) `MapCanvasLayers.jsx` as a `MapContainer` child; (b) `MapSelectionCard.jsx` | (a) ~280, (b) ~85 | `MapLabels` probe suites, `MapViewHeat`, `MapViewCameraHeldWhileHidden`, `MapViewCentreOnHome`, `MapViewBackgroundClick`, `MapViewViewline`, `SheetDismissOnMapTouch`, `TideUpsellDismissOnMapMove`; `MapCallout*`, `MapPlacePanel*`, `MapViewAsk`, `AskMapLinkage`; E2E `map-motion`, `map-glance`, `drilldown-map` | medium–high: controller mount order is load-bearing (heat bounds, fly, fit); the two `Suspense` boundaries stay separate; `PlaceCard = isMobile ? MapCallout : MapPlacePanel` is a phone/desktop fork |

The laptop half of the Ask hand-off (`backToAsk`, `handleSelectAskPick`, `panelPickNav`, `dockPickOn`, `stackNode`) is
body logic with thin JSX and becomes a later `useAskHandoff` hook, not a child; outcome rating is already in
`MapPlaceBody.jsx`/`OutcomeRatingBlock.jsx` (`MapView` only forwards `outcomeRatings`, `ratedCounts`, `role`).

**The 4,000 target needs the body too.** 2f-1…2f-7 take about 575 lines of JSX and body and leave `MapView` near
6,550. The remaining body clusters, largest first, are hook candidates for a Phase 2g: hot topics, High-water row and
big seas (~455 lines), the heat-field memos and ratings filtering (~740), doors, lenses and scope (~475), the dialog
state with its release effects and the Escape ladder (~517, `useMapDialogs`, which is what lets `panelRegion`,
`openWarningId` and `bestBetKey` leave together), the tide cues and strip model (~367), and `MapView.propTypes`
(403, a pure move to `MapView.propTypes.js`). Together they reach about 3,650.

Suppressions: JSX moves do not lower `MapView.jsx`'s function-level rows (`complexity`, `max-lines-per-function`,
`max-statements`) until the body shrinks; 2f PRs hold the sum equal, never raise it, and a new file over 80 lines in
one function (2f-6, 2f-7a) is split internally rather than suppressed. Each PR's reviewer diffs a desktop and a
phone snapshot (`MapViewResponsivePhone`, `MapViewMobilePeekSheet` against `MapViewHeat`).

## 5. Phase 3: the rest of the frontend top eight; Phase 4: backend

**Phase 3** applies §4's method to `WindowFirstShell.jsx` (3,428), `WindowFirstHeatStrip.jsx` (2,602),
`utils/heatField.js` (the single worst file for `complexity`, 17 findings), `App.jsx`, then `MapLabels.jsx` and
`WindowControl.jsx`. One PR per file, clusters chosen at planning time from the file's hook and helper groups, with
the same structure note (helpers / body / JSX) and line estimates as §4.

`WindowFirstShell.jsx` and `App.jsx` are the exception to "one PR per file": each is a series of PRs with its own plan,
`shell-app-split-plan.md` (cluster tables, order, ordering inventory and the extra rules). Its §9 is the per-step log;
this plan's log gets one line when each of its two tracks finishes.

**Phase 4** is the backend. Its cheapest PR (4b's `SchedulerJobCatalogue`) can run in parallel with Phase 2 as a
backend warm-up without contention.

- **4a `AskTools.java` → one class per tool, in two PRs.** PR 1 moves `listWindows`, `rankSpots`, `lookUpPlace`,
  `rankNightSpots`, `getHotTopics`, `getComingUp` into `service/ask/tools/<Name>Tool.java`, stateless over one
  `AskToolContext` that **owns every accumulator and the shared finishing logic**: `pairs`, `events`, `listedWindows`,
  `trace`, `nightsConsulted`, `warningsShown`, `warningFacts`, `lastCompanion`, `warningsDelivered`, `charsUsed`,
  `personal`, `uncacheable`, `driveMinutes`, and `finish`/`fail`/`withWarnings` (today lines 2715–2757: the
  `RESULT_CHAR_CAP`, warnings prepended on the **first** result of any tool, the `uncacheable` flip). Six copies of
  `finish` would be a behaviour change. `AskTools` stays as the façade `ClaudeAskEngine` and `StubAskEngine` call and
  **keeps its public records and `MAX_*` constants** (14 external references: `AskToolSchemas`, `StubAskEngine`,
  `AskConversation`, `AskPromptBuilder`) and its package-private statics (`matchArea`, `matchPlace`, `cap`,
  `placeWords`, `dayWord`, `classify`, `matchingAreas`), which the 5,197 lines of `AskTools*Test` call directly.
  PR 2 moves the pure matching statics to `PlaceMatching` behind delegating shims and decomposes `rankSpots` (CC 64)
  and `rankNightSpots` (CC 56) into named steps, **after** adding a golden-JSON characterisation test per tool (the
  serialised result for a fixed snapshot), because the note strings and the field order `withWarnings` preserves are
  what the model reads and what the regression tests may assert on. Both PRs: read `target/site/jacoco` per new class
  before opening (the small tools, `HotTopicsTool` and `ComingUpTool`, are exercised mostly through `StubAskEngine`
  today); run the regression smoke with the label.
- **4b the long methods**: `SchedulerJobCatalogue.declare` (193 lines) is split into `declareForecastCycle()`,
  `declareNightSky()`, `declareHousekeeping()` and so on, **not** turned into a data file (it is already a builder table
  guarded by `SchedulerJobCatalogueAgreementTest` and the CI-only `SchedulerJobCatalogueSeedTest`; a resource would
  trade compile-time checking for a Jackson load). Then `ScheduledBatchEvaluationService.submitBuckets` (129), the two
  `WorldTidesIngestionService` methods (110, 101), `PromptBuilder` (CC 47), `ForecastTaskCollector` (CC 47),
  `AskAnswerValidator` (CC 37), `LocationService` (CC 36). One PR per class.
- **4c the churn leaders**: `BriefingService` (60 commits), `EvaluationViewService` (1,789 lines),
  `PipelineOrchestrator`, `BriefingSlot`. These touch the two-question rule, the three rating stores and
  `ServedBriefingEpoch`; each gets a plan section of its own before it is built, and the six-lens review.

### 5.1 Phase 4d: `OpenMeteoClient.java` → package-private helpers, in two PRs

Measured with Checkstyle against `checkstyle-metrics.xml` (FileLength 500, MethodLength 60, CC 12, ClassFanOut 25, ParameterNumber 7, NPath 200). Today's nine rows: ClassFanOut (35), MethodLength ×2 (`fetchForecastBriefingBatchBody` 73, `fetchAirQualityBatchResilientBody` 74), NPath ×3 (those two at 392, `fetchForecastBatchInternal` 452), CC (`fetchForecastBatchInternal` 13), ParameterNumber (`recordChunk` 11), FileLength (1,443). FileLength stays after both PRs (it would need the test-referenced constants or the public Javadoc to move); the 1,000-line §6 target is met by PR B.

**What stays on `OpenMeteoClient`.** Every public method (callers: `OpenMeteoService`, `BriefingWeatherLoader`, `AstroConditionsService`, `NorthwardTransectSampler`, `OverheadCloudSampler`, `WildlifeComfortRefreshJob`, `InversionProfileFetcher`, `SnowStateRefreshJob`, `AuroraWeatherEnricher`, `OpenMeteoHealthIndicator`), the public nested `CoolOffReason`/`CoolOffState` (named in six main classes and seven tests), the package-private constants and `batchRequestFactory()`/`snowStatePointCost()`, both constructors (28 test call sites), the test seams (`interChunkDelayMs`, `rateLimitBackoffMs`, `chunkRetryBackoffMs`, `timeoutRetryBackoffMs`, `sleeper`, `elapsedClockMs`, all assigned after construction), the `rateLimiterRegistry` field set by `ReflectionTestUtils` and the `@PostConstruct`. Helpers are plain package-private `final` classes the client builds in its constructor (a `@Component` would change 28 test sites); they read the client's seams lazily (`() -> elapsedClockMs.getAsLong()`), keep "the clock is read only while a cool-off is set", keep `PrefetchCall` timing on the wall clock, and log through `LoggerFactory.getLogger(OpenMeteoClient.class)`. No existing test file is edited.

| PR | what moves | rows | risk |
|---|---|---|---|
| A | `OpenMeteoCoolOff` (state and decisions: `COOL_OFF_MS`, `TIMEOUT_CHUNKS_BEFORE_COOL_OFF`, `COOL_OFF_END_TIME`, the volatile state, `isConcurrentRefusal`, `requireNoCoolOff`, `coolOffInForce`, `activeCoolOff`, `startCoolOff(Until)`, `noteRefusal`, `noteExhaustedTimeout`, `stopForCoolOff`, new `countTimeouts`, the summary and the snow-skip WARN text) and `OpenMeteoFailures` (static: `HTTP_TOO_MANY_REQUESTS`, `MAX_CAUSE_DEPTH`, `chunkStatusCode`, `isTransientFailure`, `isTimeout`); `isCoolingOff`/`coolOffSummary`/`currentCoolOff` become delegates; the 429 WARN in `fetchForecastBatchInternal` becomes `noteRateLimit`; the fully-qualified `@Autowired` becomes an import | −2 (CC and NPath on `fetchForecastBatchInternal`); fan-out 35 → 27 | low: verbatim moves; the `synchronized` lock moves from the client to the tracker (nothing else locks on the client) |
| B | `OpenMeteoChunkRunner` (one resilient chunk loop with `Spec<T>`, `Pacing` and a `Chunk` carrier) replaces the briefing and air-quality copies (`fetch*Body`, `fetch*ChunkWithRetry`, `NO_SINK`, `countNonNull`, `recordChunk`, `retryBackoffMs`, `CHUNK_MAX_RETRIES`, `sleepQuietly`) | −6 (MethodLength ×2, NPath ×2, ParameterNumber, ClassFanOut); client ~970 lines | medium: log and exception text per copy must survive exactly (service name, prefetch kind, batch label, retry noun, exhausted prefix); check order, backoff, inter-chunk pacing, single-chunk passthrough and the unguarded multi-chunk copy are kept as they are |

The pressure-level, inversion and snow loops (L437–580) are deferred: they remove no row. If ever merged, their differences (log noun, budgets 90/90/150 s, elevation handling, `past_days` none/1/7, snow's pre-check, cost line and quiet concurrent refusal) must survive.

## 6. Steady state

- Each cleanup PR lowers the suppressions sum or the budget sum; no PR may raise either (the §2.3 step enforces it
  against the base branch), and the jscpd ceiling is lowered, never raised.
- When a rule's suppressions reach zero, tighten the threshold one step (`complexity` 15 → 12 → 10;
  `max-lines-per-function` 80 → 60; `MethodLength` 60 → 40) and start again.
- **The tightening PR is the one PR that raises a sum, on purpose.** A stricter limit turns code that passed into new
  suppressions (frontend) or budget entries (backend). So each tightening is its own PR: it changes one rule's
  threshold, regenerates that rule's baseline (`eslint --suppress-rule <rule>`; `checkstyle_budget.py write`), changes
  no source, and states in its title and body that the sum rises by N for that one rule. It needs the owner's approval
  before merge, because the §2.3 step fails it by design; the next PR is compared against the new base and the sum only
  falls again. A tightening never rides with a code change.
- **One further step for each rule the list above does not name**, taken only when that rule reaches zero (values on
  `main` at 2026-12-04, from `frontend/eslint.config.js` and `backend/checkstyle-metrics.xml`): `max-depth` 4 → 3,
  `max-params` 5 → 4, `max-statements` 40 → 30, `max-lines` 500 → 400; `CyclomaticComplexity` 12 → 10,
  `NPathComplexity` 200 → 150, `ClassFanOutComplexity` 25 → 20, `ParameterNumber` 7 → 5, `FileLength` 500 → 400.
- **Where tightening stops.** One step per rule after the programme is done, then stop and judge by evidence before
  any second step: regressions caught in CI against escapes to production, how often parallel PRs conflict, and how
  long changes in the cleaned areas take to land. Past a point, smaller functions make logic harder to follow, not
  easier; a second step needs that evidence, written into this section.
- **Three backend limits were corrected on 2026-12-25 (owner), because they counted what nobody can remove.** File
  length counts code lines only (Javadoc is compulsory here), still 500; fan-out leaves out annotations and `java.*`
  types (a few nested JDK names still count), still 25; a `switch` counts as one decision, still 12. Under the old rules the tree had 208 findings, under
  these 146. The findings kept for good are in `backend/checkstyle-metrics-exemptions.json`, each with a reason and a
  ceiling (a new one, or a higher ceiling, needs the owner). `checkstyle-metrics-sizes.json` holds every other
  over-limit finding to its recorded size; file length, method length and fan-out may reach 10% above it, the rest
  may not grow (`dev-and-testing.md`, "Code-metrics budget").
- Re-run `scripts/quality/hotspots.py` at each release and append the top five to this plan's log.
- **`MapView.jsx` keeps its four size exemptions** (function lines, statements, complexity, file length): the owner chose
  shape A on 2026-12-24 (`mapview-shape-decision.md`), because getting it under the limits needs bundles named for *when*
  code runs. Its numbers still only fall.
- **`WindowFirstShell` keeps two** (function lines, complexity), by the owner's choice the same day
  (`shell-app-split-plan.md` §3.3, F5a). Recorded at F7: 338 function lines and complexity 31, held with its 40
  statements by `frontend/src/test/WindowFirstShellSize.test.js`. A named exception does not count against a rule
  reaching zero, and its ceiling only goes down.
- So "when a rule reaches zero" above means zero apart from the exemptions recorded here.
- Programme done when: no frontend file over 1,500 physical lines, no backend class over 1,000, both mutation workflows
  green with their floors, and the top eight of §1.2 each below their own §1.3 thresholds.

## 7. Decisions taken (owner, 2026-12-04: "no product decisions; pick the right thing, not the quickest")

1. Thresholds as in §1.3 and §2.1. The ratchet means a stricter number costs nothing today.
2. Frontend first, 2a first: no open branch touches `MapView.jsx`; the unbuilt UI plan phases
   (`map-place-panel-plan.md` P3, `screen-spec-plan.md` P5) rebase onto the moved files when they are built, and 2a's
   module-level moves conflict with none of them. 4b's `declare()` split runs in parallel as the first backend PR.
3. `App.jsx` joins Phase 3; `UserSettingsModal.jsx` waits for the second hotspot run.
4. `PlaceMatching` moves in 4a PR 1 rather than PR 2, because `LookUpPlaceTool` would otherwise exceed the 500-line
   FileLength threshold and raise the budget; PR 2 keeps the golden-JSON characterisation tests and the
   `rankSpots`/`rankNightSpots` decompositions.

## 8. Phase 5: the Stryker survivors (frontend `src/utils`)

`Stryker Mutation Testing` (`.github/workflows/stryker.yml`) is red on main: nine of its ten shards score under
their floors (§1.4 has the figures from run 47329031581). The floors are never lowered. The survivors are killed
with better tests, read from the per-shard survivor inventory (the clear-text reporter output in each shard's job
log; artifacts are not needed), under these rules:

- **Tests only.** A Phase 5 PR adds or extends suites under `frontend/src/test/`; it never edits `src/utils/`. A
  mutant that only a source change could kill (dead code, an unreachable branch) is listed in the PR as a
  candidate for the file's decomposition PR, not fixed here.
- **Behaviour, not mutants.** Every new assertion is one a reader of the util would recognise as its contract (the
  standards in `frontend-test-standards.md`): a module table has these entries, a boundary input lands on this
  side, an absent list yields this shape. No test is named for a mutant, and no test asserts an implementation
  detail only to make a mutant die.
- **Equivalent mutants are named, not chased.** `|| []` and `?? []` fallbacks the callers can never reach,
  optional chains on values the type guarantees, and boundaries no input can sit on are reported with the reason;
  the shard's margin comes from the real gaps.
- **One shard, or two small ones, per PR**, cheapest first, and only shards whose files no planned decomposition
  (§4, §5) touches: a decomposition can add survivors, so the kills come after it. The margin target is at least
  one point above the floor so a routine change does not re-redden the shard.
- **Proof before the push**: Stryker run locally on the touched files only (`npx stryker run --mutate <files>
  --incremental false`, no `STRYKER_BREAK`), the per-file survivor counts before and after in the PR body, and the
  projected shard score ((killed + the new kills) / the shard's mutant total from the inventory). The weekly run,
  or a `workflow_dispatch`, is the confirmation; it never blocks the merge.
- **Order** (kills needed to reach the floor, from the inventory): shard 10 (3), shard 4 (10), shards 1 and 5
  (33 each), shard 6 (41), shard 7 (63), shard 9 (79; `windowFirstCards.js` is a Phase 3 file, so this shard waits
  for its decomposition), shard 2 (83; `dialogHistory.js` holds 102), shard 8 (194; `warnings.js` holds 86, which
  is a PR of its own). Shard 3 passes with 141 survivors; it is worked last and its floor raised when it is.
- **Done when** every shard passes its floor with the margin, after which each shard's floor is raised to its
  rounded-down score (the ratchet) in a PR of its own.
