import { buildMarkerGeometry } from '../mapScopeCounts.js';
import { DEFAULT_MIN_STARS } from '../../hooks/useMapFilters.js';
import { buildClearFilters } from '../mapShape/buildClearFilters.jsx';
import { siblingEventTime, stripModel } from '../mapTideFit.js';
import { buildSelectedWindow, buildWindowRows } from '../mapWindowPanel.js';
import { buildOverlayClosers } from '../mapShape/buildOverlayClosers.jsx';
import { buildMapList } from '../mapList.js';
import { buildHidesOnlyStates, buildUnscoredStates } from '../mapEmptyStates.js';
import { buildPlacePlacement } from '../mapPlacePlacement.js';
import { buildRegionJumpRows } from '../mapJumpRows.js';
import { buildDoorLensState } from '../mapShape/buildDoorLensState.jsx';
import { buildMapPresses } from '../mapShape/buildMapPresses.jsx';
import { buildAskPanelState } from '../mapShape/buildAskPanelState.jsx';

/** Prototype: lifted from MapView by the shape codemod. */
export function buildMapBelow({ baseOut, dataOut, frameOut, overlaysOut, panelsOut, props }) {
  const { activeDriveMap, bigSeasOut, labelSpots, spotsOut, tideViewBounds } = overlaysOut;
  const {
    activeEvIndex, activeMapEvent, activeStates, astroConditionsByDate, auroraNightRows, fieldOut,
    fillerHasRatings, heatOffered, isAstroMode, mapEvents, ratingRetrying, ratingsOut, regionPicks,
    regionsInScope, selectedLoc, shaped, standGround, typeFiltered, verdictScopePool, warnApplies, warnCoverage,
    windowUnscored,
  } = dataOut;
  const {
    activeTypeFilters, darkSkyFilter, doorStateOut, driveMinutesFor, effectiveDriveTimeFilter, eventType,
    filters, focusLensNames, heatArea, isMobile, jumpFitOverride, mapTideIndex, minStars, placeOpenerRef,
    placeSlot, reachOut, scopeOut, selectedLocationName, setActiveTypeFilters, setDarkSkyFilter,
    setDriveTimeFilter, setSelectedLocationName, stepPlaceRef,
  } = baseOut;
  const {
    arrivalSpentNonce, askMayOpenPlace, askPlaceName, askRowOn, dockPickOn, findOut, mapScreen,
    selectMapLocation, selectionOut,
  } = panelsOut;
  const {
    askRefsOut, bestBetKey, dialogsOut, endDoorFilterLens, jumpsOut, mapPaneRef, menusOut, openMapMenu,
    panelRegion, placeBeside, placeSheetHeight, setBestBetKey, setOpenMapMenu, setOpenWarningId,
  } = frameOut;
  const {
    date, heat, locations, onOpenList, panelShown, planHandoff, regionBestIndex, regionVerdictIndex,
    windowCardsByKey,
  } = props;
  const markerGeometryOut = buildMarkerGeometry({ locations, selectedLoc, date });
  const { bounds } = markerGeometryOut;

  // ── Map tab chrome: FiltersPopover + the legend popover's counts (map-tab-v2-plan.md §3 P7) ──
  // The popover's chip shows a COUNT, never a text summary, and the count deliberately EXCLUDES scope — switching "My area" ⇄
  // "Everywhere" reframes the camera rather than hiding anything the reader asked to see
  // (README §4: "N = count of active filters, scope not counted").
  //
  // ⚠️ Admin stand-down/unknown toggles get the EXACT SAME treatment as scope — present, sticky,
  // uncounted — adjudicated on review: they are debug LENSES that widen the pool back out to
  // triaged/unrated locations a reader's own filters already excluded, not filters a reader chose
  // to narrow anything by. Counting them would make "Filters (1)" mean "an admin is looking at
  // triage data" as often as it means "this reader narrowed something", and Clear all resetting
  // them would fight the exact debugging session they exist for. D-8 ("ride along" in an
  // admin-only row) describes where they LIVE in the popover, not how the count or Clear all
  // treat them.
  const filterActiveCount = (minStars !== DEFAULT_MIN_STARS ? 1 : 0)
    + activeTypeFilters.size
    + (effectiveDriveTimeFilter > 0 ? 1 : 0)
    + (darkSkyFilter ? 1 : 0);

  /**
   * The popover's "Clear all" — every READER filter, but never scope and never the admin
   * stand-down/unknown lenses (both excluded for the reason `filterActiveCount` states above).
   */
  function clearAllMapFilters() {
    setActiveTypeFilters(new Set());
    filters.resetMinStars();
    setDriveTimeFilter(0);
    setDarkSkyFilter(false);
    // "Clear all" leaves nothing of the reader's filters to hand back, and the door's own filter is
    // gone with them, so the door's filter lens ends here: a stale snapshot would otherwise be
    // unioned back in by the breadcrumb's `clear` or by the next door, resurrecting a filter the
    // reader explicitly cleared. The spot-set lens (`focusLensNames`) is the breadcrumb's, not a
    // reader filter, and stays.
    endDoorFilterLens();
    // A door's own narrowing (named spots, carried floor/reach/scope) is a filter the reader can see in the
    // badge, so "Clear all" lifts it too: a standing lens with nothing else set must not survive the button.
    if (doorLens) liftDoorLens();
  }

  const clearFiltersOut = buildClearFilters({ fieldOut, props, scopeOut });
  const {
  countsSecondLine, scopeOwnCount, standFooterCount,
} = clearFiltersOut;

  /**
   * The tide strip's own per-render model (tide-window-plan.md T6) — one call into the pure
   * {@code mapTideFit.stripModel}, built fresh every render like {@code mapEvents}/{@code
   * evVerdicts}/{@code nextTwo} above and for the identical reason: {@code mapEvents} is a new
   * array every render, so a {@code useMemo} listing it could never hit (T3's own documented tension
   * over the "two independent memos" split — inert until a measured cost says otherwise).
   *
   * <p>{@code labelSpots} is the same pool `MapLabels` draws from, so the strip's counts
   * can never disagree with a chip a reader is looking at. {@code tideViewBounds} is the TAB's own
   * Leaflet viewport (declared above).
   */
  const tideStripModel = stripModel({
    row: activeMapEvent,
    spots: labelSpots,
    bounds: tideViewBounds,
    evRows: mapEvents,
    evIndex: activeEvIndex,
    idx: mapTideIndex,
  });

  /**
   * The sunrise/sunset clock times the strip's chart labels — a lookup over the SAME EV list
   * (tide-window-plan.md T6, `mapTideFit.siblingEventTime`), never a client-side formula:
   * {@code BriefingWindowTide} states WHERE the sun rises/sets on the tide axis but not the clock
   * time itself, and the sibling SUNRISE/SUNSET row for this date already carries it, served.
   * Skipped entirely while the strip is not visible — there is nothing for either label to draw.
   */
  const tideStripSunriseTime = tideStripModel.visible
    ? siblingEventTime(mapEvents, activeMapEvent?.date, 'SUNRISE') : null;
  const tideStripSunsetTime = tideStripModel.visible
    ? siblingEventTime(mapEvents, activeMapEvent?.date, 'SUNSET') : null;
  /**
   * The window panel's rows and its note — the drilldown's first level (map-landing-plan.md §3 L5).
   *
   * <p>Built only while the panel is open: nothing outside the panel reads either value.
   *
   * <p><b>The points go in un-narrowed; `buildPanelRegionRows` scopes them by region name.</b>
   * ⚠️ An earlier cut filtered them by location ID first, under a comment claiming a region could be
   * "partly in scope" — which is false, and a review lens caught it: every scope pool this app has
   * is region-grained (`planningArea.areaRegions` says so in as many words, "A region is in or out
   * as a unit"; `planOrigin.scopeSpots` filters on `regionName`; "Everywhere" is the whole
   * catalogue). So the id filter could never change an answer, and it minted a THIRD spot-identity
   * rule beside this file's own `heatSpotKey` — one that collapses every id-less spot onto a single
   * `undefined` key.
   *
   * <p>The population is still scope-only, before every reader filter, exactly as the verdict is:
   * `heat.pointsByKey` is the unfiltered set (the lens-filtered one is the separate `heatPoints`).
   */
  /**
   * ⚠️ **`served` belongs HERE, not only on the entry.** Gating `onOpenWindowPanel` stops a filler
   * window's drilldown being OPENED; it does nothing about one already open when the window becomes
   * a filler — which the briefing's own refresh causes on a schedule, by withdrawing a window whose
   * event has passed. `buildMapEvents` then replaces it with the same-id `served: false` row, so
   * `activeMapEvent` stays truthy and both mounts went on rendering: `panelRows` joins the broad
   * verdict index while `panelPoints` is empty, printing each region's served verdict beside
   * `0 of N at 4★+`. Putting the condition on this one derived value closes the whole family at
   * once — the points, the rows, the region level and both mounts all read it. Raised as a
   * SECOND-round finding by the cross-vendor review on #792, which named the entry-only gate as its
   * own baseline (§4 #43).
   */
  const windowPanelOpen = openMapMenu === 'window-panel' && activeMapEvent?.served !== false;
  const selectedWindowOut = buildSelectedWindow({
    windowPanelOpen, activeMapEvent, heat, windowCardsByKey, bestBetKey,
  });
  const { panelPoints, selectedCard, bestBetShown } = selectedWindowOut;

  const closersOut = buildOverlayClosers({ menusOut, selectedCard });
  
  const mapListOut = buildMapList({
    heatOffered, heatArea, heat, typeFiltered, focusLensNames, darkSkyFilter, effectiveDriveTimeFilter, driveMinutesFor,
    selectedCard, minStars, onOpenList, mapPaneRef, warnApplies, warnCoverage, selectMapLocation, askPlaceName,
    isMobile, setOpenMapMenu, setOpenWarningId, setBestBetKey,
  });
  

  const windowRowsOut = buildWindowRows({
    regionVerdictIndex, activeMapEvent, regionsInScope, activeDriveMap, regionPicks, verdictScopePool, activeStates,
    windowPanelOpen, panelPoints, openMapMenu, heat, panelRegion,
  });
  const { jumpMenuRows, panelRegionRow } = windowRowsOut;

  const unscoredStatesOut = buildUnscoredStates({
    shaped, heat, windowUnscored, fillerHasRatings, eventType, isAstroMode, activeMapEvent, ratingRetrying,
    standGround,
  });
  const { noPicks } = unscoredStatesOut;
  const hidesOnlyStatesOut = buildHidesOnlyStates({
    mapEvents, selectedLoc, locations,
  });
  const { hideDayCard } = hidesOnlyStatesOut;

  const placePlacementOut = buildPlacePlacement({
    isMobile, selectedLoc, activeMapEvent, hideDayCard, placeBeside, mapScreen, panelShown, placeSlot, planHandoff,
    arrivalSpentNonce, windowCardsByKey, locations, selectedLocationName,
  });
  const { placePanelAny, placePanelOpen } = placePlacementOut;

  const regionJumpRowsOut = buildRegionJumpRows({
    activeMapEvent, astroConditionsByDate, auroraNightRows, heat, regionBestIndex, activeDriveMap, jumpMenuRows,
  });
  const {
    jumpRows,
  } = regionJumpRowsOut;

  const doorLensStateOut = buildDoorLensState({
    doorStateOut, filterActiveCount, findOut, jumpsOut, mapPaneRef, mapScreen, props, ratingsOut, reachOut,
    scopeOut,
  });
  const {
  doorLens, filterActiveCountWithDoor, liftDoorLens,
} = doorLensStateOut;

  /**
   * What the reset row SAYS, and — separately — what its press DOES. ⚠️ **Two expressions on
   * purpose, and collapsing them onto one is a regression that has already been made once here.**
   *
   * <p>They share the `restoreArea ?? heatArea` core and differ only in their gate, because they
   * answer different questions. The LABEL asks "is there a narrowing area frame worth naming" —
   * `heat.hasHome`, which is exactly that (`WindowFirstMapPane`: a home or an origin, AND a frame
   * that is non-empty AND smaller than the catalogue). With no postcode `areaSpots` IS the whole
   * catalogue, so "My area" would name a filter that is not running; the row says Everywhere, which
   * is what the reader is looking at.
   *
   * <p>The PRESS asks a narrower question — "does the scope I would restore have a box to fit" —
   * and must NOT read `hasHome`. `heatArea` is not only a camera input, it is the tab's scope
   * state: gating the press on `hasHome` writes `false` for a no-postcode reader whose jump never
   * touched scope, and that write is **sticky** (the scope segment is withheld without a home,
   * `⌂` is inert without one and hidden on the phone, and a further jump-and-reset repeats it), so
   * the counts footer starts asserting *"Everywhere — including regions beyond your usual drive"*
   * to somebody with no measured drive at all — the reach-honesty rule CLAUDE.md states as "none
   * of them may say 'within reach' unless a drive time exists to have gated on". Found by
   * adversarial review, against the one-expression version.
   *
   * <p>`areaBounds` is the right gate for the press because it is null in precisely the case the
   * camera cannot honour — an away origin whose region contributes no heat spots leaves `areaSpots`
   * empty, so restoring that scope would promise a move to a box that does not exist. Everywhere is
   * the honest landing there, and the label already says so.
   */
  const jumpResetArea = Boolean(heat?.hasHome) && (jumpFitOverride?.restoreArea ?? heatArea);
  const jumpResetLabel = jumpResetArea ? (heat?.areaLabel || 'My area') : 'Everywhere';
  const jumpResetScope = Boolean(heat?.areaBounds) && (jumpFitOverride?.restoreArea ?? heatArea);

  const mapPressesOut = buildMapPresses({ dialogsOut, jumpResetScope, menusOut, props, scopeOut, spotsOut });
  const { clearRegionJump, openDrilldown } = mapPressesOut;

  const askPanelStateOut = buildAskPanelState({
    askMayOpenPlace, askRefsOut, askRowOn, bigSeasOut, dockPickOn, isMobile, menusOut, placeOpenerRef,
    placePanelAny, placeSheetHeight, props, selectedLocationName, selectionOut, setSelectedLocationName,
    stepPlaceRef,
  });
  const { handlePeekPress, peekResting, sheetSection } = askPanelStateOut;

  return {
    askPanelStateOut, bestBetShown, bounds, clearAllMapFilters, clearRegionJump, closersOut, countsSecondLine,
    doorLens, doorLensStateOut, filterActiveCountWithDoor, handlePeekPress, hidesOnlyStatesOut, jumpResetLabel,
    jumpRows, mapListOut, mapPressesOut, markerGeometryOut, noPicks, openDrilldown, panelRegionRow, peekResting,
    placePanelOpen, placePlacementOut, scopeOwnCount, selectedWindowOut, sheetSection, standFooterCount,
    tideStripModel, tideStripSunriseTime, tideStripSunsetTime, unscoredStatesOut, windowPanelOpen, windowRowsOut,
  };
}