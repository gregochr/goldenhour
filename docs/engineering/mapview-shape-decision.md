# MapView's final shape: the choice

**Status: decided. The owner chose A on 2026-12-24.** Written after building both shapes as a throwaway prototype (branch `prototype/mapview-shape`, never to be merged).

## The choice

**A** keeps the plan as written: each job MapView does moves to its own named file, and MapView is left as the long list that
calls them. **B** folds that list into a handful of bundles ("base", "frame", "data" …) so MapView gets short, at the price of
bundles whose names say *when* code runs, not *what* it does. **Recommendation: A.**

## What MapView looks like

**A** (real code, an excerpt):

```js
  const nightOut = useMapNight({ role, windowStateOut });
  const { auroraAlertLevel, auroraAlertNight } = nightOut;
  useMapAutoEvent({ nightOut, props, reachOut, windowStateOut });
  const datesOut = useMapDates({ nightOut, props, windowStateOut });
  const { mapTodayStr } = datesOut;
  const droppedSelection = useRef(null);
  usePlanDoor({
    datesOut, doorStateOut, droppedSelection, isMobile, jumpsOut, mapPaneRef, menusOut, placeSheetHeight, props,
    reachOut, scopeOut, selectedLocationName, setSelectedLocationName, windowStateOut,
  });
  useSheetReleases({ isMobile, menusOut, props, selectedLocationName });
  const rowWritersOut = useMapRowWriters({ datesOut, doorStateOut, nightOut, props, reachOut, windowStateOut });
  const nightRunsOut = useMapNightRuns({ datesOut, nightOut, windowStateOut });
  const { astroConditionsByDate } = nightRunsOut;
  const fieldOut = useMapField({
    datesOut, nightOut, nightRunsOut, props, ramp, reachOut, scopeOut, theme, windowStateOut, zoom,
  });
  const {
    activeStates, heatOffered, isAstroMode, isAuroraMode, mapSurfaceTheme, openingBounds, picksSegment, shaped,
    standGround, windowUnscored,
  } = fieldOut;
  useAuroraJump({ fieldOut, nightOut, props, windowStateOut });
  const ratingsOut = useMapRatings({
    datesOut, fieldOut, mapTideIndex, nightOut, nightRunsOut, props, reachOut, scopeOut, selectedLocationName,
    windowStateOut,
  // … about 270 more lines of the same kind, then the drawn map …
```

**B** (real code, an excerpt):

```js
  const baseOut = useMapBase({ props });
  const frameOut = useMapFrame({ baseOut, props });
  const {
    askRefsOut, bounds_Out, dialogsOut, drilldownOpenRef, jumpsOut, mapMeasurementsOut, mapPaneRef, menusOut,
    nightOut, paneWidth, tideCloseGateRef,
  } = frameOut;
  const dataOut = useMapData({ baseOut, frameOut, props });
  const {
    eventsOut, fieldOut, heatOffered, isAuroraMode, mapSurfaceTheme, nightRowsOut, nightRunsOut, openingBounds,
    ratingsOut, warnCovered, warningsOut,
  } = dataOut;
  const panelsOut = useMapPanels({ baseOut, dataOut, frameOut, props });
  const {
    askRowOn, dockPickOn, escapeCloseRef, findOut, lensOut, mapHeaderOut, mapScreen, olderDayLandingOut,
    rowPickOut, selectionOut,
  } = panelsOut;
  const overlaysOut = useMapOverlays({ baseOut, dataOut, frameOut, panelsOut, props });
  const {
    activeDriveMap, askSelection, bigSeasOut, hasHomeCoords, homeGeo, mapReachMeasured, marksOut, spotsOut,
    tideCuesOut, tidePeekShown, topicChipProps, topicColumnShown, topicDataOut, topicMarksDrawn, upsellOut,
  } = overlaysOut;
  // … the early "No forecast data" return …
  const belowOut = buildMapBelow({ baseOut, dataOut, frameOut, overlaysOut, panelsOut, props });
  // … two ref writes, one more call, then the drawn map …
```

## Measurements

Project limits for one function: **80 lines, 40 statements, complexity 15** (complexity counts the branches through it).

| | Today (M4) | A | B | B + child pane |
|---|---|---|---|---|
| MapView lines / statements / complexity | 2570 / 492 / 425 | 432 / 155 / 66 | 171 / 21 / 21 | 28 / 10 / 3 |
| MapView file, lines (limit 500) | 2707 | 531 | 207 | 40 |
| Other new functions over a limit | n/a | 11 | 12 | 13 |
| New files | 0 | 57 | 64 | 65 |
| Map download, compressed bytes | 105,542 | 115,176 (+9%) | 117,373 (+11%) | 117,817 (+12%) |

"B + child pane" adds one drawn component holding everything after the "No forecast data" early exit. Its `MapPane` is
151 lines, 12 statements, complexity 19, so the excess moves rather than goes. **B alone does not reach 80/40/15** (171 lines,
complexity 21). Only the child-pane variant gets MapView itself inside, and no variant gets every function inside.

- A came out well above the plan's estimate of about 249 / 96 / 28. 72 of its lines (41 statements) are only unpacking the
  objects hooks return. This prototype was converted mechanically and the drawn tree was left as it is, so a hand-written
  A can be somewhat smaller. It was not measured how much.
- Over the limits in all three alike: `useMapField` 155/36/30, `useMapRatings` 179/30/18, `useMapWindowEvents` 114/29/17,
  `usePlanDoor` 130/18/4, `useMapJumps` 109/18/1, `useWarningLens` 106/19/2, `useTopicMarks` 84/33/7, `useWarningState`
  68/22/25, `buildDoorLensState` 74/36/29, `useMapAsk` 66/18/16, `useHighWaterExpiry` 81/16/6. Only `useTopicMarks` and
  `useHighWaterExpiry` are over purely because of unpacking. B adds `buildMapBelow` 118/40/21; the pane adds `MapPane`.
- Drawn children in A, props (of which built fresh on every draw): map layers 18 (9), top-left controls 11 (7), phone sheet
  12 (6), bottom-left 7 (3), drilldown 5 (3), toast 7 (0), empty messages 5 (0), status line 2 (2). B is the same. `MapPane`
  takes 6, all freshly built bundles, so it can never skip a redraw.

## Does it still work

- **Tests:** in all of A, B and the pane variant, 27,214 of 27,215 pass and the build passes. The one failure is the same
  everywhere: `MapLabelsBigSeas`, "closeCallout's focus return", which reads MapView's *text* for a string that moved with the
  code. The test needs pointing at the new file (the plan's rule 4 already expects this). No test was changed here.
- **Redraws** (real browser, built app, seeded data): opening the map, stepping a window, opening a place and switching
  "Dark sky only" redraw the same amount as today in A and B, within the run-to-run wobble (opening a place: 13 to 15 updates
  on the same build). The map itself was never rebuilt. One machine, few repeats; not timed.

## Lint warnings that appear only after splitting

Today the checker is effectively silent about several React rules inside MapView. Once code is moved out, it speaks. Line
counts that would need a fix or a per-line "ignore" comment, in the final shape:

| Rule | Ignore comments today | New lines flagged after | What fixes it |
|---|---|---|---|
| exhaustive-deps (missing item in a watch list) | 12 | 25 | Add the items: all are stable setters or refs. Not tried. |
| immutability (changing a passed-in value) | 0 | 21 (5 after renaming) | Name refs `…Ref`. Renaming was tried. |
| refs (reading or writing a ref while drawing) | 0 | 12 (8 with the pane) | The plan's four "stays in MapView" lines are all flagged, plus others. |
| preserve-manual-memoization | 0 | 2 | Not looked into. |
| set-state-in-effect | 3 | 0 | It can no longer see that a passed-in function is a state setter. |

The last row is a loss: three existing comments become unused and the check they silenced stops running. It is kept only
where the state is declared inside the same hook as the effect.

## Living with each

| | Better | Worse |
|---|---|---|
| A | Every file is named for a job; a fault in "warnings" is in a warnings file. Matches the plan already under way. | MapView stays long and keeps its four size exemptions (lines, statements, complexity, file length). |
| B | MapView reads in one screen. Size exemptions for MapView: lines and complexity only. | A value travels through bundle after bundle; to find it you follow the chain. A new feature must be placed by timing. |
| B + pane | MapView needs no exemption. | All of B's costs, plus a second large function and one more layer. |

**Still exempt under each:** A: MapView (all four) and the 11 functions above. B: MapView (lines, complexity) and 12
functions. Pane variant: 13 functions, none of them MapView.

## Recommendation

Take **A** and finish the plan as written. It removes about five sixths of MapView and leaves names that mean something; B buys
a smaller number with names that do not. If a short MapView matters for its own sake, revisit after M25: a child pane on top
of A was **not** built or measured.

## Changes the plan needs (whichever shape)

1. **M6** (dates and ratings) must be two hooks: the date and "is this window past" values are read by the plan-door effect,
   which runs earlier than the planned slot.
2. **M16, M18, M20:** a few refs must be declared above the hooks that use them (dropped selection above M21; pending topic
   announcement above M19; the Ask counters above the selection functions). The row-selection function needs its own early
   slot for M18.
3. **All steps:** name refs `…Ref` when they are passed into a hook. Expect the new lint lines above; the plan did not count them.
4. **M5, M6, M10:** `useMapField`, `useMapRatings` and `useMapWindowEvents` will not fit the size limits as scoped. Either
   split them further or accept exemptions.

## Not measured

Speed or load time on a phone; screen readers; the pane variant on top of A; hand-tidying of A; whether the added dependency
items or ref renames change behaviour (they should not). Sizes come from the project's lint rules, comments and blank lines
excluded. The prototype has no prop type declarations for its new parts.
