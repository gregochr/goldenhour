# Whole-codebase cleanup: measure, gate, decompose

**Status: PLAN, AWAITING REVIEW (2026-12-04).** Written against `main` at `026807ea`.

Owner goal (2026-12-04): "really clean up the whole code base". The owner strives for really good clean code; growth in
Ask PhotoCast is accepted as a new feature's growth, the rest is debt to pay down.

This plan does three things, in order: **measure** (so every claim has a number), **gate** (so the debt can only shrink
from here), **decompose** (the hotspots, one per PR, built by Sonnet under the usual review). Each phase PR follows the
protocol in §3 and the owner rule in `CLAUDE.md` ("How every code change is made").

### Phase log

| phase | branch | PR | date | notes |
|---|---|---|---|---|
| plan | `chore/code-quality-plan` | — | 2026-12-04 | Baseline measured (§1). Review: two lenses (gate mechanics; decomposition risk). |

---

## 1. Baseline (main `026807ea`, 2026-12-04)

Measured with the tools Phase 1 commits. Reproduce with the commands in §2 once Phase 1 lands; until then the scratch
commands are in this section's footnotes.

### 1.1 Size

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
| `ParameterNumber` | 7 | 199 | every sampled finding is a constructor or record (DTOs, DI). The gate counts **methods only**. |

`AskTools.java` alone carries 62 of the backend findings.

### 1.4 What is not measured yet

- **Duplication.** jscpd could not be installed in the planning session (the sandbox refused the install). Phase 1
  adds it as a frontend devDependency and reports the first number in its PR.
- **Mutation score.** Both weekly workflows are red: `PIT Mutation Testing` since 2026-11-23 (#1923; its *Plan shards*
  step fails: the shard list no longer covers the default targets exactly once) and `Stryker Mutation Testing` since
  2026-11-18 (#1826; shard 2 falls under its floor). Phase 1b repairs them so the programme has a mutation baseline.

Footnotes (scratch commands used for §1): frontend counts came from an ESLint API script over `src/**/*.{js,jsx}` with
the §1.3 rules at `warn`, skipping paths matching `.test.` or `/test/`; backend counts from `maven-checkstyle-plugin`
3.6.0 run from a scratch pom over `backend/src/main/java` with the §1.3 modules; hotspots from
`git log --since=2026-06-01 --name-only` joined to `wc -l`.

---

## 2. Phase 1: gates and measurement (one PR, no behaviour change)

Goal: make the §1.3 numbers **unable to grow** and **easy to shrink**, in CI, with no change to production code.

### 2.1 Frontend: ESLint rules with a bulk-suppressions ratchet

Add to `frontend/eslint.config.js`, at `error`, for `src/**/*.{js,jsx}`:

```js
complexity: ['error', 15],
'max-lines': ['error', { max: 500, skipBlankLines: true, skipComments: true }],
'max-lines-per-function': ['error', { max: 80, skipBlankLines: true, skipComments: true }],
'max-statements': ['error', 40],
'max-depth': ['error', 4],
'max-params': ['error', 5],
```

Test files (`src/test/**`, `*.test.{js,jsx}`) switch `max-lines`, `max-lines-per-function` and `max-statements` **off**
(a `describe` block is one long function by design) and keep `complexity`, `max-depth` and `max-params`.

The ratchet is ESLint's own bulk suppressions (ESLint 10.15 is installed): the PR runs
`npx eslint src --suppress-all` once, commits `frontend/eslint-suppressions.json`, and from then on `npm run lint`
fails on any **new** violation and also fails when a suppression is **no longer needed** ("unused suppressions"), which
forces every cleanup PR to run `npx eslint src --prune-suppressions` and commit the smaller file. The suppressions file
is the budget; its line count only goes down. Add a `README` paragraph beside it and a sentence in
`docs/engineering/reference/dev-and-testing.md`.

Also add `jscpd` (devDependency, `npm run dup`: `--min-tokens 70 --min-lines 8`, tests excluded, `--threshold` set to the
measured percentage rounded up to one decimal) and run it in the Frontend CI job after lint. The threshold is lowered
in the same PR as any cleanup that reduces it.

### 2.2 Backend: a second Checkstyle configuration with a counted budget

`backend/checkstyle.xml` stays as the hard gate it is. Add `backend/checkstyle-metrics.xml` with the §1.3 modules
(`ParameterNumber` with `tokens="METHOD_DEF"`, `MethodLength` with `countEmpty="false"`), run as a second
`maven-checkstyle-plugin` execution (`id=metrics`, `failOnViolation=false`, `outputFile`
`target/checkstyle-metrics.xml`, `includeTestSourceDirectory=false`) bound to `validate` with the existing one.

`scripts/quality/checkstyle_budget.py` reads that XML and `backend/checkstyle-metrics-budget.json`
(`{"<path>": {"<Check>": n}}`), and exits non-zero when any `(file, check)` count **exceeds** its budget line or when
the budget lists a count the result no longer reaches (the ratchet down; `--write` rewrites the file from the result,
lower only, and refuses to raise any line). A `(file, check)` not in the budget has budget 0. CI's Backend job runs it
after `verify`. Tests: `scripts/test/` already has a shell test harness; the Python script gets a `pytest`-free
self-test runnable as `python3 scripts/quality/checkstyle_budget.py --self-test` and the shell test calls it.

Why a budget file rather than Checkstyle suppressions: a suppression silences a whole `(file, check)` pair, so the
second long method in a file would pass; a count catches it.

### 2.3 Hotspot script

Commit the planning script as `scripts/quality/hotspots.py` (`python3 -I scripts/quality/hotspots.py 2026-06-01`
prints §1.2's two tables). Not run in CI; the plan's §6 re-runs it quarterly.

### 2.4 Phase 1 acceptance

- `npm run lint` passes on `main` with the suppressions file and fails when any one suppression is deleted by hand.
- Backend `verify` passes; the budget script passes on `main` and fails when one budget line is lowered by hand.
- No change under `frontend/src` except the ESLint config, and none under `backend/src/main`.
- The PR body reports the jscpd percentage, both sides' totals, and links this plan.

### 2.5 Phase 1b: mutation workflows green (separate PR)

Repair `pitest.yml`'s shard plan (#1923) and the failing Stryker shard (#1826): diagnose from the two run logs first;
the fix is either shard definitions catching up with moved or new classes, or a floor that a legitimate test change
lowered. Never lower a floor without saying which mutants survive and why. Record both scores in this plan's §1.4
when green.

---

## 3. The protocol every decomposition PR follows

1. **Pure refactor.** No behaviour change, no wire-format change, no copy change, no CSS change. A bug found on the
   way is written up and fixed in its own PR afterwards.
2. **One cluster per PR, at most about 800 lines moved** (smaller still where the six-lens cadence applies). The PR
   names the metric lines it reduces (ESLint suppressions removed; budget lines lowered) and the suppressions or budget
   file shrinks in the same PR.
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
| 2f | JSX and dialog state into child components, along the prop groups (the strips, the Ask hand-off, outcome rating, older day, the menu and panel state) | planned after 2e | several PRs | six-lens cadence each |

Order: 2a, 2c, 2d, 2b, 2e, then 2f. Each PR starts from `main` after the previous merged. Reference docs touched:
`map-tab.md`; `ask-photocast.md` and `aurora.md` for 2e.

## 5. Phase 3: the rest of the frontend top eight; Phase 4: backend

**Phase 3** applies §4's method to `WindowFirstShell.jsx` (3,428), `WindowFirstHeatStrip.jsx` (2,602),
`utils/heatField.js` (the single worst file for `complexity`, 17 findings), `App.jsx`, then `MapLabels.jsx` and
`WindowControl.jsx`. One PR per file, clusters chosen at planning time from the file's hook and helper groups, with
the same structure note (helpers / body / JSX) and line estimates as §4.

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

## 6. Steady state

- Each cleanup PR shrinks the suppressions file or the budget; a feature PR may not grow either (CI enforces).
- When a rule's suppressions reach zero, tighten the threshold one step (`complexity` 15 → 12 → 10;
  `max-lines-per-function` 80 → 60; `MethodLength` 60 → 40) and start again.
- Re-run `scripts/quality/hotspots.py` at each release and append the top five to this plan's log.
- Programme done when: no frontend file over 1,500 lines, no backend class over 1,000, both mutation workflows green
  with their floors, and the top eight of §1.2 each below their own §1.3 thresholds.

## 7. Decisions taken (owner, 2026-12-04: "no product decisions; pick the right thing, not the quickest")

1. Thresholds as in §1.3 and §2.1. The ratchet means a stricter number costs nothing today.
2. Frontend first, 2a first: no open branch touches `MapView.jsx`; the unbuilt UI plan phases
   (`map-place-panel-plan.md` P3, `screen-spec-plan.md` P5) rebase onto the moved files when they are built, and 2a's
   module-level moves conflict with none of them. 4b's `declare()` split runs in parallel as the first backend PR.
3. `App.jsx` joins Phase 3; `UserSettingsModal.jsx` waits for the second hotspot run.
