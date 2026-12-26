/** `MapDrilldown`'s props: the Best bet reason and the two levels of the window panel (mapview-split-plan.md M24). */

/** The second level: one region's rows. */
function regionLevelProps({
  panelRegionRow, panelPoints, activeDriveMap, scoreIndex, mapTideIndex, regionGlossIndex, regionPicks, doorFacts,
  winPillRef, setPanelRegion, setPanelReturnTo, closeDrilldown, jumpToRegion, selectMapLocation, askPlaceName,
}) {
  return {
    row: panelRegionRow,
    points: panelPoints,
    driveMap: activeDriveMap,
    scoreIndex,
    tideIndex: mapTideIndex,
    glossIndex: regionGlossIndex,
    picks: regionPicks,
    doorFacts,
    winPillRef,
    onSetRegion: setPanelRegion,
    onSetReturnTo: setPanelReturnTo,
    onClose: closeDrilldown,
    onJumpToRegion: jumpToRegion,
    // A panel row: the drilldown closes first (it would cover the card), then the place is selected.
    onSelectLocation: (place) => {
      closeDrilldown();
      selectMapLocation(askPlaceName(place.id ?? null, place.name));
    },
  };
}

/** The first level: the window's regions. */
function windowLevelProps({
  panelRows, evVerdicts, regionPicks, heatArea, heat, reachVerdictSource, panelReturnTo, closeDrilldown,
  setPanelRegion,
}) {
  return {
    rows: panelRows,
    verdicts: evVerdicts,
    regionPicks,
    scopeIsArea: heatArea && Boolean(heat?.hasHome),
    reachVerdictSource,
    focusRegion: panelReturnTo,
    onClose: closeDrilldown,
    onSetRegion: setPanelRegion,
  };
}

/**
 * @param {object} args the Map's state
 * @returns {object} the props
 */
export function buildMapDrilldownProps(args) {
  const {
    activeMapEvent, windowPanelOpen, bestBetShown, regionOnlyPick, closeBestBet,
  } = args;
  return {
    activeMapEvent,
    windowPanelOpen,
    bestBet: { shown: bestBetShown, pick: regionOnlyPick, onClose: closeBestBet },
    region: regionLevelProps(args),
    window: windowLevelProps(args),
  };
}
