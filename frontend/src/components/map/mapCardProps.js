/**
 * The place card's inputs, which `MapCanvasLayers` hands to the phone sheet or the docked panel, built from the Map's
 * own state each render (mapview-split-plan.md M24). The hooks' results are handed over whole and read here.
 */

/** What the card says about the place: its ratings, drive, tide, eclipse and the served indexes behind its prose. */
function placeFactProps({
  ratings, reach, selectedCard, scoreIndex, slotIndex, scoresKnown, shaped, heat, regionGlossIndex, outcomeRatings,
  role,
}) {
  return {
    getRatingForLocation: ratings.getRatingForLocation,
    driveMinutesFor: reach.driveMinutesFor,
    distanceMilesFor: reach.distanceMilesFor,
    driveToFor: reach.driveToFor,
    walkMinutesFor: reach.walkMinutesFor,
    bestPick: selectedCard?.pick ?? null,
    getTideOnLightForLocation: ratings.getTideOnLightForLocation,
    getEclipseForLocation: ratings.getEclipseForLocation,
    scoreIndex,
    slotIndex,
    scoresKnown,
    ratingKnown: ratings.ratingKnown,
    ratingRetrying: ratings.ratingRetrying,
    shaped,
    allowedIds: heat?.allowedIds,
    regionGlossIndex,
    ratingFor: ratings.getRowRating,
    role,
    outcomeRatings,
  };
}

/** What the card shows of the night and aurora windows, and the offer beside them. */
function nightFactProps({
  night, storedAuroraResults, isAuroraMode, mapPaneRef, nightFacts,
}) {
  return {
    auroraAlertNight: night.auroraAlertNight,
    auroraAlertLevel: night.auroraAlertLevel,
    viewlineUpsell: {
      show: night.showViewlineUpsell && !nightFacts?.auroraEventOnScreen,
      onDismiss: () => night.setViewlineUpsellDismissed(true),
      mapPaneRef,
    },
    isAuroraMode,
    liveAuroraOnScreen: night.liveAuroraOnScreen,
    auroraScores: night.auroraScores,
    storedAuroraResults,
  };
}

/**
 * @param {object} args the hooks' results (`ratings`, `reach`, `night`,
 *        `camera`, `selectionActions`, `seasChips`, `marks`) and the values that come from no one hook
 * @returns {object} `MapCanvasLayers`' `card`
 */
export function buildPlaceCardProps(args) {
  const { camera, selectionActions } = args;
  return {
    ...nightFactProps(args),
    ...placeFactProps(args),
    mapEvents: args.mapEvents,
    astroConditionsByDate: args.astroConditionsByDate,
    auroraNightRows: args.auroraNightRows,
    pendingNightRowIds: args.pendingNightRowIds,
    onSheetHeight: args.setPlaceSheetHeight,
    travelRanges: args.travelRanges,
    date: args.date,
    bigSeasSelection: args.seasChips.bigSeasSelection,
    topicMarks: args.marks.selectedPlaceMarks,
    topicIndex: args.topicIndex,
    selectEvRow: args.selectEvRow,
    stackNode: args.stackNode,
    panelPickNav: args.panelPickNav,
    backToAsk: selectionActions.backToAsk,
    closeCallout: selectionActions.closeCallout,
    stampOwnCameraMove: camera.stampOwnCameraMove,
    flyInFlightRef: camera.flyInFlightRef,
    viewTakenRef: camera.viewTakenRef,
  };
}
