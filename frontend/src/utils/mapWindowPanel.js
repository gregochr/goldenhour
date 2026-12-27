/** What the Map reads about the window on screen: its Plan card, its region pick and its rows (M3). */
import { EMPTY_POINTS } from './mapViewModel.js';
import { EMPTY_ROWS } from './mapViewConstants.js';
import { EVENT_KIND } from './mapEvents.js';
import { windowKey } from './windowKeys.js';
import { isGatedIn } from './pickScope.js';
import { buildPanelRegionRows } from './mapDrilldown.js';

/**
 * The Plan's own card for the window on screen (glance-to-map-plan.md G1), found by {@code windowKey} in the shell's
 * live {@code windowCards}. Null where no card exists: a past window, a travel day, a D-13 filler, a night and High
 * water. The "Best bet · why" pill, the List and the view's header read it; nothing here picks, scopes or scores anything.
 */
export function planCardFor(activeMapEvent, windowCardsByKey) {
  return activeMapEvent?.kind === EVENT_KIND.SOLAR && !activeMapEvent.past
    && activeMapEvent.served !== false
    ? (windowCardsByKey?.get(windowKey(activeMapEvent.date, activeMapEvent.eventType)) ?? null)
    : null;
}

/**
 * The pick the "Best bet · why" pill carries: only a REGION-only pick (the neighbour guard served a region and no
 * place). A pick that names a place has its reason in that place's own panel ("Why it's the best bet",
 * {@code MapPlaceBody}), so the pill goes (Fell F5g).
 */
function regionOnlyPickOf(selectedCard) {
  return selectedCard?.pick != null
    && selectedCard.pick.locationName == null && selectedCard.pick.locationId == null
    ? selectedCard.pick : null;
}

/**
 * The window panel's scores, the Plan's card for the window, and the region-only pick the "Best bet · why" pill carries.
 *
 * @returns {{panelPoints: Array, selectedCard: ?object, regionOnlyPick: ?object, bestBetShown: boolean}}
 */
export function buildSelectedWindow({
  windowPanelOpen, activeMapEvent, heat, windowCardsByKey, bestBetKey,
}) {
  const panelPoints = (windowPanelOpen && activeMapEvent
    && heat?.pointsByKey?.get(`${activeMapEvent.date}:${activeMapEvent.eventType}`)) || EMPTY_POINTS;
  const selectedCard = planCardFor(activeMapEvent, windowCardsByKey);
  const regionOnlyPick = regionOnlyPickOf(selectedCard);
  /** Whether the Best bet reason is open: for the window on screen only, and only while it has a pick to give. */
  const bestBetShown = selectedCard != null && bestBetKey === selectedCard.key && Boolean(regionOnlyPick?.headline);
  return {
    panelPoints, selectedCard, regionOnlyPick, bestBetShown,
  };
}

/**
 * The drilldown's region rows, the Regions menu's own rows and the region the panel has entered.
 *
 * @returns {{panelRows: Array, jumpMenuRows: Array, panelRegionRow: ?object}}
 */
export function buildWindowRows({
  regionVerdictIndex, activeMapEvent, regionsInScope, activeDriveMap, regionPicks, verdictScopePool, activeStates,
  windowPanelOpen, panelPoints, openMapMenu, heat, panelRegion,
}) {
  /** The panel's rows over the given scores — the SAME build for the drilldown and for the Regions menu's order. */
  const regionRowsOver = (points) => buildPanelRegionRows({
    index: regionVerdictIndex,
    date: activeMapEvent?.date ?? null,
    targetType: activeMapEvent?.eventType ?? null,
    regionsInScope,
    points,
    driveMap: activeDriveMap,
    regionPicks,
    // The panel's "k of m at 4★+" counts the reader's OWN places: one outside their sub-regions (the
    // server's `gated`) is in neither half. The regions in scope above still name every region.
    spots: verdictScopePool.filter((spot) => !isGatedIn(activeStates, spot)),
  });
  const panelRows = windowPanelOpen ? regionRowsOver(panelPoints) : EMPTY_ROWS;
  /**
   * The Regions menu's own rows over the same build (glance-to-map-plan.md G1), only while that menu is open and only
   * for a solar window the briefing served: a night has no region verdict, so its order stays the drive order. A
   * separate value from {@code panelRows}, never a second reader of it, so the drilldown's level state and its Escape
   * rules cannot see a region row the menu built.
   */
  const jumpMenuRows = openMapMenu === 'jump' && activeMapEvent?.kind === EVENT_KIND.SOLAR
    && activeMapEvent.served !== false
    ? regionRowsOver(heat?.pointsByKey?.get(`${activeMapEvent.date}:${activeMapEvent.eventType}`) || EMPTY_POINTS)
    : EMPTY_ROWS;

  /**
   * The drilldown's second level — one region's own top locations (map-landing-plan.md §3 L6).
   *
   * <p><b>The region row is re-found by name every render rather than stored.</b> The header's
   * stats line is the SAME row the window panel printed one press ago — its `atFourPlus`,
   * `placeCount`, nearest drive and mean — so a stored copy would be a second source for four
   * figures the reader can step back to and compare. A `find` over at most a dozen rows costs
   * nothing, and it self-heals: if the window's rows change under an open panel, this either finds
   * the region's new row or finds nothing and drops the reader back to the list.
   *
   * <p>⚠️ It is also the level's ONE derived value, and there is deliberately no second one beside
   * it. An intermediate `panelRegionName`, gated on `windowPanelOpen && activeMapEvent`, was
   * written first and mutation testing showed the gate could not be killed — `panelRows` is already
   * `EMPTY_ROWS` unless the panel is open, so the `find` below cannot answer while it is closed.
   * A guard no test can assert implies a protection that is not there, and every reader of the
   * level (the two mounts, the locations, the gloss, the pane's Escape branch) now asks the one
   * question that matters: is the region panel actually on screen?
   */
  const panelRegionRow = panelRegion
    ? (panelRows.find((r) => r.name === panelRegion) ?? null) : null;
  return { panelRows, jumpMenuRows, panelRegionRow };
}
