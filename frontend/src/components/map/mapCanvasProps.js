/**
 * `MapCanvasLayers`' props, everything `MapView` draws inside its Leaflet container, built from the Map's own state
 * each render (mapview-split-plan.md M24). One group per builder, in the order the layers take them; the place card's
 * group is `mapCardProps.js`. The hooks' results are handed over whole and read here.
 */

/** The heat bounds controller's inputs: the box to frame, and the facts that say whether the reader picked it. */
function heatBoundsProps({
  frame, jumpFitOverride, keepViewMark, tideUpsellMoveClocks, heat, planHandoff, tappedMark, camera, bounds,
}) {
  return {
    bounds: frame.heatBounds,
    nonce: frame.heatBoundsNonce,
    padding: frame.heatBoundsPadding,
    jumpStanding: jumpFitOverride != null,
    keepViewMark,
    ownMoveUntil: tideUpsellMoveClocks,
    readerMark: heat?.framingMark,
    // An in-place door (`source: 'map'`, the aurora banner) moves no camera of its own.
    doorNonce: planHandoff?.source === 'map' ? null : (planHandoff?.nonce ?? null),
    tappedMark,
    readerPick: jumpFitOverride ? jumpFitOverride.readerPick === true : camera.heatFitByReader,
    fallbackBounds: bounds,
  };
}

/** The heat field's inputs, from its model (`hooks/useMapField.js`). */
function heatLayerProps({ field, isAstroMode, activeWindowTier }) {
  return {
    points: field.heatPoints,
    unrated: field.unratedPoints,
    stood: field.stoodPoints,
    outsideGround: field.outsideGround,
    isAstroMode,
    astroConfidence: field.astroConfidenceScalar,
    auroraConfidence: field.auroraConfidenceScalar,
    heatWindow: field.heatWindow,
    activeWindowTier,
  };
}

/** The label layer's inputs. */
function labelsProps({
  marks, ruledOutSpots, mapReachMeasured, selectedLocationName, selectionActions, onSelectAskPick,
  handleSelectAskPick, mapEventLabel, ratingWords, eventType, bigSeasChips, chromeTlNonce, chromeBlNonce, openMapMenu,
  regionPickCounts, warnCovered, warnRegionLines, peekTarget, plannedNames, openWarningId, creditHeight,
}) {
  return {
    spots: marks.chipSpots,
    ruledOutSpots,
    markOnlySpots: marks.markOnlySpots,
    reachMeasured: mapReachMeasured,
    selectedName: selectedLocationName,
    onSelect: selectionActions.selectMapLocation,
    onSelectAskPick: onSelectAskPick ? handleSelectAskPick : null,
    eventLabel: mapEventLabel,
    words: ratingWords,
    eventType,
    bigSeasChips,
    chromeTlNonce,
    chromeBlNonce,
    topicChipsKey: marks.topicChipsKey,
    openMapMenu,
    openWarningId,
    creditHeight,
    regionPicks: regionPickCounts,
    warnCovered,
    plannedNames,
    warnRegions: warnRegionLines,
    peekTarget,
  };
}

/** The fly-to, fit and Ask camera inputs. */
function cameraProps({
  camera, paneVisible, askAnswerId, askPickSpots, askSelection, askInset, askPlaceCover, stampAskMove, planHandoff,
  mapScreen, chromeTlNonce, selectedLocationName,
}) {
  return {
    flyTarget: camera.flyTarget,
    stampOwnCameraMove: camera.stampOwnCameraMove,
    setFlyInFlight: camera.setFlyInFlight,
    fitBoundsTarget: camera.fitBoundsTarget,
    chromeTlNonce,
    placeSelected: Boolean(selectedLocationName),
    paneVisible,
    askAnswerId,
    askPickSpots,
    askSelection,
    askInset,
    placeCover: askPlaceCover,
    stampAskMove,
    stampViewTaken: camera.stampViewTaken,
    doorNonce: planHandoff?.nonce ?? null,
    overtakenAnswerId: mapScreen?.askOvertakenAnswer,
  };
}

/** What closes on a map touch, a background click or a tide upsell dismissal. */
function dismissProps({
  sheetSection, askMode, askPhase, setOpenMapMenu, askMoveClockRef, tideUpsell, setSelectedLocationName,
  tideUpsellMoveClocks, resizeNonce, warningShown, closeWarning,
}) {
  return {
    warningShown,
    closeWarning,
    sheetSection,
    askMode,
    askPhase,
    setOpenMapMenu,
    askMoveClockRef,
    tideUpsellOpen: tideUpsell.tideUpsellOpen,
    closeTideUpsell: tideUpsell.closeTideUpsell,
    setSelectedLocationName,
    tideUpsellMoveClocks,
    resizeNonce,
  };
}

/**
 * Every prop of `MapCanvasLayers`. ⚠️ `card` is built by `buildPlaceCardProps` and handed in; the groups with no
 * builder of their own here are written in this object.
 *
 * @param {object} args the Map's state: the hooks' results (`field`, `ratings`, `camera`, `night`, `marks`,
 *        `tideUpsell`, `selectionActions`, `frame` from `buildMapFrame`) and the values that come from no one hook
 * @returns {object} the props
 */
export function buildMapCanvasProps(args) {
  const {
    field, night, isMobile, selectedLoc, activeMapEvent, hideDayCard, sunriseAzimuth, sunsetAzimuth, eventType,
  } = args;
  return {
    heatOffered: field.heatOffered,
    isAuroraMode: args.isAuroraMode,
    isMobile,
    askActive: args.askActive,
    panelShown: args.panelShown,
    placePanelOpen: args.placePanelOpen,
    homeGeo: args.homeGeo,
    ringsEnabled: args.ringsEnabled,
    zoom: args.zoom,
    heatBounds: heatBoundsProps(args),
    heatLayer: heatLayerProps(args),
    labels: labelsProps(args),
    camera: cameraProps(args),
    chrome: {
      setZoom: args.setZoom,
      homeCoords: args.homeCoords,
      origin: args.origin,
      resetToMyArea: args.resetToMyArea,
      onOpenSettings: args.onOpenSettings,
      handleTideBounds: args.handleTideBounds,
      credit: args.credit,
      onCreditHeight: args.onCreditHeight,
    },
    dismiss: dismissProps(args),
    viewline: { eligible: night.viewlineEligible, viewline: night.viewline },
    selection: {
      loc: selectedLoc,
      activeMapEvent,
      hideDayCard,
      sunriseAzimuth,
      sunsetAzimuth,
      eventType,
    },
    card: args.card,
  };
}
