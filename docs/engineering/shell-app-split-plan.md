# `App.jsx` and `WindowFirstShell.jsx`: decomposition plan

**Status: draft 3, 2026-12-15, against `main` at `5a8daca98`.** Both files are byte-identical to `1a16c92b4`, where
they were mapped. Draft 1 was reviewed under six lenses and draft 2 under two (§8). Every surviving charge is folded
in.

This is Phase 3 of `code-quality-plan.md` for the last two frontend hotspots in its top eight (§1.2 there:
`WindowFirstShell.jsx` is #2 and `App.jsx` is #4). That plan's protocol (§3) and its ratchet (§2.3) apply unchanged.
This doc adds the cluster tables, the order, and the extra rules these two files need. It amends `code-quality-plan.md`
§5 ("one PR per file") for these two files: each one is a series of PRs, logged in §9 here. When each track finishes,
that plan's phase log gets one line.

Owner ask (2026-12-15): App.jsx and WindowFirstShell come only after a reviewed plan doc. Every PR is a pure refactor;
nothing a reader can see or do changes.

---

## 0. What the code is today

### 0.1 `App.jsx` (1,191 physical lines, 609 counted)

"Counted" means ESLint's line count with `skipBlankLines` and `skipComments`. Suppression rows: `complexity` 2,
`max-lines` 1, `max-lines-per-function` 2, `max-statements` 1 (sum **6**).

| function | lines | counted | complexity | statements |
|---|---|---|---|---|
| `AuthGate` | 117–227 | 81 | — | — |
| `AppInner` | 311–1176 | 408 | 45 | 71 |
| `openMapTabFromPlan` (arrow in `AppInner`) | 781–856 | — | 21 | — |

The file holds, in order:

- the module-level lazies and fallbacks (1–101);
- `AuthGate` (signed-out routing and link tokens);
- `RewindGate` (a keyed provider stack);
- `AskWhenLive` and `ServedDatesReporter`;
- `AppInner`: 42 hook calls and four local effects (the banner-offset layout effect at 346, the settings-chunk warm at
  377, the colour save line at 501 and the map-chunk preload at 617);
- `App` (`bootDialogHistory`).

The JSX (900–1175) nests as follows:

```
FavouritesProvider > GuideProvider > div.app-safe >
  [ PlanErrorBoundary > WindowFirstBriefingProvider >
      (ServedDatesReporter, banner block, <main> > AskWhenLive > WindowFirstShell) ],
  footer, settings dialog, SubRegionSignInPrompt, postcode overlay
```

### 0.2 `WindowFirstShell.jsx` (3,326 physical lines, 1,647 counted)

Suppression rows: `complexity` 2, `max-lines` 1, `max-lines-per-function` 1, `max-statements` 1 (sum **5**).

| part | lines | counted |
|---|---|---|
| imports and module helpers (lazies, chunk warmers, constants) | 1–332 | 103 |
| `WindowFirstShell` body | 333–2352 | ~917 |
| returned JSX | 2353–3187 | 578 |
| `WindowFirstShell.propTypes` | 3189–3326 | 49 |

The function as a whole:

- 1,495 counted lines, 227 statements and complexity 248;
- `openMapBody` (897–975) alone is complexity 60;
- 134 hook calls;
- 10 render-phase state adjustments (493–494, 814–824, 1323–1332, 1354–1360, 1394);
- six `useBackLayer` calls;
- four listeners of its own on `document` (1563 pointerdown capture, 1578 focusin, 2004 keydown ⌘K, 2161 keydown `/`),
  plus two that live in hooks it calls (§3.2);
- one app-container `inert` layout effect (1772).

40 test files render it: 25 import it directly and the rest go through `askShellHarness`, `shellLensHarness` and
`shellMapDoor`. #2133 already moved the pure memo bodies to `utils/shellDerivations.js` and `utils/shellTables.js`, and
`components/shell/` is the home for its children.

**The pinned floor, measured** (ESLint on extracted snippets, round 2, R2-2). The parts that every option in this plan
leaves in the shell measure **complexity 36**, of which 22 is the signature, and about 24 statements:

- the signature: 21 destructuring defaults, each counting one point;
- the settings and Operations edges (813–824);
- the six `useBackLayer` calls with `mapUrl`;
- the dock adjustment (1352–1362).

Reaching 15 therefore needs cuts that move these too (§3.1, W-final).

---

## 1. Goals and end state

**The goal is that both files reach zero suppression rows** (App 6 → 0 and shell 5 → 0, so the frontend sum falls by
11). That is what `code-quality-plan.md` §6 counts as done for the top eight ("each below their own §1.3 thresholds").

No file of this size has yet reached the limits. MapView 2f is the precedent for *grouped-prop children* only:
`MapView.jsx` still carries all four rows, and `code-quality-plan.md` §4.1 says the 2f moves "do not lower MapView.jsx's
function-level rows". So the two final cuts are measured before they are built:

- **`AuthGate`** (A3) and the two arrows (A1 and W1) clear in their first PR.
- **`AppInner`** probably clears `complexity` and `max-statements` by A8–A9: A1, A6, A8 and A9's `mapOffered` reuse
  remove about 30 complexity points, and the statement count falls below 40 at about A8. `max-lines-per-function` needs
  A10. A10 is written from a measured prototype (below).
- **`WindowFirstShell`** ends as a composition root: every cluster in a hook, and the returned tree in children that take
  grouped prop objects. Its final cut, W-final, needs the three moves named in §3.1 on top of the hook and JSX steps,
  and it is rated high.
- **Measure before building the last cut.** The A10 table (after A9 merges) and the W-final table (after W13 merges) are
  each written in a **docs-only PR** to this plan, as follows:
  - Each table carries an ESLint measurement of a prototype cut. Sonnet makes the prototype in a throwaway worktree, and
    it is never merged.
  - If the prototype cannot reach 80 / 40 / 15 without making the code worse (a child with 60+ ungrouped props, or a
    hook that only renames variables), that docs PR puts the owner an explicit amendment to `code-quality-plan.md` §6,
    with the measured numbers. The owner decides there, before anything is built.
  - **No step ever adds a suppression.**

**Size, as a forecast:** `App.jsx` falls to about 450–550 physical lines and `WindowFirstShell.jsx` to about
1,000–1,300. Most of what remains is doc comments, which stay with their code. The "rows" columns below are forecasts:
every step runs `npx eslint src --prune-suppressions`, prunes whatever has cleared, and says so. Each PR also records the
measured counts in §9 (rule 13).

**Every new file is clean on its own** under all six rules:

- complexity ≤ 15;
- ≤ 80 counted lines per function;
- ≤ 40 statements;
- ≤ 500 counted lines per file;
- `max-depth` 4;
- `max-params` 5 (a hook or builder with many inputs takes one options object, grouped by concern; rule 4).

No new suppression row and no inline `eslint-disable` for a size rule.

---

## 2. `App.jsx`: the steps (track A)

Lowest risk first. Each step starts from `main` after the previous one merged. "Characterisation first" tests are
written against `main`, pass there, and land in the same PR before the move. Lines out are gross.

| step | what moves | destination | rows (forecast) | risk | characterisation first; pins |
|---|---|---|---|---|---|
| A1 | `openMapTabFromPlan`'s two payload shapes become `inPlaceMapHandoff(door)` and `planMapHandoff(door)` (amended in review: the caller appends `nonce: handoffNonce.current++` as the last key, after the door is read, keeping main's evaluation order). The "absent unless present" spreads go into a small `optionalHandoffFields(door)`, so `planMapHandoff` has headroom under 15 (`?.` and defaults count). `handoffNonce.current++` stays in the caller as one shared counter, and `selectDate` stays before the branch. | `utils/mapHandoff.js` | `complexity` 2 → 1 | medium (rewrites nine conditional spreads) | **Seeded old-vs-new equivalence** in the PR body (≥ 20,000 doors and triggers, deep-equal including key absence). Unit tests pin "absent, never null" per field. Pins: `AppOpenMapTabFromPlan` (28), `AppAuroraBannerDoor`. Stryker ≥ 95 (weekly shard 5). |
| A2 | The footer (1109–1132, with `inert={mapViewOpen}` and `hidden={operations.isOpen}`) and the backend-down banner (967–977, inline `style` verbatim). Each renders its own root directly. | `components/app/AppFooter.jsx`, `components/app/BackendDownBanner.jsx` | `max-lines` 1 → 0, likely by A5–A6 | low | **First:** the footer is `hidden` while Operations is open (untested today). Pins: `App.test` DOM order (`kids[0]` is the banner block, `kids[1]` is `<main>`), `AppHealthRender`. The root `className="app-safe min-h-screen …"` stays a literal string in `App.jsx`, because `safeAreas.test.jsx:255` reads the source. |
| A3 | `AuthGate`'s link tokens: the four token states and the two clearing effects (119–156). Their two `react-hooks` disables (145, 153) are re-placed and re-checked. | `hooks/useAuthLinkTokens.js` | `max-lines-per-function` 2 → 1 | low–medium | **First:** the three uncovered paths that stay in `AuthGate` (verify-mode Back 193–195, Forgot password 217, must-change-password 224), so App.jsx's own 95% floor holds as covered lines leave. Both `RegisterPage` branches keep rendering as `AuthSuspense > RegisterPage` at the same position (`App.test` ~1971). |
| A4 | The shell bridge (`activeScreen`/`mapViewOpen`, the `closeShellDialogs` and `mapViewDoors` refs, `register*`, `closeAllShellDialogs`), then the session-banner offset layout effect, in that order (the effect reads `mapViewOpen`). | `hooks/useShellBridge.js`, `hooks/useSessionBannerOffset.js` | — | low | **First:** the `typeof ResizeObserver` arm at 352. Pins: `AppAuroraBannerDoor` (slot, `--wf-session-banner-h`). |
| A5 | The postcode prompt (438–462, with its render-phase `promptShown` latch). | `hooks/usePostcodePrompt.js` | — | low | Pins: `App.test`'s 13 prompt tests. |
| A6 | The settings dialog: `useSettingsDialog`, called **at 376**, between `streamsReady` (375) and today's warm effect. It owns `showSettings`, `settingsFocus`, `settingsReturnFocus`, `colourSaveQueue` and its effect, the warm effect, `openSubRegionsSettings`, `closeSettings`, and `subRegionsVersion`/`handleSubRegionsSaved`. `streamsReady` is computed once in `AppInner` and passed in. The dialog JSX (1134–1162) goes into a host that keeps `ChunkErrorBoundary > Suspense(SettingsFallback) > UserSettingsModal`; the `settingsOpen &&` gate stays in `AppInner`. **Ordering note for the PR:** the colour-save effect (501) moves ahead of the passive effects of `useReaderSettings` (420) and `usePostcodePrompt` (438). That is harmless, because it only sets `queue.ended` (`colourSaveQueue.js:61–63`). No layout effect moves (App's only one is at 346). The moved state slots are not read above 376. | `hooks/useSettingsDialog.js`, `components/app/SettingsDialogHost.jsx` | — | medium | **First,** in a new suite with a controllable `requestIdleCallback` and `vi.fn` mocks of `utils/settingsModalChunk.js`: `warmSettingsModal` runs once after first paint and never before (the existing suites stub the idle callback to never fire, so no test sees it today); `openSubRegionsSettings` (488–489). Pins: `AppSettingsRoutes` (23), `LazyEntrySettings*`. *Amended at build:* `colourSaveQueue` no longer exists (#2254); only the warm effect moved, so the ordering note is moot. |
| A7 | The map date domain: the `selectedDate` trio and `selectDate` (its only writer); the locations memos; `servedDates`; `allDates` vs `hasForecastData` (deliberately different questions, 578–582); `autoSelection`; today/tomorrow; `auroraNightStr`, `auroraTabOn`, `mapOffered`; the preload effect, which returns `preloadMapChunk`'s cancel as its cleanup; and `effectiveDate`. Split into two inner hooks if one passes 40 statements. | `hooks/useMapDateDomain.js` | — | medium | **First,** in the same harness as A6 with `utils/mapChunk.js` mocked: `preloadMapChunk` runs only when `streamsReady && mapOffered`, and its cancel runs on unmount. The `rewind?.focus` seed is still read once per mount. Pins: `AppPastSelection` (13), `AppAuroraOnlyTab` (10), `AppOpenMapTabFromPlan`. |
| A8 | The map handoffs: `handoffNonce` as **one** ref for the three channels, `mapTabHandoff` with its rewind seed, `locationSheetHandoff`, `mapFindPick`/`mapFindOpen`, `openMapTabFromPlan`, `openLocationSheet` and `openFindOnMap`. Then the banner doors: `handleAuroraViewOnMap`, `useOperationsRoute` and `openOperations`. | `hooks/useMapHandoffs.js`, `hooks/useBannerDoors.js` | `max-statements` likely → 0 | medium–high | Handlers stay **non-memoised**. **First:** `briefingScores`, `seasonalFeatures`, `mapFindPick` and `mapFindOpen` reach the pane unchanged. Pins: `AppOpenMapTabFromPlan` (nonce inequality), `AppAuroraBannerDoor` (24), `AppRewind`. Never in flight with W1 or W7 (rule 12). |
| A9 | JSX. (1) The banner block (939–979) becomes a component; it stays **inside** `WindowFirstBriefingProvider`, which `AuroraBannerRoot` reads. (2) The map and Operations pane elements become **element builders** (`buildMapPane(...)`, `buildOperationsPane(...)`), not components, because the shell decides on `mapPane != null` / `operationsPane != null` (WFS 488, 490). The `hasForecastData \|\| auroraTabOn` and `isAdmin` ternaries stay in `AppInner` and still pass `null`. The builders take grouped inputs (the A7 and A8 hook results whole; rule 4) rather than 20 loose names. `ViewFallback` and the two lazies move to the builders' module scope, so there is no import cycle with `App.jsx`. (3) Where 958, 1053 and 1060 repeat `mapOffered`'s exact expression, they read `mapOffered` (verified textually identical). | `components/app/AppBannerBlock.jsx`, `components/app/appPanes.jsx` | `complexity` likely → 0 | medium | Pins: `AppAuroraBannerDoor` (inert block, slot outside it, `operationsPane` null for Pro at 394–395), `App.test` DOM order, every suite capturing `WindowFirstMapPane`'s props. Never in flight with W7 (rule 12). |
| A10 | *Written 2026-12-22 from the measured prototype (§2.1).* `AppInner` keeps every hook it calls today, in today's order, and returns three things inside the `div.app-safe` root, which stays there: the error boundary around `AppScreen`, `AppFooter`, and `AppOverlays`. **`AppScreen`** (below `PlanErrorBoundary`) holds the briefing provider, `ServedDatesReporter` (moves with it), the session slot, `AppBannerBlock` and `AppMain`. **`AppMain`** holds `<main>`, `AskWhenLive` (moves with it) and the `<WindowFirstShell>` element with its 31 props under today's names. **`AppOverlays`** holds the settings dialog, the sub-region sign-in prompt and the postcode prompt, on today's mount conditions. All three are stateless, call no hook of their own (`ServedDatesReporter` keeps its two) are not memoised and add no DOM node (`App.test.jsx` pins the parentage). They take the hook results whole, as grouped objects (rule 4). `AppMain` takes `bridge`, `settings`, `reader`, `forecasts`, `dateDomain`, `handoffs`, `bannerDoors`, `lifted` (the two lifted values and their setters), `session` (`isAdmin`, `role`, `isDown`, `logout`, `rewind`), `todaysLight` and `loadMapRoute`. `AppScreen` takes the same plus `sessionSlotRef`, a prop of its own because inside a group `react-hooks/refs` fails lint. `AppOverlays` takes `settings`, `reader`, `prompt`, `role`, `rewind`, `onSignOut` and `onDriveTimesRefreshed`. The `mapOffered`, `hasForecastData` and `isAdmin` gates, the `forecastDates` expression and both builder calls move into `AppMain` and still pass `null` or `undefined` exactly as today (this supersedes A9's "stay in `AppInner`"). | `components/app/AppScreen.jsx`, `AppMain.jsx`, `AppOverlays.jsx` | `complexity` 1 → 0 and `max-lines-per-function` 1 → 0 (sum 324 → 322); `App.jsx` leaves the suppressions file | medium | **First**, against `main`, one mutation each: the nine wirings no Vitest suite pins today (§2.1), and `ServedDatesReporter` with two or more dates out of order, a repeated date, and no `upcomingEvents`. Pins: the 13 `App*` suites that render `App.jsx` (`AppHealthRender` among them), `LazyEntry*`, `backDialogs*`, `safeAreas`. Rule 8's asset-list comparison applies. |

**What does not move in track A:**

- provider order;
- the **names** of the shell's props and of the map pane's props;
- `role` never crosses into the shell (comment 1091–1094);
- health is read only through `useHealthIsDown` (`AppHealthRender` asserts that a health tick does not re-render the app
  tree);
- no state moves between `App` and the shell. Lifting `briefingScores` into the pane's own context read would be a
  behaviour change, and it belongs in its own plan.

### 2.1 A10, measured

A prototype of each cut was built on `main` at `a9008dce8` (after A9), linted, and run against the `App*`, `LazyEntry*` and
`backDialogs*` suites (502 of 502 on all three). None was merged. Each cell is counted lines / statements / complexity,
against limits of 80 / 40 / 15.

| cut | `AppInner` | new functions | `App.jsx` counted | rows left |
|---|---|---|---|---|
| `main` | 157 / 25 / 16 | – | 326 | 2 |
| (a) `useShellProps` | **125** / 26 / 5 | `useShellProps` 45 / 5 / 12 | 291 | 1 |
| (b) one `AppScreen` | **88** / 27 / 4 | `AppScreen` **102** / 10 / 13 | 228 | 1, and a new breach |
| **(c) `AppScreen` + `AppMain` + `AppOverlays`** | **73 / 26 / 2** | `AppScreen` 43 / 7 / 2, `AppMain` 62 / 10 / 12, `AppOverlays` 25 / 1 / 3 | **211** | **0** |

**(c) is the step.** It is (b) with the child split where `<main>` begins and the dialogs outside the boundary taken out
too. Without `AppOverlays`, `AppInner` is 84 lines, so all three are needed. No amendment to `code-quality-plan.md` §6 is
needed.

- **(a) fails on its premise.** Only five of the 19 hook calls feed nothing but the shell and the panes:
  `useState(takeMapRoute)`, the `seasonalFeatures` state and its setter callback, the scores setter callback, and
  `useTodaysLight`. The prototype moved the first and the last. Moving the other three would save only a few of the 45
  lines (a) is over by. Nor can the hook sit at the slot of the first of them, because its other inputs are declared below.
- **Hook order:** the 19 hook calls in `AppInner` are the same, in the same order. No layout effect moves and no state
  changes owner.
- **One stated difference.** The shell's prop expressions and the two pane builders are evaluated below
  `PlanErrorBoundary` instead of above it. A throw there would show the boundary's fallback, where today it blanks the
  page. The A10 PR says so. The boundary never resets, and the new children hold no state, so a crash loses nothing more.
- **Props:** a probe compared the shell's 31 props and the map pane's props with `main`'s for Admin, Pro and Lite. Keys,
  `null` against `undefined`, element types and values matched; functions were compared by type only.
- **Unpinned in Vitest today,** found by breaking one wiring at a time (the E2E smoke reaches `onSignOut`,
  `loadMapRoute` and `placesHintDue`): `loadMapRoute`, `onLoadMapRouteHandled`, `placesHintDue`,
  `onDismissPlacesHint`, `onSettlePlacesHint`, `light`, `homeCoords`, the shell's `onSignOut`, and
  `SubRegionSignInPrompt`'s `suppressed` under a rewind.
- **Coverage:** `AppScreen.jsx` was at 70% branches, all in `ServedDatesReporter`, whose gaps `App.jsx`'s average hid.
- **Bundle:** the entry closure grew by 4.3 KB raw and 0.4 KB gzip, mostly PropTypes. `subRegionApi`, which `main`
  already preloads with the entry, merged into it. No lazy chunk moved into the first load.
- **Headroom:** `AppInner` ends 7 lines under the limit. A later prop group added there needs its own cut.
- **Text to reword:** the boundary comment's "this file's `<main>`"; the admin-gate comment's "the role stays here";
  `SettingsDialogHost.jsx` ("`App` renders it only while") and `AppBannerBlock.jsx` ("stay beside it in `App`");
  `platform.md` (`AskWhenLive`); `map-tab.md` ("`App`'s `ServedDatesReporter`" and "`App`'s banner block"); and
  `plan-tab.md` where it says `App` hands a prop to the shell.

---

## 3. `WindowFirstShell.jsx`: the steps (track W)

### 3.1 Order

Hooks land before the JSX that renders their state, cluster by cluster. Lines out are **gross** counted lines moved;
call sites and imports add some back. "Slot" means the line where a hook is called; rule 3 defines what each PR proves
about it.

| step | what moves | destination | gross lines out | risk | characterisation first; pins |
|---|---|---|---|---|---|
| W1 | `openMapBody` (897–975) becomes pure helpers: `focusPlaceName`; `doorFromRequest`, a `FOCUS_DOORS` table on `focus.kind` in the **same first-match order** as today's if/else chain (names, aurora, warning, astro, region, then the place and event fallbacks); `decorateDoor`; and `mapRouteOfOpen` (`routePlaceId`, `routeEventType`). The body keeps every setter call, `openMapDoor`/`closeShellLayers`, `warmStackedChunks()` and the call order. The 7 destructuring defaults (898–900) move into a `withDefaults(request)` helper. | `utils/mapOpenRequest.js` | ~50 | medium (if/else chain becomes a table) | **Seeded old-vs-new equivalence** on the door and route outputs (≥ 20,000 requests across every `focus.kind`, trigger and date shape). **First:** the 906–968 branches that have no direct tests. Pins: `WindowFirstShellMapView` (80), `…MapDoors`, `…MapMotion`, `AppOpenMapTabFromPlan`, `AppAuroraBannerDoor`. Stryker ≥ 95 (weekly shard 5): the table's own mutants are ignored (static, `ignoreStatic`), so each arm is pinned by a direct test of `doorFromRequest`. Commit before running Stryker, because it mutates in place. `complexity` 2 → 1. |
| W2 | Module moves. `propTypes` go to a sibling file. The `lazy()` declarations, `warmAskDock`/`warmAskSheet` and `warmStackedChunks` go to one chunk module that imports the **same** module paths. `shellChunks.js` is imported only by the shell (and later its children), never by a lazy chunk such as `WindowFirstMapPane`, and its cross-reference comment (`WindowFirstMapPane.jsx:300`) is updated. | `components/WindowFirstShell.propTypes.js`, `components/shell/shellChunks.js` | ~70 | low | **First:** `shellChunks.test.js` counting factory calls (the `LazyEntryAsk` gate pattern): `warmStackedChunks` and both Ask warmers import exactly their targets (no test touches them today). Bundle check (rule 8). |
| W3 | Small hooks at their own slots: `usePendingSlow` (376–381), `useScreenReport` (500–506; the 501 → 505 → 506 order is kept inside it), `useLiftToApp` (1246–1255), and `useShellDerivations` (`picksFacts`, `topicIndex`, `planScopeNames`, `planWindowKeys`, `safety`, `outlierKeys`, `age`; memos only). *Amended at build:* `useShellDerivations` is called once at the earliest memo's slot, directly below the `useWindowFirstBriefing()` destructure that supplies every input, rather than at six slots. Memos schedule no effects and keep their order among themselves, and no input is reassigned between the old and new positions, so moving them earlier is equivalent; `age` is a plain call and stays in the shell. | `hooks/` | ~40 | low | Pins: `…Pending`, `App.test` (the two lifts and `onFindOpenChange` are already tested). |
| W4a | The Further ahead feed (507–624, the focus request 672–696, quiet days), as two hooks. `useFavourites` stays in the shell and is passed in, because the sheets read it too. `openFurtherAhead`/`goToPlan` stay as three-line wrappers that call `closeShellLayers`. | `hooks/useFurtherAheadFeed.js` | ~110 | medium | Pins: `…Badge` (26), `…Screen`, `…GlanceTopics`. |
| W4b | This-week children whose state W3 already owns: `ThisWeekBar` (2553–2621), `PlanSafetyNote` (2648–2653, reads `safety`), `PaneStatus` (2716–2736, reads `pendingSlow`; its `role=status` wrapper stays always mounted). | `components/shell/` | ~40 | medium (rendering code; six lenses) | **First:** `window-first-safety` and `this-week-best` (one file each). Pins: `…WeekBest`, `…Pending`, `windowFirstPaneStatusGap`. |
| W5 | Location-sheet indexes: `typesByName`, `sheetGlossIndex`, `sheetLocation`, `slotIndex`, the tide and eclipse indexes, `detailScoreIndex`, `sheetPlanFrom`. Memos only. | `hooks/useLocationSheetIndexes.js` | ~30 | low | Pins: `locationSheetShell` (22), `…Sheet`, `…SheetTideLocked`/`…OutsidePicks` (they assert `LocationFourDaySheet`'s props). |
| W6 | The lens, split so no layout effect moves: an early part at 706–735 (sentinel, `weekNode`) and a late part at 2185–2242 (`conflict`, `applyConflictAction`, `useLensPastWeek` at its own slot after `useDockEdge`, and `useLensReserve`). Then `ShellLensBar` (2509–2534); the sentinel and the bar mount together. | `hooks/useShellLens.js`, `components/shell/ShellLensBar.jsx` | ~50 | medium | **First:** 2187–2188. Pins: `…Sticky` (39), `…LensPastWeek`. |
| W7 | The map view, in three PRs. **(a)** `useMapViewState` at about 475–494 (`mapOpen` is read at 500): `mapView`, `mapMounted`, `mapRoute`, `mapNote`, the render-phase release (493–494, which stays first), `mapOpenRef` and the focus layout effects 834 and 1020 **in that order**, and `screenHeadingNode`/`screenFocusNode`. No layout effect exists above 834, so 834 → 1020 → 1057 holds. The Operations focus effect (1057) and `menuBtnRef` stay in the shell, after it. **(b)** `useMapDoors` at 882: `openMap`/`openMapBody`/`closeMap`/`closeMapAnimated`, `mapDoorsRef`, `showOnMap` (its lazy-initialiser workaround verbatim) and `registerOpenMap` (the refresh at 1000 before the register at 1084; 1084 moving ahead of 1072/1075 is harmless because App's two registrations write independent refs). **(c)** Two hooks: the map-list door's ref refresh at 1450 (the guard `tryOpenMapList` stays in the shell), and the load-time `#map` route at 1895, which carries the `exhaustive-deps` disable at 1916. The map base layer's `useBackLayer` call stays at its slot (1226); the hook returns its options. | `hooks/` | ~200 | high | **First:** a test pinning the map view, a location sheet over it, and Back. Pins: `…MapView` (80), `…MapMotion`, `…MapList`, `AppAurora*`, `backDialogsPlan`, `App.test`. |
| W8 | The map header JSX: `MapScreenFind`, `MapScreenOrigin`, `MapScreenOriginFact` (2795–2861). `MapScreen`'s latched mount stays in the shell. The children take `openFind` under that name, which W10 and W11 keep (`askFields` is the sibling `ask=` prop of `<MapScreen>`, not part of these nodes, and stays inline until W10). | `components/shell/` | ~62 | medium | **First:** `map-screen-origin-home`. Pins: `…MapView`, `…Masthead` (phone arm via a mocked `useIsMobile`), `…Screen`. |
| W9 | Ask. **First a util** of the pure entry derivations: `askEntry` (1305–1312), `askDocked`/`askDockEntry` (1315–1317), `askEntryKind`/`askUpsellOpen` (1392–1393). Then behaviour hooks that take `[value, setter]` pairs for the close-list states (§3.2). Each hook is split wherever an inventory layout effect or listener lies between its first slot and its last effect. *Amended at build:* delivered in three PRs, as W7 was: **W9a** = the util plus (a), **W9b** = (b), **W9c** = (c). **(a)** `useAskUpsell` at 1394: the render-phase adjustment at 1394, the pointerdown and focusin listeners, and the 1587 focus repair. Nothing in the inventory lies between them. Its passive listeners move ahead of 1419 and 1450, and the PR says why that is harmless (independent registrations). The upsell handlers (`closeAskUpsell` 1517, `toggleAskUpsell`) stay in the shell, because they call `askRestoreFallback` (1506). **(b)** `useAskSheet` at 1323 (the 1323/1327/1328 adjustments, `askSheetLoaded`, `openAskSheet`/`closeAskSheet`, returning `askSheetShown`) and a separate `useAppInertWhile` at 1772. **(c)** `useAskDock` at 1332 holds `askDockOpen` (**not** on the close list) and the 1332 adjustment. It computes `guideDockShown`/`askDockShown`, calls `useAskPlaceSlotOffer` inside itself at its relative slot (state hooks only), and holds the dock adjustment 1354–1360. `closeAskDock` and `openAskDock` stay in the shell. They read `askRestoreFallback` (1506), which a 1332 hook cannot take without a TDZ crash. A separate `useAskSlashKey` at 2145 holds the `/` listener and is the only reader of `askKeyRefused`. `dockedRow` keeps its name and stays a shell-level `const` (`askDockCss.test.js:104` matches `style={dockedRow ? …`). | `utils/askEntry.js`, `hooks/` | ~150 | high | **First:** 1404, 1407, 1724, 1779–1783. For W9b also a live pin of `openAskSheet`'s foreign-dialog guard: today's test (`AskShellDialogs.test.jsx:103`) asserts the lazy sheet's absence synchronously, so deleting the guard fails nothing (that test is being corrected in a separate test-only PR). Pins: the Ask suites (`AskShellEntry` 79, `AskShellDock` 51 incl. 619/651 "dock stays open", `AskUpsell` 28, `AskShellPlan` 27, `AskLocked` 23, `AskShellKey` 22…), `backDialogsAsk`, `LazyEntryAsk`. Stryker on `utils/askEntry.js` ≥ 96 (weekly shard 1). |
| W10 | The Ask JSX in **today's DOM order**, as four children: `ShellAskFields` (2268–2318, rendered where they are today: the masthead and the map header), `ShellAskDocks` (dock and guide dock, 2876–2907), `ShellAskBar` (bar and bar upsell, 2911–2937), and `ShellAskSheet` (2941–2955; load latch unchanged). Each lazy keeps its own `ChunkErrorBoundary`/`Suspense`, and the `askLocked ? undefined : warm*` gates are kept. | `components/shell/` | ~110 | medium | Pins: as W9, plus `askDockCss`. |
| W11a | Find: `useFindState` at 391, **before** `useAreaFind` (399), which reads `searchSeed`. It is a state-only hook (§3.2). `useFindKeys` at 1986–2025 holds the ⌘K listener, `onFindOpenChange`, and focus-after-close with its disable re-placed. Then the pick handlers. | `hooks/` | ~70 | high | Pins: `…Find` (48), `AskShellPlan`. |
| W11b | The sheet layers and the location-sheet handoff. `useSheetLayers` at 746 is state-only: it holds `sheetKey`/`sheetScope`, plus `sheetSpot`/`sheetWindowKey` (no reader between 455 and 746) and `openSheetLayer` (776). `areaSheet` stays at 397 with the shell, because `useAreaFind` reads it at 399. `useLocationSheetHandoff` sits at 1129: `closeShellLayers()` and `setSheetSpot` stay in **one effect body** (1129–1171, with the `set-state-in-effect` disable at 1143 re-placed), never split across two effects or across an effect and a handler. The `useBackLayer` calls for sheet card, spot, area and search stay at their slots (1218–1220, 1233). | `hooks/` | ~60 | high | **First:** Back with two layers (the area sheet with a location sheet over it: one Back closes only the top; `go(-2)` behaviour per `plan-tab.md`). Pins: `…LocationSheetHandoff` (10), `backDialogsPlan`, `backDialogsPlanCold`. |
| W12 | The dialogs JSX: `ShellSpotList`, `ShellFind`, `ShellAreaSheet` and `ShellLocationSheet`, rendered in today's order (spot list → Find → area → location; the area sheet stacks under the location sheet at equal `z-50`) with today's keys (`sheetCard.key`, `searchSeed`, `areaSheet.id`, `sheetSpot.id ?? name`). Each lazy keeps its own `Suspense fallback={null}`, and the two-deep guards (`stacked`, `escapeEnabled`) move verbatim. | `components/shell/` | ~118 | medium | Pins: `…Sheet`, `locationSheetShell`, `…Find`, `backDialogsPlan(Cold)`. |
| W13 | The masthead: `ShellMasthead` (band 2397–2486, both arms) and the menu element (2327–2351, which carries `onWarmSettings`). `mastMenuOpen` and `menuBtnRef` stay in the shell and are passed in (the close list, the Operations focus return, and the guide, postcode and tick-line fallbacks use them). The three `WRAP_MAX_WIDTH` wrappers stay in the shell. | `components/shell/ShellMasthead.jsx` | ~70 | medium | **First:** 2484. Pins: `…Masthead` (40), `AppSettingsRoutes`, `GuideShell`, `askDockCss`. |
| W-final | The cut that brings `WindowFirstShell` under 80 / 40 / 15 and the file under 500. It is written into this table in a docs-only PR after W13 merges, from a measured prototype (§1), and is expected to span several PRs. The candidates, all needed in some form, given the measured floor (§0.2): **(1)** the 21 signature defaults move into two or more `withShellDefaults*` helpers of at most 14 defaults each. A plain `{ ...DEFAULTS, ...props }` is **not** equivalent: App passes explicit `undefined` (`App.jsx:1035, 1053, 1101`), and a destructuring default replaces `undefined` where a spread keeps it. The helpers test `=== undefined`. **(2)** `useBackLayer` calls and the render-phase edges (813–824) move into custom hooks called at today's slots, ties unchanged (§3.2 allows this). **(3)** `useShellLayerState()`, called at 391, above the first reader of any close-list state (`useAreaFind` at 399). **(4)** One or more layout children taking grouped prop objects; a single `ShellLayout` holding the ~150+ counted lines of JSX left after W13 would itself break 80, so it splits. | — | — | high | — |

**`max-lines` for the shell:** the gross lines out sum to about 1,042 through W11 and about 1,230 through W13. With
100–200 counted lines added back for call sites and imports, the file is at roughly 520–620 after W13. The forecast for
clearing it is **W-final, possibly W13**, and that PR prunes it.

### 3.2 What stays in the shell, and why

- **`closeShellLayers` is unchanged.** It is the one list of the shell's dialogs (`CLAUDE.md`, "Dialogs"):
  - It closes the sheet card, spot, area, search, Ask sheet, Ask upsell and the ☰ menu.
  - It deliberately does **not** close the map view or the Ask dock (421–424, 1461).
  - It is defined at 646 and first called during render on the settings edge (814–817) and the Operations edge
    (821–824), so every setter it calls must exist before 814.

  The nine states it writes are `sheetKey`, `sheetScope`, `sheetSpot`, `sheetWindowKey`, `searchSeed`, `areaSheet`,
  `askSheetOpen`, `askUpsellFor` and `mastMenuOpen`. Each is owned either by the shell's own `useState` or by a
  **state-only hook** (`useState`/`useCallback`, no effects) called above that state's first reader. Behaviour hooks
  (those with effects) receive `[value, setter]` pairs. No hook hands the list a `release()`.
- **The six `useBackLayer` calls keep today's source order and slots:** sheet card 1218, spot 1219, area 1220, map 1226
  (`#map/...` url, `activationGated`), search 1233, Ask sheet 1419.
  - They are called from the shell body or from a custom hook called at the same slot, never from an extracted child
    component. That is equivalent: the call stays in the shell's own hook list, in the same position.
  - The Back stack is ordered by when each layer opens. Source order only breaks ties within one commit, and keeping
    the order keeps those ties.
  - `useBackLayer` keeps its options in refs (`useBackLayer.js:43, 50, 86`), so returning the map layer's options from
    a hook is safe for identity.
- **The render-phase edges** (493–494, 813–824, 1323, 1327–1328, 1332, 1354–1360, 1394) keep their relative order. An
  edge may move into a hook called at its slot.
- **The ordering inventory.** Every PR that adds a hook states it before and after (rule 3).
  - **Layout effects:** their relative order never changes. Shell 834 → 1020 → 1057 → `useDockEdge` (1364) → 1587 → 1772 →
    `useLensPastWeek` (105, 134); App 346.
    - 1587 calls `screenFocusNode`, which reads `mapOpenRef` (834).
    - 1020 tests `from.closest('[inert]')`, so its order against 1772 decides where focus lands.
  - **Ordered passive pairs:** 501 → 505 → 506; 1000 → 1084; 1072 → 1075; the six `useBackLayer` calls.
  - **Document listeners:**
    - the shell's own four: 1563 pointerdown capture, 1578 focusin, 2004 ⌘K keydown, 2161 `/` keydown;
    - `useLensPastWeek`'s focusin (`useLensPastWeek.js:97`);
    - the map layer's activation-gated capture listeners for `click`, `keyup` and `keydown` (`useBackLayer.js:61,
      73–77`).
  - **Render-phase adjustments:** in the order listed above.

  A passive effect may change position only if the PR says why its order against this list does not matter. A layout
  effect never changes position. A hook that would carry an effect past an inventory item is split, one part at each
  slot (W6, W7c, W9b, W9c).
- **The cross-cluster guards** move verbatim with their code or stay here. These are `stackedOverLayer`,
  `modalOpenOverLayer`, `tryOpenMapList`, and the other `MAX_LAYER_DEPTH` refusals: `openFind` 1983, the Find key 1998,
  `onSearchRegion` 2697, the tick line 2479, the scrim 2786, `escapeEnabled` 2979/3132 and `stacked` 2995/3068.
- **"Close every layer, then open the sheet" stays in one place:** in the handler `askOpenInPlan`, and in the single
  effect body of the location-sheet handoff (1129–1171).
- **The three `WRAP_MAX_WIDTH` wrappers and `dockedRow` stay** (`askDockCss.test.js:104–105` reads the source text).
- **`MapScreen` stays rendered inside the shell root, never portalled.** In the words of the comment at 2774–2776: "so
  `foreignDialogOpen` keeps seeing the dialogs *outside* the shell, and Ask, `/` and ⌘K keep working".
- **`useIsMobile` is read once, in the shell,** and passed to children as `isMobile`.

---

## 4. Rules every step follows (on top of `code-quality-plan.md` §3)

1. **Pure refactor.** No change to behaviour, copy, CSS, `data-testid`s, ARIA, DOM order, keys, wire calls, or the prop
   names of `WindowFirstShell`, `WindowFirstMapPane`, `LocationFourDaySheet` and every other mocked child. A bug found
   on the way is written up and fixed in its own PR.
2. **Existing tests pass unchanged.**
   - The planner's check: `git diff --diff-filter=DR --name-only origin/main -- frontend/src/test` prints nothing, and
     for every file `git diff --diff-filter=M --name-only` lists, `git diff origin/main -- <file> | grep -c '^-[^-]'`
     prints 0. New test files are allowed, and so are new tests appended to an existing test file when no existing
     line changes (amended 2026-12-21: A1 #2245 and A2 appended to `AppOpenMapTabFromPlan.test.jsx` because only its
     harness reaches the props they test, and a near-copy of that harness in a new file is the duplication SonarCloud
     fails). This also covers the E2E specs and the controls allowlist.
   - Source pins (`askDockCss`, `safeAreas`) are honoured by keeping the pinned text, not by editing the test.
   - Stale comments in tests that name moved internals are listed for one docs-only follow-up, not edited in a step.
3. **Order is preserved by an explicit table, not a slogan.** Each PR that adds a hook includes:
   - a slot table: the line each new hook is called at, its inputs, and proof that every input is initialised above
     that line (a binding read before its declaration is a TDZ crash on every render);
   - the §3.2 ordering inventory, before and after.
4. **Identity is preserved.**
   - A handler that is re-created every render today stays that way. A `useCallback` keeps its deps. No new
     memoisation.
   - **Never put a hook's returned object in a deps array.** `exhaustive-deps` would ask for it, and the ⌘K and `/`
     listeners would then re-subscribe every commit. A hook's result object may be passed whole to another hook, a
     builder or a child, which destructures it before any deps array.
   - Ref-forwarding patterns (`mapDoorsRef`, `closeOwnDialogs`, `openMapListRef`, `onScreenChangeRef`,
     `showOnMapStable`) move verbatim with their comments.
   - `react-hooks/*` disables (shell 1143, 1170, 1916, 2024; App 145, 153) are **re-placed and re-checked**, not
     copied. After a move a disable can become unused (a warning, which `--max-warnings 0` fails), and a different
     line can need one. The PR lists each disable before and after.
5. **Characterisation first** where named, written against `main`. Each new test gets one mutation that turns it red,
   made in a separate worktree or with a `cp` backup, never with `git checkout`/`git restore`.
6. **New files are clean and covered.**
   - Each new file has its own test file (`renderHook` for hooks). A propTypes-only module is the exception: it is
     covered through import, like `components/map/windowControlPropTypes.js`.
   - Each new file meets the per-file 95/90 floor and the 90% changed-lines check.
   - The known holes named per step are closed in that step, and the host file's own floor is re-read after each step
     (A3).
7. **Mocks and spies keep working.**
   - New files import the same module paths the suites mock: `api/*.js`, `useIsMobile.js`, `GuideContext.jsx`,
     `WindowFirstBriefingContext.jsx` and the lazy children.
   - They import context hooks **by name and call them directly**. 55 sites spy on
     `briefingContext.useWindowFirstBriefing` through the module namespace, and an alias at module scope or a barrel
     escapes the spy.
   - Nothing re-implements a fetch.
8. **Bundles.** Every step runs `npm run build` and `npm run check:entry`.
   - **Steps that touch a lazy declaration or a warmer** (A6, A9, W2, W10, W12, W13) also compare the hash-stripped
     asset list and the entry closure before and after. CI's "Entry closure" step only guards Leaflet, the
     `geo`/`heatField` chunks, AuthPages and precache. AskDock, AskSheet, PlanSearch, AreaSheet, LocationFourDaySheet,
     ManageView and UserSettingsModal could therefore slip into the first load with CI green.
   - Every `lazy()` is declared once at module scope with its shared loader (`loadSettingsModal`, `loadMapChunk`,
     `loadAsk*`).
   - No new file statically imports a lazy target.
   - Lazy boundaries (`Suspense`, `ChunkErrorBoundary`) and mount conditions stay exactly as they are.
9. **jscpd** stays under the 0.5% ceiling (0.40% today, about 130 lines of headroom). Children take grouped prop objects
   rather than re-spelling long prop lists.
10. **Gates:** the frontend's five commands, `npm run test:e2e:smoke`, rule 8, and Stryker on each new file with an
    explicit `--mutate` list. Equivalent survivors are listed in the PR. Commit before running Stryker, because it
    edits in place. New hooks and components fall outside the weekly Stryker scope (`src/utils/*.js`), so their runs
    are per-PR only. New utils join the weekly shard that their name falls in, at that shard's floor.
11. **Review, sized to risk, per `code-quality-plan.md` §3.5.**
    - **Two lenses** (runtime equivalence, test quality) for the move-only and memo-only steps that move no rendering
      or interaction code: A5, W2, W3 and W5.
    - **The UI cadence in `dev-and-testing.md`** (about six prosecutor lenses, a refuter per charge, and a synthesis)
      for every other step, including A1 and W1 (rewrites) and A2 and W4b (rendering code).
    - Reviewers are given §3.2 and never write.
    - The phone arm is checked through the suites that mock `useIsMobile` (`WindowFirstShellMasthead`,
      `…LensPastWeek`, `AskPeekPlanChain`).
    - Steps that move rendering code also get a browser check against the local backend at desktop width and at
      390px, per `CLAUDE.md` "UI Work". The PR says which claims were seen and which were only tested.
12. **Parallel tracks.** `CLAUDE.md` step 7 runs a multi-phase plan one phase at a time.
    - This plan departs from that in one way: tracks A and W may each have one step in flight at once. The precedent
      is `code-quality-plan.md` §5 (4b "can run in parallel with Phase 2"). The two tracks touch different files, and
      no step renames a boundary prop.
    - Within a track, steps stay strictly sequential.
    - Never in flight together: A8 with W1 or W7 (the same door path and pins); A9 with W7 (the `!= null` pane
      contract; `AppOpenMapTabFromPlan`, `AppAuroraOnlyTab`, `App.test.jsx:917–934`).
    - Of two parallel PRs, the later one to merge rebases its §9 row.
    - The owner sees this departure in the plan PR's body.
13. **Docs move with code.**
    - A step that moves a function named in `docs/engineering/reference/*.md` (`plan-tab.md` "Back", `map-tab.md`,
      `ask-photocast.md`) updates that doc in the same PR.
    - Each PR adds its `changelog.d/` entry and its row in §9.
    - That row records, from `npx eslint` output after the step, the file's counted lines and the function's counted
      lines, statements and complexity. This gives A10 and W-final their measured starting points.
14. **Prompt regression:** not run, and nothing to add. The `changes` job (`scripts/prompt-regression-paths.sh`) sets
    neither `sky=` nor `ask=` for a frontend-only diff, so the `run-prompt-regression` label would be a no-op. These
    moves reach no prompt or tool result.

---

## 5. Risks

| risk | where | mitigation |
|---|---|---|
| A render-phase edge reaches a setter not yet defined (temporal dead zone) | W7, W9, W11 | §3.2: the close list's nine states are owned above their first reader; no `release()`. Rule 3's slot table proves every input is initialised above its hook. |
| A hook is handed a binding declared after its slot (a TDZ crash on every render) | W9, W11, W-final | Rule 3. W9 keeps `closeAskDock`, `openAskDock` and the upsell handlers in the shell; `askKeyRefused` is read only at 2145. |
| Layout effects reorder and focus lands elsewhere | W6, W7, W9 | §3.2 inventory; hooks split wherever an inventory item lies between their slots (W6, W7c, W9b, W9c). |
| The Ask dock starts closing on routes | W9 | §3.2: not on the list; `AskShellDock` 619/651 pin it. |
| A Back layer registers in a different tie order | W7, W11b, W-final | Calls keep their slots (in the shell or in hooks at the same slot); new multi-layer Back tests first; E2E `smoke/back.spec.js`. |
| The handoff's close-then-open splits across two effects or an effect and a handler | W11b | One effect body at 1129; `…LocationSheetHandoff` pins the result. |
| Handler identity changes and a child effect re-fires | A8, W7, W9 | Rule 4. |
| A lazy chunk moves into the first load with CI green | A6, A9, W2, W10, W12, W13 | Rule 8's asset-list and entry-closure comparison. |
| A table rewrite changes first-match order | A1, W1 | Seeded old-vs-new equivalence in the PR body. |
| Signature defaults stop replacing an explicit `undefined` | W-final | `=== undefined` helpers, never a spread; App's explicit `undefined` props pinned. |
| A moved disable or import breaks lint or a mock | all | Rules 4 and 7; any edit to an existing test stops the PR. |
| `AuthGate` loses `RegisterPage`'s step state | A3 | Same element type at the same position; `App.test` ~1971. |
| A function cannot reach its limits without worse code | A10, W-final | Measured prototype in a docs-only PR; any §6 amendment goes to the owner there, before a build (§1). |

---

## 6. After the series

Both files are at zero rows. `scripts/quality/hotspots.py` is re-run and its top five are appended to
`code-quality-plan.md`'s log (that plan's §6). The next tightening step (§6 there) applies to these files like any
other.

---

## 7. Review lenses

- **Draft 1:** six lenses (hook order and React semantics; dialogs, Back and focus; test contract; lint and coverage;
  bundle and lazy loading; sequencing and scope).
- **Draft 2:** two lenses (hook order with dialogs; sequencing and scope with lint), each checking the round-1 answers
  and measuring with ESLint.
- **The A10 and W-final docs PRs** each get the two round-2 lenses again, run against their prototype numbers.

---

## 8. Review charges and where they are answered

### 8.1 Draft 1 (about 60 charges, 5 blocking)

Charges found by more than one lens were taken as corroborated. Single-lens charges were checked against the code
before folding in.

| charge | answer |
|---|---|
| Hooks H1 / Dialogs D2 (blocking): a `release()` per hook cannot be called by `closeShellLayers` without a TDZ crash or an effect reorder | §3.2 first bullet; W9; §5 |
| H2 / D1 (blocking): `useAskDock` would put the dock on the close list | §3.2; W9 (c) |
| Scope S1 (blocking): 5 → 3 contradicts §6's "done" | §1 (both files to 0; owner amendment only with measured numbers) |
| Lint L1 / S2 (blocking): App 6 → 0 unreachable with A1–A9 | A10 (restated in draft 3, R2-1) |
| S3 / L4: lines out are gross; `max-lines` forecast wrong | §3.1 note; rule 13 (measured counts) |
| S4: children before their hooks | §3.1 order; W4 split; W8 note |
| S5 / H4 / D3: rule 3 unworkable; no ordering inventory | rule 3; §3.2 inventory; A6 slot; W6 split |
| S6 / L7 / L8: A1 and W1 are rewrites, not moves | risk column; seeded equivalence; `optionalHandoffFields`, `withDefaults`; rule 11 |
| S7 / T3 / B6 / L2: pane slots as components change `null` | A9 element builders; ternaries stay; `mapOffered` reuse |
| S8, S9, S10, S11, S12 | rules 12, 11; header and §9; §6 (`hotspots.py`); A1/W1 Stryker; rule 14 |
| Bundle B1–B8 | rule 8; A6/A7 harness; W2 test and import rule; W10 order; A9 builders |
| Tests T1–T10 | A2 (`safeAreas`); W9 (`dockedRow`); rule 7 (spies); W2 (warmers); A6/A7 harness; §0.2 counts; rule 11 (suites, browser check); track A health note; rules 2 and 5 |
| Dialogs D3–D11 | §3.2 inventory; W13 (menu state stays); W7/W11b Back tests; A2 `hidden`; guards; Back wording; listeners; portal reason (quoted); `isMobile` prop |
| Hooks H3, H5–H8 | rule 4 (disables re-placed); §3.2; §0.2; W7 names 834/1020/1057 |
| Lint L3, L5, L6, L9–L12 | A3 first tests; forecasts and pruning; rule 4; §1 six rules; rule 9; rule 10; per-step holes |

### 8.2 Draft 2 (26 charges, 3 blocking)

| charge | answer |
|---|---|
| R2-1 (blocking): A10 cannot get `AppInner` under 80; rule 4 forbids grouped inputs | rule 4 narrowed to deps arrays; A9 builders take grouped inputs; A10 restated as (a) `useShellProps` calling the hooks or (b) `AppScreen`, chosen from a measured prototype |
| R2-2 (blocking): the shell's pinned residue measures complexity 36 (signature 22), statements 65–70 | §0.2 pinned floor; §1 precedent corrected; W-final names the signature helpers (`=== undefined`), hooks for `useBackLayer` and edges at their slots, `useShellLayerState` at 391, split layout children; §3.2 allows them; rated high |
| R2-H1 (blocking): W9 (b) and (c) reorder a layout effect and a listener | W9 split: `useAppInertWhile` at 1772, `useAskSlashKey` at 2145; §3.2 split rule |
| R2-H2: W9 (c) and (a) would read `askRestoreFallback`/`askKeyRefused` before their declaration | W9: `closeAskDock`/`openAskDock` and the upsell handlers stay in the shell; `useAskPlaceSlotOffer` inside `useAskDock`; rule 3 TDZ proof |
| R2-3 / R2-H4: W11 moves close-list state | §3.2 allows state-only hooks above the first reader; W11a/b slots (391 before 399; 746) |
| R2-H3: A6's ordering claim false | A6 ordering note |
| R2-4: rule 11 two-lens list | rule 11 per `code-quality-plan.md` §3.5 |
| R2-5: rule 12 vs CLAUDE.md step 7; exclusions; log rebase | rule 12 |
| R2-6: `max-lines` forecast; measured counts | §3.1 note; rule 13 |
| R2-7: W11 two clusters | W11a / W11b |
| R2-8: stop-and-amend fires late | §1 docs-only prototype PRs; §5 last row |
| R2-9: W4 two clusters; W8 before its owners | W4a / W4b; W8 names note |
| R2-10: A10 forecast late | §1; A8/A9/A10 rows |
| R2-11: rule 8 misses W13 | rule 8 |
| R2-12: `askEntry.js` shard 1 at 96 | W9 row; rule 10 |
| R2-13: W1 Stryker wording | W1 row |
| R2-14: propTypes test | rule 6 |
| R2-15: rule 14 cites the mechanism | rule 14 |
| R2-16: browser check, `hotspots.py`, inventory scope | rule 11; §6; §3.2 ("every PR that adds a hook") |
| R2-H5: `useShellLayerState` slot | W-final (3) |
| R2-H6: W7 (c) two slots | W7 (c) |
| R2-H7: inventory gaps | §3.2 (1450 → 1451 dropped; two more listeners) |
| R2-H8: handoff is an effect body | §3.2; W11b; §5 |
| R2-H9: W9 util range | W9 names the pure parts |
| R2-H10: `MapScreen` reason inverted | §3.2 quotes the comment |

---

## 9. Phase log

Each row records the step's measured counts after it lands (rule 13).

| step | branch | PR | date | file counted | function counted / statements / complexity | notes |
|---|---|---|---|---|---|---|
| plan | `docs/shell-app-split-plan` | — | 2026-12-15 | App 609; shell 1,647 | `AppInner` 408 / 71 / 45; shell 1,495 / 227 / 248 | Drafts 1–3; six-lens review of draft 1, two-lens review of draft 2. |
| W1 | `refactor/shell-map-open-request` | #2237 | 2026-12-15 | shell 1,608 | `WindowFirstShell` 1,453 / 227 / 248; `openMapBody` now under every limit | `utils/mapOpenRequest.js`; `complexity` rows for the file 2 → 1; suppression sum 338 → 337. `openMapBody` lines / statements / complexity: 68 / 25 / 60 before, 26 / 13 / 11 after. |
| A1 | `refactor/app-map-handoff` | #2245 | 2026-12-15 | App 586 | `AppInner` 384 / 71 / 45; new `mapHandoff.js` 33 lines (`inPlaceMapHandoff` 9 / 1 / 3, `optionalHandoffFields` 12 / 1 / 11, `planMapHandoff` 12 / 1 / 5) | App.jsx `complexity` 2 → 1; frontend sum 334 → 333. The `openMapTabFromPlan` arrow is now 18 / 6 / 5. |
| W2 | `refactor/shell-chunks-proptypes` | #2316 | 2026-12-21 | shell 1,581 | `WindowFirstShell` 1,484 / 234 / 253 (unchanged: no function body moved); new `shellChunks.js` 16 lines (`warmStackedChunks` 5 / 3 / 1, `warmAskDock` and `warmAskSheet` 1 / 1 / 1 each); new `WindowFirstShell.propTypes.js` 49 lines | Shell file 1,639 → 1,581 on the main this step branched from (main had moved since W1: 1,608 → 1,639). No suppression row changes; frontend sum 327 before and after. Hash-stripped asset list and entry closure identical to main. |
| A2 | `refactor/app-footer-banner` | #2317 | 2026-12-21 | App 548 | `AppInner` 345 / 69 / 45; new `AppFooter.jsx` 34 lines (`AppFooter` 28 / 1 / 1), `BackendDownBanner.jsx` 14 lines (`BackendDownBanner` 13 / 1 / 1) | No suppression row changes (frontend sum 327 on main). `AppInner` 378 → 345 lines, statements and complexity unchanged. |
| W3 | `refactor/shell-small-hooks` | #2319 | 2026-12-21 | shell 1,558 | `WindowFirstShell` 1,460 / 224 / 251; new `usePendingSlow.js`, `useScreenReport.js`, `useLiftToApp.js` and `useShellDerivations.js` (`usePendingSlow` 9 / 3 / 1, `useScreenReport` 6 / 4 / 1, `useLiftToApp` 10 / 2 / 1, `useShellDerivations` 25 / 7 / 3) | Shell file 1,581 → 1,558 on the main this step branched from. No suppression row changes; frontend sum 327 before and after. `age` is a plain call, not a memo, and `topicIndex` is read only by `safety`, so `age` stays in the shell and the shell no longer destructures `topicIndex`. |
| A3 | `refactor/auth-link-tokens` | #2320 | 2026-12-21 | App 532 | `AuthGate` 66 / 17 / 10 (was 81 lines); new `useAuthLinkTokens.js` 24 lines (`useAuthLinkTokens` 21 / 6 / 1) | App.jsx `max-lines-per-function` 2 → 1; frontend sum 327 → 326 on main as of this change. The plan's "four token states" is three on main (`resetToken`, `verifyToken`, `inviteToken`). Both `react-hooks/set-state-in-effect` disables moved with their effects and each is still needed. |
| A4 | `refactor/shell-bridge` | #2321 | 2026-12-21 | App 518 | `AppInner` 329 / 62 / 45 (was 345 / 69 / 45); new `useShellBridge.js` 20 lines (`useShellBridge` 19 / 8 / 1) and `useSessionBannerOffset.js` 18 lines (`useSessionBannerOffset` 17 / 3 / 1) | No suppression row changes; frontend sum 326 before and after on main as of this change. The bridge's pieces sat at two slots (state at 298, refs and callbacks at 596); they are gathered at the first, which is equivalent because nothing between reads them and a ref or an empty-deps `useCallback` schedules no effect. The banner-offset layout effect stays the first effect of `AppInner`, called right after the bridge. |
| W4a | `refactor/further-ahead-feed` | #2322 | 2026-12-21 | shell 1,499 | `WindowFirstShell` 1,408 / 210 / 243; new `useFurtherAheadFeed.js` 62 lines (`useFurtherAheadFeed` 53 / 12 / 9) and `useFurtherAheadShellState.js` 43 lines (`useFurtherAheadShellState` 38 / 8 / 1) | Shell file 1,558 → 1,499 on the main this step branched from. No suppression row changes (frontend sum 326 on main as of this change). The plan named one hook; it is two, split by what the code is (the feed and its derivations, against the screen's own state: focus request, quiet days, the scroll back to This week). `useFavourites` is read just above the feed hook and passed in; both hooks are called at one slot, where `useWarnings` sat, and no effect-bearing hook moved relative to another. The feed's `useComingUpFeed` and `useListedFeed` calls keep their order. |
| A5 | `refactor/postcode-prompt` | #2337 | 2026-12-21 | App 500 | `AppInner` 312 / 55 / 37 (was 329 / 62 / 45); new `usePostcodePrompt.js` 28 lines (`usePostcodePrompt` 25 / 9 / 9) | App.jsx `max-lines` 1 → 0; frontend sum 326 → 325 on main as of this change. The plan's lines 438–462 are now 356–397 on main (the block's doc comment opens at 356). The prompt moved whole, `useModalPresent` call included, at its own slot right after `useReaderSettings`; the hook takes one options object (six inputs). *Amended at build:* App.jsx is now exactly at `max-lines` 500 counted lines, so A6 (and any later step that adds a counted line to it) must remove lines before it adds, or the suppression row returns. The latch stays a render-phase adjustment in the hook body. Its new test pins one commit with two body runs when eligible at mount, which an effect-based latch (two commits) would break. |
| W4b | `refactor/this-week-children` | #2338 | 2026-12-21 | shell 1,417 | `WindowFirstShell` 1,326 / 210 / 228; new `ThisWeekBar.jsx` 97 lines (`ThisWeekBar` 74 / 1 / 9), `PlanSafetyNote.jsx` 18 lines (`PlanSafetyNote` 10 / 1 / 3) and `PaneStatus.jsx` 31 lines (`PaneStatus` 24 / 1 / 6) | Shell file 1,499 → 1,417 on the main this step branched from. No suppression row changes (frontend sum 325 before and after on main as of this change). `PaneStatus` renders its `role=status` wrapper itself, so the wrapper exists from the first render whatever the state; it takes `loading`, `empty` (the shell's `paneItems.length === 0`) and `pendingSlow`. The bar carries no ref (the lens reserve finds it by `.wf-sec-bar-week`, the heading is found by id), so nothing is passed through. |
| A6 | `refactor/settings-dialog` | #2340 | 2026-12-21 | App 473 | `AppInner` 286 / 47 / 36 (was 312 / 55 / 37); new `useSettingsDialog.js` 41 lines (`useSettingsDialog` 39 / 13 / 2) and `SettingsDialogHost.jsx` 43 lines (`SettingsDialogHost` 26 / 1 / 1) | No suppression row changes (frontend sum 325 on main as of this change): `AppInner` still holds its three rows. The plan's lines 376 (the call), 501 and 1134–1162 (the dialog JSX) were 311 (the warm effect), none and 935–963 on the main this step branched from. *Amended at build:* the plan's `colourSaveQueue` and its effect no longer exist in `App.jsx` (the map colour setting ended in #2254, and the only save queue left, the tide mode's, lives in `useReaderSettings`), so only the warm effect moved and there is no colour-save ordering note: the warm effect keeps its slot right after `useAfterFirstPaint`, so no passive effect changes position. The state slots `showSettings` (was 279), `settingsFocus` (335) and `settingsReturnFocus` (379) now sit at the hook's call, and `subRegionsVersion`/`handleSubRegionsSaved` (302) move down past `useAfterFirstPaint`; none is read above the call. The hook also returns three non-memoised door handlers (`openSettings`, `openPostcodeSettings`, `openHomeSettings`), the old inline arrows, so `App` no longer touches a setter. |
| W5 | `refactor/location-sheet-indexes` | #2341 | 2026-12-21 | shell 1,392 | `WindowFirstShell` 1,307 / 202 / 222; new `useLocationSheetIndexes.js` 46 lines (`useLocationSheetIndexes` 39 / 10 / 7) | Shell file 1,417 → 1,392 on the main this step branched from. No suppression row changes (frontend sum 325 before and after on main as of this change). The eight memos sat at three ranges (908–926, 1503–1542 and 1625); the hook is called at the earliest (`typesByName`), every input (`locations`, `sheetSpot`, `briefing`, `searchSeed`, `areaSheet`, `favouritesState`, `scoreRows`, `regions`, `origin`) being declared above it and never reassigned. `watchlistShown`, a plain expression read only by `detailScoreIndex`, moved into the hook beside it and stays plain (the hook takes `favouritesState`). The row's "tide and eclipse indexes" are `sheetTideAlignmentIndex` and `sheetEclipseIndex`. |
| A7 | `refactor/map-date-domain` | #2343 | 2026-12-21 | App 426 | `AppInner` 244 / 29 / 27 (was 286 / 47 / 36); new `useMapDateDomain.js` 60 lines (`useMapDateDomain` 52 / 20 / 10) | App.jsx `max-statements` row 1 → 0 (`AppInner` is under 40 statements; `complexity` and `max-lines-per-function` rows stay); frontend sum 325 → 324 on main as of this change. One hook, not two (20 statements). The plan's `578–582` was 410–423 on the main this step branched from. The whole domain was one contiguous run (`selectedDate` through `effectiveDate`), so the hook is called at `selectedDate`'s slot and no effect moved relative to another; the preload effect is the only passive effect in the run. `sortedLocations`, `lastPlanDate`, `servedDates`' value, `selectedDate*` and `auroraStatus` are internal to the hook; it returns the writer, the `servedDates` setter and the values App reads. `mapOffered` is returned though App reads nothing from it yet (A9 does). No `react-hooks` disable existed in the moved code. |
| W6 | `refactor/shell-lens` | #2344 | 2026-12-21 | shell 1,350 | `WindowFirstShell` 1,269 / 196 / 206; new `useShellLens.js` 9 lines (`useShellLens` 7 / 3 / 1), `useShellLensPlan.js` 42 lines (`useShellLensPlan` 35 / 7 / 7) and `ShellLensBar.jsx` 49 lines (`ShellLensBar` 29 / 2 / 8) | Shell file 1,392 → 1,350 on the main this step branched from. No suppression row changes (frontend sum 324 before and after on main as of this change); no `react-hooks` disable sits in the moved code. The plan's 706–735 and 2185–2242 were 466–494 and 1722–1799 on main (the early part is `useStuckSentinel()` and `weekNode`; the late part is contiguous: `applyConflictAction`, `conflict`, `getLensFocusTarget`, `useLensPastWeek`, `useLensReserve`), and the row's "First" lines 2187–2188 are `applyConflictAction`'s two selection lines. *Amended at build:* the plan named one file; the two halves are two hooks, `useShellLens` (early, no inputs, returns the sentinel's ref and verdict and `weekNode`/`setWeekNode`) and `useShellLensPlan` (late, one options object of eight inputs, returns `conflict`, `applyConflictAction` and `lensPast`). `lensVerdictShown` and `getLensFocusTarget` are internal to the late hook and `LENS_GUESS_PHONE`/`LENS_GUESS_WIDE` moved with it. `lensPopover` stays in the shell (`closeShellLayers` clears it). `ShellLensBar` takes `operationsShown`, both lenses and returns null unless all three allow it, so the sentinel and the bar mount together; it renders the two siblings in a fragment, with no wrapper element. No layout effect moves: the shell's layout effects (587, 729, 766, `useDockEdge` at 1030, 1253 and 1438 on main, then `useLensPastWeek`'s two) keep their order, and the late hook sits where the old late block sat, after every one of them. |
| A8 | `refactor/map-handoffs` | #2345 | 2026-12-21 | App 375 | `AppInner` 194 / 20 / 27 (was 244 / 29 / 27); new `useMapHandoffs.js` 48 lines (`useMapHandoffs` 45 / 9 / 1) and `useBannerDoors.js` 32 lines (`useBannerDoors` 29 / 4 / 1) | No suppression row changes (frontend sum 324 before and after on main as of this change): `AppInner` keeps its `complexity` (27) and `max-lines-per-function` (194) rows, and `max-statements` was already 0 after A7 (the row's "likely → 0" was met there). The row names no line numbers; on the main this step branched from `handoffNonce` sat at 296, the aurora door at 348–382, the handoffs at 384–516 and Operations at 518–545. `useMapHandoffs` is called at `mapTabHandoff`'s slot, not at `handoffNonce`'s: `openMapTabFromPlan` reads `selectDate`, `visibleLocations`, `todayStr` and `tomorrowStr`, which `useMapDateDomain` declares below the nonce, so the only piece that moved past other hooks is the ref, which schedules no effect and is read by no one above the call. `useBannerDoors` is called right after it, where `useOperationsRoute` sat, so that effect-bearing hook keeps its place (last in `AppInner`, after `useMapDateDomain`'s preload effect). No layout effect moved and no `react-hooks` disable existed in the moved code. No memoisation was added: the three door handlers, `handleAuroraViewOnMap` and `openOperations` are re-created every render as before, and `useOperationsRoute`'s own callbacks are untouched. `mapTabHandoff`'s state and its rewind seed, the sheet and Find channels and the nonce counter are one hook, so the three channels still draw from one counter. `useBannerDoors` returns `operations` whole for the shell's three Operations props. |
| W7a | `refactor/map-view-state` | #2346 | 2026-12-21 | shell 1,323 | `WindowFirstShell` 1,241 / 181 / 199 (was 1,269 / 196 / 206); new `useMapViewState.js` 54 lines (`useMapViewState` 50 / 17 / 8) | Shell file 1,350 → 1,323 on the main this step branched from. No suppression row changes (frontend sum 324 before and after on main as of this change). The plan's 475–494, 834, 1020, 1057 and 1226 were 351–370, 556, 698, 735 and 879 on main. The hook is called at `mapView`'s slot with two inputs, `hasMapPane` and `operationsShown` (two plain consts moved up from just below the state block, nothing read them in between). It owns the four states, the four refs (`mapOpenRef`, `mapFromRef`, `mapFocusReturnRef`, `mapTitleRef`, returned to the shell), the release, `mapOpen`, `mapOpenRef`'s layout effect, `screenHeadingNode`/`screenFocusNode` and the focus-return layout effect. *Verified:* no hook the shell calls above its last map layout effect carries a layout effect (transitively), so 556 → 698 → 735 → `useDockEdge` → 1222 → 1407 → `useLensPastWeek` holds. The passive effect that copies `mapView.from` into `mapFromRef` stays in the shell at its slot. *Lint:* the hook's setters and refs no longer look stable to `exhaustive-deps`, so two disables are added (that passive effect, and `handleMapRoute`'s empty deps) and the `set-state-in-effect` disable above `closeMap` in the handoff effect is deleted (it became unused). `useMapViewState`'s two `useCallback`s and layout-effect deps are verbatim; `screenHeadingNode` is stable, so dropping it from the other two deps cannot be observed. |
| W7b | `refactor/map-doors` | #2349 | 2026-12-21 | shell 1,249 | `WindowFirstShell` 1,172 / 171 / 198 (was 1,241 / 181 / 199); new `useMapDoors.js` 94 lines (`useMapDoors` 80 / 11 / 2; module-scope `resolveFrom` 6 / 3 / 5) | Shell file 1,323 → 1,249 on the main this step branched from. No suppression row changes (frontend sum 324 before and after on main as of this change); the shell's five `react-hooks` disables are the same five (none added, none removed) and the hook has none. The plan's 882 (the call), 1000, 1084, 1072/1075 and 1226 were 541 (`resolveFrom`; `openMap` at 584), 658, 713, 701/704 and 829 on main. The hook is called at `resolveFrom`'s slot, just below the Operations render-phase edge, with one options object of 16 inputs (`hasMapPane`, `mapOpen`, the four refs and three setters from `useMapViewState`, `locations`, `outlierKeys`, both lenses, `onOpenMapTab`, `closeShellLayers`, `registerOpenMap`); every one is declared above it and `closeShellLayers` is a `const` arrow defined at 394 on main. It returns `openMap`, `closeMap`, `closeMapAnimated` and `showOnMap`; `resolveFrom`, `keepFocusInView`, `openMapBody`, `mapDoorsRef` and `showOnMapStable` are internal, and the shell now reads `setMapView`, `mapOpenRef` and `mapFocusReturnRef` only to pass them on. *Verified:* the registration moves ahead of three of the shell's passive effects (the `mapFromRef` copy at 662, `closeOwnDialogs`' refresh at 701 and `registerCloseDialogs` at 704). That is harmless: `App`'s `registerOpenMap` writes `mapViewDoors.current` and its `registerCloseDialogs` writes `closeShellDialogs.current` (`useShellBridge.js`, two `useCallback([])`s over two different refs), the copy writes `mapFromRef` only, and the refresh still runs before the register. Passive order after: refresh, register, copy, `closeOwnDialogs` refresh, `registerCloseDialogs`. No layout effect moved and the hook has none, so 556 → 698 → 735 → `useDockEdge` → 1222 → 1407 → `useLensPastWeek` is untouched. *Identity:* `openMap`, `openMapBody`, `closeMap` and `closeMapAnimated` are re-created every render as before; the doors-ref refresh is an effect with no deps array; `showOnMapStable` is the lazy `useState` initialiser with its comment verbatim and `showOnMap` a plain expression; the registration keeps `[registerOpenMap]`. No `useCallback` existed in the moved code. *Amended at build:* `resolveFrom` (it reads no state and is never passed on) is hoisted to the hook's module scope, because `useMapDoors` was 86 counted lines against the 80 limit; no other change to the moved text. *Tests:* the call-site sweep mutated the 16 inputs and the four returned values (29 mutations) against the existing pins; three survived (`hasMapPane: true`, `mapOpen: false` and a `showOnMap` that is re-created every render). `WindowFirstShellMapDoorsRender.test.jsx` (a new file, because only a file of its own can mock Coming up to capture `onShowOnMap`) pins the `showOnMap` identity and the no-door fallback, and three appended tests in `WindowFirstShellMapView.test.jsx`'s registered-opener describe pin the single registration and that an open with no pane warms no chunks, which kills those two on a second pass; `mapOpen: false` survives, and is unreachable rather than provably equal: the two arms of `mapOpen || mapOpenRef.current` differ only for a stale `openMap` closure called between a non-click commit that closes the view and that commit's layout effects. Nothing in the shell or `App` holds or calls one there, so no test can reach it and the behaviour matches main (the hook's own tests pin both arms). Stryker on `useMapDoors.js`: 97.89 (93 killed, 2 survivors, 3 string-literal mutants ignored); the survivors are the two `mapDoorsRef.current?.` mutants in the registration (`open` and `close`), equivalent because the ref is written by the refresh before the registration in the same hook and never cleared (an `open` "kill" by `LazyEntryAsk.test.jsx` in an incremental run does not reproduce). |
| W7c | `refactor/map-load-route` | #2354 | 2026-12-22 | shell 1,235 | `WindowFirstShell` 1,156 / 170 / 198 (was 1,172 / 171 / 198); new `useMapListDoorRef.js` 4 lines (`useMapListDoorRef` 3 / 1 / 1) and `useMapLoadRoute.js` 28 lines (`useMapLoadRoute` 25 / 2 / 1; its effect 19 / 11 / 13) | Shell file 1,249 → 1,235 on the main this step branched from. No suppression row changes (frontend sum 324 before and after on main as of this change; the shell's row stays at its four rules). The plan's 1450, 1895 and 1916 (the disable) and 1226 were 890, 1243 (the effect; `loadRouteHandledRef` at 1242) and 1264, and 682 (the map base layer's `useBackLayer`, which stays) on main. Two hooks at two slots, as R2-H6 asks, each replacing its lines in place; the shell's hook-call sequence (every `use*`, `useEffect` and `useLayoutEffect`, diffed before and after) is identical bar those two lines, so no layout effect or Back layer moved and nothing reordered. `useMapListDoorRef(openMapListRef, tryOpenMapList)` is the one-line no-deps effect that points the ref at this render's guard; the `useRef`, the stable `useCallback` over it, `mapListDoor` and the guard `tryOpenMapList` stay in the shell (the hook takes the ref in, because a ref returned from a custom hook would no longer look stable to `exhaustive-deps` in the shell's `useCallback([])`). The extraction removes one line and adds a file, so it adds more than it takes; it follows the row as written. `useMapLoadRoute({loadMapRoute, hasMapPane, loading, forecastDates, todayStr, planWindowKeys, locations, openMap, onLoadMapRouteHandled})` owns the once-only `loadRouteHandledRef` (read nowhere else) and the effect, with its deps array and its `exhaustive-deps` disable and comment verbatim (deleting the disable fails lint on `openMap` and `onLoadMapRouteHandled`); `routeWindowStatus`, `loadRouteNote` and `loadRouteFocus` imports moved with it. Every input is declared above the call (`openMap` from `useMapDoors`, the rest from props, the briefing context and `useMapViewState`) and nothing below it reads a moved name. The Back layer stays at 682 and reads `mapView.loadTime`. *Departure from the row:* W7 (c) says "the hook returns its options" (the map base layer's `useBackLayer` options); neither hook returns anything, because those options (`mapUrl` from `mapRoute`, `activationGated` from `mapView.loadTime`, `onBack: closeMap`) read state the moved code does not own, so the call stays inline exactly as it was. *Browser:* with the ambient activation withheld (the stub from `smoke/back.spec.js`), a real load and a `page.reload()` of `#map/<today>/aurora` open the view with the bare address, `data-back-depth` unset and history length 2; a trusted click on the view title then pushes the entry (`#map/...`, depth 1, length 3) and Back closes the view onto the This week heading, identically on main (twice) and the branch at 1280 and 390. The earlier run without the stub only showed the layer registering at open (ambient activation). *Tests:* characterisation pins appended to `WindowFirstShellMapView.test.jsx` (six: no pane until it arrives, briefing loading, an address that arrives later, no reopen after close when the roster changes, Back after the first gesture, Operations holding the page) and `WindowFirstShellMapList.test.jsx` (two: a card that left the week, the door identity), all green on main and each red under one mutation; `renderHook` files for both hooks. The call-site sweep (18 mutations of the nine load-route inputs plus swaps, 3 of the list hook) was killed throughout. Of the load route's seven deps, `todayStr`, `planWindowKeys` and `locations` are unobservable (the effect either reads them fresh when it runs or has already run; no gate depends on them) and the other four are each killed by a test. Stryker on both hooks: 100.00 (44 killed, 0 survivors; the first run's one survivor, `locationId != null` forced true, died to a roster entry with a null id). |
| W8 | `refactor/map-header` | #2356 | 2026-12-22 | shell 1,188 | `WindowFirstShell` 1,107 / 170 / 187 (was 1,156 / 170 / 198); new `shell/MapScreenFind.jsx` 31 lines (`MapScreenFind` 25 / 1 / 2), `shell/MapScreenOrigin.jsx` 40 lines (`MapScreenOrigin` 31 / 1 / 7) and `shell/MapScreenOriginFact.jsx` 22 lines (`MapScreenOriginFact` 14 / 1 / 5) | Shell file 1,235 → 1,188 on the main this step branched from. No suppression row changes (frontend sum 324 before and after on main as of this change; the shell's row stays at its four rules, `--prune-suppressions` removed nothing). The plan's 2795–2861 was 1883–1950 on main (the `find`, `origin` and `originFact` props of `<MapScreen>`). *Departures from the row:* (1) the row says the children take `openFind` and the `askFields` element, but `askFields` is not in the moved JSX: `ask={mapOpen && !isMobile ? askFields : null}` is a sibling prop of the three nodes, not part of any of them, so it stays inline on `<MapScreen>` and W10 (`ShellAskFields`) moves it. `openFind` keeps its name, in `MapScreenFind` and `MapScreenOriginFact`. (2) `MapScreenOriginFact` takes no `isMobile`: the call site's `isMobile && (origin?.baseName \|\| homePlace) ? … : null` gate stays inline, and the component is only ever drawn on a phone. The `(origin?.baseName \|\| homePlace) ? … : null` gate on `origin` stays inline too. *Inputs:* `MapScreenFind({isMobile, openFind})`; `MapScreenOrigin({isMobile, origin, homePlace, setOrigin, mapTitleRef})` (the chip off the phone, the ⌂ button when `origin?.baseName` is set, whose `onClick` focuses `mapTitleRef.current?.focus({preventScroll: true})` then `setOrigin?.(null)` and is re-created every render as before); `MapScreenOriginFact({origin, homePlace, openFind})`. All three return one element or one fragment with the same DOM, classes, test ids and ARIA as before; no new `memo`/`useMemo`/`useCallback`, no hook, so there is no slot table and no layout effect, effect or listener moved (the shell's hook sequence is unchanged; the three nodes are new elements every render, as the old inline JSX was, which keeps `MapScreen`'s `useMemo([phone, originFact, origin])` recomputing on every render as it did). *Browser:* the door was the stubbed MODERATE aurora banner (no forecast in the local database; cards need one), with a stubbed home place ("Newcastle") and, for the away origin, a stubbed Lake District region (`/api/regions` with base "Keswick", `/api/regions/drive-times` empty) picked with the map closed through Ctrl+K, "Lake", Enter. Main twice and the branch once at 1280, 768 and 390; each run records whether `/components/shell/MapScreenFind.jsx` was requested (false on both main runs, true on the branch; the dev servers were started from `dab53e35d` and the branch head). Seen at 1280 and 768, identical on main and the branch (header `outerHTML`, focus, `history.length`, address; only React's generated ids differ run to run): "From Keswick · drive times from here" with the ⌂ button, a click on ⌂ leaving focus on the title and the chip back at "Home · Newcastle · drive times from here", Find opened and closed with Escape (focus back on the Find button), the inert chip, the Ask field, Back (focus on the This week heading). Seen at 390: the Find icon button, Find and Escape, Back. The phone's origin button and ⌂ live in the window control's pull-down, which `MapView` does not draw with an empty location list (`MapView.jsx:4255`); with a stubbed `/api/locations` the pull-down opened (`wf-win-pull`) and showed the origin button and the ⌂ button, with the same DOM on both builds. Not run: a Pro user (none locally) and a served solar window. *Tests:* the plan's `map-screen-origin-home` pin already existed (`WindowFirstShellMapView`, desktop and phone, name, click and focus); 33 characterisation pins are appended to that file as one `describe` (the desktop and phone Find, the chip's text and drive-time clause, the home button's class and glyph, the focus-before-clear order, `preventScroll: true`, a missing `setOrigin`, the gates with no home place or an origin with no base name), all green on main and each red under a mutation (33 mutations of the shell's JSX on main: 30 died to the new pins alone, including `preventScroll: true` to `false`; the desktop Find button's and the phone origin button's `onClick` died only to older pins; the last, dropping `isMobile &&` from the `originFact` gate, is equivalent because `MapScreen` ignores `originFact` off the phone). Unit tests for each component hold only what the pins do not (the exact classes, `type="button"`, `preventScroll`, a null title ref, a missing `setOrigin`). The `…Masthead` and `…Screen` pin files were not touched: the Masthead's one map-header pin and the Screen suite assert the same nodes at the shell level, and the phone arm is exercised in `…MapView`'s own phone `describe` at 390, so nothing was missing there. Call-site sweep after the move (36 mutations of the three call sites: each input forced, dropped and swapped, each `\|\|` and `&&` of the two gates mutated): 35 killed, one equivalent (the `isMobile &&` above). Stryker on the three components: 100.00 (19 killed, 0 survivors; 15 of 34 mutants ignored as static string and object literals, so their text is pinned by exact-literal tests). |
| A9 | `refactor/app-banner-panes` | #2357 | 2026-12-22 | App 326 | `AppInner` 157 / 25 / 16 (was 194 / 20 / 27); new `AppBannerBlock.jsx` 38 lines (`AppBannerBlock` 20 / 1 / 7) and `appPanes.jsx` 47 lines (`buildMapPane` 29 / 1 / 3, `buildOperationsPane` 7 / 1 / 1, `ViewFallback` 7 / 1 / 1) | No suppression row changes (frontend sum 324 before and after on main as of this change): `AppInner` is still one over the `complexity` limit (16 against 15), so the row's "likely → 0" was not met and the row stays for A10, with `max-lines-per-function` (157). `AppInner`'s statements rose from 20 to 25 because the five hook results the builders and the banner block take whole (`forecasts`, `reader`, `dateDomain`, `handoffs`, `bannerDoors`) are now each held in a `const` and destructured from it. The row's 939–979 was the whole block below the session slot on the main this step branched from (the inert `div` only: the session notice and its ref stay in `App`, beside it, because the offset hook owns the ref). `AppBannerBlock` takes `mapViewOpen`, `mapOffered`, `isAdmin`, `role`, `rewind`, `isDown` and `doors` (`useBannerDoors`' result whole), renders the inert `div` itself and stays inside `WindowFirstBriefingProvider`. The row's three repeats of `mapOffered`'s expression (the banner's map door, `onFindOnMap` and `mapPane`) were `hasForecastData || auroraTabOn`, textually identical to `const mapOffered = hasForecastData || auroraTabOn;` in `useMapDateDomain`; the banner and the two ternaries now read `mapOffered`, and `onOpenMapTab`'s `hasForecastData` (a different question) is untouched. The two builders sit in `appPanes.jsx` with `ViewFallback` and both `lazy()` declarations (same loader, same module paths, same `Suspense` fallbacks); `buildMapPane` takes `dateDomain`, `handoffs`, `forecasts`, `reader` (the A7, A8 and settings hook results whole), `briefingScores`, `seasonalFeatures` and `onOpenSettings`; `buildOperationsPane` takes `forecasts`. The `mapOffered ?` and `isAdmin ?` ternaries stay in `AppInner` and still pass `null`. No hook call moved (the sequence of `use*` calls in `AppInner` is identical before and after, so no effect or layout effect changed place), nothing is memoised, and the pane elements are built every render as before. Hash-stripped asset list and entry closure match main except that one shared entry chunk (the window-key helpers, 2.32 KB raw and 1.05 KB gzip on both builds) is named `reachLens` instead of `windowKeys`, and the entry script grew 0.83 KB raw (374.14 to 374.97): mostly `AppBannerBlock.propTypes` (production keeps PropTypes) plus the two new modules' own wrappers and imports. *Browser* (supersedes the first run, whose main1-pro-1280 hit the home-postcode prompt that the branch never saw): the seeded E2E backend (`scripts/e2e-smoke-backend.sh`, pinned clock, no Claude call; `admin` with the prompt dismissed as global setup does, seeded `pro` and `lite`), Vite dev servers on the main tree (twice) and the branch tree at HEAD b974bbfb3, at 1280 and 390, aurora stubbed on the endpoint each role calls (`/api/aurora/status` for admin and Pro, `/api/aurora/alert` for Lite). Per role and width: the third This week card opens the map with real chips and Back returns; admin and Pro also pressed the banner's "Map ›" CTA (map opens on `#map/<today>/aurora`, Back returns); admin opened Operations from the ☰ row (and Pro and Lite have no row); admin also pressed a `simulated: true` banner, which opens `#manage/runs/start`; Lite showed the Lite banner with no sighting banner. Banner block `outerHTML`, inert state, footer state, focus, address, history length and Back depth were identical to main at every step in all 12 runs (one React `useId` counter differs in main2-lite-1280 only; main1 matches the branch), no page errors, and the only console warning (the fixture's "no area-name mapping" notice) appears on main and branch alike. `AppBannerBlock.jsx` and `appPanes.jsx` were requested in every branch run and in no main run. The dev server fetches the map chunk early through `preloadMapChunk`, so the production-bundle comparison above is the proof of chunking, not the dev waterfall. `npm run test:e2e:smoke` on the branch: 204 passed, 10 failed, exit 1; the failures are in `map-glance`, `map-place-panel`, `this-week-phone-width` and one `drilldown-plan` flake, and the same files fail identically on a built origin/main tree on this machine (11 of 24 in those four files on both), so they are this sandbox, not A9; CI's run of the gate is the authority. *Tests:* characterisation pins appended to `AppAuroraBannerDoor.test.jsx` (seven: the map pane's `Suspense` and fallback, its nineteen prop names, the Operations pane's `Suspense`, fallback, `onComplete` wiring and strict `null` for Pro, strict `null` for the map pane with nothing to map, the banner box's classes and order) and `AppHealthRender.test.jsx` (one: pill, banners box, backend-down notice in order), all green on main and each red under one mutation. The call-site sweep (38 mutations of the seven banner inputs, the seven builder inputs and the three `mapOffered`/`isAdmin` ternaries: forced, dropped, swapped) killed 37 after that pin; the one survivor is equivalent (`openPostcodeSettings` for `openHomeSettings`, which differ only for a function argument that no caller of the pane's `onOpenSettings` passes). The first sweep also left `mapOffered` forced true into the banner block standing, wrongly called equivalent: `AuroraBanner` gates its door on `auroraNightLive(status) || scores.ready`, and `scores.ready` comes from stored aurora scores that do not depend on `/api/forecast`, so a reader with no forecast, a stale night and stored scores would get a dead door; a pin for that case is appended to `AppAuroraBannerDoor.test.jsx` (green on main, red under the mutant). Stryker on the two new files: 100.00 (21 killed, 0 survivors, 6 ignored static mutants; every kill re-run against the new files' own tests alone); it makes no mutants for the two door ternaries in `AppBannerBlock.jsx`, whose hand mutations are killed. |
| W9a | `refactor/ask-upsell` | #2364 | 2026-12-22 | shell 1,160 | `WindowFirstShell` 1,075 / 166 / 175 (was 1,107 / 170 / 187); new `utils/askEntry.js` 25 lines (`askEntryFor` 8 / 4 / 9, `isAskDocked` 3 / 1 / 2, `askDockEntryFor` 6 / 1 / 5, `askEntryKindFor` 3 / 1 / 3, `isAskUpsellOpen` 5 / 1 / 4) and `useAskUpsell.js` 46 lines (`useAskUpsell` 41 / 5 / 3; `isUpsellDoor` 3 / 1 / 4; its focus-repair effect 12 / 10 / 15, at the complexity limit) | First of W9's three PRs (the util and part (a); W9b is (b), W9c is (c), whose code is untouched). Shell file 1,188 → 1,160 on the main this step branched from. No suppression row changes (frontend sum 324 before and after; `--prune-suppressions` removed nothing; the shell's row stays at its four rules). The plan's 1305–1317, 1392–1394 and 1587 were 747–759, 836–838 and 1031 on main. The shell keeps consts with the same names at the same places (`askEntry`, `askDocked`, `askDockEntry`, `askEntryKind`, `askUpsellOpen`); `askLocked` stays a shell const and is passed in. The hook takes one options object of 11 inputs and is called where the release was (835); it returns nothing. `closeAskUpsell`, `toggleAskUpsell`, `onAskTriggerKeyDown`, `askRestoreFallback` and the state stay in the shell. *Slots:* every input is declared above the call: `askTriggerRef` 308, `askUpsellFor`/`setAskUpsellFor` 317, `askUpsellRootRef` 319, `screenFocusNode` 356, `shellRef` 447, `askLocked` 750, `askDialogOpen` 821, `askBlocked` 827, `askEntryKind` 830, `askUpsellOpen` 831. *Inventory, before and after:* layout effects `useMapViewState`'s two → Operations focus → `useDockEdge` → focus repair → inert → `useLensPastWeek`'s two, unchanged (nothing between the old and new slots has a layout effect: `useBackLayer` and `useMapListDoorRef` are `useEffect` only). Render-phase adjustments keep their order (the release is the hook's first statement). *The two listeners move ahead of* the Ask sheet's `useBackLayer` and the `openMapListRef` effect. That is harmless because neither of those adds a `pointerdown` or `focusin` listener (the Ask sheet layer is not activation-gated, so it adds no listener at all; the list-door effect writes a ref), so the order of registration among `document` listeners of those types, capture or bubble, is the same: children's listeners are still added first (effects run child-first), and `useLensPastWeek`'s `focusin` is still added after. *Departures:* the hook carries three new `react-hooks/exhaustive-deps` disables (the setter and refs are parameters, which the lint cannot see are stable), each with a comment; deps arrays are unchanged. The popover-or-trigger containment test the two listeners share is `isUpsellDoor`, a module function (jscpd). Only the `pointerdown` listener stands down over a foreign dialog; the `focusin` listener never did, and that is pinned as it is. The row's lines 1404 and 1407 are `openAskSheet`'s two guard arms (848 and 851 on main), W9b's code: no test reaches them and no press in the app does (a locked trigger calls `toggleAskUpsell`; an open sheet leaves the trigger `inert`), so they are not pinned here. *Tests:* characterisation appended to `AskUpsell.test.jsx` (the repair after the lock lifts; no repair after a plain close or when settings opens; both listeners over a foreign dialog; Find opening over the upsell; a resize over the map view that leaves no entry; after review, the repair's memory cleared by a close, and a press on the map that closes the upsell and still reaches the map's own listener), green on main's shell or the moved hook and each red under a mutation; `renderHook` and util files. *Exception to the append-only rule (review):* `AskUpsell.test.jsx`'s two imports from `askShellHarness.jsx` are one, which changes one existing import line (SonarCloud reports a double import). Call-site sweep (75 mutants of the hook's 11 inputs and the util calls: forced, dropped, swapped): 72 killed at first; two survivors were real gaps (`askDialogOpen` without the shell-dialog half let the repair focus the heading behind Find; a forced `'dock-field'` kept the upsell open on the phone map view) and are now pinned; the third, swapping `askUpsellFor` and `askEntryKind` into `isAskUpsellOpen`, is equivalent (`a !== null && a === b` gives the same answer with `a` and `b` swapped: if `a === b` both nullness tests agree, else both are false). Stryker on the two files: 99.25 (`askEntry.js` 100, 61 killed; `useAskUpsell.js` 72 killed, 1 survivor, 2 runner errors). The survivor, `!(target instanceof Node)` forced false, is equivalent (a `document` listener only receives events whose target is a Node). The two errored mutants drop a `?.` in `isUpsellDoor`; by hand each fails the suites with unhandled errors. *Browser* (seeded E2E backend, Vite dev servers on main and this branch, 1280, 800 and 390): as `lite`, open and close by the trigger, Escape, a click on the page edge, Shift+Tab out, Escape from the trigger and resizes with it open, and at 1280 and 800 on the map view a click on the map and a resize to 390; as `pro`, the dock at 1280 and the sheet at 800 and 390, opened and closed with Escape. Focus, address, history length, popover and trigger `outerHTML` were identical on both builds at every step, and `askEntry.js`/`useAskUpsell.js` were requested only by the branch. `test:e2e:smoke` 246 passed. *Seen on both builds, not changed:* opening the upsell at 390 and widening to 1280 leaves focus on `<body>` (390 to 800 lands on the field). `WindowFirstShellMapView`'s two "lands on This week's heading" tests fail intermittently on untouched main too (2 of 8 runs). |
| A10 | `refactor/app-screen` | #2369 | 2026-12-22 | App 211 | `AppInner` 73 / 26 / 2 (was 157 / 25 / 16); new `AppScreen.jsx` (`AppScreen` 43 / 7 / 2, `ServedDatesReporter` 13 / 4 / 2), `AppMain.jsx` (`AppMain` 62 / 10 / 12, `AskWhenLive` 3 / 1 / 2) and `AppOverlays.jsx` (`AppOverlays` 25 / 1 / 3) | Both `src/App.jsx` suppression rows pruned; frontend sum 324 → 322. The 19 hook calls in `AppInner` are unchanged and in the same order; no memoisation and no added DOM node. One difference: the shell's prop expressions and the two pane builders are now evaluated below `PlanErrorBoundary`, so a throw in one shows the boundary's fallback where it blanked the page. Nine wirings Vitest did not pin, and `ServedDatesReporter`'s ordering, repeat and not-yet-served cases, were pinned on the unmoved code first. `ServedDatesReporter` lost two arms the app cannot take, which the per-file coverage floor counted once no test fed them: its `?? []` (the briefing context always serves an array) and its comparator's equal case (`Set` removes repeats). Stryker: `AppMain` 12/12, `AppOverlays` 9/9, `AppScreen` 13/14, 97.1% overall; the one survivor, `a < b` to `a <= b` in that sort, is equivalent for the same reason. Call-site sweep: 113 mutations (props dropped, gates forced, one swap), 111 killed and 2 survived at first, both since killed in the unit suites (the failed-fetch clause of `forecastDates`, and the area prompt's `suppressed`); no equivalent was claimed. Review then pinned the fallback over a throwing pane builder, the settings dialog surviving it, its Sign out, settling the hint without a request, and each boolean prop on its own. |
| W9b | `refactor/ask-sheet` | — | 2026-12-22 | shell 1,143 | `WindowFirstShell` 1,056 / 160 / 168 (was 1,075 / 166 / 175); new `useAskSheet.js` 22 lines (`useAskSheet` 19 / 8 / 8; its `openAskSheet` 6 / 4 / 4) and `useAppInertWhile.js` 16 lines (`useAppInertWhile` 15 / 1 / 1; its effect 13 / 9 / 9) | Second of W9's three PRs (part (b); W9c's code is untouched). Shell file 1,160 → 1,143 on main with W9a. No suppression row changes (frontend sum 324; `--prune-suppressions` removed nothing). The plan's 1323/1327/1328 and 1772 were 763–768 and 1163 on main. `useAskSheet` is called where the releases were with `[askSheetOpen, setAskSheetOpen]` (on the close list, so the state stays), `askEntry`, `askLocked` and `shellRef`; it owns `askSheetLoaded` and returns `askSheetShown`, `askSheetLoaded`, `openAskSheet` and `closeAskSheet`. `useAppInertWhile(askSheetShown, shellRef)` is called at the effect's slot. *Slots:* `askSheetOpen` 295, `shellRef` 447, `askLocked` 750 and `askEntry` 751 are all above the call. *Stays in the shell:* the sheet's `useBackLayer` (moving it into the hook would register it ahead of W9a's listeners, and the six layer calls keep their slots), `askRestoreFallback`, the lazy sheet's JSX and `closeShellLayers`. *Inventory, before and after:* layout effects `useMapViewState`'s two → Operations focus → `useDockEdge` → focus repair → inert → `useLensPastWeek`'s two, unchanged; render-phase adjustments keep their order (the sheet's releases and latch, then the dock's); the six `useBackLayer` calls are where they were; no passive effect moved. The one state hook moved (`askSheetLoaded`) now runs later in the shell's hook order, which nothing can observe. *Departures:* one new `react-hooks/exhaustive-deps` disable (`useAppInertWhile`'s ref parameter; deps unchanged). *Unreachable guard arms, kept as they were:* `openAskSheet`'s `askLocked` return and `!askSheetOpen` have no press that reaches them (a locked trigger calls `toggleAskUpsell`; an open sheet leaves the trigger `inert`); they are pinned only in the hook's own tests, where the contract makes the input legitimate, and the mutation sweep of the shell's `askLocked: false` argument survives for the same reason. *Tests:* characterisation appended to `AskShellEntry.test.jsx` before the move (a foreign dialog refuses a press on an already-loaded sheet, with a positive control; a non-modal panel of the shell's own does not; an already-inert app container is left so; `inert` is off before focus returns to the opener), green on main's shell and each red under a mutation; `useAskSheet.test.jsx` and `useAppInertWhile.test.jsx`. Mutating the old code showed the first, third and fourth were unpinned. Call-site sweep (18 mutants of the two calls' arguments): survivors after the pins are `askLocked: false` (above) and `useAppInertWhile(askSheetOpen)`, equivalent because the render-phase release makes the two equal at every commit. Stryker on the two hooks: 96.88 (62 detected, 2 equivalent survivors: `askEntry !== null` in `askSheetShown`, same reason; and `container === document.body`, which the walk cannot reach). *Browser* (seeded E2E backend, Vite dev servers on main and this branch, 1280, 800 and 390): as `pro`, at 800 and 390 open and close by ✕, scrim, Escape, Back, keyboard open, resizes across 640 and to 1280 with it open, an answered question and "Show on map", at 800 the sheet over the map view and a narrowing to 390; at 1280 the dock and the sheet at 800 widened back; as `lite`, the upsell at all three (no sheet). Focus, address, history length, `inert` on `#root`, `aria-expanded` and the console were identical at every step, and the two hook files were requested only by the branch. *Seen on both builds, not changed:* narrowing or widening back after a released sheet leaves focus on `<body>`. *Flaky under `--sequence.shuffle` seeds 1–3, re-measured after #2367 (also seen on the base before this step):* `LazyEntryAsk`'s two latch tests and `WindowFirstShellMasthead`'s "Times for another place ›" (seeds 4 and 5 are clean). *Re-run with main at #2369 merged (so with #2361 and #2370):* every browser step above identical on both builds, plus at 1280 the dock's Escape and ✕ as `pro` and the upsell widened from 390 as `lite` (focus now lands on the field, #2361); `smoke/find.spec.js`'s "Find button and ⌘K" test passed 40 of 40 on each build. *After review:* three more pins, each red under its mutation (the latch released when the entry goes after the sheet was already closed; no committed frame holds the sheet shown but unlatched, or open or latched with no entry, so moving the release or the latch to a passive effect fails; `inert` set again on a second opening), and two stale pointers to the inert effect corrected. `LazyEntryAsk`'s "lets the sheet go, and the latch with it" passes with the unlatch deleted (it reads `mountsBefore` after the click); not edited here. *No shell test for a second press while open, or a second typeahead from it:* no reader can make one. The only callers of `openAskSheet` are the bar's and the field's `onOpen`, both inside the app container, which is `inert` from the commit that shows the sheet (and already `inert` if something else set it), with the sheet's full-screen overlay over them; `/` has no meaning below 1024px. The guard stays pinned in the hook's tests only. *Two survivors left as they are.* (1) Moving `useAppInertWhile`'s slot earlier: it cannot go above `useAskSheet` (TDZ), and on close its cleanup runs before every layout effect body whatever the slot. Order matters only if, in the commit that first shows the sheet, a later layout effect focuses a node inside the container; the one focusing effect between is the upsell's repair, which needs the upsell to have been open in the commit before, that is a locked reader, whose press toggles the upsell and never opens the sheet. That is an argument from the current code, not a test, and jsdom has no `inert`. (2) Removing its deps array: `inert` would be taken off and set again on every commit while the sheet is open. A `MutationObserver` could see that; a reader should not, since both happen in one commit with focus in the sheet, outside the container. The two would otherwise part only if another owner of the same attribute (the postcode or sub-region prompt) held it as the sheet opened and let go while it stayed open, and `openAskSheet` refuses over either. |
