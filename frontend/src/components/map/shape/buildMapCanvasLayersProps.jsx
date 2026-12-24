

function heatOfferedOf({ fieldOut }) {
  const { heatOffered } = fieldOut;
  return heatOffered;
}

function isAuroraModeOf({ fieldOut }) {
  const { isAuroraMode } = fieldOut;
  return isAuroraMode;
}

function isMobileOf({ isMobile }) {
  return isMobile;
}

function askActiveOf({ bigSeasOut }) {
  const { askActive } = bigSeasOut;
  return askActive;
}

function panelShownOf({ props }) {
  const { panelShown } = props;
  return panelShown;
}

function placePanelOpenOf({ placePlacementOut }) {
  const { placePanelOpen } = placePlacementOut;
  return placePanelOpen;
}

function homeGeoOf({ homeGeo }) {
  return homeGeo;
}

function ringsEnabledOf({ mapMeasurementsOut }) {
  const { ringsEnabled } = mapMeasurementsOut;
  return ringsEnabled;
}

function zoomOf({ zoom }) {
  return zoom;
}

function heatBoundsOf({ askRefsOut, fieldOut, markerGeometryOut, props, scopeOut }) {
  const { bounds } = markerGeometryOut;
  const { heat, planHandoff } = props;
  const { heatBounds, heatBoundsNonce, heatBoundsPadding } = fieldOut;
  const { heatFitByReader, jumpFitOverride, tappedMark } = scopeOut;
  const { tideUpsellMoveClocks } = askRefsOut;
  return {
              bounds: heatBounds,
              nonce: heatBoundsNonce,
              padding: heatBoundsPadding,
              ownMoveUntil: tideUpsellMoveClocks,
              readerMark: heat?.framingMark,
              // An in-place door (`source: 'map'`, the aurora banner) moves no camera of its own.
              doorNonce: planHandoff?.source === 'map' ? null : (planHandoff?.nonce ?? null),
              tappedMark,
              readerPick: jumpFitOverride ? jumpFitOverride.readerPick === true : heatFitByReader,
              fallbackBounds: bounds,
            };
}

function heatLayerOf({ fieldOut, tideCuesOut }) {
  const { activeWindowTier } = tideCuesOut;
  const {
    astroConfidenceScalar, auroraConfidenceScalar, heatPoints, heatWindow, isAstroMode, outsideGround,
    stoodPoints, unratedPoints,
  } = fieldOut;
  return {
              points: heatPoints,
              unrated: unratedPoints,
              stood: stoodPoints,
              outsideGround,
              isAstroMode,
              astroConfidence: astroConfidenceScalar,
              auroraConfidence: auroraConfidenceScalar,
              heatWindow,
              activeWindowTier,
            };
}

function labelsOf({
  askPanelStateOut, bigSeasOut, chromeBlNonce, chromeTlNonce, eventsOut, fieldOut, mapReachMeasured,
  marksOut, menusOut, placeShiftNonce, props, ratingsOut, selectedLocationName, selectionOut, warningsOut,
}) {
  const { bigSeasChips } = bigSeasOut;
  const { chipSpots, markOnlySpots, topicChipsKey } = marksOut;
  const { handleSelectAskPick, peekTarget } = askPanelStateOut;
  const { mapEventLabel, regionPickCounts } = eventsOut;
  const { onSelectAskPick } = props;
  const { openMapMenu } = menusOut;
  const { selectMapLocation } = selectionOut;
  const { standGround } = fieldOut;
  const { stoodPlaces } = ratingsOut;
  const { warnCovered, warnRegionLines } = warningsOut;
  return {
              spots: chipSpots,
              standRegions: standGround.regions,
              stoodPlaces,
              markOnlySpots,
              reachMeasured: mapReachMeasured,
              selectedName: selectedLocationName,
              onSelect: selectMapLocation,
              onSelectAskPick: onSelectAskPick ? handleSelectAskPick : null,
              eventLabel: mapEventLabel,
              bigSeasChips,
              chromeTlNonce,
              chromeBlNonce,
              topicChipsKey,
              placeShiftNonce,
              openMapMenu,
              regionPicks: regionPickCounts,
              warnCovered,
              warnRegions: warnRegionLines,
              peekTarget,
            };
}

function cameraOf({
  askPanelStateOut, askSelection, bigSeasOut, mapScreen, placePlacementOut, props, scopeOut,
}) {
  const { askAnswerId, paneVisible, planHandoff } = props;
  const { askInset, askPlaceCover, stampAskMove } = askPanelStateOut;
  const { askPanelRoom, panelWouldDock } = placePlacementOut;
  const { askPickSpots } = bigSeasOut;
  const { fitBoundsTarget, flyTarget, setFlyInFlight, stampOwnCameraMove, stampViewTaken } = scopeOut;
  return {
              flyTarget,
              stampOwnCameraMove,
              setFlyInFlight,
              fitBoundsTarget,
              paneVisible,
              askAnswerId,
              askPickSpots,
              askSelection,
              askInset,
              placeCover: askPlaceCover,
              stampAskMove,
              stampViewTaken,
              doorNonce: planHandoff?.nonce ?? null,
              panelWouldDock,
              askPanelRoom,
              overtakenAnswerId: mapScreen?.askOvertakenAnswer,
            };
}

function chromeOf({ bounds_Out, jumpsOut, props, setZoom }) {
  const { handleTideBounds } = bounds_Out;
  const { homeCoords, onOpenSettings, origin } = props;
  const { resetToMyArea } = jumpsOut;
  return {
              setZoom,
              homeCoords,
              origin,
              resetToMyArea,
              onOpenSettings,
              handleTideBounds,
            };
}

function dismissOf({ askPanelStateOut, askRefsOut, menusOut, props, setSelectedLocationName, upsellOut }) {
  const { askMode, sheetSection } = askPanelStateOut;
  const { askMoveClockRef, tideUpsellMoveClocks } = askRefsOut;
  const { askPhase, resizeNonce } = props;
  const { closeTideUpsell, tideUpsellOpen } = upsellOut;
  const { setOpenMapMenu } = menusOut;
  return {
              sheetSection,
              askMode,
              askPhase,
              setOpenMapMenu,
              askMoveClockRef,
              tideUpsellOpen,
              closeTideUpsell,
              setSelectedLocationName,
              tideUpsellMoveClocks,
              resizeNonce,
            };
}

function viewlineOf({ nightOut }) {
  const { viewline, viewlineEligible } = nightOut;
  return { eligible: viewlineEligible, viewline };
}

function selectionOf({ eventsOut, hidesOnlyStatesOut, markerGeometryOut, ratingsOut, windowStateOut }) {
  const { activeMapEvent } = eventsOut;
  const { eventType } = windowStateOut;
  const { hideDayCard } = hidesOnlyStatesOut;
  const { selectedLoc } = ratingsOut;
  const { sunriseAzimuth, sunsetAzimuth } = markerGeometryOut;
  return {
              loc: selectedLoc,
              activeMapEvent,
              hideDayCard,
              sunriseAzimuth,
              sunsetAzimuth,
              eventType,
            };
}

function cardOf({
  askPanelStateOut, authOut, bigSeasOut, eventsOut, fieldOut, mapMeasurementsOut, mapPaneRef, marksOut,
  nightOut, nightRowsOut, nightRunsOut, placePlacementOut, props, ratingsOut, reachOut, rowPickOut, scopeOut,
  selectedWindowOut, selectionOut,
}) {
  const { astroConditionsByDate, storedAuroraResults } = nightRunsOut;
  const {
    auroraAlertLevel, auroraAlertNight, auroraScores, liveAuroraOnScreen, setViewlineUpsellDismissed,
    showViewlineUpsell,
  } = nightOut;
  const { auroraNightRows } = nightRowsOut;
  const { backToAsk, closeCallout } = selectionOut;
  const { bigSeasSelection } = bigSeasOut;
  const { date, heat, outcomeRatings, regionGlossIndex, scoreIndex, scoresKnown, slotIndex } = props;
  const { distanceMilesFor, driveMinutesFor, driveToFor, travelRanges } = reachOut;
  const { flyInFlightRef, stampOwnCameraMove, viewTakenRef } = scopeOut;
  const {
    getEclipseForLocation, getRatingForLocation, getRowRating, getTideOnLightForLocation, ratingKnown,
    ratingRetrying,
  } = ratingsOut;
  const { isAuroraMode, shaped } = fieldOut;
  const { mapEvents, pendingNightRowIds } = eventsOut;
  const { panelPickNav } = askPanelStateOut;
  const { role } = authOut;
  const { selectEvRow } = rowPickOut;
  const { selectedCard } = selectedWindowOut;
  const { selectedPlaceMarks } = marksOut;
  const { setPlaceSheetHeight } = mapMeasurementsOut;
  const { stackNode } = placePlacementOut;
  return {
              auroraAlertNight,
              auroraAlertLevel,
              getRatingForLocation,
              driveMinutesFor,
              distanceMilesFor,
              driveToFor,
              bestPick: selectedCard?.pick ?? null,
              viewlineUpsell: {
                show: showViewlineUpsell,
                onDismiss: () => setViewlineUpsellDismissed(true),
                mapPaneRef,
              },
              getTideOnLightForLocation,
              getEclipseForLocation,
              scoreIndex,
              slotIndex,
              scoresKnown,
              ratingKnown,
              ratingRetrying,
              shaped,
              allowedIds: heat?.allowedIds,
              regionGlossIndex,
              mapEvents,
              astroConditionsByDate,
              auroraNightRows,
              pendingNightRowIds,
              onSheetHeight: setPlaceSheetHeight,
              role,
              outcomeRatings,
              isAuroraMode,
              liveAuroraOnScreen,
              auroraScores,
              storedAuroraResults,
              travelRanges,
              date,
              bigSeasSelection,
              topicMarks: selectedPlaceMarks,
              selectEvRow,
              ratingFor: getRowRating,
              stackNode,
              panelPickNav,
              backToAsk,
              closeCallout,
              stampOwnCameraMove,
              flyInFlightRef,
              viewTakenRef,
            };
}

/** Prototype: MapCanvasLayers's props. */
export function buildMapCanvasLayersProps(shown) {
  return {
    heatOffered: heatOfferedOf(shown),
    isAuroraMode: isAuroraModeOf(shown),
    isMobile: isMobileOf(shown),
    askActive: askActiveOf(shown),
    panelShown: panelShownOf(shown),
    placePanelOpen: placePanelOpenOf(shown),
    homeGeo: homeGeoOf(shown),
    ringsEnabled: ringsEnabledOf(shown),
    zoom: zoomOf(shown),
    heatBounds: heatBoundsOf(shown),
    heatLayer: heatLayerOf(shown),
    labels: labelsOf(shown),
    camera: cameraOf(shown),
    chrome: chromeOf(shown),
    dismiss: dismissOf(shown),
    viewline: viewlineOf(shown),
    selection: selectionOf(shown),
    card: cardOf(shown),
  };
}
