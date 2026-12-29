/** `MapPhonePeek`'s props, the phone's peek sheet and its sections, built from the Map's own state (M24). */

/** The Ask row and the doors out of its "Plan this" view. */
function peekAskProps({
  askRowOn, askSeenError, setAskSeenError, handleSelectAskPick, locations, askPlaceName, onOpenSettings,
  setSelectedLocationName,
}) {
  return {
    rowOn: askRowOn,
    seenError: askSeenError,
    onSeenError: setAskSeenError,
    // The two doors out of the Ask section's "Plan this" view (F5, plan §2.8), the phone's version of what
    // the shell hands the dock and the sheet. "Show on map ›" is `handleSelectAskPick`: it follows the
    // pick's window, opens its place's card and collapses the peek, the very thing a tap on that pick's
    // marker does. Each door exists only when the host handed one over.
    onShowPick: (card) => handleSelectAskPick(card.rank),
    canShowPick: (card) => locations.some((l) => l.name === askPlaceName(card.locationId ?? null, card.name)
      && l.enabled !== false && Number.isFinite(l.lat) && Number.isFinite(l.lon)),
    onOpenSettings,
    setSelectedLocationName,
  };
}

/** The Tide section and its button. */
function peekTideProps({
  tidePeekShown, tidePulse, clearTidePulse, handleTideButtonFocus, handleTideButtonBlur, tideStrip, tideLocked,
  selectEvRow, mapTideMode, handleTideModePress,
}) {
  return {
    shown: tidePeekShown,
    pulse: tidePulse,
    onPulseEnd: clearTidePulse,
    onButtonFocus: handleTideButtonFocus,
    onButtonBlur: handleTideButtonBlur,
    model: tideStrip.tideStripModel,
    sunriseTime: tideStrip.tideStripSunriseTime,
    sunsetTime: tideStrip.tideStripSunsetTime,
    locked: tideLocked,
    onSelectEv: selectEvRow,
    mode: mapTideMode,
    onModePress: handleTideModePress,
  };
}

/** The Windows section, with its button's other window. */
function peekWindowsProps({
  peekOtherWindow, peekOtherWindowVerdict, shaped, night, nextTwo, noSolarEvent, mapEvents, evVerdicts, selectEvRow,
  openDrilldown, onOpenList, selectedCard, mapListSpotCount, pressMapList, canLoadOlder, olderDayNames,
  loadOlderFromPeek, ratedCounts, auroraDoor,
}) {
  return {
    otherRow: peekOtherWindow,
    otherVerdict: peekOtherWindowVerdict,
    shaped,
    auroraAlertNight: night.auroraAlertNight,
    auroraAlertLevel: night.auroraAlertLevel,
    nextTwo,
    noSolarEvent,
    rows: mapEvents,
    verdicts: evVerdicts,
    onSelect: selectEvRow,
    onOpenDrilldown: openDrilldown,
    onOpenList,
    selectedCard,
    listSpotCount: mapListSpotCount,
    onPressList: pressMapList,
    canLoadOlder,
    olderDayLabel: olderDayNames.olderDayLabel,
    emptyOlderDayLabel: olderDayNames.emptyOlderDayLabel,
    olderDayLoadingLabel: olderDayNames.olderDayLoadingLabel,
    onLoadOlder: loadOlderFromPeek,
    ratedCounts,
    auroraDoor,
  };
}

/** The Layers section. */
function peekLayersProps({
  filterActiveCountWithDoor, field, unscoredLineShown, unscoredLineText, bigSeasShown, legendPicks, isAuroraMode,
  isAstroMode, ratingWords, eventType,
}) {
  return {
    filterActiveCount: filterActiveCountWithDoor,
    heatOffered: field.heatOffered,
    unscoredLineShown,
    unscoredLineText,
    windowUnscored: field.windowUnscored,
    colourKey: field.colourKey,
    bigSeasShown,
    legendPicks,
    isAuroraMode,
    isAstroMode,
    words: ratingWords,
    eventType,
    stoodPoints: field.stoodPoints,
  };
}

/**
 * @param {object} args the Map's state; `tideStrip`, `night`, `field` and `olderDayNames` are whole results
 * @returns {object} the props
 */
export function buildPhonePeekProps(args) {
  const {
    regionsJumpProps, filtersPopoverProps, layersPeekBtnRef, askDoorRef, askButtonRef, windowsPeekBtnRef,
    tidePeekBtnRef, mapPaneRef, sheetSection, askMode, openMapMenu, setOpenMapMenu, handlePeekPress, activeMapEvent,
  } = args;
  return {
    hosts: { regionsJumpProps, filtersPopoverProps },
    refs: {
      layersPeekBtnRef, askDoorRef, askButtonRef, windowsPeekBtnRef, tidePeekBtnRef, mapPaneRef,
    },
    section: sheetSection,
    askMode,
    openMapMenu,
    setOpenMapMenu,
    onPeekPress: handlePeekPress,
    activeEvent: activeMapEvent,
    ask: peekAskProps(args),
    tide: peekTideProps(args),
    windows: peekWindowsProps(args),
    layers: peekLayersProps(args),
  };
}
