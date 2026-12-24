

function activeMapEventOf({ eventsOut }) {
  const { activeMapEvent } = eventsOut;
  return activeMapEvent;
}

function windowPanelOpenOf({ windowPanelOpen }) {
  return windowPanelOpen;
}

function bestBetOf({ closersOut, selectedWindowOut }) {
  const { bestBetShown, regionOnlyPick } = selectedWindowOut;
  const { closeBestBet } = closersOut;
  return { shown: bestBetShown, pick: regionOnlyPick, onClose: closeBestBet };
}

function regionOf({
  activeDriveMap, dialogsOut, eventsOut, jumpsOut, mapPressesOut, mapTideIndex, props, selectedWindowOut,
  selectionOut, windowRowsOut,
}) {
  const { askPlaceName, selectMapLocation } = selectionOut;
  const { closeDrilldown } = mapPressesOut;
  const { doorFacts, regionPicks } = eventsOut;
  const { jumpToRegion } = jumpsOut;
  const { panelPoints } = selectedWindowOut;
  const { panelRegionRow } = windowRowsOut;
  const { regionGlossIndex, scoreIndex } = props;
  const { setPanelRegion, setPanelReturnTo, winPillRef } = dialogsOut;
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

function windowOf({ dialogsOut, eventsOut, mapPressesOut, nightRowsOut, props, scopeOut, windowRowsOut }) {
  const { closeDrilldown } = mapPressesOut;
  const { evVerdicts, regionPicks } = eventsOut;
  const { heat } = props;
  const { heatArea } = scopeOut;
  const { panelReturnTo, setPanelRegion } = dialogsOut;
  const { panelRows } = windowRowsOut;
  const { reachVerdictSource } = nightRowsOut;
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

/** Prototype: MapDrilldown's props. */
export function buildMapDrilldownProps(shown) {
  return {
    activeMapEvent: activeMapEventOf(shown),
    windowPanelOpen: windowPanelOpenOf(shown),
    bestBet: bestBetOf(shown),
    region: regionOf(shown),
    window: windowOf(shown),
  };
}
