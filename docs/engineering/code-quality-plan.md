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
2. **One cluster per PR, at most about 1,500 lines moved.** The PR names the metric lines it reduces (ESLint
   suppressions removed; budget lines lowered) and the suppressions or budget file shrinks in the same PR.
3. **Characterisation first.** Where the moved unit has no direct tests, write tests against today's behaviour before
   moving it. The existing tests of the host file must pass **unchanged** apart from import paths and `vi.mock` paths;
   a test that needs rewording to pass is a behaviour change, and stops the PR.
4. **Coverage floors apply to the new files** (frontend per-file 95/90, backend per-class 95/90 and the changed-lines
   90%). Extracting code is what makes it testable; use that.
5. **Sonnet builds in a worktree; the planner reviews read-only; adversarial review before the PR** (two lenses for a
   move-only PR; the six-lens UI cadence in `dev-and-testing.md` whenever rendering or interaction code moves).
   Reviewers never write to the working tree.
6. **Invariants are re-read before each PR**: `CLAUDE.md`'s cross-cutting list, `screen-spec.md` for anything on the
   one screen, the phone-only rule, the Dialog/Back rules for anything under `MapView`.
7. **Docs move with code.** Any `docs/engineering/reference/*.md` that names a moved file or function is updated in
   the PR.
8. **Never**: change prompt-regression assertions; restore mutated files with `git restore`; disable or skip a test to
   reach a floor; widen the PR with a feature.

---

## 4. Phase 2: `MapView.jsx` (frontend, five PRs)

Target: `MapView.jsx` under 2,500 lines at the end of the phase, no new file over 800 lines, every extracted hook with
its own test file. Order is lowest risk first; each PR starts from `main` after the previous merged.

| PR | cluster | what moves | destination | risk |
|---|---|---|---|---|
| 2a | Leaflet leaf controllers | `ZoomTracker`, `ZoomControlPositioner`, `BoundsTracker`, `SheetDismissOnMapTouch`, `TideUpsellDismissOnMapMove`, `MapBackgroundClickController`, `MapSizeSync`, `CentreOnHomeControl`, `containerIsUnsized`, `paneIsOffScreen` | `components/map/controllers/*.jsx`, one file each | low: these are already self-contained components |
| 2b | Camera | `FlyToController`, `FitBoundsController`, `HeatBoundsController`, `homeAndPlacePadding`, `panelPx`, `destinationPoint`, `lineKmForZoom`, and the `flyTarget`, `fitBoundsTarget`, `jumpFitOverride`, `heatArea`, `heatFitNonce` state | `components/map/camera/` plus `hooks/useMapCamera.js` | medium: the fit and fly rules are visible behaviour; E2E smoke must stay green |
| 2c | Filters and persisted preferences | `readMapFilter`/`writeMapFilter`/`clearMapFilter`, `activeTypeFilters`, `minStars`, `showUnrated`, `showStandDown`, `darkSkyFilter`, `warnFilter`, `localTierId`, `driveRelaxedFor`, `travelRanges` | `hooks/useMapFilters.js` | medium: storage keys are part of the contract; test them by key |
| 2d | Strips and panel layout | `tideStrip*`, `topicStrip*`, `paneWidth`, `footerLift`, `panelRegion`, `panelReturnTo`, `openMapMenu`, `ringsEnabled` | `hooks/useMapPanels.js` | medium: phone-only rules; desktop must be provably unchanged |
| 2e | Night answers | `nightScoresFor`, `askNightUntilAnswered`, `mergePreviewRun`, the `aurora*` and `astro*` state and effects | `hooks/useNightAnswers.js` | higher: polling and retry; Ask's night tool contract (`ask-photocast.md`, `aurora.md`) |

A sixth PR, if the target is not met, splits what remains along `MapView`'s prop groups (the Ask hand-off props, the
outcome-rating props, the older-day props) into child components. Reference docs touched: `map-tab.md`, and
`ask-photocast.md` for 2e.

## 5. Phase 3: the rest of the frontend top eight; Phase 4: backend

**Phase 3** applies §4's method to `WindowFirstShell.jsx` (3,428), `WindowFirstHeatStrip.jsx` (2,602),
`utils/heatField.js` (the single worst file for `complexity`, 17 findings), `App.jsx`, then `MapLabels.jsx` and
`WindowControl.jsx`. One PR per file, clusters chosen at planning time from the file's hook and helper groups.

**Phase 4** is the backend, in this order:

- **4a `AskTools.java` → one class per tool.** `ListWindowsTool`, `RankSpotsTool`, `LookUpPlaceTool`,
  `RankNightSpotsTool`, `HotTopicsTool`, `ComingUpTool` under `service/ask/tools/`, sharing an `AskToolContext`
  (snapshot, user context, clock, the trace, evidence and `charsUsed` accumulators) and a pure `PlaceMatching`
  (`matchPlace`, `matchArea`, `matchingAreas`, `placeWords`, `containsRun`, already `static`). `AskTools` stays as the
  façade `ClaudeAskEngine` and `StubAskEngine` call, so neither engine nor `AskToolSchemas` changes in 4a, and the
  prompt-regression tests are untouched. Then, in 4a's own second PR, `rankSpots` (CC 64) and `rankNightSpots`
  (CC 56) are decomposed into named steps.
- **4b the long methods**: `SchedulerJobCatalogue.declare` (193 lines, a table that wants to be data),
  `ScheduledBatchEvaluationService.submitBuckets` (129), the two `WorldTidesIngestionService` methods (110, 101),
  `PromptBuilder` (CC 47), `ForecastTaskCollector` (CC 47), `AskAnswerValidator` (CC 37), `LocationService` (CC 36).
  One PR per class.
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

## 7. Owner decisions wanted

1. The thresholds in §1.3 and §2.1 (recommended as written; they are the common defaults, and the ratchet means a
   stricter number costs nothing today).
2. Phase order: frontend first (§4) because `MapView.jsx` dwarfs everything else, then backend. Recommended.
3. Whether `App.jsx` and `UserSettingsModal.jsx` join Phase 3 or wait (recommended: `App.jsx` joins; it is the
   fourth hotspot).
