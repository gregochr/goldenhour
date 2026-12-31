# `MapView.jsx`: decomposition plan

**Status: draft 3, 2026-12-23.** Surveyed at `3bff98213`; every line number is that commit's. #2408 has merged since and
moved MapView by +37/−17, so each step finds its ranges again before it starts.

**Re-measured at M1** (`main`, after place card phase 4, #2427): before M1 the function was 2,822 counted
lines, 557 statements and complexity 590 in a file of 3,166, with 55 props, 51 with defaults. The figures and line numbers
below are still the survey's. Phase 4 removed `onOpenLocationSheet` and `handleOpenLocationSheet`; every other name the
later steps move is still in the file. Draft 1 went through three adversarial
reviews (hooks, effect order, scope) and draft 2 through a fourth: §10 lists what they changed.

**In short:**

- **What it buys:** the biggest file in the frontend goes from 3,113 counted lines to about 300, and its main function
  from 2,770 to about 250. Nothing a reader can see or do changes.
- **What it costs:** about 32 PRs: 29 steps, the measured prototype's docs PR, and two bug fixes that come first (§7). The
  widest three steps (M20 Ask, M21 the plan door, M23 menus and Escape) carry most of the risk.
- **Where it can stop:** after any step, with `main` releasable. The best early stop is after M10 (§5).
- **What it will not do:** bring the main function under the 80-line limit. §1 says what is left, and when the owner decides.

**Scope and order** (owner, 2026-12-23): after `App.jsx` and `WindowFirstShell.jsx`, split `MapView.jsx`,
`MapPlaceBody.jsx`, `UserSettingsModal.jsx` and `RegisterPage.jsx`, in that order. MapView goes first because it is the
biggest and took 150 of the four files' 192 commits in 90 days. This plan covers MapView only; §6 says what the others
wait for. It continues Phase 2 of `code-quality-plan.md` (2a to 2f), which moved the drawing and the leaf controllers out
and left the four suppression rows standing.

---

## 0. What the code is today

| | counted lines | statements | complexity |
|---|---|---|---|
| file (6,879 physical) | 3,113 | | |
| `MapView` (376–6480) | 2,770 | 548 | 589 |

- Four suppression rows, all `MapView`'s own size. No other function in the file breaches 80 / 40 / 15.
- 56 props, 52 with defaults. 223 hook calls: 32 state, 44 ref, 45 effect, 1 layout effect, 64 memo, 17 callback, 20
  others. At least 18 more effects run inside the hooks it calls. 65 function declarations.
- The body is 2,301 lines, the JSX 478, propTypes 165. Everything drawn is already in `components/map/`: the JSX that is
  left hands 256 values to children.
- **The early return at 4314 is the hinge.** No hook can follow it, so 1,600 lines of builders and handlers below it are
  plain code, and effects above it call functions declared below it, by hoisting.

## 1. Where this ends

All rows are linted skeletons. None has been run.

| shape | function lines / statements / complexity | file |
|---|---|---|
| today | 2,770 / 548 / 589 | 3,113 |
| every value named at every call (draft 1's shape) | 513 / 96 / 28 | 544 |
| **whole result objects between calls (D3), 28 leftovers kept** | **249 / 96 / 28** | **280** |
| and the leftovers moved too | 191 / 68 / 18 | 209 |

- **This plan lands between the last two rows.** The leftovers are single lines of state and calls; Appendix A moves most of
  them (selection, filters, scope) with their steps and marks what stays.
- **Aim: the file's `max-lines` row cleared, and the function near the third row.** The other three rows stay, at about a
  tenth, a sixth and a twentieth of today's size.
- **80 / 40 / 15 is not promised.** The only shape that could reach it folds the calls into a few composite hooks grouped
  by *when* they run, not by what they are about. That may read worse than what it replaces.
- **The shape is measured on a running prototype after M4** (step M-shape), because it fixes every later hook's
  signature. The owner then decides whether 80 / 40 / 15 is worth its price, and `code-quality-plan.md` §6 is amended if not.
- **Decided, 2026-12-24: the owner chose shape A** (`mapview-shape-decision.md`), the plan as written: each job in its own
  named file, and MapView left as the list that calls them. MapView keeps its four size exemptions. The prototype measured
  A at 432 lines / 155 statements / complexity 66 in a file of 531 lines, converted mechanically, so the third row above is
  an estimate the prototype did not reach. The composite hooks of shape B are not built.
- **What the prototype changes in later steps** (its "Changes the plan needs"): a few refs are declared above the hooks
  that use them (M16, M18, M20), and M18's row selection needs its own early slot.
- No step adds a row to `eslint-suppressions.json`, and every new file is clean on its own. Line-level disables are §3 rule 6.

## 2. Design decisions, taken once

**D1. Functions an early effect calls.** Every one of them can be provided above its first caller, so no wrapper is needed:

| function | inputs ready at | first caller |
|---|---|---|
| `resetToMyArea`, `jumpToRegion`, `fitToSpots` | 689 | 1136 |
| `clearDoorLens`, `restoredDoorFilters`, `forgetDoorFilters`, `endDoorFilterLens`, `liftDoorLens` | 707, with the row above | 1136 |
| `toggleDarkSky` | after `forgetDoorFilters` | 3361 |
| `followWindowRow`, `applyEvRow` | 1392 | 3044, 3499 |
| `selectEvRow` | 2840 | handlers only |
| `pickTopicFromDoor` | 3970 | 3992 |
| `askPlaceName` | props only | 3225 |

Four of these were built both ways in a copy: 1,672 tests passed and no dependency list changed. **While a function's own step is
still ahead, it is still a hoisted declaration and is passed as it is**, so a caller's step need not wait for it. If one
cannot be placed above, a one-line hoisted function may forward to the hook's result, only when that hook is called above
the early return, and never for a function called during render. Never a latest-value ref. #2408 added two
more that the door landing calls, `mapFrameHeight` and `phoneSheetCover`; they travel with M21.

**D2. The early return stays, and so does what is below it.** Code below it becomes a plain builder, still called below
it. It moves above only if it is pure and its PR tests it with no locations and no date. A gate component above MapView is
ruled out: it would drop the map's state when the list emptied. A child component below the return is one of M-shape's
candidates.

**D3. A hook returns one named object and it is passed whole.** The receiver destructures it before any dependency list
(`shell-app-split-plan.md` rule 4). This is what halves the function. The shell's prototype showed the price: receivers gain
unpacking lines and complexity, and a drawn child can go over its own limit. So an object is passed whole between hooks
and builders, but to a drawn child only where it is one coherent group; M-shape measures both sides, not only MapView.

**D4. State and what writes it move to one file**, which may export several hooks when the cluster has several slots. A
"slot" is the place in MapView where a call sits; it decides when its effects run.

**D5. Four lines stay in MapView**: the render-time ref read at 3579 and the three writes at 4462, 5601 and 5908. The
writes must not run on an empty render: moved up, the one at 5601 would close an open Tide section when the list empties.
`react-hooks/refs` is quiet about them today only because the React Compiler gives up on this function's hoisting. That
does **not** wait until about M23, as first written here: since M20a the skip hangs on one reference, the follow effect's
`askPlaceName` in `MapView`, and any step that moves it ends it. Appendix C lists everything that shows then. **M-shape
must lint these four lines in the final shape.**

## 3. Rules

`shell-app-split-plan.md` §4 applies, **with one change the owner should see: review size**. Its rule 11 asks for about six
lenses. §5's **review** column gives the size here: **2** (equivalence, tests) for code that draws nothing; **3** (and a
browser lens) where a step touches the camera, focus or a document listener; **full** for M20, M21, M23 and M24, which are
wide as well. In addition:

1. **Effect order is tested, not argued.** Appendix B lists every effect with its slot. A step that moves one keeps its
   place in that list.
2. **`MapContainer` never remounts while the list is not empty.** A step that touches its ancestors or props checks in a
   browser that the Leaflet container is the same node before and after. `tideUpsellMoveClocks` (728) stays one array.
3. **State that outlives the phone width** (`askSeenError`, `tidePulse`) stays in MapView or in a hook it calls.
4. **Mocks:** 12 suites mock `components/MapView.jsx`, so its path and default export stay. `selectionFocusTarget` stays
   too: `MapLabelsBigSeas.test.jsx:531` looks for its selector in this file's text. Hooks that need it are handed it.
5. **Camera steps** (M12, M14, M16, M20 to M22) run the browser matrix of #2402 and #2407: late drive times, a best bet
   due, Ask open, at 390 / 800 / 1280.
6. **Lint in the new files.** 14 `exhaustive-deps` disables exist and `set-state-in-effect` fires at six places; both are
   re-placed with their reasons rewritten. New files also meet rules MapView escapes today. `immutability`: a ref handed
   between hooks is named `…Ref`, and a function is declared above the effect that calls it. `preserve-manual-memoization`
   (M4, M7 and M19 at least): a memo keeps today's dependencies, with a line disable if the rule refuses them. Each PR lists
   its disables before and after, and M-shape reports the likely total.
7. **MapView's own branch cover is 94% from its own suites and falls to about 88.5% at M25** (the floor is 90), because
   the well-covered code leaves. M24 lists what is left uncovered, and tests it.
8. **A dropped name must not become a browser global.** In the shell's prototype `origin`, lost from a destructure, became
   `window.origin`, and lint and the build both passed. The shell series' F1 adds the lint rule; until it lands, each PR
   checks `origin`, `name`, `status`, `screen`, `location` and `event` by hand.
9. **Functions stay under 80 lines too.** Ten of the units below are at or over that today, so their files hold two or
   more functions. The brief names the split.

## 4. Order hazards

Eighteen reorderings were run in memory, eight over 1,745 tests and ten over 2,375. The ones that matter:

| must come first | must come after | why | noticed by a test |
|---|---|---|---|
| auto-select (1066) | door landing (1136) | both write the event; the last wins | yes |
| clear sentence (3942) | speak the parked sentence (3945) | the clear must not wipe it | yes |
| clear sentence (3942) | `useTopicSelection` (3970) | its sentence is added after the clear | yes |
| speak the parked sentence (3945) | High-water row vanished (4025) | the row change would speak, then clear | yes |
| **date invalidation (444)** | **night door (3469)** | **both write the kept night; the map would land on the wrong one** | **no: M0** |
| ~~`useMapCamera`'s effect (639)~~ | ~~best bet on arrival (2961)~~ | ~~it would wipe Ask's "don't pan" mark~~ *(gone with the arrival, 2026-12-31)* | — |
| tide bounds hand-off (3830), a layout effect | the area refit | meant for a refit that fires `moveend` in the same commit | yes: see below |

- **Slots no test notices (found at M15), so later steps must keep them by reading:** date invalidation moved after the
  resets or the door landing, the two resets swapped, the live-only night moved, or the aurora auto-jump moved last.
- **The tide hand-off is pinned** by `MapViewTideAfterRefit`, for the area refit after a scope switch. M0 could not pin it:
  `BoundsTracker` subscribed again on every render, so it missed a refit made in the same commit, and the Tide button went stale.
  The fix keeps the trackers' handlers to one identity. **So the callbacks passed to them (`handleTideBounds`, `setZoom`) must stay
  stable wherever a later step moves them**, and the hand-off stays a layout effect. The `FitBoundsController` path had no pin;
  M12 added one: `MapViewTideAfterRefit.test.jsx`, 'appears as the door fit brings in a place the door before it had
  left out'.
- Aurora gone (1039) stays before door landing: by reading, both write the event.
- Door landing and lens lifetime (1299) cannot both act in one commit, so that pair needs no test. Draft 1 had this wrong.
- For the other reorderings no test failed and no dependency was found. That is not proof, so the order is kept.
- Children's effects (cameras, the tide strip) run before MapView's own. Render phase, in order: the door (597), menu
  exclusivity (713), warning yield (2814), Find opened (3303).

## 5. The steps

One PR each, from that day's `main`. **Leaves** is lines / statements / complexity, before the calls that replace it.
**Slots** are the lines where the calls sit ("below" means below the early return). **Waits for** is a hard stop; the order
of the rows is a preference, by risk. Every range is in Appendix A.

| step | what moves | to | leaves | slots | risk | review | waits for |
|---|---|---|---|---|---|---|---|
| M0 | Tests only, see below | test files | — | — | low | 2 | — |
| M1 | propTypes; the four module helpers and constants; MapView's misplaced JSDoc | `MapView.propTypes.js`, `utils/` | file ~190 | — | lowest | 2 | — |
| M2 | Empty states, panel placement, region rows | util builders | 48/21/37 | below | low | 2 | — |
| M3 | List and counts, then the prop bundles | util builders | 178/20/48 | below | low | 2 | M0 |
| M4 | View publish: header and route; Escape and stepper | `useMapHeader`, `useMapViewDoors`, a header builder | 83/36/62 | 2849, 3111 | low | 2 | — |
| **M-shape** | **Throwaway prototype of D3 over the whole function; a docs PR; the owner's decision (§1)** | — | — | — | — | — | M4 |
| M5 | Heat field model | `useMapField` | 128/21/10 | 1530 | low | 2 | tests for the astro branch |
| M6 | Dates, rating accessors, place pools | `useMapDates`, `useMapRatings`, `useMapPlacePools` | 159/22/15 | 1415, 2006 | low | 2 | — |
| M7 | Topic data; the older-day labels | `useMapTopicData`, a builder | 45/10/11 | 3882, below | low | 2 | — |
| M8 | Aurora and night answers | `useMapNight` | 62/30/18 | 952, 1473, 2478, 2598 | medium | 2 | — |
| M9 | Clock ticks: state, pastness timer, High-water deadline (first pin, below) | `useMapClockTicks` | 58/6/4 | 949, 2520, 4072 | medium | 2 | M0 |
| M10 | Scope pool, events, verdicts | `useMapWindowEvents` | 104/25/26 | 2611 | medium | 2 | — |
| | *— the best early stop: about 2,010 lines and complexity about 360 left —* | | | | | | |
| M11 | Tide upsell and strip toggle | `useTideUpsell` | 67/19/6 | 3613 | medium | 3 | M-shape |
| M12 | Tide cues; label spots; the bounds hand-off; big seas; the pulse. The strip model is a builder below. MapView reads the bounds (3579) between the first two calls and passes them in | `useMapTide`, `useMapSpots` | 124/34/21 | 936, 3580, 3742, 3782, 3830, 3843 | high | 3 | M0 |
| M13 | Reach; filter toggles after the door's filter functions; clear-all and the count as a builder below | `useMapReach`, `useMapFilterActions` | 71/26/24 | 506, after 707 | medium | 2 | — |
| M14 | Scope and camera state; frame bounds and jumps | `useMapScope` | 55/17/32 | 633, 689, 1909 | medium | 3 | M0 |
| M15 | Window state, date invalidation, resets, aurora auto-jump, the live-only night, the row writers | `useMapWindow` | 100/15/7 | 398, 444, 1039, 1392, 1958, 3138 | high | 3 | M0 |
| M16 | Best bet on arrival *(removed 2026-12-31, owner)* | ~~`useBestBetArrival`~~ | 37/6/0 | 2945, below the camera's | medium | 3 | M0; `droppedSelection` must be declared above M21's slot |
| M17 | Older-day landing | `useOlderDayLanding` | 34/7/2 | 3498 | low | 2 | — |
| M18 | Status sentence (its state stays at 454, where earlier hooks need it), then topics, then High-water expiry | `useMapSentence`, `useMapTopics`, `useHighWaterExpiry` | 146/32/11 | 454, 3931, 3970, 4021, 4097 | high | 3 | M0; `pendingTopicAnnounce` must be declared above M19's lens; `pickTopicFromDoor` calls `selectEvRow`, whose early slot M15 provides (`useMapRowWriters`) |
| M19 | Warnings and lens | `useWarningLens` | 145/28/25 | 707, 2757, 3001 | medium-high | 3 | — |
| M20 | Ask; then selection and focus return. `panelPickNav`, `askMode` and `askInset` are builders below | `useMapAsk`, `useMapSelection` | 156/37/33 | 451, 468, 727, 2847, 3156, 3836 | high, two PRs | full | tests for 5410–5420; the ask nonce refs must be declared above the selection functions; `MapLabelsBigSeas.test.jsx` reads `MapView`'s text for the focus selector, so rule 4 applies when `useMapSelection` moves |
| M21 | Plan door landing and night; then the lens and its lifetime. `doorLens` is a builder below | `usePlanDoor`, `useDoorLens` | 206/51/41 | 586, 707, 1136, 3454 | **highest**, two PRs | full | M0 |
| M22 | Find | `useMapFind` | 65/11/9 | 3289 | medium | 3 | tests for 3319–3340 |
| M23 | Menus, panels and releases as hooks; then the Escape ladder as a builder below. `useMapDialogs` must be called just above `useMapScope`, which takes `setOpenMapMenu` | `useMapDialogs`, `buildEscapeLadder` | 172/45/28 | 689, 767, 1326, 4205 | high, two PRs | full | — |
| M24 | The JSX's prop objects | builders in `components/map/` | JSX 469 → ~40 | below | medium | full | all above |
| M25 | The 52 defaults | `withMapDefaults*`: `=== undefined`, never a spread | complexity ~52 | top | medium | 2 | W-final, whose pattern it copies |

**M9 first pins the High-water deadline timer on its own.** M0 does not: "noticed within one slice" stays green when only
that timer waits in one piece, or is never armed, because the pastness timer covers the same instant (it goes red only
when both timers wait in one piece). M9 adds a test inside the gap between the two, or shows the timer is redundant.

M5 to M10 were built before M-shape was decided; the choice of A changes nothing in them. `useMapFilters` and `useMapEvents` are taken (by our own hook and by react-leaflet), hence the names above.

**M0** adds tests for:

- the two unpinned orders in §4 (date invalidation, and the camera before best bet on arrival);
- **which render's function is called**: a region door that arrives with new `heat.spots`, and a door that follows a
  changed area. A copy that called the previous render's functions passed all 429 tests run on it;
- the thinly covered branches: High-water expiry (76%), clock ticks (81%), list and counts (84%).

## 6. Other work in the same files

- **The place card series** (`one-place-card-plan.md`, another session). Phases 1 to 4 have merged. Phase 4 (#2427)
  deleted the four-day sheet, the `onOpenLocationSheet` prop and `handleOpenLocationSheet`, so **the waits of M15, M20,
  M21, M23 and M24 on it are met**. It changed what those steps move, so each reads its ranges again.
- **`MapPlaceBody.jsx` needs no split** (measured 2026-12-24): the place card series took it from about 900 lines to 267,
  and it has no suppression row. `MapCallout.jsx` and `MapPlacePanel.jsx` beside it are
  within the length and complexity limits. `UserSettingsModal` and `RegisterPage` are done.
- The door-frame fix (#2412) has merged; M12, M14, M16, M20, M21 and M24 no longer wait for it.
- MapView changes on most days. Each step is small and starts from that day's `main`. Where another PR conflicts, the
  refactor gives way and is redone.
- W-final (`WindowFirstShell.jsx`) does not touch this file, so the two series can run side by side, except for M25.

## 7. Faults found on the way, each fixed in its own PR

| what | status |
|---|---|
| A warning's door that steps the map to another window is never announced: one effect sets the sentence, a later one clears it in the same commit (3044, 3942) | fixed, #2411 |
| An Ask answer that opens a place crashes the map when it has no locations: the effect at 3225 reads `askMayOpenPlace`, declared below the early return | fixed, #2432: the two flags are declared beside `dockPickOn` |
| Closing a place whose chip is drawn only because it is selected may lose focus | fixed, #2411 |
| Aurora and astro confidence may keep yesterday's strength over UK midnight (1734, 1748) | fixed, #2411 |
| After a scope change the tide strip may show the old view's places until the next pan (§4) | fixed, #2430 |
| A failed older-day fetch retried between a day's rows arriving and its landing effect loads the day, but the map does not move to it (old and rare; not caused by M17) | open |
| `placeShiftNonce` is the constant 0 and still passed down | removed (2026-12-26, last small-screen faults) |
| With a place selected, a plain door drops it and waits for its card; if the reader picks that same place again meanwhile, the best bet replaces their pick (`useBestBetArrival`'s `stale` compares only the door's nonce and the name) | gone: the arrival was removed (2026-12-31) |

## 8. Gates

`shell-app-split-plan.md` rules 10 and 12. Each step records the counted lines, statements and complexity of the function
and the file, before and after, in §9.

## 9. Log

| step | branch | PR | date | function | file | notes |
|---|---|---|---|---|---|---|
| M1 | `refactor/mapview-m1` | #2439 | 2026-12-23 | 2,822 / 557 / 590 → unchanged | 3,166 → 2,965 | `MapView.propTypes.js`, `utils/mapViewHelpers.js` (pinned), `utils/mapViewConstants.js` |
| M2 | `refactor/mapview-m2` | #2448 | 2026-12-23 | 2,822 / 557 / 590 → 2,796 / 540 / 553 | 2,965 → 2,939 | `utils/mapEmptyStates.js`, `utils/mapPlacePlacement.js`, `utils/mapJumpRows.js`; the no-data early return stays |
| M3 | `refactor/mapview-m3` | #2459 | 2026-12-23 | 2,796 / 540 / 553 → 2,648 / 525 / 487 | 2,939 → 2,785 | `utils/mapScopeCounts.js`, `utils/mapWindowPanel.js`, `utils/mapList.js`, `utils/mapBarProps.js`; `olderDay` stays |
| M4 | `refactor/mapview-m4` | #2461 | 2026-12-24 | 2,648 / 525 / 487 → 2,570 / 492 / 425 | 2,785 → 2,707 | `hooks/useMapHeader.js`, `hooks/useMapViewDoors.js`, `utils/mapHeader.js` (reuses M3's `planCardFor`); `headerBest` has its own file-local hook, so no new disable; one `exhaustive-deps` moved |
| M5 | `refactor/mapview-m5` | #2465 | 2026-12-24 | 2,570 / 492 / 425 → 2,452 / 475 / 416 | 2,707 → 2,588 | `hooks/useMapField.js`, `utils/mapField.js`; astro pinned through `MapView` first; no lint disables before or after. Measured on M4; merged after M7 and M8, where it goes 2,491 / 457 / 396 → 2,373 / 440 / 387 and the file 2,619 → 2,500 |
| M6 | `refactor/mapview-m6` | #2469 | 2026-12-24 | 2,255 / 428 / 358 (M5 and M7–M10 in) → 2,108 / 408 / 342 | 2,380 → 2,224 | `hooks/useMapDates.js`, `hooks/useMapRatings.js`, `hooks/useMapPlacePools.js`. Order: `useMapDates` is called just after `useMapNight` and above the effect that drops an aurora night when aurora goes away, so above the door landing effect (M21) that reads `mapTodayStr` and `activeWindowPast`; it holds memos and no effect, it passed no memo or effect that feeds it, and every input is declared above the call. The preview nights stay with M8's `useMapNightPreview`, which takes `mapTodayStr` and `horizonDates` from it. `useMapRatings` then `useMapPlacePools` stay where their code was. `ratingKnown` lost a nested ternary; no lint disables before or after |
| M7 | `refactor/mapview-m7` | #2462 | 2026-12-24 | 2,570 / 492 / 425 → 2,538 / 483 / 414 | 2,707 → 2,671 | `hooks/useMapTopicData.js` (`useMapTopicData`, and a file-local `useTopicScopeNames` because `preserve-manual-memoization` refused the scope memo), `utils/mapOlderDayLabels.js`; no disable, no effect, the memos keep their order in one slot |
| M8 | `refactor/mapview-m8` | #2463 | 2026-12-24 | 2,538 / 483 / 414 → 2,491 / 457 / 396 | 2,671 → 2,619 | `hooks/useMapNight.js` in the four planned slots (`useMapNight`, `useMapNightPreview`, `useMapLiveNight`, `useMapNightOnScreen`), `useMapNight`'s result passed on whole as `night`; no disable; effects in the same order (viewline, night answers, then the two preview runs). The viewline-before-night-answers order has no pin: under the app's `AuroraViewlineProvider` the viewline effect only counts a consumer and the provider asks in a later commit, so a swap changes nothing observable |
| M9 | `refactor/mapview-m9` | #2467 | 2026-12-24 | 2,373 / 440 / 387 → 2,319 / 438 / 384 | 2,500 → 2,447 | `hooks/useMapClockTicks.js` (state, pastness timer, High-water deadline). The deadline timer is not redundant: it also looks as soon as a row is picked, so one that ended during a sleep is left at once. Pinned first, with the lent-tide boundary. In its own file the hook missed the per-file branch floor, so four `timer != null` guards before `clearTimeout` and one `?? null` (both no-ops) went |
| M10 | `refactor/mapview-m10` (stacked on M9) | #2468 | 2026-12-24 | 2,319 / 438 / 384 → 2,255 / 428 / 358 | 2,447 → 2,379 | `hooks/useMapWindowEvents.js` (scope pool, served rows, scoped times, verdicts, pick facts), `utils/mapWindowRows.js` (pending night ids, window position). Five hooks and two builders in place of one. Pinned first: the event list takes up each changed input on that change's own render (only `role` is unpinned: a Lite reader is never sent aurora dates) |
| M11 | `refactor/mapview-m11` | #2474 | 2026-12-24 | 2,108 / 408 / 342 → 2,050 / 392 / 336 | 2,224 → 2,166 | `hooks/useTideUpsell.js`: `useTideUpsellAnchors` (refs, id, move clocks) and `useTideUpsell` (with file-local closers and dismissal hooks), each called where its code was, so the four effects keep their order. The two `set-state-in-effect` disables go (the setter is now a parameter) and its setter joins three dependency lists; `tideUpsellMoveClocks` lists `askMoveClockRef` too. Disables in `MapView` 17 → 15, none in the hook. Pinned first: an open Tide strip does not survive the phone width. Review added pins for the doors, the focus returns and which menus the closers leave open. `askMoveClockRef` in the move clocks is not pinned: only Ask's camera writes it, Ask is Pro and Admin, and the upsell is Lite |
| M12 | `refactor/mapview-m12` | #2477 | 2026-12-24 | 2,050 / 392 / 336 → 1,957 / 367 / 316 | 2,166 → 2,071 | `hooks/useMapTide.js` (`useMapTideBounds`, `useMapTideCues`, `useTidePulse`, `useTideHandOff`), `hooks/useMapSpots.js` (`useMapSpots`, `useBigSeasChips`) and `utils/mapTideStripView.js`. Four tide calls, not two: the upsell reads the cues and its effects precede the pulse, and the hand-off reads the labelled spots. Big seas is its own call after the layout effect. The layout effect's three refs join its dependencies; every memo keeps its own. Disables in `MapView` 15 → 15, none in the new files. Pinned first: the door fit's path of the hand-off, the bounds tracker's one subscription, the pulse across a width change, no chips while the big-seas day is ahead. After the mutants: the strip after a pan that keeps some coast. Two arguments have no visible effect: `tideGatePool` to the hand-off (the labelled spots hold the whole gate pool, so the strip half of the signature already moves) and `mapEvents` to big seas (only the compact day and the jump row read it, and `MapView` reads neither) |
| M13 | `refactor/mapview-m13` | #2487 | 2026-12-24 | 1,957 / 367 / 316 → 1,917 / 347 / 290 | 2,071 → 2,033 | `hooks/useMapReach.js`, `utils/mapReachFacts.js`, `utils/mapFilterSummary.js`. **No `useMapFilterActions`:** three of the four toggles only passed a call on to `filters`, so they are gone and the toolbar builder is handed `filters`' own (stable) actions; the fourth, `toggleTypeFilter`, tells the door's filter lens and now sits beside `toggleDarkSky`, its twin. The Filters count and "Clear all" are built where the door's lens is known, below `liftDoorLens`, because Clear all reads it. No effect moved (none in the step); the two `useState`s are called at the slot they had. Memo dependencies unchanged; disables in `MapView` 15 → 15, none in the new files. Pinned first: no miles away from home, a Find pick relaxing the drive filter, the type count, "Clear all" putting the tier back to Any. All 25 argument mutants are caught |
| M14 | `refactor/mapview-m14` | #2489 | 2026-12-24 | 1,917 / 347 / 290 → 1,875 / 333 / 260 | 2,033 → 1,992 | `hooks/useMapScope.js` (the states `heatArea`, `picksView`, `jumpFitOverride`; `resetToMyArea`, `jumpToRegion`, `fitToSpots`, `clearRegionJump`; the reset row's label) and `utils/mapFrame.js` (`buildMapFrame`). `mountDoorNonce` stays in `MapView`: it belongs to the door, not the scope. The `heatBounds` prop bundle stays at the mount: it needs five inputs the builder has no use for. The hook is called right after the `openMapMenu` state, so no setter is wrapped and the menu state did not move; the three scope `useState`s are therefore called later than they were, with no effect between that reads them. No effect moved. The actions are still plain functions, so the door effect reads its own render's. Disables in `MapView` 15 → 15, none in the new files. Pinned first: the same region picked twice refits, the reset row's away label, a door with no region leaving the sub-region frame. Of 32 behaviour mutants on the unmoved file two more survive as equivalent (an unshaped body never has `allowedBounds`; a heat that is not enabled has no area box). D2: the reset row's `jumpResetArea`, label and `jumpResetScope` were computed below the early return and now run above it, on the empty state too (`MapViewEmptyState.test.jsx`) |
| M15 | `refactor/mapview-m15` | #2491 | 2026-12-25 | 1,875 / 333 / 260 → 1,791 / 323 / 253 | 1,992 → 1,911 | `hooks/useMapWindow.js`: `useMapWindowState` (with the date invalidation effect), `useMapWindowResets` (aurora gone, then auto-select), `useAuroraAutoJump`, `useLiveOnlyNight`, each called where its code was, so the five effects keep their order; `useMapRowWriters` (`followWindowRow`, `selectEvRow`, `applyEvRow`, still plain functions) is called below `useMapScreen`, above the first effect that calls one. No set-state-during-render in the step. The effects in the hooks now list the setters handed to them. Disables in `MapView` 15 → 15, none in the hook. The writers that stay with their steps: the plan door (M21), the warning lens (M19), Ask (M20), Find (M22), High-water expiry (M18). Pinned first with 46 mutants on the unmoved file: 26 were caught, 12 more are caught by new tests (`MapViewWindowWriters.test.jsx`, one in `MapViewAuroraNight.test.jsx`), 5 change nothing the app can reach (the echo of a forwarded date with a kept night, and a kept night left behind by either reset). Three of the live-only night's guards, first listed here as unreachable, are reachable on the aurora-only map and are now pinned in `MapViewAuroraOnlyTab.test.jsx`; review also found that an unconditional `forwardedDateRef` write survived, now pinned in `MapViewWindowWriters.test.jsx`. The line numbers in this row's table and in Appendices A and B are at `3bff98213` and no longer apply |
| M16 (hook since removed) | `refactor/mapview-m16` | #2493 | 2026-12-25 | 1,794 / 323 / 253 → 1,759 / 318 / 253 | 1,914 → 1,880 | `hooks/useBestBetArrival.js` (the arrival effect, the "not a layer yet" effect and the reader-touched listener, with their three refs), called where the code was, below `useMapCamera`, so the effect order is unchanged: camera hook, then these three, then the warning lens. `droppedSelectionRef` is declared in `MapView` above `spendTopicDoor` and handed in: the door landing writes it and stays above M21's slot, so the hook cannot own it. It returns `arrivalSpentNonceRef` (place placement) and `arrivalOpenNameRef` (Escape ladder). The dependency lists gained the stable setter and the two refs handed in. No new lint disable (15 → 15). Pins written on the unmoved file (`MapViewBestBetArrival`): of 30 mutants 15 were already caught, 13 are newly pinned, 2 change nothing the app can reach (`stale` without its nonce check; a different place keeping the arrival's name, which the first touch or the next close clears anyway). The 10 argument mutants are all caught. |
| M17 | `refactor/mapview-m17` (from M15) | #2498 | 2026-12-25 | 1,791 / 323 / 253 → 1,764 / 320 / 253 | 1,911 → 1,885 | `hooks/useOlderDayLanding.js`: the landing ref and effect, `startOlderLoad` and `loadOlderFromPeek`, called where they were, so the effect keeps its slot (the static effect order of `MapView` and its hooks, 68 lines, is the same before and after). `applyEvRow` is passed in; the older-day labels stay with M7's builder and `olderDay` stays. Disables in `MapView` 15 → 14, one moved with its effect. Pinned first: the landing resets the star floor as a step does (`applyEvRow`, not `followWindowRow`). `canLoadOlder`'s guard, and the loading-date match (a next day can be asked for before the last one has landed, §7), are pinned on the hook. Not pinned: the other three guards of `startOlderLoad` (the controls are drawn and enabled only when they pass), the pending clear, and the solar-kind filter (no night row is a sunrise or sunset) |
| M18 | `refactor/mapview-m18` (from M17, then main) | #2501 | 2026-12-25 | 1,622 / 300 / 245 → 1,507 / 274 / 234 | 1,743 → 1,632 | `hooks/useMapSentence.js` (`useMapSentenceState`, `useMapSentenceClears`, `useMapSentenceTimeout`), `hooks/useMapTopics.js` (`useMapTopics`: selection, topic door, chip press; `useMapTopicMarks`: marks, spot lists, chip props) and `hooks/useHighWaterExpiry.js`, one commit each, each called where its code was, so the effects keep their order (69-line list identical but for the setters and refs now listed as dependencies). `pendingTopicAnnounce` moved up to the sentence's early slot; `pickTopicFromDoor` now sits above the door effect in its hook. The `set-state-in-effect` disable block went: nothing reports without it, but only because the rule cannot see a setter passed to a hook as an argument; the three synchronous clears are unchanged. The pull-down's two row moves stay in `MapView`. Three mutants of the High-water expiry are unpinned because no reader sequence reaches them: the `forwardedDateRef` write (the kept night is already cleared in the same batch and `App` accepts the forwarded date, so the date effect changes nothing with or without it), `setLocalNightDate(null)` (every writer that can put the map on the High-water row has already cleared the kept night, and picking a night leaves the row) and `auroraNight` (only night rows are tested against it, and a night is the target only when no solar window can be reached, i.e. a forecast that ends before the day does) |
| M19 | `refactor/mapview-m19` | #2497 | 2026-12-25 | 1,767 / 319 / 253 → 1,645 / 303 / 244 | 1,888 → 1,765 | `hooks/useWarningLens.js`: `useWarningLensState`, `useWarningLensFacts` and `useWarningLens` (lifetime, entry and strip-focus effects, with file-local `useWarningFit`, `useWarningEntry` and `warningLensActions`), each called where its code was, so the effect order is unchanged. The window-step rule, the door's `setWarnFilter` (M21), `clearDoorLens` and the Escape ladder stay. `pendingTopicAnnounce` moves up above the lens call (M18 owns its other users). The lifetime effect's dependencies gain the setter handed in, and the coverage memo names the region id first (the compiler rule). Disables 15 → 15 (14 in `MapView`, 1 moved with the entry effect). Pins written on the unmoved file (`MapViewWarningLens`): of 50 mutants 24 were already caught and most others are now pinned. Left unpinned: `visibleLocations` in the two hidden-count memos' dependencies, the phone place sheet's own height in the camera clearance (only that a finite clearance survives an open place), a view closed before the first reply, and the dependency on the event list in the entry effect. Change nothing the app can reach: the event-kind check in the two applies answers, the gate and stood-down tests in the hidden count (and so `activeStates`), an unknown warning picked or toggled, and the entry's wait for its target window. Argument mutants: all 31 of `useWarningLens` caught, 8 of 9 of the facts hook (`activeStates`) |
| M20a | `refactor/mapview-m20a` | #2504 | 2026-12-25 | 1,507 / 274 / 234 → 1,422 / 261 / 210 | 1,632 → 1,548 | `hooks/useMapAsk.js`: `useMapAsk` (newest choice, published context), `followAskChoice` (the follow effect's body) and `mapAskHandlers` (below the early return); `utils/mapAsk.js`: `askPlaceName`, `askSelectionFor`, `askInsetFor`, `askPlaceCoverFor`, `panelPickNavFor`. `askMode`, `peekResting` and `peekTarget` stay: each is already one call into `utils/askPeek.js`. The follow effect's ten-line shell stays in `MapView`, same slot, deps and disable: its reference to `askPlaceName` is what keeps React Compiler skipping the component (D5, Appendix C). Effect order unchanged. Sizes are against main with M17 and M18 merged in. Disables 10 → 10 (9 in `MapView`, 1 moved). Pinned on the unmoved file: the panel's pick arrows, a choice reading its own commit's places and windows, the sheet cover, empty-scope context names, a spent step, an open menu under a pick press. Of 41 mutants of the Ask block 34 were already caught, 6 more are pinned and 1 changes nothing (leaving a superseded choice unspent: the overtaken mark only rises). Separately, of 15 mutants of the arrows, 14 are caught and the `placePanelAny` gate changes nothing (no card without a selected place). Review added pins for: unscoped after Everywhere, republishing on the scope's regions alone and the area's label alone, a waiting night pick with the Windows section open, and the follow being done in one tick. All 53 argument mutants are caught |
| M20b | `refactor/mapview-m20b` | #2535 | 2026-12-25 | 1,422 / 261 / 210 → 1,390 / 254 / 210 | 1,548 → 1,516 | `hooks/useMapSelection.js`: `useMapSelectionState` (the selected name, the opener and the pick-step refs) and `mapSelectionActions` (below the early return: tap, close, clear keeping focus, Back to Ask, the sheet's button press). `selectionFocusTarget` stays in `MapView` and is handed in (rule 4). The drop-selection writes stay with their owners (door, Find, scope, dock). No effect moved. Disables unchanged (9). Pinned on the unmoved file: the dropped chip looked for two paints on, `preventScroll`, the marker and pick-card order on Back to Ask, a card that has left the page, the panel down before focus moves, the opener forgotten, an invisible marker, a topic-only mark. All 26 mutants of that pass and all 10 argument mutants are caught. Review found more that survived, now pinned: the marker read before the clear, Escape forgetting the opener, and three wirings (the dock's way back, the region panel's row and the List row) |
| M21 (PR1) | `refactor/mapview-m21a` | #2565 | 2026-12-25 | 1,333 / 244 / 201 → 1,235 / 235 / 196 | 1,456 → 1,353 | `hooks/usePlanDoor.js`: `usePlanDoor` (the landing effect, with file-local writers for the window, the floor/scope/camera and the place) and `useNightDoor`, each called where its effect sat, so the effect order is unchanged. The door's filter lens (`applyDoorFilterLens`), the lens's lifetime and `doorLens` stay for PR2; `usePlanDoor` is handed `applyDoorFilterLens` as it stands. The two `exhaustive-deps` disables moved with their effects. Pinned first by `MapViewDoorPins` (#2514) |
| M22 | `refactor/mapview-m22` (from M18) | #2546 | 2026-12-25 | 1,390 / 254 / 210 → 1,333 / 244 / 201 | 1,516 → 1,456 | `hooks/useMapFind.js`, called where the code was (after the Ask follow effect, before the plan night row), so the effect order is unchanged (69-line list identical). The Find-opened adjustment stays render-time on `MapView`'s `openMapMenu`, seeded with `findOpen`. No disable added; none of the old compiler-lint errors appeared. Pins added to `MapViewFind` on the unmoved file, then more for four mutants that survived; all 26 dropped-argument mutants are caught. After review, pins for `heatArea` passed as always true, the render-time close moved to an effect, a close on Find's closing edge, and `fitToSpots` given the area's name. Still unpinned: the `useState(findOpen)` seed (at mount no menu is open either way), the `null` picker key of a Find area (any key matching no list entry reads the same), the hook's place against the Ask follow and plan-night effects, and the pick effect's one-microtask deferral |
| M21 (PR2) | `refactor/mapview-m21b` | #2593 | 2026-12-25 | 1,235 / 235 / 196 → 1,109 / 198 / 162 | 1,353 → 1,223 | `hooks/useDoorLens.js`: `useDoorLens` (the last plan door, the record, `applyDoorFilterLens`, the clears, the two filter toggles that report to the record), called above `usePlanDoor`; `useDoorLensLifetime`, called where its effect sat; `buildDoorLens` (words, standing flag, `liftDoorLens`), a plain builder below the early return. The effects register in the same order (240 registrations compared at runtime, old against new). Disables 6 → 6, one moved with its effect. Pinned first by `MapViewDoorLens`. Of 79 faults planted on the unmoved file 68 are caught. The 11 left change nothing the app's doors can reach: the two selection rules for a pins-only door (such a door names no place, so it drops the selection anyway), a removal recorded on a lens that is not standing, the pre-door dark-sky value after the reader switched it off, a switch-ON reported as a removal (subject and dark sky), the night row found by the door's date (always the night's date), the place applied before the lens (no door carries both a place and a set that excludes it), the kept night left by a named or a stale-window door (every way back into a night writes it again), and the topic effect reading the night door's nonce ref (no sequence found) |
| M23 (PR1) | `refactor/mapview-m23-pins` | #2619 | 2026-12-26 | 1,109 / 198 / 162 → 1,048 / 175 / 159 | 1,223 → 1,162 | `hooks/useMapDialogs.js`: `useMapDialogs` (the menu switch, warning and Best bet, drilldown level, opener and peek refs, `toggleWarning`; above `useMapScope`), `useMapDialogRescues` (Tide-section and orphaned-drilldown effects, at their slot; `MapView` still writes `tideCloseGateRef` and `drilldownOpenRef`) and `useMapSheetReleases` (the three releases, at their slot). The legend release, the Escape ladder and the open/close actions stay for PR2. Effect order identical on the 69-line list apart from the setters added to five dependency lists (all stable). Three lint disables went (two `exhaustive-deps` on the no-array effects, one `set-state-in-effect` on the legend release) only because the rules cannot see a setter passed from a hook. Pins first (`MapViewMenus`, `MapViewMenusAsk`) |
| M23 (PR2) | `refactor/mapview-m23b-escape` (from PR1) | #2633 | 2026-12-26 | 1,048 / 175 / 159 → 985 / 169 / 159 | 1,162 → 1,099 | `utils/mapDialogActions.js` (`buildDialogActions`: close the warning and Best bet with focus back, the Best bet toggle, open and close the drilldown) and `utils/mapEscapeLadder.js` (`buildEscapeLadder`: `closeInnerLayer`, `handleMapPaneKeyDown`), plain builders below the early return, rung order unchanged. `escapeCloseRef.current = closeInnerLayer` stays in `MapView` (D5). No effect moved, no suppression row added. Pins first (`MapViewMenus`: the Best bet and the region panel over a selected place, warning and Best bet over a topic, place over the lens, an earlier rung leaving a topic door standing). Old against new over random presses, Escapes from pane and header, width changes, doors and a hidden pane: identical HTML, focus and ladder answers. All 30 argument drops at the two calls are caught. The Best bet toggle with no selected card cannot happen through `MapView` (the pill is drawn only with a card) and is tested on the builder |
| M24 | `refactor/mapview-m24-jsx-props` (from M23 PR2) | #2644 | 2026-12-26 | 985 / 169 / 159 → 682 / 182 / 124 | 1,099 → 801 | `components/map/`: `mapCanvasProps`, `mapCardProps`, `mapToolbarProps`, `mapTopLeftProps`, `mapPhonePeekProps`, `mapBottomLeftProps` (`build…Props`, plain builders, no memo, no hook), called just above the `return`; MapView hands each child one spread. The drilldown's props stay inline (a builder for them took 26 arguments to make 27 props). The pane root, the `MapContainer` subtree, `MapLensLine`, `MapStatusAndDoors`, the empty pills, the phone's chips column, the toast and the counts stay inline. Hook results are also named whole so a builder can take one. **Statements rose, 169 → 182** (five builder results, nine hook results named, one const gone); the four size rows stay, counts unchanged. `pendingTopicAnnounce` is now `pendingTopicAnnounceRef` (MapView and `useMapSentence`). Pins first (`MapViewChildProps`: every child's prop names, undefined and null, identity across renders). Old against new over random sequences in jsdom (0 differences) and in Chromium at 390 / 800 / 1280, both themes (no DOM difference once ordered by id; the two lazy map layers insert in either order) |
| M25 | `refactor/mapview-m25-defaults` | #2663 | 2026-12-26 | 682 / 182 / 124 → 695 / 183 / 72 | 801 → 811 | `components/map/mapViewDefaults.js` (the 52 defaults, grouped), applied with `utils/withDefaults.js`; MapView still names all 56 props. `briefingScores` and `seasonalFeatures` were new on every render when left out; the app never leaves either out (`WindowFirstMapPane` defaults both, its one mount), so each is now one value (`NO_BRIEFING_SCORES`, `NO_SEASONAL_FEATURES`), and eight paths left the renewed lists of `MapViewChildProps`: `briefingScores` (toast), `card.getRatingForLocation`, `card.ratingFor`, `labels.spots`, `status.getRatingForLocation`, `warnings.hiddenById` and `seasonalFeatures` (both Filters mounts). No other group of locals is passed as one: each name goes to builders that take different subsets, so a group would move the destructuring into them without shortening anything. The full `names` lists stay: an added prop that is `undefined` is noticed by them alone. **Reading the props through a call ended React Compiler's skip of `MapView`** (Appendix C), so `askPlaceName` moved above the follow effect and lint disables go 2 → 5. MapView's prop essay moved to `MapView.propTypes.js`; its header is now the outline. Pins first (`MapViewPropDefaults`) |

## 10. What the reviews of draft 1 changed

- The end state was wrong: draft 1 left out the calls that build the prop objects, so it would have cleared no suppression
  row. Passing whole objects does better, and the shape is now settled after M4 instead of at the end.
- Wrappers for hoisted functions are a fallback, not the rule. Code below the early return stays below it.
- One order pin was impossible and went; two real, unpinned orders were added.
- Steps with several slots say so, and M17 and M18 have corrected sizes.
- The waits now cover phases 3 and 4 of the place card series, not only #2408.
- Draft 2 was wrong that MapView can keep its four ref lines without a lint exception. It also mixed hard waits with
  preferences, missed two slots, and used two hook names that are taken.

---

## Appendix A. Where each concern sits (at `3bff98213`)

| concern | ranges | step |
|---|---|---|
| role, theme | 382–397 | stays |
| window choice | 398–450, 1039–1077, 1958–1985, 3135–3141, 3419–3447, 5244–5327 | M15 |
| selection, focus return | 451, 468–470, 2317, 5355–5421 | M20 |
| pane, zoom, chrome measures | 452, 457–466, 676–682 | stays |
| status sentence | 454 (state stays), 3931, 3942–3952, 3960–3969, 4097–4101 | M18 |
| reader filters | 473–477, 1500–1524, 4341–4364, 4881–4884 | M13 |
| reach, drive, home geography | 506–576, 4243–4312 | M13 |
| plan door | 586–624, 641, 1136–1304, 3454–3479, 4825–4879, 4891–4987 | M21 |
| scope and camera | 633–639, 648–671, 1909–1919, 4812–4817, 5006–5111 | M14 |
| menus, panels, Escape | 689–722, 767–810, 834–917, 1326–1376, 4205–4217, 4460–4462, 4489–4510, 5206–5223, 5431–5434, 5476–5479, 5601–5604, 5810–5908 | M23 |
| tide view, cues, strip | 936–946, 3571–3604, 3740–3767, 3830–3834, 4411–4430, 5576–5585 | M12 |
| tide upsell, strip toggle | 728–732, 3613–3721 | M11 |
| aurora and night answers | 952–1032, 1473–1498, 2478–2500, 2598–2605 | M8 |
| clock ticks | 949–951, 1392 (moves with M6), 2520–2555, 4072–4096 | M9 |
| heat field model | 1530–1900 | M5 |
| rating accessors, places | 1415–1461, 1528, 2006–2300, 2331–2396 | M6 |
| scope pool, events, verdicts | 2437–2464, 2503–2506, 2556–2591, 2611–2751 | M10 |
| warnings and lens | 707–710, 2757–2828, 3001–3108 | M19 |
| view publish | 2840, 2849–2940, 3111–3122 | M4 |
| best bet on arrival | 2945–2997 | M16 |
| Ask | 727, 734–742, 2847–2848, 3156–3283, 3836–3837, 4220–4233, 5441–5463, 5485–5566 | M20 |
| Find | 3289–3402 | M22 |
| older day | 3498–3546, 5761–5766 | M17, M7 |
| label spots, big seas | 3782–3823, 3843–3876 | M12 |
| hot topics | 3882–3930, 3970–4007, 4104–4203 | M7 (data), M18 |
| High-water row expiry | 3934, 3957, 4021–4064 | M18 |
| window panel, list, counts | 4322–4326, 4372–4398, 4463–4483, 4516–4620 | M3 |
| empty states, placement, region rows | 4314, 4648–4747, 4782–4804 | M2 |
| prop bundles | 5612–5758, 5910–5916 | M3 |
| the two peek values | 3553–3554 | stays |
| `handleOpenLocationSheet` | 5146–5190 | removed by place card phase 4 |
| JSX | 5917–6479 | M24 |

## Appendix B. Every effect, in order (at `3bff98213`)

Hooks MapView calls are in brackets. "Every commit" means no dependency list.

| line | what it does |
|---|---|
| (383) | `useIsMobile` |
| 444 | drop the kept night when the date changes |
| 576 | fetch travel ranges |
| (639, 681, 682) | `useMapCamera`; `useMapMeasurements`; `usePlaceBesideAsk` |
| 861, 901 | Tide section rescue; region panel focus rescue (every commit) |
| (1013, 1024) | aurora viewline; night answers |
| 1039, 1066 | aurora gone; auto-select the event |
| 1136, 1299 | door landing; lens lifetime |
| 1326, 1343, 1370 | close the peek; close phone sheets; close the Ask peek |
| (1493) | `useNightPreviewRuns`, 2 effects |
| 1959 | aurora auto-jump |
| 2521 | pastness timer, with `visibilitychange` |
| 2809 | clear a withdrawn warning |
| 2922, 2937 | publish the header; publish the route |
| 2961, 2982, 2989 | best bet on arrival; "seen" flag; document `pointerdown`, `keydown`, `focusin` (capture) |
| 3001, 3044, 3104 | warning lens lifetime; warning door; strip focus (every commit) |
| 3113, 3120 | publish the Escape closer; publish the stepper |
| 3138 | live-only night |
| 3163, 3183, 3225 | Ask: newest nonce; context; follow |
| 3361, 3469, 3499 | Find; night door; older-day landing |
| (3629) | `useOutsideDismiss`, 2 effects |
| 3638, 3686, 3690, 3742 | phone tide menus; upsell on selection; upsell on window; pulse |
| **3830** | **layout effect:** tide places handed to the bounds handler |
| 3942, 3945, 3951, 3952 | clear the sentence; speak the parked one; clear on pane; clear on retry |
| (3970) | `useTopicSelection`, 3 effects |
| 3992 | topic door |
| 4021, 4025, 4073 | remember the High-water row; row vanished; High-water deadline (`visibilitychange`) |
| 4097, 4206 | sentence timeout; legend release |

## Appendix C. What the React Compiler skip hides (measured at M20a)

The build does not run the compiler; only `eslint-plugin-react-hooks` does. It gives up on all of `MapView`, silently,
because the follow effect reaches `askPlaceName`, a function declared far below it. Passing the name or a callback to a
hook does not keep the skip, and the lint rule ignores `'use no memo'`. Measured, with M17 and M18 merged in, by replacing that one reference with
`null` in a scratch copy and linting: **22 errors on 19 lines**. Fixing these may uncover more. Lines are those after that merge and
will move; find them by the code. "Goes" is a prediction, to be checked by the owning step.

| rule | line | code | step | verdict |
|---|---|---|---|---|
| `preserve-manual-memoization` | 389 | `toggleWarning = useCallback(…)` | M23 | gone (M23 PR1): `toggleWarning` is in `hooks/useMapDialogs.js` |
| `immutability` (use before declaration) | 672 | `applyDoorWindow(planHandoff)` | M21 | gone (M21 PR1): these lines are in `hooks/usePlanDoor.js` |
| `immutability` | 691, 692, 694 | `applyDoorScope`, `applyDoorFilterLens`, `applyDoorPlace` | M21 | gone (M21 PR1): these lines are in `hooks/usePlanDoor.js` |
| `immutability` | 892 | `clearDoorLens()` | M21 | gone (M21 PR2): these lines are in `hooks/useDoorLens.js` |
| `immutability` | 1309 | `toggleDarkSky()` in the Find effect | M22 (declaration: M21) | gone: `toggleDarkSky` comes from `useDoorLens`, called above the Find call |
| `immutability` (write to a hook's return) | 1485 | `pendingTopicAnnounce.current = movedMessage` | M23 | settled (M24): the ref is named `pendingTopicAnnounceRef` in `MapView` and `useMapSentence` |
| `refs` (×4) | 1383 | `tideBoundsSeen ? tideBoundsRef.current : null` | M23 (D5) | disable with a reason: the ref is written before the version bump that re-renders |
| `refs` | 1562 | `drilldownOpenRef.current = windowPanelOpen` | M23 (D5) | disable with a reason: latest-value ref; must not run on an empty render |
| `refs` | 1949 | `tideCloseGateRef.current = {…}` | M23 (D5) | the same |
| `refs` | 2121 | `escapeCloseRef.current = closeInnerLayer` | M23 (D5) | the same |
| `refs` | — | `buildDialogActions({…refs})` and `buildEscapeLadder({…refs})` (new in M23 PR2) | M24 | still open after M24: the skip holds, so a disable now would be an unused directive and fail lint. Add it in the change that ends the skip: the refs are read only in handlers |
| `refs` | 1602, 1819, 1958, 1967 | `buildMapList`, `buildFilterSummary`, `buildFiltersPopoverProps`, `buildWindowControlProps` handed refs | M24 | still open after M24, as above |
| `refs` | 1906 | `mapAskHandlers({…refs})` (new in M20a, the same pattern) | M24 | still open after M24, as above |
| `refs` | 1598 | `mapSelectionActions({…refs})` (new in M20b, the same pattern) | M24 | still open after M24, as above |
| `refs` | 2176 | `doorLens.onClear` rendered | M21 | gone (M21 PR2): `doorLens` is built by `buildDoorLens` |

None of the `refs` lines was found to show an old value on screen.

**Re-measured at M24** (same replacement, inline disables on, no suppressions): before M24 15 errors (14 `refs`, one
`immutability`); after it **19, all `refs`**. The five new ones are the calls to `buildMapCanvasProps`,
`buildPlaceCardProps`, `buildTopLeftChromeProps`, `buildPhonePeekProps` and
`buildBottomLeftChromeProps`, which are handed refs and read them only in handlers or hand them to a child.

**Notes for M25.** The gain at M24 comes from passing whole hook results to a builder, not from the files
themselves. Adding a prop from a `MapView` local now means three places (the local, the builder's arguments, the
builder's object) instead of one, so later steps should group locals (Ask, warnings, drilldown) where they are made
rather than add builders with long argument lists. The full `names` lists in `MapViewChildProps` can go after M25.

**Settled at M25.** The skip ended when the props came to be read through `withDefaults` (a plain `= props`, or a
hook's return, keeps it; a call's result does not), not only when the follow effect's `askPlaceName` reference moved,
as D5 expected. The build never ran the compiler, so nothing at run time changed. `MapView` is now linted by the
compiler rules like any other file. What it found, and what was done:

- `immutability`: `askPlaceName` is declared above the follow effect (D1).
- `preserve-manual-memoization`: one line disable on the `briefingScoreIndex` memo (the compiler cannot tell that a map
  out of `withDefaults` is never written to). Its dependencies are unchanged.
- `refs`: a line disable on the Tide bounds read (`tideViewBounds`), and one `eslint-disable` / `eslint-enable` pair
  from "Plain builders and handlers", after the early return, to the `return`, each with its reason. Between them they
  cover the sites listed above: the render-time read, the three latest-value writes (D5) and the builders handed refs.
  ⚠️ A new render-time ref read inside the pair is not reported; above it, and everywhere else, it is.

No other error appeared once these were settled. None of the `refs` sites was found to show an old value on screen.

---

## Closing: the series is done (M25, 2026-12-26)

| | counted lines in the file | `MapView`: lines / statements / complexity |
|---|---|---|
| before M1 | 3,166 | 2,822 / 557 / 590 |
| now | 811 | 695 / 183 / 72 |

**What stays.** The four size rows. Shape A (§1) leaves `MapView` as the list that calls each job: its statements are the
calls and the names passed between them, and its complexity is mostly `&&` and `?:` in the lines left over. Getting to
80 / 40 / 15 needs the composite hooks of shape B, which the owner declined.

**To add a prop.** Declare and describe it in `MapView.propTypes.js`; give it a default in the matching group of
`components/map/mapViewDefaults.js` (an object or list must be a module-level value nothing writes to); name it in
`MapView`'s destructure; hand it to its child through that child's builder in `components/map/` (the local, the
builder's arguments, the builder's object). Then add it to `DEFAULTS` in `MapViewPropDefaults.test.jsx`, to
`mapViewChildPropsExpected.js` and, where null or a falsy value draws something different, to `DIFFERS` (and
`FALSY`) there.

**To add a menu or panel.** A menu is a value of `openMapMenu`, never a second open flag (`hooks/useMapDialogs.js`), so
opening one closes the rest. Give it a rung in `utils/mapEscapeLadder.js`, in the order a reader would expect to close
things; if the phone or Ask must let go of it, add that to `useMapSheetReleases`. A dialog also belongs in
`closeShellLayers` (CLAUDE.md, "Dialogs").

**To add a map layer.** Draw it from `components/map/MapCanvasLayers.jsx` and feed it through `mapCanvasProps.js`. Never
change what would remount `MapContainer`, and never cluster markers.

**Hooks.** One job, one file; call it where its effects should run (§4 and Appendix B: the order is behaviour), above
the early return, and pass its result on by name.
