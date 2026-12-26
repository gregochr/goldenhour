# Frontend debt plan: the 182 files over the size limits

**Status:** a plan. No code has changed. Written 2026-12-25 against `main` at `ec1ab62c`.

**Goal:** clear the frontend's old size debt, so that later changes cost less. No behaviour may change.

## 0. In short

- `frontend/eslint-suppressions.json` lists **182 files and 294 rows**. A row is one function (or file) over one
  limit.
- Two files are out of scope: `MapView.jsx` (its own series) and `WindowFirstShell.jsx` (the owner's exemption). That
  leaves **180 files and 288 rows**.
- **Fix 154 files in full, part-fix 7, keep 19.** This clears **258 rows**. **30 stay** for good reasons, and so do
  the owner's six. The list ends at 36.
- The work is **56 batches in five waves, 59 PRs**, plus a small CI fix first and a docs PR at the end.
- **Four batches can be built side by side.** Merges go one at a time. Expect **seven to ten working days** (§6).
- 77 of the files are for admins only. They hold 43% of the files but only 28% of the changes, so they come later.
- Start with wave 1. It draws nothing, its tests are strong, and it does not wait for the MapView series.

Letters used below: **C** complexity (limit 15), **L** lines in a function (80), **S** statements (40), **P**
parameters (5), **D** nesting (4), **F** lines in a file (500).

## 1. Measured facts

How it was measured: lint with an empty suppressions file, a coverage run of both test shards merged, the git history
since 2026-06-25, and SonarCloud's open issues. Renames were not followed, so a renamed file may show too few changes.

| Rule | Rows in scope | After the plan |
|---|---|---|
| Complexity | 140 | 4 |
| Function length | 117 | 11 |
| Parameters | 19 | 12 |
| Statements | 9 | 0 |
| Nesting | 3 | 3 |
| **Total** | **288** | **30** |

Many rows are only a little over. Counting the two files out of scope as well, 59 of the 142 complexity rows are 20 or
lower, and 50 of the 119 length rows are 120 lines or fewer. The table below counts all 182 files.

| Area | Files | Rows | Changes in 6 months |
|---|---|---|---|
| This week, shared shells and providers | 23 | 37 | 543 |
| The map | 16 | 32 | 529 |
| Ask PhotoCast | 8 | 18 | 86 |
| Sign-in, settings and sub-regions | 13 | 17 | 119 |
| Shared logic (utils) | 31 | 49 | 385 |
| Operations: runs | 26 | 40 | 169 |
| Operations: scheduler, models and Sky Eval | 19 | 32 | 139 |
| Operations: shell, travel days and simulations | 9 | 15 | 83 |
| Operations: locations, regions, tides and people | 23 | 37 | 136 |
| Tests and test helpers | 14 | 17 | 160 |

The files that change most, and so gain most:

| File | Changes | Verdict |
|---|---|---|
| `components/WindowFirstHeatStrip.jsx` | 79 | fix |
| `components/WindowFirstMapPane.jsx` | 78 | part |
| `context/WindowFirstBriefingContext.jsx` | 59 | fix |
| `utils/windowFirstCards.js` | 57 | keep |
| `components/UserSettingsModal.jsx` | 46 | keep |
| `utils/locationSheet.js` | 37 | fix |
| `utils/comingUpFeed.js` | 33 | part |
| `components/map/MapLegendPanel.jsx` | 32 | fix |
| `utils/windowFirstStrip.js` | 32 | fix |
| `components/ManageView.jsx` | 31 | fix |
| `components/MapHeatLayer.jsx` | 29 | fix |
| `utils/windowFirstSpots.js` | 27 | fix |

Every file, with its values, changes, cover, verdict and traps, is in **Appendix A**.

## 2. Verdicts

### 2.1 Are any limits wrong for this codebase?

- **Complexity is the weakest limit here.** ESLint adds one for every `??`, `?.` and default value. Without those
  three, 66 of the 142 complexity rows would pass. ESLint has no setting for this. It would need our own small rule.
  *Recommendation: leave the rule as it is during this work.* Changing the ruler half way makes progress hard to read,
  and most of the 66 rows are fixed cheaply anyway. New code should not be bent to please it.
- **143 lines give a parameter the default `= undefined`.** That does nothing, but costs one point each. Deleting them
  clears seven of the rows on its own. I proved this on a scratch copy. (`useRunDay`, in O1, would be an eighth.)
- **Function length (80) is fair for logic and hard on hooks and flat JSX.** Six files are kept for this reason, and
  five part-fixed files keep a length row.
- **Parameters (5) is right for new code.** It is wrong for old, well-tested functions where a change means rewriting
  dozens of test calls. `heatField.js` alone has over 100.
- **Do not tighten the limits when the rows are gone.** `code-quality-plan.md` §6 plans 15 to 12, 80 to 60 and so on.
  This read-through found functions at 13 to 15 and 70 to 80 lines that are fine as they are.

### 2.2 The 19 files to keep as they are

Record these in `code-quality-plan.md` §6 as permanent, with this reason.

| File | Rows kept | Why |
|---|---|---|
| `components/UserSettingsModal.jsx` | UserSettingsModal L96 | Already 7 hooks and 5 parts; the 96 lines are the wiring and three views on ONE Modal root. Moving a view to a component changes the Modal's type at that spot and remounts the dialog (73-83); more hooks would only re-forward about 12 values. |
| `components/map/AskCameraController.jsx` | AskCameraController L163 | One camera state machine: fit, select, settle re-apply and pointer hold share ten refs (129-161) and rely on effect order. Only the pointer effect (325-346) lifts out, leaving L142; going under 80 means passing 8+ refs between hooks. Complexity already fits; half the text is rules. |
| `components/runs/day/DayDateBar.jsx` | DayDateBar L92 | L92 only: one flat row of four buttons over a shared step and buttonRef. A StepButton saves about 8 lines for 5 props; reaching 80 needs pieces with no meaning of their own. C is 10. |
| `components/scheduler/SunOffsetField.jsx` | SunOffsetField L102 | L102 only (C10): a flat two-field form with previewLine already out. Every block shares idPrefix, offset, disabled, offsetError; pulling out the slider 61-91 lands near 80 and passes 6 or more props. |
| `components/users/UserChangePicks.jsx` | UserChangePicks L94 | Flat, 14 lines over (94). Cutting the footer out passes seven props to save one row. |
| `test/AskWarningsStates.test.jsx` | P7 | The 7 params are the 7 columns of one it.each table (about 20 rows). An object per row means rewriting every row of an existing test; a rest parameter would only hide the count. Not worth editing. |
| `test/MapCallout.test.jsx` | P6 | hourlyRow is one row of a readable fixture table (time, temp, feels, wind, dir, rain), 4 calls. An options object is longer and no clearer. Not worth editing an existing test. |
| `test/MapViewAsk.test.jsx` | P6 | loc(id, name, lat, lon, region, rating): 3 calls, local to the file and unlike the Ask pair's loc. Grouping lat/lon gains nothing. Not worth editing an existing test. |
| `test/WindowFirstBriefingContext.test.jsx` | Consumer C38 | Consumer is a flat probe: ~30 data-testid spans, each a `?? 'none'`. No decisions to name; splitting it adds components reading the same context and touches a long existing suite for nothing. |
| `test/e2e/smoke/deploy-smoke-stub.js` | C35 | A fake site: one flat, commented first-match ladder (edge faults, page, assets, health, API). Under 15 needs 4 handlers each returning 'handled' booleans, which hides the order that is the point.. Not in the unit suite. |
| `test/e2e/smoke/map-phone-overflow.spec.js` | measureInPage C19 | The helper runs inside the browser page, so its parts cannot leave it. Editing a working spec for one row is not worth it. |
| `test/formFieldFocusRules.test.js` | blankComments C23 | blankComments is one single-pass scanner with one cursor and one stack; every branch moves `i`. Lives inside an existing guard test whose silent failure mode is passing. Better future: read classNames from the espree AST controlsStandard.scan.js already builds. |
| `test/hourlyComfort.test.js` | P7 | row() is the file's fixture table: 7 positional columns, about 35 calls. An options object rewrites the whole existing test for no clarity. |
| `test/mapPeek.test.js` | D5 | Exhaustive 4-loop sweep with the rule spelt out in the innermost if (D5). Flattening means editing how an existing test derives its expected value. Not worth it. |
| `test/travelDays.test.js` | D5 D6 | Exhaustive sweep of six booleans written as nested for-of (D5/D6). It reads as the truth table it is; a flattened product edits an existing test for no gain. |
| `utils/createEventSource.js` | createEventSource L159 | 159 lines of 11 short closures over 7 shared variables. Taking out the line parser (feed + processLine) leaves ~123 and the fetch loop too ~94, still over 80, for 3-4 callbacks. The generation/closed checks read best beside the state they guard. Two test files pin it. |
| `utils/heatField.js` | paintUnknown P6; paintStandDown P6; coverageGrid P6; drawGeo P6 | All four P6 rows are one-line wrappers over option-object implementations; the module header says they are kept for that signature on purpose. The options object would change 100+ existing test calls (drawGeo 69, paintUnknown 17, paintStandDown 14, coverageGrid 12). |
| `utils/labelPlacement.js` | placeWithNudges P6 | placeWithNudges P6 is (anchor, size, placed, frameW, frameH, options): 3 source calls but 30 test calls, one signature shared by Plan and Map. A frame object would need every existing test edited or a second name for one function. |
| `utils/windowFirstCards.js` | buildWindowCards P8 | buildWindowCards P8: 1 source call (the context) but 50 positional calls in 13 test files, and the JSDoc records the limit and folds new inputs into `lens`. The body is already 8 lines. Changing it means editing existing tests en masse. |

### 2.3 The 7 files to fix in part

| File | Row that stays | Why |
|---|---|---|
| `WindowFirstMapPane` | L, 102 | 62 of the lines are the named props it hands to MapView. |
| `RunsView` | L, about 145 | What is left is wiring between hooks and one shell. |
| `SchedulerView` | L, about 130 | The same. |
| `TravelDaysView` | L, about 150 | Three blocks that set state during render share one state. See D9. |
| `useSchedulerDay` | L 113 | Date, clock, error and notice are one state machine. |
| `comingUpFeed` | P6 on `buildChronology` | One call in the source, 24 in tests. |
| `mapTideFit` | P6 on `nextAlignedRow` | One call in the source, 17 in tests. |

If D9 cannot bring `TravelDaysView` under 40 statements without passing setters between hooks, its S row stays too.

### 2.4 Fixes that are close to not worth it

These are cheap but gain little: `AuroraSimulateModal`, `UserAddPanel`, `TideStatsPanel`, `TravelDaysListPane`,
`RegionListPane`. They ride along in a batch. Drop any that turns out harder than its line in Appendix A says, and
move it to the keep list. `LoginPage` is worth it only with the parts it shares with the other password pages.

## 3. Batches

**Step 0, before wave 1: one small PR** that gives `src/utils/withDefaults.js` a shard in `stryker.yml`. Widen the
patterns at the same time so that any first letter fits. Many batches here add files to `src/utils`.

Each batch is one PR unless it says otherwise. **No source file is in two batches.** A script checked this. "Rows
cleared" counts rows that go. Size: S is under 150 changed lines, M under 400, L more. These sizes are guesses from
reading. "Draws: yes" means JSX moves, so the batch needs the browser check at 390, 800 and 1280.

How each file is cut is in Appendix A, so it is not repeated here. "Thin" means under 94% branch cover today.

### Wave 1: logic only, nothing drawn differently (10 PRs)

Safe to start now, even beside the MapView series. Best value for the risk: these files change often and have strong
tests.

| Batch | Files | Rows cleared | Changes in 6 months | Risk | Size | Draws | Tests to write first, and the mutant that must fail |
|---|---|---|---|---|---|---|---|
| **N1** One-line complexity fixes in small components | WindowComingUpWarning, WindowWarningsBody, PasswordInput, CloseButton, AskField, ScoreBar, NlcSightingBanner, ComingUpOutsideDoor | 8 | 65 | low | M | no | AskField: a null `controls` still counts as given. ComingUpOutsideDoor: an unknown subject reads as dark sky. Mutants: `===` to `==`; swap the two word sets. |
| **N2** Map helpers that walk the briefing windows | locationSheet, mapTideFit, regionGloss, regionsJump, mapRoute, mapStandDown, mapThinSample | 8 | 66 | low | M | no | Both key shapes (`date\|TYPE` and `date:TYPE`) asserted in full. Mutants: swap the separators; let the last entry win. |
| **N3** Map row, label and panel helpers | mapTopics, mapDrilldown, mapLabels, mapVerdict, mapMotion, mapCallout, skyCondition | 11 | 68 | low | M | no | Row order and absent keys, by whole-object equality. Mutants: reverse a sort tie; add a key set to undefined. |
| **N4** Seas, tiles and Coming up helpers | bigSeas, bigSeasChips, fourDayTiles, comingUpFeed | 8 | 50 | medium | M | no | `previousMonth` moves only for a drawn day; the frozen empty results come back by identity. Mutants: move it before the skip; return a new object. |
| **N5** Heat strip and spot-list builders | windowFirstStrip, windowFirstSpots | 3 | 59 | medium | M | no | Whole-object equality for a card with every field, one with none, and one away. Mutants: drop `?? null`; swap two groups. |
| **N6** Origin, reach and conflict helpers | planConflicts, planOrigin, pickGeography, heatSpots | 5 | 32 | low | M | no | The order of the null guards in planConflicts. Mutant: swap two guards. |
| **N7** Ask model and conversation reducer | askConversation, askModel | 5 | 21 | low | M | no | Actions that do nothing return the same object. Mutant: return a copy. |
| **N8** Weather words and Operations helpers | forecastDetailFacts, hourlyComfort, warnings, jobRunPanel, runsQuery, schedulerDayOverlays | 8 | 37 | low | M | no | Badge order and the Lite reader's set. Mutant: swap two badges. |
| **N9** Test helpers | controlsStandard.scan, AskMapLinkage.test, AskPeekChain.test | 5 | 35 | low | M | no | None new. Run the scanner before and after over all of `src` and compare the two outputs. |
| **N10** API client and sign-up call | authApi, axiosClient | 2 | 18 | medium | S | no | Two calls that fail together share one refresh. Mutant: put an `await` before the promise is stored. |

### Wave 2: what readers see, low and middle risk (8 PRs)

The screens people use every day.

| Batch | Files | Rows cleared | Changes in 6 months | Risk | Size | Draws | Tests to write first, and the mutant that must fail |
|---|---|---|---|---|---|---|---|
| **R1** Shared sheet and popovers | BottomSheet, InfoTip, ProUpsell | 4 | 31 | medium | M | yes | ProUpsell is thin (91.2). Focus returns when the door itself goes. Mutant: make the layout clean-up an effect. |
| **R2** Masthead: menu, health and search | HealthIndicator, MastheadMenu, PlanSearch | 6 | 40 | medium | L | yes | Up and Down across groups; focus on the menu button before the row acts. Mutant: call the handler first. |
| **R3** Your places, spot sheet and warning places | YourPlacesRow, WarningWhere, WindowSpotCard, WindowSpotSheet | 8 | 51 | medium | M | yes | The hint once per reader; "show all" survives an empty poll. Mutant: move the state into the child. |
| **R4** The lens bar | WindowFirstLensBar | 2 | 22 | medium | M | yes | All eight mixes of phone or wide, locked or not, verdict or not. Mutant: draw the marks in the other place. |
| **R6** Password and sign-in pages | ChangePasswordPage, LoginPage, ForgotPasswordPage, ResetPasswordPage | 4 | 18 | low | L | yes | Focus on each new view; the check is reset after a failure. Mutant: drop the reset key. |
| **R8** Reader settings and rating hooks | useReaderSettings, useSlotRatings | 3 | 10 | medium | S | no | One read on mount; row identity across renders. Mutant: a new function in the effect's deps. |
| **R10** Ask: dock, input, conversation, plan | AskInputRow, AskPlanThis, AskDock, AskConversation | 8 | 41 | medium | M | yes | AskInputRow is thin (91.1). Typing that began before the box opened is kept, once. Mutant: seed on every render. |
| **R12** Favourites and guide providers | FavouritesContext, FavouriteToggle, GuideContext | 5 | 19 | medium | M | yes | Undo of a group; sign-out in mid-save. Mutant: swap the session and load effects. |

### Wave 3: Operations, low and middle risk (18 PRs)

Only admins see these. The files change less often, so the gain is smaller. This is the wave to cut short if the owner
wants to stop early.

| Batch | Files | Rows cleared | Changes in 6 months | Risk | Size | Draws | Tests to write first, and the mutant that must fail |
|---|---|---|---|---|---|---|---|
| **O1** Runs: the day view | DayCalendar, DayRunList, DayStrip, DaySummary, ExternalCallsTable, RunsDayView, useRunDay | 12 | 45 | medium | M | yes | Every calendar and day key; focus after a month change. DayStrip is thin (93.3). Mutant: drop one `preventDefault`. |
| **O2** Runs: the timing view | DurationHistogram, ReadyByCard, RunsTimingView, SlowerScatter, SunsetPlanner | 6 | 27 | medium | M | yes | Four files are thin (90.0 to 93.1): cover empty, one-point and no-suggestion states. Mutant: swap two branches. |
| **O3** Runs: the cost view | CostChangeTable, DailySpendChart | 4 | 19 | medium | L | yes | Paint order, and the hover index after a shorter range. Mutant: draw the tooltip before the bars. |
| **O4** Runs: cycle, job and progress panels | CyclePanel, JobRunPanel, DispositionBreakdown, RunProgressPanel, runProgressApi, runProgressFixtures | 8 | 44 | medium | M | yes | CyclePanel and DispositionBreakdown are thin (91.8). The panel shell is the same node before and after loading. Mutant: wrap it in a new component. |
| **O5** Start a run, and the aurora dialogs it opens | StartRunPanel, AuroraForecastModal, AuroraSimulateModal | 5 | 18 | medium | L | yes | Start with each option; a 409; a second press while running. Mutant: drop the `anyRunning` guard. |
| **O6** Scheduler: lists, marks and the job panel | DayArrows, DayJobsTab, DayMarks, JobPanelSections, SchedulerJobPanel, AllJobsTab | 9 | 35 | medium | M | yes | DayJobsTab, DayMarks and JobPanelSections are thin (90.9 to 92.2). Mutant: drop the focus return. |
| **O7** Scheduler: schedule editors | CronTimesEditor, JobSchedule | 4 | 14 | medium | M | yes | A poll during an edit leaves the editor and its text alone. Mutant: key the editor on the poll. |
| **O11** Sky Eval: tables and the run panel | FixturesTab, LaneCards, RunCheckPanel, VersionCompare | 5 | 30 | low | M | yes | None beyond today's suites. Check with one mutant per new component. |
| **O12** Sky Eval: the view | SkyEvalView | 2 | 8 | medium | L | yes | Thin (90.4). A submit opens its own new row once loaded. Mutant: set the pending row after the load. |
| **O13** Model selection | ModelSelectionView | 2 | 24 | medium | L | yes | The success line times out; each tab's cards. Mutant: drop the timer clean-up. |
| **D1** Data tabs: grid, split layout and range bar | DataGrid, DataSplitLayout, TideRangeBar | 5 | 20 | medium | M | yes | The panel takes focus on open and gives it back on close, on both layouts. Mutant: update the refs before the test. |
| **D2** Data tabs: the four list panes | LocationListPane, RegionListPane, UserListPane, TideManagementView, TideStatsPanel | 6 | 30 | medium | L | yes | Filter out the open row; an unknown id in the address. Mutant: swap the two clearing effects. |
| **D3** Locations and regions: forms and panels | LocationAddForm, LocationEditForm, LocationPanel, RegionForm, RegionPanel | 8 | 22 | low | L | yes | LocationPanel is thin (93.2). A failed save scrolls to its message. Mutant: move the message out of the body. |
| **D4** Locations: add, edit and lookup hooks | useLocationAdd, useLocationEditor, DrivePointField | 6 | 11 | medium | L | yes | A late lookup, floor and save after Cancel are each dropped. DrivePointField is thin (93.0). Mutant: drop a token test. |
| **D5** Users: view, add and edit | UserManagementView, UserAddPanel, UserEditAccount | 5 | 24 | medium | M | yes | UserManagementView is thin (92.2). A new account opens its own panel. Mutant: select before the reload. |
| **D7** Waitlist and sub-region policy | WaitlistManagementView, SubRegionPolicyCard | 4 | 16 | medium | L | yes | SubRegionPolicyCard is thin (91.4). An old preview reply is dropped; a removed row stays removed. Mutant: drop `latestDraft`. |
| **D10** Operations shell | ManageView | 2 | 31 | medium | L | yes | An old run link on first load; badges on all three layouts. Mutant: drop the `key` on the pane. |
| **D11** Warnings, topic simulation and Rewind | WarningsAdminPanel, HotTopicSimulation, RewindView | 4 | 22 | low | M | yes | RewindView is thin (92.7). Typed text survives a failed reload. Mutant: move the form state into the form. |

### Wave 4: the map, after the MapView series ends (4 PRs)

These are MapView's children. Steps M24 and M25 of that series rebuild the props it hands them, so they wait. V6 also
touches the canvas hook that the heat strip uses.

| Batch | Files | Rows cleared | Changes in 6 months | Risk | Size | Draws | Tests to write first, and the mutant that must fail |
|---|---|---|---|---|---|---|---|
| **V1** Map: chips, legend, jump and tide wave | MapTopicChips, TideWave, MapLegendPanel, RegionsJump | 6 | 61 | medium | M | yes | Rings toggle, legend open and closed; the lock survives closing the list. Mutant: move the upsell hook into the row. |
| **V2** Map: region and window panels | MapRegionPanel, MapWindowPanel | 4 | 26 | medium | M | yes | Both are thin (93.7, 92.8). Focus on open and on back. Mutant: focus the root always. |
| **V3** Map: filters | FiltersPopover | 2 | 22 | medium | L | yes | Focus after Clear and after Clear all; Escape. Mutant: call the handler before setting the ref. |
| **V6** Map: heat layer and heat canvas hook | MapHeatLayer, useHeatCanvas | 4 | 36 | medium | M | no | MapHeatLayer is thin (91.9). The exact options passed to `drawTiles`; repaint counts. Mutant: pass a key set to undefined. |

### Wave 5: the hard ones (19 PRs)

One batch at a time for each area, never two of these open on the same screen. V4, V5, V7 and V8 also wait for the
MapView series. The heat strip is last.

| Batch | Files | Rows cleared | Changes in 6 months | Risk | Size | Draws | Tests to write first, and the mutant that must fail |
|---|---|---|---|---|---|---|---|
| **R13** The sign-in provider | AuthContext | 1 | 7 | medium | L | no | Storage and state after each of login, sign-in, refresh, expiry and logout, as a table. Mutant: clear after the await. |
| **O8** Scheduler: the day picture | DayPicture | 3 | 7 | high | L | yes | Every tooltip kind opens by mouse and by focus. Mutant: fill the tips inside a child. |
| **O9** Scheduler: the view and its day hook | SchedulerView, useSchedulerDay | 3 | 12 | high | L | yes | A wrong hash, a failed first load and a filtered-out job, each alone. Both files are thin. Mutant: swap two effects. **Two length limits stay:** `useSchedulerDay` (112 lines) is one set of state whose ordered effects act on each other; `SchedulerView` (200, was 295) keeps the list pane and the save handlers inline, since a list pane would take about 15 props only to pass them on and the handlers share the open editor, the failures and the toast. |
| **O10** Runs: the view | RunsView | 2 | 6 | high | L | yes | Focus after Cancel, after leaving a batch and after dismissing progress; one progress panel only. Mutant: make the layout effect an effect. |
| **D8** Travel days: calendar, list and panel | TravelDaysCalendar, TravelDaysListPane, TravelRangePanel, travelDays | 6 | 24 | high | L | yes | The calendar is thin (91.8). Pointer up, lost capture and click after one drag make one change. Mutant: drop `dragJustEnded`. |
| **D9** Travel days: the view | TravelDaysView | 1 (was 2) | 6 | high | L | yes | Draft kept or dropped on each way into and out of the panel. Mutant: swap two of the render-time blocks (the month and panel-key blocks write separate state, so swapping them changes nothing; swapping the month and focus-return pieces fails). **Built:** `useTravelReadBack`, `useShownMonth`, `useReturnToDay`, and pure panel naming, notices and panel slot in the file; the complexity row is gone (15). **Two rows stay:** statements (58) and length (255). The draft, Add, selection and editor state and the refs read after awaits are one unit: a draft hook would need `setAdding`, `adding`, the saving and selection refs and the month setters only to pass them on, and a panel component about 14 props. |
| **D6** Users: the reader panel | UserReaderPanel | 2 | 9 | high | L | yes | Each of the seven actions: dialog words, success and failure. Mutant: swap two rows of the action table. |
| **R7** Postcode capture | PostcodeCapture | 2 | 6 | high | L | yes | Focus and node identity from Look up to Change and back. Mutant: two components in place of one. |
| **R9** Sub-region settings (2 PRs) | SubRegionSettingsSection | 3 | 7 | high | L | yes | Focus back to the opener; the save, limit and confirm paths. Mutant: drop the focus return. |
| **V4** Map: "How was it?" and the place body | OutcomeRatingBlock, usePlaceBodyState | 5 | 7 | high | M | yes | Focus through rate, done and change, for both roles. Mutant: two roots. |
| **V5** Map: ask from the peek sheet | MapPeekAsk | 1 | 16 | high | M | yes | Focus when the box goes while it holds it. Mutant: move the guard to last. |
| **V7** Map: the screen | MapScreen | 2 | 11 | high | M | yes | Focus on open; Escape and arrows. Mutant: make the layout effect an effect. |
| **V8** Map: the pane | WindowFirstMapPane | 2 | 78 | high | L | no | MapView's props keep their identity across an idle render. Mutant: drop one memo. |
| **R11** Ask: the provider | AskContext | 4 | 13 | high | L | no | A late answer after Clear, after a second question and after a ready question; one request each. Mutant: drop one sequence test. |
| **R14** The briefing provider (3 PRs) | WindowFirstBriefingContext | 3 | 59 | high | L | no | The order of requests on mount, on sign-in and on a poll. Mutant: swap two hooks. |
| **R5** The heat strip | WindowFirstHeatStrip | 1 | 79 | high | L | yes | The card grid is the same node across a width change; paint counts. Mutant: give each layout its own root. **Built:** the canvas host, focus rescue, Ask scroll, tile height and watch pieces are hooks, and the card's shell and well are components. **The length limit stays** on `WindowFirstHeatStrip` (about 210 code lines): going lower needs bundles that are passed in only to be passed on, and the one grid node, the refs and the effect order have to stay in one place. |

### 3.1 Which batches must follow another

- **D2 after D1** and **D3 after D4**: they build on the pieces changed there.
- **O10 after O1 to O5**, and **O9 after O6, O7 and O8**. The view holds the pieces, and their tests protect it.
- **D9 after D8**, **R11 after R10**, **V8 after V1 to V7**.
- **R14 after N5 and N6**, and **R5 after R14 and V6**.
- **V1 to V8 after the MapView series.** MapView draws or feeds all of them. The series' open branches do not edit
  them today.
- `FiltersPopover` must keep exporting `DRIVE_TIME_TIERS`, because MapView imports it. R1 keeps the path and props of
  `ProUpsell`, and R13 those of `AuthContext`, for the same reason. N3 and N6 keep the exports of `mapCallout` and
  `heatSpots`. These four can go ahead beside the series.

### 3.2 Shared pieces, and the batch that builds each

| New piece | Built in | Used by |
|---|---|---|
| `windowsOf`, moved to `windowKeys.js` and still exported from `locationSheet.js` | N2 | `mapTideFit`, `regionGloss`, `regionsJump` |
| `askMapFixtures.js` in `src/test` | N9 | `AskMapLinkage`, `AskPeekChain` |
| `PagedDataGrid`, `NoMatch` | D2 | the four list panes |
| `PanelFormFooter`, `LocationShootingFields` | D3 | location and region forms |
| `locationSaveFailure` | D4 | both location hooks |
| `emailProblem`, in `userAdmin.js` | D5 | add and edit account |
| `TurnstileCheck` | R6 | all four password pages, `RegisterForm`, `WaitlistStep` |
| `PasswordField` | R6 | change and reset password, `SetPasswordStep` |
| `passwordChecks` | R6 | change and reset password, `useSetPassword` |

### 3.3 Files that several batches share

| File | Risk | What to do |
|---|---|---|
| `eslint-suppressions.json` | Two PRs that remove **neighbouring** entries conflict. With one entry between them they merge clean. I tested both. | Take main's copy, then run `npx eslint src --prune-suppressions` again. Never merge it by hand. |
| `CHANGELOG.md` | None. | Each PR adds its own file in `changelog.d/`. |
| `docs/engineering/reference/*` | Two batches may edit one page. | Edit only the lines that name a moved piece. The later PR merges main. |
| `test/controlsStandard.allowlist.js` | It counts glyphs and corner sizes **per file**. | Keep the listed glyph in its file, as Appendix A notes. Otherwise move the entry and keep the total. |
| `.github/workflows/stryker.yml` | Each `src/utils` file must fit exactly one name pattern there, or the weekly job stops. Names starting with `e`, `k`, `n`, `x`, `y`, `z`, `sa`, `sb`, `sd`, and most with `w` or `ma`, fit none. **`withDefaults.js` is on main and fits none today**, so the job should already be failing. | Step 0 mends this. After that, check each new name against the patterns. |
| The duplication ceiling (0.5%) | About 0.40 to 0.43% is used. | Do not copy a block to save time. Share test set-up. |

### 3.4 Existing tests that a batch edits

The rule is: existing tests do not change, and **new tests go in new files**. So two batches never meet in a test
file. These are the only exceptions. `code-quality-plan.md` §3.3 says an edit to an existing test stops a PR, so this
asks for an exception (decision 6). What the app does stays the same. But some of these tests assert **the shape of a
call**, and that text changes.

- **N9** edits the fixtures of `AskMapLinkage` and `AskPeekChain`.
- **N10** gives `register` one object. It edits `authApi`, `axiosClientRefreshCycle`, `useRegisterForm` and
  `RegisterPage` tests, and `useRegisterForm.js`. The assertions that change are `RegisterPage.test.jsx` 223, 237, 684
  and 702, and `useRegisterForm.test.js` 89.
- **O4** gives `subscribeToRunProgress` one object of handlers. It edits `runProgressApi.test.js` and
  `runProgressFixtures.js`.
- **R12** gives `setStar` an options object as its fifth argument. It edits `WatchDate.test.jsx`: the assertion at 76
  and the call at 252.
- **R6** adds files to `components/auth/`. `fieldClass.test.jsx` (257) lists that folder's files exactly, so the list
  grows. R7 therefore keeps its new components inside `PostcodeCapture.jsx`, and its hooks in `src/hooks`. The same
  test also allows one `text-ink-3`, in that file only.

New names must differ: `usePlacesHint` belongs to R8, so R3 calls its hook `useHintLatch`. `PasswordField` belongs to
R6, so D5 calls its piece `NewPasswordField`.

## 4. Known traps

1. **Effect order.** Effects run in the order they are written, and a child's run before its parent's. Moving a group
   into a hook moves its place in the queue. Write the order as a table before and after, and put it in the PR.
2. **Request order.** In `WindowFirstBriefingContext` the order of hooks is the order of requests. Tests must pin it
   first.
3. **Functions hoisted, or reading this render's values.** A `function` below its first use works today. As a `const`
   in a hook it does not. A handler that reads props at press time must not be frozen in a `useCallback`.
4. **State set during render.** Many files do this on purpose (`TravelDaysView`, `UserManagementView`, `RunsDayView`).
   The block must stay where it runs, before anything that reads the state.
5. **Remounts and lost focus.** React keeps a button if the same kind of node is in the same place. `PostcodeCapture`,
   `HealthIndicator`, `RegionPanel`, `OutcomeRatingBlock` and the heat strip rely on that. Two components in place of
   one ternary give a new node, and focus is lost. A `role="status"` node must stay mounted.
6. **State that lives above on purpose.** `showAll` flags, upsell state and typed drafts outlive the block that shows
   them. Do not move them into the new child.
7. **Values collected during render.** `DayPicture` fills a list of tooltips while drawing and reads it at the end. A
   child draws later, so the list would be empty. Build the list first.
8. **SonarCloud counts a moved line as new.** Open findings on old lines come back as new ones. The usual ones are
   un-awaited promises (S9383, 49 open), nested ternaries, negated conditions, slow regexes (S8786) and sorts without
   a compare function (S2871). New test files that repeat their set-up fail on duplication; one was at 86%. SonarCloud
   is advisory, but read it. See decision 7.
9. **React compiler rules.** 44 of the files are skipped by the compiler because of `try/finally`. That does **not**
   hide the lint rules: I removed the `finally` from 41 of them in a scratch copy and no new report came. So the notes
   about `finally` in Appendix A are only a reminder. Two files do hide something. `useRunDay` reports two new
   `set-state-in-effect` errors if its error handling is untangled, so leave that alone. `useLocationEditor` reported
   nothing new.
10. **Refs passed between hooks** must have names that end in `Ref`, or the immutability rule reports them.
    `FavouritesContext` has four that do not.
11. **Tests that name a path.** Many suites replace a module by its path: `AuthContext` in 113, `InfoTip` in 61,
    `BottomSheet` in 58, `MapHeatLayer` in 48. Every file keeps its path and its default export. A new hook inside a
    mocked file is mocked too, so check that a new import does not pull in a module that a suite left unmocked.
12. **Tests that read source text.** `BottomSheet`, `AuroraSimulateModal`, `PasswordInput`, `PlanSearch`,
    `NlcSightingBanner`, `LoginPage` and others are read as text. Class names those tests look for must stay in the
    file.
13. **Identity.** Keep every memo and callback, and add none. Never put a hook's whole result object in a dependency
    list. MapView is memoised, so one new object per render redraws the map.
14. **Landing just over the limit.** Some cuts land at C15 or 75 to 80 lines: `BottomSheet`, `MapScreen`,
    `YourPlacesRow`, `WindowFirstLensBar`, `OutcomeRatingBlock`, `DataSplitLayout`, `JobRunPanel`, `SkyEvalView`,
    `SubRegionSettingsSection`, `useReaderSettings`, `useSlotRatings`, `askModel`, `heatSpots`. Lint the cut before
    writing its tests.
15. **Lazy loading.** A new import must not pull a lazy file into the first download. `npm run check:entry` proves it.

## 5. Proof for each batch

1. **Tests first.** Add the missing tests against the old code, in their own commit. They must pass before anything
   moves.
2. **Mutants.** Break the code in the way the batch names. The new test must fail. Restore with `cp`, never with `git
   checkout`.
3. **Suppressions.** The rows named in the batch are gone, none are added, and no number rises. Run `npx eslint src
   --prune-suppressions`. No inline disable is allowed.
4. **The five gates.** `npm run lint && npm run dup && npm run test:coverage && npm audit --audit-level=high && npm
   run build`. Also `npm run check:entry`, and the E2E smoke for anything that draws.
5. **Changed lines.** `diff-cover` at 90% or more. New files at 95% of lines and 90% of branches.
6. **Same behaviour.** Use whichever fits:
   - *Pure logic:* run the old and the new function on the same large set of inputs and compare the whole results, key
     order and missing keys included. Keep the script out of the repo.
   - *Hooks:* the effect-order table, and the same requests in the same order.
   - *JSX:* the same HTML before and after, for each state the tests reach. Then the browser, before and after, at
     390, 800 and 1280, with keyboard focus checked. Say in the PR what was seen and what was only tested.
7. **Review.** Two reviewers for logic only. About six for anything that draws, as `CLAUDE.md` asks. Then CI and
   Codex.
8. **Docs.** If a reference page names a moved piece, the same PR updates it.

**Stop rule.** If a cut needs a piece that takes more than about eight props or refs only to pass them on, stop. Move
the file to the keep list with that reason. A smaller number is not a gain by itself. This applies most to
`WindowFirstHeatStrip`: prototype it first. `WindowSpotSheet`'s filter block needs nine; group them first.

## 6. Estimate

| What | Number |
|---|---|
| Code PRs | 59 (wave 1: 10, wave 2: 8, wave 3: 18, wave 4: 4, wave 5: 19) |
| Step 0 and the docs PR at the end | 2 |
| Built side by side | 4; in wave 5, 2 |
| Merged | one at a time |

- **What the record shows.** The last 41 refactor PRs took a median of 17 minutes from open to merge, and nine in ten
  took 34 minutes or less. 22 were merged on 24 December, the best day; the three days before it had 9 or more each.
- **Merging is not the brake.** GitHub does not ask a PR to be up to date with main, so a green PR can merge while
  others run. 59 merges are about 17 hours at the median if none overlap. Building and reviewing take the rest.
- **A fair guess:** 10 to 12 PRs a day in waves 1 to 4 (40 PRs, about four days), and 4 to 6 a day in wave 5 (19 PRs,
  about four days). With some slack that is **seven to ten working days**. Waves 4 and 5 also wait for the MapView
  series.
- More than four at once does not help. Neighbouring suppressions entries start to conflict, and reviews are the
  limit. On one machine the build lock allows one heavy run at a time, so four lanes need four separate sessions.

## 7. Decisions for the owner

**2026-12-25.** The owner asked for the whole backlog with several builders at once (4, 5, 8), and agreed that code a split would make
harder to follow stays, with its reason recorded (1). The planner decided 2 (no), 3 (not now) and 6 (yes). On 7, the owner's standing rule
is stricter than the recommendation: every SonarCloud finding on new code is fixed unless it is a genuine false positive.

| # | Question | Recommendation |
|---|---|---|
| 1 | Accept the 30 rows in §2.2 and §2.3 as permanent? | **Yes.** Record them in `code-quality-plan.md` §6 in the closing docs PR. |
| 2 | Tighten the limits once the rows are gone, as that plan says? | **No.** Stay at today's numbers. |
| 3 | Write our own complexity rule that ignores `??`, `?.` and defaults? | **Not now.** Look again after wave 5. |
| 4 | Run up to four batches side by side? `CLAUDE.md` step 7 says one phase at a time. | **Yes**, for waves 1 to 4. The batches share no source file. |
| 5 | Do the Operations files at all? | **Yes, but after what readers see.** Stopping after wave 2 already covers the busiest easy files. |
| 6 | Allow the few edits to existing tests in §3.4? | **Yes.** They change fixtures, one file list and the shape of a few calls. The other choice is to keep three parameter rows. |
| 7 | What if SonarCloud goes red because a line moved? | **Fix it only if the fix cannot change behaviour** (such as `void` before a promise). Otherwise say so in the PR and merge. |
| 8 | Try the heat strip at all? It is the busiest file and the riskiest. | **Yes, last, with a prototype and the stop rule.** |

## 8. Possible bugs found on the way

These come from reading only. None was reproduced. Each needs its own check, and its own PR if it is real. The
refactor must keep today's behaviour.

- `InfoTip`: the first open works out a top position that is not a number, then corrects it.
- `LoginPage`: a failed sign-in probably clears the username, because React 19 resets the form.
- `FavouritesContext`: a change dropped when the plan changes may leave the pending count too high.
- `HotTopicSimulation`: one failed switch replaces the whole panel with an error. A test pins this.
- `UserReaderPanel`: if the re-read after "Clear lock" fails, the picks go blank.
- `AuroraForecastModal`: a failed run hides the list of nights but leaves Run enabled.
- `WarningsAdminPanel`: a field holding only a space is read as 0.
- `RunCheckPanel`: "Production pair" can choose a model that has no chip.

## 9. What was checked, and what was not

**Checked**
- All 180 files in scope were read in full by five read-only reviewers. Each wrote the cut and its traps.
- I then opened **31 of the largest and riskiest files myself** and traced the cut through the code: `RunsView`,
  `UserReaderPanel`, `WindowFirstHeatStrip`, `SubRegionSettingsSection`, `StartRunPanel`, `ManageView`,
  `TravelDaysCalendar`, `DailySpendChart`, `WindowFirstMapPane`, `WindowFirstBriefingContext`, `SchedulerView`,
  `DayPicture`, `FiltersPopover`, `TravelDaysView`, `MapRegionPanel`, `PostcodeCapture`, `AskContext`,
  `OutcomeRatingBlock`, `MapScreen`, `HealthIndicator`, `TideManagementView`, `AuthContext`, `useLocationEditor`,
  `MapHeatLayer`, `WindowFirstLensBar`, `useHeatCanvas`, `FavouritesContext`, `MapPeekAsk`, `windowFirstStrip`,
  `askConversation` and `windowFirstSpots`. I did not reach the last lines of `BottomSheet`, `UserReaderPanel`,
  `StartRunPanel` or `HealthIndicator`.
- That changed the plan. `TravelDaysView` keeps its length row. `UserChangePicks` and one end-to-end spec are kept.
  `FavouriteToggle` moved to R12, because both touch `setStar`. `FavouritesContext` gained the trap about its refs.
- A second reviewer then tried to break the written plan, and traced 15 more cuts. Nine were sound as written and
  three with a note. Three were wrong and are corrected here: `CronTimesEditor` (its two hooks needed each other),
  `YourPlacesRow` (it landed at 16) and `WaitlistManagementView` (one value moved too low). It also found the missing
  test edits, the copies R6 had missed, names used twice, and the mutation shard fault. I confirmed the test list, the
  shard fault and `CronTimesEditor` in the code.
- The `= undefined` claim, the `finally` claim and the suppressions conflict were each tested in a scratch copy.

**Not checked**
- **No cut was built.** The numbers after a cut are estimates by hand. The ones in trap 14 may land over the limit.
- Nothing was opened in a browser.
- The coverage run was used only for its percentages. I did not confirm that every test in it passed.
- For the other files, the cut rests on one reviewer's reading. Line numbers are from `ec1ab62c` and will drift.
- The list of tests that read source text came from a search. It may miss one that builds the path in pieces.

## Appendix A. Every file

Line numbers are from `ec1ab62c`. "fix, N5" means fixed in batch N5. "Branch cover" is today's percentage. A dash
means no branches, or a test file. In "How", `C36→12` means complexity falls from 36 to 12. `→` always marks an
estimate.

### This week, shared shells and providers (23 files, 37 rows)

| File | Over the limit | Changes, 6 months (last month) | Branch cover | Verdict | How, or why not | Traps |
|---|---|---|---|---|---|---|
| `components/WindowFirstShell.jsx` | WindowFirstShell L338 C31 | 195 (60) | 100.0 | **out of scope** | Its own plan; the owner's exemption stands. | - |
| `components/WindowFirstHeatStrip.jsx` | WindowFirstHeatStrip L325 | 79 (18) | 96.5 | fix, R5 | Hooks: strip lanes (247-269, 257-262, 564-574), strip paint (271-288 + repaints 310-369), focus rescue + Ask scroll (374-410). Components: HeatMatrixCard (449-562) and phone/desktop grid CHILDREN (593-646, 682, 691-702) fed by bundles. L325->~70, each piece &lt;80. Do it last. | :675 both grids are one reused div: keep the ref=attachFrame div in the parent or a flip remounts it. Effect order; first-commit guards :350/:362. renderCard after early return :415. stripRef declared :398, used :380. .wf-hc-hit first in card :551 |
| `context/WindowFirstBriefingContext.jsx` | WindowFirstBriefingProvider L274 S61 C24 | 59 (3) | 95.9 | fix, R14 | Hooks useBriefingFeeds (364-541), useHomeReach (395, 613), useRegionOrigin (399, 663, 736-771), useWindowCards (820-914), useHeatJoin (953-1006), scores memos. Provider L274→about 78 (tight, value memo 19), S61→about 30, C24→11. 2-3 PRs. | Effect (request) order: poll, sub-regions, travel, reach, regions, then lens/verdict/light hooks; 4 numbering refs belong to the provider; cacheGeneration before await; 503 try/finally; memo identities at 1021 |
| `components/WindowFirstLensBar.jsx` | WindowFirstLensBar L152 C40 | 22 (6) | 97.6 | fix, R4 | LensMarks (292-313), DriveControl (335-369), RatingControl (377-403), VerdictReadout (408-443), each with its phone/wide branch. L152->~62, C40->19; then drop two `= undefined` defaults and put the class string in lensClass() -> 15. | :452 status span must stay always mounted, outside the inert div and outside VerdictReadout. :415 readout is a focus target for the shell. marks sit at two positions (:371 wide, :405 phone); keep tab order. popover state is the shell's |
| `components/HealthIndicator.jsx` | HealthIndicator L218 C32 | 18 (9) | 100.0 | fix, R2 | useHealthPopover (100-170, L51); ONE HealthTrigger with the dot/pill ternary (231-282, L46); HealthPanel (284-371) with its service rows (332-346) split off, about L75/C13; pure text helpers for 198-220. Main about L55/C10. | 231: dot and pill are the same &lt;button> slot, so keep one component or the node is replaced; setOpen in the effect deps (170); 172 early return below hooks; purity disable at 213 goes unused when moved |
| `components/PlanSearch.jsx` | PlanSearch L195 C23 | 18 (4) | 97.1 | fix, R2 | useSearchGroups (194-216), useSearchCursor (218-245 + keydown 260-271), SearchResults with a SearchRow component (331-412, row L60), SearchFoot (418-446), panelStyle(anchor) (291-307). Main L195→about 79, 65 with the field out; C23→14. | 239-245 set state in render keyed on query, never on rows; 249 field focus must stay an effect of PlanSearch (a child's would run before Modal's focus); input must not remount; 338 rows.indexOf |
| `components/WindowSpotSheet.jsx` | WindowSpotSheet L170 C38 | 17 (5) | 97.6 | fix, R3 | SheetHead (250-274), SheetFilters (279-330), SheetSpotList with renderSpot and the in-warning/others split (204-218, 337-356), SheetFoot (358-379), pure isWidened (233-237, C10). L170->~76, C38->11. State and browseArgs stay in the sheet. The filter block needs nine props: group them. | :185-188 state seeded once from the bar: keep in parent. :368 role=status span and :337 list div always mounted. visible, count and empty line must share one browseArgs. sheetBody is hosted by Modal or BottomSheet :382 |
| `components/WindowSpotCard.jsx` | WindowSpotCard L97 C16 | 16 (8) | 100.0 | fix, R3 | SpotHead (97-123: name, bookmark mark, "outside" label, rating badge) as a module component taking spot, bookmarked, outside, badge. L97->~75, C16->13. Everything stays spans inside the one button. | All text is the button's accessible name: keep order and separators. Reach and leave lines stay put |
| `components/BottomSheet.jsx` | BottomSheet L96 C22 | 15 (4) | 100.0 | fix, R1 | Module hook useTopmostEscape (133-143), pure sheetGeometry(tall, viewport, strip) (147-163, C-3), SheetScroller fragment for strip+header+scroller (224-241, C-3); drop the no-op `describedBy = undefined` (C-1). L96->~62, C22->15 (10 defaults are most of it). Dialog root and backdrop stay in this file. | :116-143 hook order (lock, back, focus, viewport, layout Escape). Backdrop zIndex and dialog class literal must stay here: askCss and formFieldFocusRules tests read this source. Early return :145 below hooks. Module scrollLocks :13 |
| `components/NlcSightingBanner.jsx` | NlcSightingBanner C20 | 14 (5) | 100.0 | fix, N1 | Pure bannerFacts(sighting) for 87-97 (accent, label, observerText, lookDirection, darkSkyCount): C20→13, helper C8. The four early returns stay. | Early returns are all below the hooks (69-70); formatReportedAt reads the clock at render, keep it a render-time call; dismissKey stays in the component |
| `components/YourPlacesRow.jsx` | YourPlacesRow L168 C33 | 14 (10) | 94.9 | fix, R3 | PlacesHint (184-220), hook useHintLatch (savedNow, latch, settle effect, dismiss, hintShown: 130-147, 180-182), pure placesRows and windowOf (149-174, 227-237) into a util, PlaceItem for the li body (270-289). L168->~75, C33->15. That lands at 16, so also move `nothingStarred` (128) into the hook. | :137 setState during render: stays in the host's hook, before returns :183/:224. :146 focuses the This week heading as the button unmounts. Keep useFavouriteUpsell in the parent. event.currentTarget passed out :242-249. Chip tag varies :274 |
| `components/ScoreBar.jsx` | ScoreBar C19 | 11 (5) | 100.0 | fix, N1 | Pure barFill(pct, metric, ramp) for 66-68: C19→13, helper C7. Keep the dense/popup split as one component: two small returns. | 66: starFromScore must still be called for a null score so an unknown metric throws; useTheme stays above the branch |
| `components/WindowComingUpWarning.jsx` | WindowComingUpWarning C16 | 9 (6) | 95.7 | fix, N1 | Delete the four no-op `= undefined` defaults (33-34); ESLint counts each as a branch. C16->12. No other change needed; the JSX is already short (L47). | - |
| `components/WindowWarningsBody.jsx` | WarningDetail C16 | 9 (7) | 97.4 | fix, N1 | WarningDetail: delete the three no-op `= undefined` defaults (42-43: locations, openPlaceId, placesDoor). C16->13. The component is one flat article (L52); no split. | :64 key on WarningWhere resets its showAll per warning: keep it |
| `components/shared/ProUpsell.jsx` | ProUpsellDoor L116 | 9 (0) | 91.2 | fix, R1 | useUpsellDismiss (219-237, 2 effects), useUnmountHandoff (245-253) and UpsellPopover (291-330, L40/C3). Main L116→about 70; the hooks alone leave about 94, so the popover part is needed. | 219 focus effect before 226 focusin listener; 246 passive ref sync with no deps; 247 layout cleanup must stay on the door (nodes still attached); close() focus order 255 |
| `components/shared/FavouriteToggle.jsx` | FavouriteToggle C25 | 8 (4) | 98.6 | fix, R12 | Pure toggleWords({isDate, icon, bookmarked, name}) for 202 and 214-217, LockedToggle for 188-208, isKept(favourites, kind, id, matchedKeys) for 211-213: C25→about 14; each piece under 9. | 193 ref={setTrigger} is a state setter as callback ref: pass it straight; 182 early return below hooks; ready and locked share a DOM slot today (role is fixed per session); 223 setStar's group argument |
| `components/InfoTip.jsx` | InfoTip L95 | 7 (5) | 96.9 | fix, R1 | Move state, refs, computePosition, the listener effect and popoverStyle (28-82, L45) to a useTipPopover hook returning open/toggle/refs/style: L95→about 56, hook about L48. Could share the dismiss half with HealthIndicator. | 53-77 computes the position BEFORE adding listeners; scroll listener is capture; first open render has NaN top (see notes), keep or fix separately |
| `context/GuideContext.jsx` | GuideProvider L138; C20 | 7 (1) | 97.6 | fix, R12 | Module helpers pressedControl(), standingLayers(), presentationFor() (135-139, 148-151): openGuide C20→13. useGuideDoors (commit, close, open) and useGuideFollow (170-198). Provider L138→about 70. | 88 latest-ref effect (no deps) must stay before 170 and 179; guideRef is written synchronously in commit; closeGuide focuses the door before the state change (112); value and door identities must not change |
| `components/MastheadMenu.jsx` | MastheadMenu L127 C17 | 4 (1) | 100.0 | fix, R2 | MastheadMenuPopover for the role=group div (114-195) + a small MenuRow button (testId, onPress, children, rest) for its 6 rows; drop four `= undefined` defaults. Main L127→about 61/C10; popover about L65/C8. Costs about 12 passed props. | 70-74: focus the menu button, close, THEN call the handler, all synchronous; 61 focus-on-open effect stays in the parent; blur rule needs all rows inside wrapRef; aria-expanded on the guide row |
| `components/WarningWhere.jsx` | WarningWhere L117 C27 | 4 (4) | 98.4 | fix, R3 | WhereRegions (list, "outside" line, +N more: 56-110, L55 C8) and PlacesOnMapDoor (126-142); placeCount through a small count helper. L117->~54, C27->15. showAll, both refs and the reveal effect stay in the parent and are passed down. | :31-40 state must stay above the `return null` :48, or a warning poll that empties the block would reset showAll. firstRevealed ref on row index 6 (:64) takes focus after "+N more" removes itself |
| `context/FavouritesContext.jsx` | FavouritesProvider L148; P7 | 4 (1) | 96.0 | fix, R12 | setStar's last three arguments become an options object ({undo, group, focusBack}): P7→5. useFavouritesList (body, 2 load effects, directory, reconcile) and useStarWrites (chain, pending, epoch, 165-220). Provider L148→about 55. | `epoch`, `pending`, `session` and `chain` are refs both halves need: rename them to end in Ref. 90 session effect must run before the load effect (102); bodyRef written with setBody; activeElement read at press (169); 220 setStarRef sync; positional callers: FavouriteToggle:223, WatchDate.test:252 |
| `components/shared/CloseButton.jsx` | CloseButton C21 | 2 (2) | 100.0 | fix, N1 | Drop the seven no-op `= undefined` defaults (onClick, escape, onFocus, onBlur, title, testId, ref): C21→14. No logic moves. | `escape ??` and `title ??` treat undefined the same with or without the default |
| `hooks/useSlotRatings.js` | useSlotRatings L83 | 2 (0) | 98.3 | fix, R8 | Only 3 lines over: module function shapeRows(data) for the row mapping (133-144), the memo becomes one line. L83→about 74, C15→15 (at the limit). | Effects 77, 83, 88, 110, 116 keep their order (stateRef sync first, close-forgets-failure before first-expand); state reset in render at 65; rows identity stays on data |

### The map (16 files, 32 rows)

| File | Over the limit | Changes, 6 months (last month) | Branch cover | Verdict | How, or why not | Traps |
|---|---|---|---|---|---|---|
| `components/MapView.jsx` | MapView L1507 S274 C234; F1632 | 263 (79) | 95.6 | **out of scope** | Its own plan; the owner's exemption stands. | - |
| `components/WindowFirstMapPane.jsx` | WindowFirstMapPane L287 S48 C61 | 78 (11) | 98.6 | part, V8 | Fix S48 and C61: hooks usePaneVisibility (228-303+829-854), usePaneAsk (331-396), useBriefingIndexes (423-491), usePastWindows/ratings (503-629), pure buildPaneHeat (663-827); utils/withDefaults for 14 defaults -> S~15, C~10. Keep L (287->102): 62 lines are MapView's named props. | MapView is memo: every memo/identity must survive. :268 getSnapshot reads wrapRef in render. :845 skips the 0x0 box. askWindow keyed on nonce :371. `= new Map()` default :220 is fresh per render. scoresLoaded gate :642. DOM-store subscriptions 89-130 |
| `components/map/MapLegendPanel.jsx` | MapLegendPanel L203 C48 | 32 (9) | 98.8 | fix, V1 | LegendPanelBody by rest spread, from LegendRampKey (196-216), LegendGroundKeys (221-287), LegendHandover (289-297), RingsToggle (299-310), LegendNotes (312-334); bar content (169-181) joins LegendBarRamp. Shell L~60 C~10; body L~50 C~14. | panelRef div stays in the shell (useFitToFrame :121). MapLegendCounts sits at two places, visible when open and sr-only when closed (:338, :342). Keep the note, action, note order 312-334 |
| `components/MapHeatLayer.jsx` | MapHeatLayer L173; C41 | 29 (8) | 91.9 | fix, V6 | New utils/heatLayerPaint.js (as heatThumbPaint.js): clipOptions, bloomOptions (C8), placeOptions (C11), drawCoast, drawRings from 404-501; paint C41->~12. Hooks useHeatGesture (577-635) and useLandUpgrade (541-556); module heatPane/measureMap (327-366). L173->~75. | :504 paint deps drive repaint, keep exact. drawn ref shared by paint :389, settle, onGesture. Order: setPosition, drawTiles, coast, rings. Absent keys not falsy ones (441-471). Pane made in state init :327. Effect order 541, 617, 646 |
| `components/map/FiltersPopover.jsx` | FiltersPopover L341 C41 | 22 (6) | 96.3 | fix, V3 | FilterRows (142-399) taking `...rows` by rest spread, built from DoorLens, Rating+AdminStates, Subject, DriveTime, Sky, PicksScope, HomeScope rows and Foot; hook useClearFocus (76-97) returns the two clear handlers; chip (406-427) out. Shell L~62 C~9, FilterRows L~60 C~10. | :83 then :93 effects find the first control via panelRef: that div stays in the shell. Refs set in onClick :154/:391 before the callback. Escape refocuses chip :134. DRIVE_TIME_TIERS :460 is imported by MapView: move to a util, re-export |
| `components/map/MapPeekAsk.jsx` | MapPeekAsk L144 | 16 (5) | 99.2 | fix, V5 | Hook usePeekAskFocus (refs, park, handOnTarget, open/close, lost-focus and native Escape effects: 227-230, 245-318) plus PeekAskUpsell (337-355) and PeekAskOpen (356-382). L144->~62, hook L~55; C stays &lt;=15. | Effect order 260, 290, 306. FocusLossGuard :335 stays first sibling, before the content, so its cleanup sees focus. :290 has no deps on purpose. handOnTarget reads the render's mode. wasExpanded set :277, read by :310. Disable :279 |
| `components/map/RegionsJump.jsx` | RegionsJump L183 C21 | 15 (3) | 98.4 | fix, V1 | JumpRow (200-247), JumpFavourites with its locked and ready forms (148-194), JumpReset (132-144), JumpChip (257-271). L183->~78, C21->~13. useFavourites and useFavouriteUpsell stay in the parent. | Keep the upsell hook :84 in the parent: its open state survives the list closing today. useDialogFocus(open && !isMobile) :97 restores focus; the popover root stays here. aria-current rows. Trigger is a callback ref :154 |
| `components/map/MapRegionPanel.jsx` | MapRegionPanel L258 C42 | 14 (6) | 93.7 | fix, V2 | RegionPanelHead with the pick rule (104, 128-182), RegionStats (184-208), RegionPlaceRow (230-285), OutsidePlaces (110-114, 301-345), SubRegionIntro (210-227), RegionGloss, RegionEmpty; null slot defaults dropped. L258->~75, C42->~13. | :76 mount effect focuses the root, so the root stays here. Keep showAllOutside :63 in the panel: it survives the list unmounting today. :336 toggle stays mounted. Escape goes back, not close :94 |
| `components/map/MapWindowPanel.jsx` | MapWindowPanel L172 C32 | 12 (3) | 92.8 | fix, V2 | WindowPanelHead with confidence and pick (112-113, 128-173, L~50), WindowPanelNote (176-186), WindowPanelRow (190-282, L~75 C12). L172->~55, C32->~12. | :198 returnRef goes on the row whose name is focusRegion: pass it as a ref prop, the effect :66 focuses it after mount or falls back to the root. Row keys :197. {' '} between cells builds the name |
| `components/MapScreen.jsx` | MapScreen L197 C33 | 11 (10) | 100.0 | fix, V7 | MapScreenTitle (title, titleDate, facts 174-203 + 244-270), hook useMapScreenBridge (slot, publishers, context value, Escape/arrow handlers 84-172), MapScreenControls (271-289). L197->~70, C33->15 (11 of it defaults; drop two `= undefined` for room). | :93 focus-on-open layout effect; useDropWhenTight runs every render of its host. Phone/wide branch 271 reuses divs by index: move it whole. windowSlot is a portal target via setState ref :206. scrimDown capture :223 before :230 |
| `components/map/AskCameraController.jsx` | AskCameraController L163 | 9 (5) | 96.4 | keep | One camera state machine: fit, select, settle re-apply and pointer hold share ten refs (129-161) and rely on effect order. Only the pointer effect (325-346) lifts out, leaving L142; going under 80 means passing 8+ refs between hooks. Complexity already fits; half the text is rules. | :204 door effect must precede fit :211 in the same commit; latest ref :165 before both. reapplyNow :298 used by another effect. Timer :284. `resizing` flag :183. Two exhaustive-deps disables :260, :318 |
| `components/map/MapTopicChips.jsx` | C16 | 7 (3) | 98.6 | fix, V1 | Pure chipName(chip, isLocked, doorDisabled) for lines 99-101. C16->14. Nothing else moves; the focus-parking effects and the keyed buttons are untouched. | :62-80 focus parking holds the chip's DOM node: do not wrap or re-key the button. Early return :83 after hooks. {' '} separators needed by axe |
| `components/map/TideWave.jsx` | TideWave C18 | 7 (1) | 100.0 | fix, V1 | Pure tideMark(shortfall, state) returning {arrow, letter} for lines 68-69 (C5). C18->14. The SVG stays whole. | - |
| `hooks/useHeatCanvas.js` | useHeatCanvas L149; C21 | 7 (0) | 94.6 | fix, V6 | Pure hostBox(measure, first, aspect) (306-309: C21→13); hooks useResizeNonce (396-431), useFrameObserver (212-242, 442-534), useRepaintPair (336-384). useHeatCanvas L149→about 71; useFrameObserver about L50. | Paint effect (536) must run last; 341 is a LAYOUT effect; warnedRef (344) used by the callback above it; attachFrame runs in commit before effects and seeds lastSizeRef; attachFrame/repaint identities; 243 refs map |
| `components/map/OutcomeRatingBlock.jsx` | OutcomeRatingBlock L202 C51; C19 | 5 (1) | 98.8 | fix, V4 | Hook useRatingFocus (183-224); arrow split into focusIsFree and choiceTarget (C19->~10). RatedBody (280-314) and RatingGrid (346-395) INSIDE the shared root div; tag chips and the admin role check in small components. L202->~72, C51->~15. | :268 key="admin" keeps focus only while done and grid share ONE root div: do not give each view its own root. Layout effects 194-224 in order. press :226 awaits, then reads aliveRef. pendingFocus set before the save. Return :243 |
| `hooks/usePlaceBodyState.js` | usePlaceBodyState L81 C69 | 2 (2) | 98.8 | fix, V4 | Pure functions only: selectionKey (48), solarEventTime (51-54, C11), ratingMount (59-63, C15), ratingFlags (64-68, C9), the three layout strings (72-75, 87-89, 100-102), warningsHere (93-98). Hook C69→about 14, L81→about 60. No hook moves. | 107 state reset in render stays last; getRewindTo and isEventTimePast read the clock, call them each render; ratings.covers only when ratings is set; hook order 42, 45, 58, 80, 106 |

### Ask PhotoCast (8 files, 18 rows)

| File | Over the limit | Changes, 6 months (last month) | Branch cover | Verdict | How, or why not | Traps |
|---|---|---|---|---|---|---|
| `components/ask/AskDock.jsx` | AskDock L82 | 14 (6) | 97.4 | fix, R10 | Only 2 lines over: move the native Escape listener (133-147, L14) to useDockEscape(dockRef, onClose). L82→about 69; nothing else changes. | Call it where it stands: after the focus effect (123); native listener on the dock node, onClose via ref; useKeepFocusAlive layout effects first; 201 callback ref |
| `context/AskContext.jsx` | AskProvider L209 C16; S44 C21 | 13 (2) | 94.7 | fix, R11 | send: wireBody, settleAnswer, settleFailure steps (S44→&lt;30, C21→&lt;8). Hooks: useAskSend (sequence, timer), useAskRequests (351-421), useAskPicks (426-460); pure askAvailability (468-481). Provider L209→about 72, C16→&lt;5. Value object (39 L) stays. | Effect order 267, 411, then useAskNights (432); sequence/answerSeq/openTimer shared by send, openReady and clear; send/askTyped/retry change with thread, clear stays stable; stale answer refetches only |
| `utils/askModel.js` | nightCard C27; buildPickCards C29 | 13 (3) | 96.5 | fix, N7 | Both build the same 9 leading fields (rank to why): share pickBase(pick, name). buildPickCards C29: solarCard(pick, sources) out, loop left C14, solarCard C13. nightCard C27: pickBase (-3), nightSpan for start/end (-6), kind-word pair (-2), rating pair (-1) = C15. | the loop drops picks at 6 points, in order (L320-332); UNRATED (L334-339) must pass through; pickBase must be spread FIRST to keep key order; rating null vs 0 not possible (1-5) |
| `components/ask/AskField.jsx` | AskField C27 | 11 (4) | 100.0 | fix, N1 | Drop five no-op `= undefined` defaults (C-5) and move popup/controls/expanded/keyshortcuts (63-71, 82-83) to pure askFieldClaims() (C-9): C27→13, helper C10. | `controls === undefined` is the test: null must keep meaning 'given'; expanded/controls ignored while locked |
| `components/ask/AskConversation.jsx` | AskConversation L133 C36; C17 | 10 (1) | 97.7 | fix, R10 | useConversationFocus (107-145) with parkOrphanedFocus and focusPickCard helpers (effect C17→8); pure askedChips() (157-160); AskReply (186-200); AskTurnHead for history/chips/question (211-225); useReadyOpener (148-175). Main L133→about 72, C36→12. | 114 effect before 143 scroll effect; previousPhase written first in it; handoff ref consumed once; keepFocus before the state change; role=status and aria-live nodes stay mounted; live vs restored slots |
| `components/ask/AskPlanThis.jsx` | AskPlanThis L126 C29 | 10 (3) | 98.0 | fix, R10 | PlanFigures (dl 101-149, L48/C10), PlanHead (83-100), pure planDoors(actions, card, figures, homePlace) (64-67, C8). Main L126→about 66, C29→about 11. Figure and the forwardRef root stay. | Figure counts children for 'empty' (falsy or all-falsy array), so pass the same expressions, not wrapper components; root ref and tabIndex receive focus; 178 event.currentTarget |
| `utils/askConversation.js` | reduce L97 C27; normaliseAnswer C28 | 8 (0) | 98.9 | fix, N7 | reduce L97/C27: move the 4 cases with logic to named functions: answered (3), threadReset (4), refused (3), pickSelected (2); switch left C15, ~55 lines. normaliseAnswer C28: listOf() for picks/events/try, nightVersionOf reused for runLabel, answerKind(body, ready), countOf() for the 2 allowances = C14. | no-op actions must return the SAME conv object (ANSWERED, FAILED, REFUSED, PLAN_*); PICK_SELECTED spreads planPick/restored only when a plan was open; asked.followUp is deleted, not undefined |
| `components/ask/AskInputRow.jsx` | AskInputRow L114 C22 | 7 (1) | 91.1 | fix, R10 | useTypeaheadSeed (70-91), pure nextQuestion(ask, requestContext) (94-101, C8), NextQuestionRow (130-152). L114→about 75; C22→about 12. | 71 seed effect must run once on mount (takes the module-level buffer), not in an initialiser; 86 layout effect on text; 104 focus the field before the chip unmounts; setText(current) after await |

### Sign-in, settings and sub-regions (13 files, 17 rows)

| File | Over the limit | Changes, 6 months (last month) | Branch cover | Verdict | How, or why not | Traps |
|---|---|---|---|---|---|---|
| `components/UserSettingsModal.jsx` | UserSettingsModal L96 | 46 (17) | 100.0 | keep | Already 7 hooks and 5 parts; the 96 lines are the wiring and three views on ONE Modal root. Moving a view to a component changes the Modal's type at that spot and remounts the dialog (73-83); more hooks would only re-forward about 12 values. | 53 after useHomeRecord: marketing refocus effect order; 71 one useBackLayer for all views; keys at 94/110/142; body div (153) must never swap type |
| `api/authApi.js` | register P6 | 9 (1) | 100.0 | fix, N10 | register takes one object ({username,email,turnstileToken,marketingEmailOptIn,termsAccepted,inviteToken}): P6→1. One production caller (useRegisterForm.js:57). Body and String() casts unchanged. | Positional args are pinned in RegisterPage.test (4), useRegisterForm.test:89, authApi.test (3), axiosClientRefreshCycle.test:163 |
| `api/axiosClient.js` | C21 | 9 (0) | 100.0 | fix, N10 | Module functions: parseTextErrorBody(error) (91-97, C-4), isPasswordChangeRequired(error) (108, C-4), startRefresh(storedRefresh) (140-171, returns the promise). Rejection arrow C21→13; each helper under 6. | 82/140: module refreshPromise must be assigned in the same tick, with no new await before it; _retried set before (127); 170 finally clears it; parse must stay before every .code read; 102 order |
| `hooks/useReaderSettings.js` | recordReducer C18; useReaderSettings L102 | 8 (3) | 96.9 | fix, R8 | recordReducer: the 'recalculated' branch (57-69) becomes its own function: C18→15 (at the limit). useMapTideMode (177-195, 283-303 plus applyRead for 223-225): L102→about 78; usePlacesHint (322-333)→about 73. | 187 keep-line-open effect before 212 mount read; applyRead must have a stable identity or the mount read runs again; tideOrder must stay apart from order (199-210); returned object is new each render today |
| `components/LoginPage.jsx` | LoginPage L111 | 7 (2) | 100.0 | fix, R6 | useSignIn hook (16-32, the action and useTurnstileSlot), shared TurnstileCheck (90-102), LoginPasswordRow (64-87). All three are needed: L111→about 75. Weakest case of the four auth forms, worth doing only with the shared parts. | Uncontrolled inputs read by FormData, React resets the form after the action; hidden turnstile input (89) must stay in the form; its fallback &lt;p> (99) has NO role=status, the other pages do |
| `components/subregions/SubRegionSettingsSection.jsx` | SubRegionSettingsSection L328 S58 C66 | 7 (3) | 96.4 | fix, R9 | useSubRegionState (64-107, read, draft, auto-open), useSubRegionSave (171-238), pure sectionFacts() (146-169), ProLine, Header+status, Picks, InlineEditor, PickerSheet (355-411), ConfirmModal. L328→about 78, C66→about 14: tight, 2 PRs. | 97 state set in render; 122 focus return (mutant: drop it) needs openerRef after the header re-renders; 129/131 returns below hooks; 200 try/finally; 342/348 are two slots; 415 portal; one draft for all |
| `context/AuthContext.jsx` | AuthProvider L181 | 7 (0) | 98.0 | fix, R13 | useSessionState (9 useStates + stable applySession/dropSession), useAuthActions (63-179, storeSession shared by login and signIn), useSessionEvents (185-229). Provider L181→about 45, each hook under 80. | All callbacks must keep [] identity; storage writes before setters; logout clears BEFORE its await; login alone keeps the server's must-change flag and does not clear caches; only expiry sets sessionExpired; 3 listeners in order |
| `components/ChangePasswordPage.jsx` | ChangePasswordPage L123 | 6 (1) | 95.7 | fix, R6 | useChangePassword hook (15-47, as useSetPassword) + shared passwordChecks(); shared PasswordField for the 3 label+input blocks (65-108); shared TurnstileCheck (112-124). L123→about 74; hook about 35. | 37 useActionState reads current state, not FormData; Turnstile key={resetKey} must stay on the widget; PasswordInput holds its own show state (do not remount) |
| `components/auth/PostcodeCapture.jsx` | PostcodeCapture L233 C23 | 6 (4) | 95.1 | fix, R7 | useCaptureFocus (61-64, 75-99), usePostcodeLookup (101-134), useCaptureSave (136-161); ONE PostcodeRow holding the found/entry ternary (184-243), LocateLink with the error (245-262), CaptureActions (265-299). Main L233→about 75, C23→about 9. Keep the new components in this file (fieldClass.test). | 184: both branches are div>[x,button], so React REUSES the button node (Look up/Change); two components replace it and move focus. 81 before 88 layout effects; 112 focuses while held; 3 try/finally; lookupSeq shared |
| `components/auth/PasswordInput.jsx` | PasswordInput C18 | 5 (2) | 100.0 | fix, N1 | Drop the six no-op `= undefined` defaults (name, value, onChange, testId, inputRef, describedBy): C18→12. No markup or logic moves. | 42: controlled is `value !== undefined`, unaffected; the show state must not be remounted |
| `components/subregions/ComingUpOutsideDoor.jsx` | ComingUpOutsideDoor C18 | 4 (2) | 100.0 | fix, N1 | Two constant word sets (label, heading, body function, testIdPrefix) for coastal and darkSky, picked once: the four ternaries at 48-51 become one. C18→15, exactly at the limit. | Any subject but 'coastal' reads as dark sky today: pick with the same test, not a table lookup; null early return at 33 |
| `components/auth/ResetPasswordPage.jsx` | ResetPasswordPage L113 | 3 (1) | 94.4 | fix, R6 | useResetPassword (33-75, as useSetPassword) + shared passwordChecks(), DeadLink block (88-101), shared PasswordField twice (104-132). L113→about 65. | 64-65: replaceState then onDone, after signInWithTokens; on success pending stays true; 52 focus effect needs newLinkRef through the child |
| `components/auth/ForgotPasswordPage.jsx` | ForgotPasswordPage L117 | 2 (1) | 95.5 | fix, R6 | useForgotPassword (22-53, uses useTurnstileSlot), ForgotDone (57-77), shared TurnstileCheck (109-121). L117→about 62. | 42-52 try/finally: compiler bails out today, so hooks rules start reporting; 34 focus effect needs doneRef on the new view; both returns keep AuthShell as root |

### Shared logic (utils) (31 files, 49 rows)

| File | Over the limit | Changes, 6 months (last month) | Branch cover | Verdict | How, or why not | Traps |
|---|---|---|---|---|---|---|
| `utils/windowFirstCards.js` | buildWindowCards P8 | 57 (13) | 97.3 | keep | buildWindowCards P8: 1 source call (the context) but 50 positional calls in 13 test files, and the JSDoc records the limit and folds new inputs into `lens`. The body is already 8 lines. Changing it means editing existing tests en masse. | - |
| `utils/locationSheet.js` | index P6 | 37 (7) | 98.2 | fix, N2 | index() is private with two callers (indexByWindow and buildScoreIndex): take the two maps as one and the entry whole, index({byId, byName}, {locationId, locationName, value}, tail) = P3. Nothing exported moves, no test changes. | first entry wins in each map separately |
| `utils/comingUpFeed.js` | buildDayChips C33; buildEntryView C22; buildChronology P6 | 33 (5) | 100.0 | part, N4 | fix buildDayChips C33: chipSpan (the 4 null rules, L353-360), walkSpan (shoulders) and dayChip(date, served...); left C11, parts C11/C5/C10. fix buildEntryView C22: singleDoor(entry, action, dayChips, forecastDates) for the 4 door fields = C15 + C8. keep buildChronology P6: 24 positional test calls against 1 source call. | L383-390: previousMonth moves only for a day that is DRAWN (after both continues); marks null vs [] is per entry; the warning override spread at the end must stay last |
| `utils/windowFirstStrip.js` | C87 | 32 (10) | 99.0 | fix, N5 | arrow C87 is a flat fold of ~45 fields. Named groups in today's order: windowName (label, time), verdictFields, pickFields, scopeFields, warningFields, picksFields, reachFields, topicFields; `card ?? NO_CARD` once removes every `card?.`. Arrow left ~C8, largest group ~C11. | away with a card present: verdict, blanked*, movement null and earlyPromise false still win; the 3 conditional spreads add keys only when set; awayEventIso only with no card; label/time test the REAL card |
| `utils/windowFirstSpots.js` | buildWindowSpots C16; C31 | 27 (7) | 99.1 | fix, N5 | buildWindowSpots C16: indexTideFacts(eventSummary) (L235-241) = C6. The per-slot arrow C31: isGatedSlot(slot, allowedIds) (-3), reachFields(reach, farOver) (-8), tideFields(fact) (-7) = C13. Both groups are contiguous, so spreads keep key order. | neighbourOutlier, gated and driveTo must be ABSENT, never false/undefined; gated strips the star; tideAligned null (inland) vs false; runs roster x windows on each poll |
| `utils/mapCallout.js` | calloutFacts C17 | 21 (6) | 100.0 | fix, N3 | calloutFacts C17: leaveFact(eventTimeIso, driveMinutes, eventType) out (L214-227) and driveText(minutes, miles, driveTo) out (L202-212) = C12, helpers C5 and C3. | leave fact carries `detail` only when there is an event word and an arrival (key absent otherwise); past hides drive and leave, keeps dark sky |
| `utils/heatField.js` | paintUnknown P6; paintStandDown P6; coverageGrid P6; drawGeo P6 | 18 (1) | - | keep | All four P6 rows are one-line wrappers over option-object implementations; the module header says they are kept for that signature on purpose. The options object would change 100+ existing test calls (drawGeo 69, paintUnknown 17, paintStandDown 14, coverageGrid 12). | kernel arithmetic is pinned elsewhere; nothing to move here |
| `utils/mapLabels.js` | chipCandidates C16 | 16 (3) | 100.0 | fix, N3 | chipCandidates C16 (one over): lift the last block to withPicksFirst(sorted, shown) (L361-366) and the selection block to withSelectedFirst (L349-354) = C12. The three stages are already separate in the comments. | shown is mutated by splice/unshift; offer order IS the placement priority (region bests, topic marks, warnings, budget); with no picks return `shown` itself |
| `utils/heatSpots.js` | buildHeatSpots C25 | 15 (0) | 97.9 | fix, N6 | buildHeatSpots C25: indexScoreRows(rows, wanted) returning {byId, byName} (L187-206, -8) and windowFacts(location, ...) returning {scores, states, reasons} (L217-239, -2) = C15, helpers C9 and C3. Both are real steps the comments already describe. | id hit ends the lookup even when unrated (has, not truthiness); putFirst = first row wins; gated tested before sky subject; runs over the whole roster each poll, keep the wanted filter first |
| `utils/mapTideFit.js` | buildWindowTideIndex C16; nextAlignedRow P6 C17 | 14 (2) | 100.0 | part, N2 | fix buildWindowTideIndex C16: walk with the existing locationSheet windowsOf(days) instead of its own two loops = C8. fix nextAlignedRow C17: isFit(fact, want) and a normalised location key = C13. keep nextAlignedRow P6: 17 positional test calls, 1 source call. | key stays windowKey (date:TYPE), NOT the tail windowsOf returns (date\|TYPE); not found is -1, not null; default formatTime returns an empty string, which must become null |
| `utils/warnings.js` | compareWarnings C17; warningsForMapWindow C16 | 14 (9) | 99.0 | fix, N8 | compareWarnings C17: idOf(w) for the two `String(w?.warningId ?? '')` = C13. warningsForMapWindow C16: hasWarnings(served) for the served-list guard = C14; the same guard is in warningsForWindow and warningsForCard. | comparator order is the style guide; `found` is keyed by warningId, later place overwrites with the same object |
| `utils/mapTopics.js` | topicsOnRow C29; fourDayGrid L83 C33 | 13 (7) | 94.7 | fix, N3 | topicsOnRow C29: bigSeasChip(...) and topicChip(...) = C13, helpers C6 and C12. fourDayGrid L83/C33: solarRowsByColumn, currentSpanOf, topicOrder and seasColumns out (-21) = C12, ~63 lines. | big seas chip has no `light` key; chip and row order = served order of hotTopics; name follows ...seasStyle and overrides it; addTideLight mutates the row; tideDetail key only when tideMarks |
| `utils/fourDayTiles.js` | buildChip C28; buildFourDayTiles C23; buildGlanceLanes L81 | 11 (2) | 98.8 | fix, N4 | buildChip C28: recordsFor(date, all) (-3), targetOf (-3), mapDoorOf (-8) = C14. buildFourDayTiles C23: bucketByDate(hotTopics, dates) out (L277-287) = C15, asSet() for the two sets = C13. buildGlanceLanes L81: assignRows(lanes) out (last block) = ~70. `recordsFor` must also return `coversDay`, which the chip carries. | bucketByDate: both Map levels are in served first-seen order (chip order); the lane sort mutates; mapDoor uses glanceRecord first, then records[0]; first openable key wins |
| `utils/forecastDetailFacts.js` | detailBadges C23; generatedFooter C19 | 10 (4) | 100.0 | fix, N8 | detailBadges C23: one function per badge (dust, inversion, mist, bluebell, rising tide, sea, surge) returning a badge or null, then [..].filter(Boolean) = C2, largest ~6. generatedFooter C19: triagedFooter(forecast, base, model, isPro, weatherFromSlot) out (L221-231) = C14 + C6. | badge order is the display order; dust and bluebell differ for Lite, the other Pro badges are omitted; no `locked: undefined` key on Pro badges |
| `utils/mapVerdict.js` | windowVerdict C21 | 9 (1) | 97.6 | fix, N3 | windowVerdict C21: leadRecord(records, shapedLeads, key) (the 3-way pick of top, L320-323, -4) and sharingCountOf(records, top, tier) (-3) = C14. | `every` on an empty list guarded by length > 0; `scope` key absent without a tier; record !== top is an identity test |
| `utils/planConflicts.js` | buildPlanConflict S41 C32 | 9 (1) | 97.2 | fix, N6 | buildPlanConflict S41/C32 is three answers in one: reachConflict (the !anyPool block), ratingConflict (floor guards, nothing rated yet) and ceilingConflict (best is ...). Left C9, others C8 / C9 / C10. | the guards return null in a fixed order (scope empty, tier under Any, floor null, not shut); `line` text and `announce` differ (stars spelt out); reachMeasured default uses ?? so false is kept |
| `utils/mapDrilldown.js` | buildPanelRegionRows C30; windowPanelNote C21; buildRegionLocationRows C23 | 7 (0) | 95.3 | fix, N3 | buildPanelRegionRows C30: countPlaces, countStrong (the 2 bucketing loops) and panelRow(name, region, facts) = C10. windowPanelNote C21: unratedNote(verdict, drive, scopeIsArea) and sharedNote for the N-regions branch = C14. buildRegionLocationRows C23: locationRow(point, rating, ctx) = C9 + C15. | Map order of inScope feeds a stable sort; L185 a missing region is skipped, not a null row; shaped-body fields must be absent, not undefined; note constants sit below the function (fine at call time) |
| `utils/planOrigin.js` | originReachMap C25 | 7 (1) | 100.0 | fix, N6 | originReachMap C25: drivePointNames(roster) (-5), addMatrixRows(map, rows, names) (-6), and one roster const instead of two Array.isArray = C13. | matrix rows inserted before the missing ones; `driveTo` key absent when none; string keys coerced once; null (not an empty map) at home |
| `utils/createEventSource.js` | createEventSource L159 | 5 (0) | 95.9 | keep | 159 lines of 11 short closures over 7 shared variables. Taking out the line parser (feed + processLine) leaves ~123 and the fetch loop too ~94, still over 80, for 3-4 callbacks. The generation/closed checks read best beside the state they guard. Two test files pin it. | L68 retry armed before onError; L115 closed/generation re-checked per character; L182 state set before fetch; L142/L164 a stale run() must end silently |
| `utils/regionGloss.js` | buildRegionGlossIndex C18 | 4 (1) | 97.4 | fix, N2 | buildRegionGlossIndex C18: replace its own day/summary walk with windowsOf(days) = C11. Move windowsOf from locationSheet.js to the leaf windowKeys.js and re-export it, so this module still sits below locationSheet. | first entry wins; key is tail\|regionName, byte-identical to today; a region with neither half is skipped before the has() test |
| `utils/regionsJump.js` | buildRegionBestIndex C16 | 4 (2) | 100.0 | fix, N2 | buildRegionBestIndex C16: same windowsOf(days) walk as regionGloss = C9. Same PR. | first entry wins, and only among finite ratings |
| `utils/bigSeas.js` | bigSeasFor C21; bigSeasCopy C23 | 3 (0) | 100.0 | fix, N4 | bigSeasFor C21: jumpRowFor(day, evRow, list, aligned) out (L58-69) = C12 + C10. bigSeasCopy C23: fullCopy / compactCopy, plus highWaterLead(day, event) (waves clause + lead) = C5 / C11 / C3 / C7. | `lead` must stay ABSENT, not undefined, on an ordinary day; NO_LINE is one frozen object, return it by identity |
| `utils/bigSeasChips.js` | bigSeasChipItems C20 | 3 (0) | 98.7 | fix, N4 | bigSeasChipItems C20: chipOf(structure, loc, day, rings) out (L56-73: label, ringed, region, drive) = C15 + C6. Naming the row/zoom guard drawsChips(evRow, zoom) as well gives room (C10). | every empty answer returns the one frozen NO_BIG_SEAS_CHIPS (label-pass memo); `!(zoom &lt; 13)` also catches NaN, do not flip it |
| `utils/hourlyComfort.js` | comfortLines C22 | 3 (2) | 98.2 | fix, N8 | comfortLines C22: temperatureLine, windLine, rainLine and hoursLine(summary, rest), each returning a string or null, then filter(Boolean). Left C4, largest C6. The four are independent and already in sentence order. | calm (speed 0) and 0% rain are special cases, test === 0; no line is ever an empty string, so filter(Boolean) is safe |
| `utils/labelPlacement.js` | placeWithNudges P6 | 3 (0) | 100.0 | keep | placeWithNudges P6 is (anchor, size, placed, frameW, frameH, options): 3 source calls but 30 test calls, one signature shared by Plan and Map. A frame object would need every existing test edited or a second name for one function. | - |
| `utils/mapStandDown.js` | standDownRegions C17 | 3 (0) | 98.0 | fix, N2 | standDownRegions C17: hasServedMean(regionVerdictIndex, key) out (L129-130) and the grouping loop to byRegionName(stood) = C10. | region order is first-seen in stood; served=false skips the mean test |
| `utils/mapThinSample.js` | buildThinCounts C16 | 3 (0) | 100.0 | fix, N2 | buildThinCounts C16 (one over): showsThinCount(row) for the skip test (solar, served, not past) = C12. | row.served === false, not falsy: an absent flag counts as served |
| `utils/mapMotion.js` | closeWithMotion L83 | 1 (1) | 97.6 | fix, N3 | closeWithMotion L83, three over: move the already-busy block (L207-216) to closeWhileBusy(update) returning the boolean = ~77. Leave the rest whole: the cleanup, timer and observer closures share one lifecycle. | module state busy/activeKind/activeTransition; cleanup reads `watcher`, declared later (never called before it); do not touch closeOnce, the rAF body or the timers |
| `utils/mapRoute.js` | routeWindowStatus C16 | 1 (0) | 100.0 | fix, N2 | routeWindowStatus C16 (one over): name the last test hasCardGone(window, todayStr, windowKeys) = C13. No other change. | unknown (null) lists never complain; night compares with yesterday |
| `utils/pickGeography.js` | regionPickSummaries C18 | 1 (0) | 100.0 | fix, N6 | regionPickSummaries C18: tallySubRegion(bySub, spot, isAllowed) (L67-75, -3) and outsidePlace(spot) (-2) = C13. | accumulator mutated in place; a gated spot with null id counts as outside; sorts are stable on first-seen order |
| `utils/skyCondition.js` | commonSky C17 | 1 (1) | 95.2 | fix, N3 | commonSky C17: mostCommon(counts) out (the SKY_ORDER walk, L79-83) = C12 + C6. | tie goes to the EARLIEST in SKY_ORDER (strict >); the 9-in-10 cap |

### Operations: runs (26 files, 40 rows)

| File | Over the limit | Changes, 6 months (last month) | Branch cover | Verdict | How, or why not | Traps |
|---|---|---|---|---|---|---|
| `components/RunProgressPanel.jsx` | L153 C48 | 11 (4) | 100.0 | fix, O4 | Hook useRunProgress 54-98; pure groupTasks 100-107 and progressFigures 108-124 (D23, so needs count/pct helpers to stay under 15 itself); Header 138-155, Bar 158-174, Counts 177-184, TaskRow 206-223. Remainder about 45 lines. | Callbacks-ref effect 63 must stay before subscribe effect 67; completeRef 59/72/83/86; call order in the complete handler 85-94; onAutoClear may unmount the panel. |
| `components/runs/day/DayRunList.jsx` | DayRow L113; DayRunList L103 | 11 (8) | 100.0 | fix, O1 | DayRow: RowName cell 101-137 (37) and RowDetail 157-182 (26), 113 to about 55. DayRunList: DayFilterChips 305-328 and ColumnHeader 329-338, 103 to about 73. | rounded-[2px] 103 allowlisted per file; ExternalCallsTable must mount only when the row is open 156/181 (it fetches); aria-controls ids unchanged. |
| `components/runs/cost/CostChangeTable.jsx` | TestingRows L92 | 10 (7) | 95.7 | fix, O3 | TestingSuiteRow 162-187 (26 lines) out of TestingRows; 92 to about 70. | rounded-xs 167 is allowlisted per file (3): keep the row in this file. |
| `components/DispositionBreakdown.jsx` | L136 | 9 (6) | 91.8 | fix, O4 | DispositionRow 145-204 (59 lines, D10) in the same file, plus hook useDispositionBreakdown for the states and load effect 59-61, 70-95. 135 to about 60 lines; C falls well under 15. | showAll, firstRevealed ref and focus effect 65-68 stay in the parent; try/finally 73; eslint-disable 94 (onLoaded must not refetch); early returns 97-106; rounded-[2px] 163 is allowlisted per file. |
| `components/runs/cost/DailySpendChart.jsx` | DailySpendChart L289 S50 C29 | 9 (6) | 96.4 | fix, O3 | SpendHeader and legend 189-242, SpendSvg (owns hover and roving slots) with SpendBars 267-310, DayHitTargets 319-359, SpendTooltip 121-185 with pure tooltipFooter 129-142; pure geometry 106-118. Outer ~60, svg ~75. | stacked is mutated in render across app then testing 268-307; tooltip painted last 365; containerRef and data-slot stay together; hover index outlives a range change (guard 120); useId pattern ids shared. |
| `components/runs/JobRunPanel.jsx` | JobRunPanel L126 C42 | 8 (5) | 95.7 | fix, O4 | BackRow 55-65, state text helper shared with CyclePanel 73-85, pure scopeRows(detail) 95-120, wrapper hook for calls and reloadKey 66-69, pure title and nothingToShow 92-94+122-124, ProgressNote 137-144, NoteBox 146-153. About 60 lines, C near 15. | C is tight: 7 default params count. PanelShell must stay mounted from loading to loaded, so no Body component round it; hooks above return 72; key on DispositionBreakdown 162; arrow 23 allowlisted. |
| `components/runs/day/DayStrip.jsx` | DayStrip L195 C23 | 8 (6) | 93.3 | fix, O1 | StripTooltip 92-114, StripBackdrop 138-204 (62 lines, C about 11), StripBlock 206-257 (52), and the existing hook useMeasuredWidth for 69-78. 189 to about 75. | Paint order: tint, ticks, sun lines, blocks, tooltip last. Hover state stays in the parent; key=block.id stays on the block. useMeasuredWidth uses a callback ref: compare first, else leave 69-78 alone. |
| `components/AuroraSimulateModal.jsx` | AuroraSimulateModal L182 | 7 (4) | 100.0 | fix, O5 | SimulateFields (92-168: presets + 4 inputs via a small NumberField), SimulateFooter (182-213) and hook useAuroraSimulation (26-68: form, busy flags, 4 handlers). L182 -> about 50; fields about 60, footer about 38 lines | keep the pieces in this file: formFieldFocusRules.test.js:409 names it as holding focus:outline-hidden; Bz input (143-150) has no min/max, so NumberField must leave them undefined |
| `components/runs/CyclePanel.jsx` | CyclePanel C19 | 7 (5) | 91.8 | fix, O4 | Pure panelMessage(notFound,error,text) for 109-111 plus a small state-text component inside the p at 119-124; pure cycleFooterItems(detail) for 134-146 (-4). C falls to about 11. | Loading 108-127 and loaded returns both render PanelShell at the same position, so it stays mounted. Do not wrap either return in a component: DataSplitLayout refocuses the title only on selection change. |
| `components/runs/day/DayCalendar.jsx` | DayCalendar L233; handleKeyDown C18 | 7 (6) | 97.9 | fix, O1 | Pure calendarKeyTarget(key,cursor,cells) for switch 155-176; hook useCalendarDismiss 111-142; hook for cursor and month 144-187; DayCell 242-283, MonthNav 198-222, day status 287-306, legend 307-324. 232 to about 70. | Focus effect 107 on mount; grid must not remount on month change (aria-activedescendant); Escape is a capture listener with stopPropagation 120; every handled key must preventDefault. |
| `components/runs/day/DayDateBar.jsx` | DayDateBar L92 | 7 (6) | 100.0 | keep | L92 only: one flat row of four buttons over a shared step and buttonRef. A StepButton saves about 8 lines for 5 props; reaching 80 needs pieces with no meaning of their own. C is 10. | buttonRef focus fallback 38/44; allowlisted arrow 107. |
| `components/runs/day/ExternalCallsTable.jsx` | ExternalCallsTable L85 C16 | 7 (5) | 100.0 | fix, O1 | CallsTable 72-114 (44 lines) takes L85 to about 45; pure callsHeading(logged,count) at 119 plus the table's 3 branches take C under 15. | Keep the order of the state branches 46-70. |
| `utils/runsQuery.js` | readRunsQuery C17 | 7 (0) | 98.9 | fix, N8 | Pure parseRange(raw) 146-149 (-3): C17 to 14. | normalizeRunsQuery runs first 141; the storage write at 153 is a side effect on read and must stay. |
| `components/runs/RunsView.jsx` | RunsView L326 S99 C67 | 6 (0) | 97.8 | part, O10 | Fix S and C: useRunsAddress (95,103-162), pure selectionView for 365-390, focus hooks 213-226, 240-255, 288-298, start handlers 257-286, RunsViewBody 404-442, panel chooser 322-363. Keep L: 326 falls to about 145 of hook wiring plus shell. | Layout effect 292 must beat the shell's focus fallback; effect 243 before 250; startingRef 259; eslint-disable 198; panel stays null when closed; one progress mount, key 310, moved at 320. |
| `components/runs/StartRunPanel.jsx` | StartRunPanel L320 C33 | 6 (4) | 95.6 | fix, O5 | Hook for execute/submitBatch/handleStart 187-258 (63), hook for locations/regions/selection 131-175, pure footerScope 263-271; Footer 320-342, OptionCard 367-398, TestingRow 405-430, StatusLines 433-440, card wrapper. 315 to about 75. | File counts 406: new files. try/finally 196; flags live in RunsView; optionRefs roving focus 303-310; scopeFor returning null drives 380 and 386, so it stays a function; live regions always mounted 433. |
| `components/runs/day/RunsDayView.jsx` | RunsDayView L111; C24 | 6 (5) | 97.3 | fix, O1 | Pure dateKeyTarget(event,{shown,today,earliestDay}) for 88-95 (D10; the handler falls from C24 to ~14); hook useDayKeys 82-111 (28 lines); DayError 131-136 and stale note 143-147. 111 to about 76. | Render-time setState 68-72; the no-deps effect 83 refreshes keysRef before listener 107; preventDefault only when there is a target; fresh scrollRequest object 119; focus by querySelector 103. |
| `components/runs/timing/DurationHistogram.jsx` | DurationHistogram L119 | 6 (5) | 90.0 | fix, O2 | HistogramPlot (geometry 59-80 and svg 85-148) with HistMarkers 123-141 split out: outer about 45, plot about 67. | Keep useMeasuredWidth in the outer component, or the width resets when it goes from empty to filled. |
| `components/runs/timing/SlowerScatter.jsx` | SlowerScatter L147 | 6 (5) | 100.0 | fix, O2 | Pure trendText 49-54; ScatterPlot (svg, hover, slots) with ScatterDot 119-165 (46) and ScatterTooltip 82-99. Outer about 45, plot about 65. | Hooks sit above the early return 61; data-slot stays on the focusable circle; phone and desktop shapes 149; measured width stays in the outer; tooltip last. |
| `components/runs/timing/SunsetPlanner.jsx` | SunsetPlanner L196 C25 | 6 (5) | 93.0 | fix, O2 | PlannerStrip 78-86+155-201 with pure plannerLabels 94-107, PlannerResult 108-119+202-216, PlannerSuggestion 222-257, controls 121-154. 196 to about 65, C under 15. | State resets through the key at RunsTimingView 137; the slider must not remount (focus); the aria-live result is always mounted 202; label and output ids. |
| `components/AuroraForecastModal.jsx` | AuroraForecastModal L177 C17 | 5 (4) | 98.1 | fix, O5 | NightRow (109-165, 57 lines: night, selected, simulated, onToggle), ForecastFooter (174-202, 29) and hook useAuroraForecastRun({onClose,onComplete}) for 20-74 (state, preview fetch, toggle, run). L177 -> about 67; C17 -> about 13; each piece &lt;= 60 lines, C &lt;= 11 | fetch effect has a cancelled flag and runs once (28-47); setRunning(false) only on failure (70-73); key 115 moves to NightRow; run error hides the night list (109), keep that |
| `components/runs/day/DaySummary.jsx` | pastCells C17 | 5 (4) | 98.5 | fix, O1 | Pure spendVsAverage(summary) returning sub and subClass for 69-75 (-5): C17 to 12. | - |
| `components/runs/timing/RunsTimingView.jsx` | RunsTimingView C17 | 5 (4) | 93.0 | fix, O2 | UnlinkedNote 130-134 (-4): C17 to 13. | Leave the key on SunsetPlanner 137. |
| `components/runs/timing/ReadyByCard.jsx` | ReadyByCard L87 | 4 (3) | 93.1 | fix, O2 | AfternoonCard 45-59 and ChainCard 63-78: 87 to about 57. No state in either. | - |
| `api/runProgressApi.js` | subscribeToRunProgress P6 | 3 (0) | - | fix, O4 | Take (runId, handlers): one object with onTaskUpdate, onRunSummary, onRunComplete, onError, onRunExpired; P6 to 2. Only caller is RunProgressPanel:69 (it passes a no-op at 95). | Tests mock it positionally through the feeds helper (RunsView, RunProgressPanel*, RunProgressKeptAfterFailures): change together. Keep the closeOn list. |
| `utils/jobRunPanel.js` | scopeItems C20 | 2 (1) | 97.8 | fix, N8 | Pure locationsText(run) 156-160 and datesText(run) 162-169 returning '' when absent: C20 to about 8. | Keep the item order. |
| `hooks/useRunDay.js` | useRunDay C18 | 1 (0) | 95.3 | fix, O1 | Drop the three no-op = undefined option defaults at 32 (-3): C18 to 15. For more room, read error and updatedAt from an EMPTY state object at 112-116. | Effect order: 44, 47 before poll 96 and load 98; nested try 82; keep ?? null on data. |

### Operations: scheduler, models and Sky Eval (19 files, 32 rows)

| File | Over the limit | Changes, 6 months (last month) | Branch cover | Verdict | How, or why not | Traps |
|---|---|---|---|---|---|---|
| `components/ModelSelectionView.jsx` | CostTable L87; ModelSelectionView L291 | 24 (8) | 95.4 | fix, O13 | CostTable: move table 185-217 to CostFigures (87 to ~57). View: ModelCard 420-489 (66), ModelTabs 388-408, BatchInfoPanel 518-576 (59), notes 493-515, hook useModelConfig 261-270+300-347, body component below the returns 349-364. | 461 lines counted already: new pieces in new files. Keep exports modelInfoFor, batchDescriptionFor, formatMoney (tests import them). Success timer 279-304 stays an effect on success; try/finally 308, 333. |
| `components/SchedulerView.jsx` | SchedulerView L273 S61 C21 | 10 (3) | 93.3 | part, O9 | Fix S and C: hooks useSchedulerData (99-105,114-121,141-192,206-210) and useSchedulerFilters (109-110,232-235,268-272), page header 331-344, list pane. Keep L: 273 falls to roughly 130 of panel wiring 306-327 plus shell, all props. | Render-time setState 226-230; effect order 126,210,220,249,255 (bad hash, failed load, filtered out); try/finally 168; dayReload, loadedOnce, rootRef refs; request counters; key on panel 308. |
| `components/scheduler/SchedulerJobPanel.jsx` | SchedulerJobPanel C19 | 10 (4) | 97.3 | fix, O6 | WhatItDoes 105-115 (-2) and ScheduleNotes 129-141 (-3): C19 to 14. | - |
| `components/skyeval/LaneCards.jsx` | LaneCard L87 C16 | 10 (7) | 95.0 | fix, O11 | LaneStats 191-211 (D11) and ComparedRow 219-240: 87 to about 50, C16 to about 7. | Three allowlisted arrows (74, 124, 136) stay in this file. |
| `components/scheduler/JobSchedule.jsx` | JobSchedule L114 C40 | 8 (5) | 96.2 | fix, O7 | Hook useFrozenCronModel 142-148 (-7), SwitchButton 159-161+242-252 with previewEntry (about -11), ScheduleEditor choice 183-195 (-5 or more), schedule rows 197-234 (-4). C40 to about 13, L114 to about 50. | Render-time setState freeze 142-147; focus-return effect 152-157 with the editButton ref; a poll during an edit must not swap or remount the editor. |
| `components/scheduler/SunOffsetField.jsx` | SunOffsetField L102 | 8 (7) | 100.0 | keep | L102 only (C10): a flat two-field form with previewLine already out. Every block shares idPrefix, offset, disabled, offsetError; pulling out the slider 61-91 lands near 80 and passes 6 or more props. | aria-live line 128 always mounted; body memo 49. |
| `components/skyeval/SkyEvalView.jsx` | SkyEvalView L200 C16 | 8 (5) | 90.4 | fix, O12 | Hook useSkyEvalOverview 47-48+55-56+59-65+69-124, hook useRunCheck 50-54+137-169, header 180-193, SubLine 195-213, TabBar 238-258: 200 to about 78, C under 15. | Submit sets pendingExpandRef and expandPending before load(true) 150-154; seq and inFlight refs; load effect 100 before poll 124; try/finally 75 and 148; scroll effect 167. |
| `components/scheduler/JobPanelSections.jsx` | LastRunSection C17; ClaudeCostSection C20 | 7 (6) | 91.3 | fix, O6 | Pure typicalText(detail,cycle) 72-78 (-4: C17 to 13); ClaudeCostFigure({cost}) 177-207 (C about 14), leaving the section at about 7. | - |
| `components/scheduler/day/DayPicture.jsx` | DayPicture L317 C28; L86 | 7 (5) | 96.9 | fix, O8 | First a pure buildTips before the JSX, then LabelColumn 212-250, Backdrop 258-310, ScheduledRowMarks 334-396 with pure layout 315-322, RepeatingRow 401-421, NowLine 441-448 and a DayPlot for the svg. Parent keeps scroller and tooltip. | The tips Map is filled during the parent's render and read at 451: a child calling tipFor or labelTip renders after that read and tooltips vanish. Early return 144; paint order; 408 lines counted, so new files. |
| `components/skyeval/RunCheckPanel.jsx` | RunCheckPanel L152 | 7 (6) | 97.4 | fix, O11 | ModelChips 89-111, the segment groups 114-127 and 130-150, VersionLine 153-165, CheckFooter 170-202: 152 to about 74, C under 15. | Keyed by panelKey in SkyEvalView; submitting disables close, cancel and run. |
| `components/skyeval/VersionCompare.jsx` | VersionCompare L101 | 7 (6) | 100.0 | fix, O11 | CompareRow 78-127 (50 lines): 101 to about 55. | Two allowlisted arrows (99, 118) stay in this file. |
| `components/scheduler/CronTimesEditor.jsx` | CronTimesEditor L158 C29 | 6 (5) | 97.1 | fix, O7 | Hook useCronProposal 67-90, times-field hook 44-45+56-65, save hook 96-119, DayToggles 147-168, ServerReading 177-196. 158 to about 75. As one hook 67-90 is itself about C20, so split the messages 86-90 into a pure function. The proposal hook must return `blocked` without `saving`; the component works out `saveDisabled = blocked or saving`. Otherwise the two hooks need each other. | try/finally with an early return inside 101-118; idleTimer cleanup 53; focus by querySelector 52; the preview is keyed on the text of body, not its identity; live regions stay mounted 169/177. |
| `components/scheduler/day/DayMarks.jsx` | FireMark C16; RepeatingMarks L85 | 6 (5) | 92.2 | fix, O6 | FireMark: pure markStyle for 36-41 (-4: C16 to 12). RepeatingMarks: ProblemTicks 236-255 (20 lines): 85 to about 67. | Problem ticks paint last, over the other ticks. |
| `components/skyeval/FixturesTab.jsx` | FixturesTab L93 | 6 (5) | 100.0 | fix, O11 | FixtureRow 186-217 (32 lines): 93 to about 68. | Early return 142 stays below the hooks; the cross glyph 107 is allowlisted per file. |
| `components/scheduler/AllJobsTab.jsx` | AllJobsTab L104 C16 | 5 (4) | 100.0 | fix, O6 | JobFilters 279-334 (56 lines) with counts and noChipOn 236-238: 104 to about 54, C16 to about 13. | Search input focus: module-level component at a stable position. |
| `components/scheduler/day/DayJobsTab.jsx` | DayJobsTab L111 | 5 (3) | 90.9 | fix, O6 | Hook usePanelReturnFocus 55-56+86-105, hook for the memoised rows, links, look and counts 60-66+73-74, toolbar 111-125. 111 to about 75. | The register effect 81-84 has no deps and re-registers each render; the opener is captured before onSelect 87; wasOpen effect 92-105. |
| `components/scheduler/day/DayArrows.jsx` | DayArrows L84 | 2 (1) | 96.2 | fix, O6 | Pure buildArrows (one object param) for 50-98 (45 lines; its decisions sit in separate forEach callbacks, so each stays under C15). Component 84 to about 40. | Arrow order and index keys must hold; helper consts 11-19 move too. |
| `hooks/useSchedulerDay.js` | useSchedulerDay L113 C19 | 2 (0) | 90.9 | part, O9 | Fix C19 with pure isFreshDay 154 and hasRolledOver 133-134 (to about 11). Keep L113: date, clock, error and notice are one state machine whose ordered effects set each other's state; splitting would scatter it. | Render-time setState 47-56; address effects 86 and 140; poll 122; request counter 94; async IIFEs 90 and 127. |
| `utils/schedulerDayOverlays.js` | rowTip C16 | 1 (0) | 100.0 | fix, N8 | Shared watchdogFields(watchdog) for rowTip 340-341 and fireTip 307-308 (-4): C16 to 12. | - |

### Operations: shell, travel days and simulations (9 files, 15 rows)

| File | Over the limit | Changes, 6 months (last month) | Branch cover | Verdict | How, or why not | Traps |
|---|---|---|---|---|---|---|
| `components/ManageView.jsx` | ManageView L300 C21 | 31 (4) | 97.3 | fix, D10 | ManagePhoneMenu (238-259), ManageSidebar (261-315), ManageTabBars (317-380) sharing one TabCount badge; ManagePane (392-478, a tab->element map, not 14 &&); hooks useManageCounts (139-181) and useManageTab (131-133, 187-224). L300 -> about 50, C21 -> about 6 | parseHash() at 131 does replaceState in EVERY render, before children read the hash; effect order 145,162,169,187; mount effect reads initial.tab (175); keyed wrapper 391 must keep one place in all 3 layouts; eslint-disables 180, 207 |
| `components/RewindView.jsx` | RewindView L122 | 8 (3) | 92.7 | fix, D11 | RewindEventRow (107-150, 44 lines, C about 13: event + briefingGeneratedAt; builtAfter, offerable, rewindToEvent go with it) and RewindCustomMoment (154-180 with the custom state and 76, 79-82). L122 -> about 45 | wallNow (76) is read per render, so a separate child must also read it in render, not memo it; the custom form must stay mounted while loading and after a failed load |
| `components/HotTopicSimulation.jsx` | HotTopicSimulation L106 | 7 (4) | 100.0 | fix, D11 | Move state, loadState, load effect and the two toggles (15-53) into useHotTopicSimulation() returning {state, loading, error, toggleEnabled, toggleType}. L106 -> about 73, no JSX moves | early returns 55-65 stay in the component below the hook; finally at 26 (compiler skips the component today, so its rules start to report after the move) |
| `components/WarningsAdminPanel.jsx` | WarningsAdminPanel L186 C22 | 7 (5) | 94.0 | fix, D11 | IngestSection (155-189, C about 13), ActiveWarnings (206-237), SimulateWarningForm (239-286, JSX only) and hook useSimulateWarning(load) (97-100, 117-135) called by the PANEL. L186 -> about 50, C22 -> about 6 | form state must stay above the error branch 137: load() failing after a simulate unmounts the form, and typed text + Created note survive a Retry today; finally 132; setField closes over the name (117) |
| `utils/travelDays.js` | cellClasses C20 | 7 (5) | 100.0 | fix, D8 | Pure cellOpacity({draft, past, outside}) (335-337) and cellRing({draft, today}) (339-341) beside cellClasses. C20 -> 14, helpers 5 and 3 | one utility per property is the point (Tailwind order); keep the class strings literal |
| `components/TravelDaysView.jsx` | TravelDaysView L257 S67 C27 | 6 (0) | 95.8 | part, D9 | Fix C and as much of S as falls out: a hook for the ranges and loading (36-39, 62-80), a panel slot (262-293) and pure panel naming (295-297, 329-334). Keep L, about 150: three blocks that set state during render, and four refs, read the same add, draft and selection state. Hooks would only pass setters to each other. | three set-state-in-render blocks (97, 107, 122) read adding/cellSelectId/originIso; refs mirrored by effect 130 and read after awaits (214, 227, 236, 256); savingRef gates close (139); effect order 76, 89, 130, 151; two finally (71, 243) |
| `components/traveldays/TravelDaysCalendar.jsx` | TravelDaysCalendar L296 C25; handleKeyDown C23 | 6 (4) | 91.8 | fix, D8 | CalendarHeader (234-267), DraftBar (337-371), CalendarKey (373-380), CalendarGrid (274-331) with DayCell and hook useDragDraft (71-74, 123-181); pure dateForKey() for 187-203 (handleKeyDown C23 -> about 12, new fn 13); cursor hook in the outer. L296 -> about 65, C25 -> &lt;=12 | set state in render on focusRequest (86) then focus effect (90); dragRef and drag state are both needed (137, 150); pointerup, lost capture and click share dragJustEnded (160, 168); 3px swatch radius is allowlisted for this file |
| `components/traveldays/TravelRangePanel.jsx` | TravelRangePanel L100 | 6 (3) | 94.4 | fix, D8 | Hook useRemoveRange(id, {onRemoved, onSavingChange}) (99-101, 104-120) called above the editing return, and presentational RemoveRangeRow (173-196). L100 -> about 66 | the remove state must NOT live in the row: the editing branch (125) unmounts it, which would drop the error and the in-flight guard; onRemoved is not awaited (112); finally 115 |
| `components/traveldays/TravelDaysListPane.jsx` | TravelDaysListPane L91 | 5 (3) | 96.4 | fix, D8 | Module function groupedRows({upcoming, past}, groupOpen, onToggleGroup) for 87-107. L91 -> about 72, C15 -> 11 | - |

### Operations: locations, regions, tides and people (23 files, 37 rows)

| File | Over the limit | Changes, 6 months (last month) | Branch cover | Verdict | How, or why not | Traps |
|---|---|---|---|---|---|---|
| `components/UserManagementView.jsx` | UserManagementView L180 C27 | 16 (4) | 92.2 | fix, D5 | TempPasswordModal (202-239), hook useUsersList (31-33, 54-69), hook useUserPanel (34-36, 47-52, 77-122: hash, mode, adding, close, Esc, create/delete), pure panelNaming (157-167, 190-195), phone EditReaderButton (146-155). L180 -> about 71, C27 -> about 12 | set state in render 47-52 (new selection resets mode); effect 82 clears unknown ids only after load; handleCreated awaits the refetch BEFORE select (113-115), else 82 clears it; modal is back=block and must keep its place |
| `components/data/DataGrid.jsx` | DataGrid L118 | 11 (6) | 96.1 | fix, D1 | GridHeader (92-122), GroupHeading (126-143) and GroupToggle (146-158) as same-file components; rowGrid (79) becomes a module constant. L118 -> about 68, C stays 6; row body stays inline | keys `group-{id}` (128, 148) stay at the map call; RegionListPane refocuses regions-group-off by test id, so the button must not remount; used by every Data tab |
| `components/WaitlistManagementView.jsx` | WaitlistPanel L118; WaitlistManagementView L233 | 9 (3) | 95.0 | fix, D7 | Panel: hook for busy/notice/error/invite/remove (37-40, 65-89) + RemoveControl (118-151): L118 -> about 71. View: columns 279-325 capture nothing -> module COLUMNS; WaitlistListPane (189-192, 217-223, 253-265, 327-410) with its header split off; hook useWaitlistEntries. L233 -> about 57 Keep `queue` (218) in the view or the entries hook: the panel title needs it at 224. | focusAfterToggle ref + effect (44-50) moves focus after confirm toggles, Esc uses it too (63); entriesRef/removedIds (197-198) stop a late re-read restoring a row; removal leaves busy on (84-88); finally 74 |
| `components/users/UserReaderPanel.jsx` | UserReaderPanel L353 C42 | 9 (5) | 100.0 | fix, D6 | UserReaderView (341-512) made of AwaitingBox, SubRegionsSection (390-445, split LiteSubRegions 416-444), PreferencesSection, AccountActions; hooks useReaderSubRegions (148-177) and useReaderActions (150-152, 179-304, dialog copy in a table). L353 -> about 60, C42 -> &lt;=10 | state and dialog hooks stay above the mode returns 306-339 (actionError, busy, sub outlive a mode change); dialogElement only in the view (513); loadSub drops state on failure, the effect keeps it (163 vs 174); finally 194, 301 |
| `components/SubRegionPolicyCard.jsx` | SubRegionPolicyCard L138 C21 | 7 (3) | 91.4 | fix, D7 | LimitMessages (146-166: candidate, preview, maxLimit) and hook useSubRegionPolicy({onSaved}) for 31-57 and 66-110. L138 -> about 60; C21 -> about 9; hook about 70 lines | early returns 59-64 sit above the code that reads policy.maxLimit, so the hook must cope with policy null; latestDraft ref (39,75,85,88,101) drops stale replies; finally 107 |
| `components/locations/LocationListPane.jsx` | LocationListPane L143 | 7 (5) | 94.9 | fix, D2 | LocationTools (306-367 with the regionOptions memo 236-239; props filters, regions, sort) plus shared PagedDataGrid (256-282) and NoMatch (245-254). L143 -> about 69, tools about 68 | tools show only when locations exist (306); filters state lives in useLocationFilters above, so nothing resets |
| `components/users/UserListPane.jsx` | UserListPane L133 | 7 (3) | 100.0 | fix, D2 | UserListTools (233-289 with toggle 208: counts, filters, setFilters, panelOpen, sort) plus shared PagedDataGrid (301-325) and NoMatch (292-299). L133 -> about 65, tools about 62 | filters state must stay in the pane (chips unmount while a panel is open, 240); filterKey is JSON of filters (202) |
| `components/TideManagementView.jsx` | TideManagementView L191 C17 | 6 (4) | 94.4 | fix, D2 | Follow UserListPane: TidesListPane (243-356 + sort 178, paging 213-214), its TidesTools (306-352), hook useTideFilters(rows) (173-175, 199-212, 236-241), shared PagedDataGrid and NoMatch. View L191 -> about 60, C17 -> about 8; pane about 65-75, tools about 55 | useCloseWhenFilteredOut (218) must still run before the clear effect (224): child effects do run first; pane mounts only after the early returns 228-234; selected (216) reads rows, not filtered |
| `components/data/DataSplitLayout.jsx` | DataSplitLayout L103 C27; C25 | 6 (3) | 100.0 | fix, D1 | Hook usePanelFocus (66-103) with pure restoreFocus(root, prefix, key) for 89-98 (arrow C25 -> 14, new fn 12); layoutClasses({open, isMobile, drawer}) (105-118); PanelScrim (130-137) and PhoneBackBar (140-157). L103 -> about 55; C27 -> 15 or less (dropping the 4 `= undefined` defaults gives slack) | one effect both reads and writes wasOpen/openKey/openFocusKey (80-103): keep one effect, writes last; it must stay in this component so children's effects run first; asideRef = panelRef ?? ownRef; fallback.tabIndex = -1 (96) |
| `components/locations/LocationPanel.jsx` | LocationPanel L138 C21 | 6 (3) | 93.2 | fix, D3 | Module function placeItems(location, onEdit) for 50-97 (about 48 lines, C9) and LocationActions (166-187: location, toggling, toggleError, onToggle). L138 -> about 76, C21 -> about 8 | splice(3) puts Drive to before Elevation (64), keep the order; one button serves both states (174), it uses aria-disabled + guard, not disabled, so focus stays |
| `components/tides/TideStatsPanel.jsx` | TideStatsPanel L105 | 6 (4) | 96.3 | fix, D2 | RangeSection ({row}) for 71-99 and SpringKingSection for 107-131, same file beside Stat. L105 -> about 53, C11 -> about 8 | read-only; none |
| `components/locations/LocationAddForm.jsx` | LocationAddForm L241 C17 | 5 (3) | 95.8 | fix, D3 | PlaceLookupFields (121-175), ManualFields (177-227), AddToggles (278-298), region block (302-321); shared LocationShootingFields (247-277, same as LocationEditForm 136-167) and PanelFormFooter (92-107). L241 -> about 69, C17 -> about 11, pieces &lt;= 60 | scroll effect 88-90 finds the error by test id inside body ref: moved fields must stay inside it; error test id is location-add-error here, location-edit-error in edit; pin decides the drive-point mount (231) |
| `components/locations/DrivePointField.jsx` | DrivePointField L117 C17 | 4 (3) | 93.0 | fix, D4 | Hook useDrivePointLookup({lat, lon, onChange}) for 34-75 (query, results, status, busy, token, lookUp, pick, clear, canLookUp) and DrivePointResults (126-142). L117 -> about 69, C17 -> about 13 | token ref (39, 43, 49, 53, 56, 61, 70) drops stale lookups; finally only clears busy for the latest token; pick clears the query, clear does not (65 vs 69-75) |
| `components/locations/LocationEditForm.jsx` | LocationEditForm L152 | 4 (2) | 100.0 | fix, D3 | EditPinFields (82-122: name, lat, lon from editor), shared LocationShootingFields (136-167) with LocationAddForm, shared PanelFormFooter (51-66), EditRegionFields (171-188). L152 -> about 60 | scroll effect 47-49 reads the error node by test id in body ref; edit shows a Type error (144), add does not; Save is also disabled by floorBusy (60) |
| `components/regions/RegionListPane.jsx` | RegionListPane L92 | 4 (3) | 100.0 | fix, D2 | Shared PagedDataGrid (187-211) and a pure withOffGroup() for the header merge (137-144). L92 -> about 72 | refocusHeader ref + effect (125-134) finds the header by test id after offOpen changes; paging is keyed on regions.length (121) so opening the group does not reset the page |
| `components/regions/RegionPanel.jsx` | RegionPanel L101 | 4 (3) | 96.2 | fix, D3 | RegionAction ({region, toggling, onToggle}) takes the whole if chain and useId (80-118) unchanged. L101 -> about 64; new piece about 41 lines, C about 8 | move the chain verbatim: Turn on and Turn off share a position so the button keeps focus, the blocked branch is a Fragment and does not; aria-disabled, not disabled |
| `components/users/UserAddPanel.jsx` | UserAddPanel L121 | 4 (2) | 100.0 | fix, D5 | AccountFields (65-94: username, email and their validity) and NewPasswordField (95-116, owns showPassword). L121 -> about 73, C14 -> about 6 | order of the checks in handleCreate (34-49) decides which message shows; finally 57 stays where it is |
| `components/users/UserChangePicks.jsx` | UserChangePicks L94 | 4 (2) | 100.0 | keep | Flat, 14 lines over (94). Cutting the footer out passes seven props to save one row. | finally 37 stays where it is; the picker's draft (24) is seeded once and must not remount on a policy refetch |
| `components/users/UserEditAccount.jsx` | UserEditAccount L115; handleSave C16 | 4 (2) | 100.0 | fix, D5 | Hook useAccountEdit({user, onSaved, onPartial}) for 31-35 and 41-78, with a shared emailProblem(trimmed) for 43-50 in utils/userAdmin.js (same two messages as UserAddPanel 42-49). L115 -> about 75, handleSave C16 -> about 15 or less | inner catch awaits onPartial then rethrows (64-70): the notice must stay beside the error; the partial refetch changes the user prop, so read user at call time; finally 75 |
| `hooks/useLocationAdd.js` | useLocationAdd L132; submit C18 | 4 (1) | 95.0 | fix, D4 | Pure locationSaveFailure(err) -> {message, noRoute} (171-174, shared with useLocationEditor): submit C18 -> about 9. Split useAddFormState (23, 27-29, 34-55, 69-82) and usePlaceLookup (24-25, 31, 84-129), composed here with reset, recover, submit. L132 -> about 60 | lookupToken (31, 59, 90) also guards enrichment after the await; clearDrivePointError reads errorField from the render closure (38); reset does not touch saving; finally 112, 178 |
| `components/data/TideRangeBar.jsx` | TideRangeBar C18 | 3 (2) | 100.0 | fix, D1 | Pure bandOf(low, high) returning {left, width} or null (does 55-56 and 60-61); the JSX tests `full &&` / `avg &&`. C18 -> 14, helper 4. No Band component needed | keep the strict greater-than test (60-61) and the clamping; 7 of the 18 are default params, leave them |
| `components/regions/RegionForm.jsx` | RegionForm L138 C16 | 3 (1) | 100.0 | fix, D3 | Hook useRegionForm({mode, region, onSaved, onRefresh}) for 61-105 (C about 10, handleSave about 10), BaseTownFields (153-200) and shared PanelFormFooter (109-124). L138 -> about 60, C16 -> about 6 | savingRef (69, 75, 88, 102) blocks a second Enter, keep it a ref; onRefresh is awaited on failure too (100); `== null` seeds, longitude 0 is valid (62-65); finally 101; parent keys the form by id:mode |
| `hooks/useLocationEditor.js` | useLocationEditor L180; save C25 | 3 (0) | 95.9 | fix, D4 | useValleyFloor({values, setValues}) (41, 97-166), useEditDraft (33-36, 38, 48-55, 73-80, 88-95, 168-182), shared locationSaveFailure (233-238) and an other-names helper (211-225). save C25 -> about 11; L180 -> about 70 | floorToken AND saveToken bumped by start/cancel; discard runs during the view's render so it must touch no ref (68-80); late fill sets state in render (48-55); save checks current() after each await; finally 241 |

### Tests and test helpers (14 files, 17 rows)

| File | Over the limit | Changes, 6 months (last month) | Branch cover | Verdict | How, or why not | Traps |
|---|---|---|---|---|---|---|
| `test/MapCallout.test.jsx` | P6 | 41 (9) | - | keep | hourlyRow is one row of a readable fixture table (time, temp, feels, wind, dir, rain), 4 calls. An options object is longer and no clearer. Not worth editing an existing test. | - |
| `test/WindowFirstBriefingContext.test.jsx` | Consumer C38 | 26 (1) | - | keep | Consumer is a flat probe: ~30 data-testid spans, each a `?? 'none'`. No decisions to name; splitting it adds components reading the same context and touches a long existing suite for nothing. | L173-174 pushes into module arrays during render: the identity tests count these, so a split changes render counts |
| `test/MapViewAsk.test.jsx` | P6 | 21 (8) | - | keep | loc(id, name, lat, lon, region, rating): 3 calls, local to the file and unlike the Ask pair's loc. Grouping lat/lon gains nothing. Not worth editing an existing test. | - |
| `test/AskPeekChain.test.jsx` | P6 | 18 (6) | - | fix, N9 | Same shared src/test/askMapFixtures.js as AskMapLinkage (3 loc calls); do both files in one PR. Fixture lines only, no assertion edited. | the two Harness components differ (freezeDate, locations): do not merge them |
| `test/formFieldFocusRules.test.js` | blankComments C23 | 13 (3) | - | keep | blankComments is one single-pass scanner with one cursor and one stack; every branch moves `i`. Lives inside an existing guard test whose silent failure mode is passing. Better future: read classNames from the espree AST controlsStandard.scan.js already builds. | L148-173 branch order (template before quotes before braces before comments) is the algorithm |
| `test/controlsStandard.scan.js` | walk C52; scanCss C27; compareToAllowlist C17 | 9 (9) | - | fix, N9 | Helper, not a test. walk C52: table by node.type (JSXText, Literal, TemplateElement, Property, the 4 colour/label nodes) + one shared bumpTextRules(text) for the 10 identical lines; walk left ~9. scanCss C27: one loop fn for font-size and font (-12 = 15). compareToAllowlist C17: entryProblems(entry) = ~10. | L292-293 `parent`, `inButton` for Literal inButton/sole; the branches are exclusive by node.type, keep it so; bump order fixes key order. scan.test.js covers it; also diff old/new counts over all of src |
| `test/AskMapLinkage.test.jsx` | P6 | 8 (1) | - | fix, N9 | Edits an existing test's fixtures only, no assertion. The ~70 lines from TODAY to the context builder are identical in AskPeekChain: move them once to a new src/test/askMapFixtures.js with loc taking {lat, lon} together (3 calls). Worth it for the duplicate, not for the P6 alone. | vi.mock paths and the import order of the mocked modules stay in the test file; Harness (after the fixtures) differs from AskPeekChain, leave it |
| `test/runProgressFixtures.js` | P6 | 6 (0) | - | fix, O4 | `subscribe` copies the signature of `subscribeToRunProgress`. It changes with it, in the same PR. | - |
| `test/e2e/smoke/map-phone-overflow.spec.js` | measureInPage C19 | 5 (2) | - | keep | The helper runs inside the browser page, so its parts cannot leave it. Editing a working spec for one row is not worth it. | page.evaluate serialises the function: helpers MUST stay inside measureInPage; keep getBoundingClientRect after the cheap skip |
| `test/mapPeek.test.js` | D5 | 5 (0) | - | keep | Exhaustive 4-loop sweep with the rule spelt out in the innermost if (D5). Flattening means editing how an existing test derives its expected value. Not worth it. | - |
| `test/travelDays.test.js` | D5 D6 | 5 (3) | - | keep | Exhaustive sweep of six booleans written as nested for-of (D5/D6). It reads as the truth table it is; a flattened product edits an existing test for no gain. | - |
| `test/AskWarningsStates.test.jsx` | P7 | 1 (0) | - | keep | The 7 params are the 7 columns of one it.each table (about 20 rows). An object per row means rewriting every row of an existing test; a rest parameter would only hide the count. Not worth editing. | - |
| `test/e2e/smoke/deploy-smoke-stub.js` | C35 | 1 (0) | - | keep | A fake site: one flat, commented first-match ladder (edge faults, page, assets, health, API). Under 15 needs 4 handlers each returning 'handled' booleans, which hides the order that is the point.. Not in the unit suite. | route order is behaviour (edge faults before /, legacyHealth falls through to the /container route) |
| `test/hourlyComfort.test.js` | P7 | 1 (0) | - | keep | row() is the file's fixture table: 7 positional columns, about 35 calls. An options object rewrites the whole existing test for no clarity. | - |
