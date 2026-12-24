

function hostsOf({ filtersPopoverProps, regionsJumpProps }) {
  return { regionsJumpProps, filtersPopoverProps };
}

function refsOf({ askRefsOut, dialogsOut, mapPaneRef }) {
  const { askButtonRef, askDoorRef } = askRefsOut;
  const { layersPeekBtnRef, tidePeekBtnRef, windowsPeekBtnRef } = dialogsOut;
  return { layersPeekBtnRef, askDoorRef, askButtonRef, windowsPeekBtnRef, tidePeekBtnRef, mapPaneRef };
}

function sectionOf({ askPanelStateOut }) {
  const { sheetSection } = askPanelStateOut;
  return sheetSection;
}

function askModeOf({ askPanelStateOut }) {
  const { askMode } = askPanelStateOut;
  return askMode;
}

function openMapMenuOf({ menusOut }) {
  const { openMapMenu } = menusOut;
  return openMapMenu;
}

function setOpenMapMenuOf({ menusOut }) {
  const { setOpenMapMenu } = menusOut;
  return setOpenMapMenu;
}

function onPeekPressOf({ askPanelStateOut }) {
  const { handlePeekPress } = askPanelStateOut;
  return handlePeekPress;
}

function activeEventOf({ eventsOut }) {
  const { activeMapEvent } = eventsOut;
  return activeMapEvent;
}

function askOf({ askPanelStateOut, askRefsOut, askRowOn, props, selectionOut, setSelectedLocationName }) {
  const { askPlaceName } = selectionOut;
  const { askSeenError, setAskSeenError } = askRefsOut;
  const { handleSelectAskPick } = askPanelStateOut;
  const { locations, onOpenSettings } = props;
  return {
              rowOn: askRowOn,
              seenError: askSeenError,
              onSeenError: setAskSeenError,
              onShowPick: (card) => handleSelectAskPick(card.rank),
              canShowPick: (card) => locations.some((l) => l.name === askPlaceName(card.locationId ?? null, card.name)
                && l.enabled !== false && Number.isFinite(l.lat) && Number.isFinite(l.lon)),
              onOpenSettings,
              setSelectedLocationName,
            };
}

function tideOf({
  dialogsOut, mapPressesOut, props, rowPickOut, spotsOut, tideCuesOut, tideStripModel, tideStripSunriseTime,
  tideStripSunsetTime,
}) {
  const { clearTidePulse, tidePulse } = spotsOut;
  const { handleTideButtonBlur, handleTideButtonFocus } = dialogsOut;
  const { handleTideModePress } = mapPressesOut;
  const { mapTideMode, tideLocked } = props;
  const { selectEvRow } = rowPickOut;
  const { tidePeekShown } = tideCuesOut;
  return {
              shown: tidePeekShown,
              pulse: tidePulse,
              onPulseEnd: clearTidePulse,
              onButtonFocus: handleTideButtonFocus,
              onButtonBlur: handleTideButtonBlur,
              model: tideStripModel,
              sunriseTime: tideStripSunriseTime,
              sunsetTime: tideStripSunsetTime,
              locked: tideLocked,
              onSelectEv: selectEvRow,
              mode: mapTideMode,
              onModePress: handleTideModePress,
            };
}

function windowsOf({
  eventsOut, fieldOut, hidesOnlyStatesOut, mapListOut, mapPressesOut, nightOut, olderDayLandingOut, props,
  rowPickOut, selectedWindowOut,
}) {
  const { auroraAlertLevel, auroraAlertNight } = nightOut;
  const { auroraDoor, evVerdicts, mapEvents, nextTwo } = eventsOut;
  const { canLoadOlder, onOpenList, ratedCounts } = props;
  const {
    emptyOlderDayLabel, loadOlderFromPeek, olderDayLabel, olderDayLoadingLabel, peekOtherWindow,
    peekOtherWindowVerdict,
  } = olderDayLandingOut;
  const { mapListSpotCount, pressMapList } = mapListOut;
  const { noSolarEvent } = hidesOnlyStatesOut;
  const { openDrilldown } = mapPressesOut;
  const { selectEvRow } = rowPickOut;
  const { selectedCard } = selectedWindowOut;
  const { shaped } = fieldOut;
  return {
              otherRow: peekOtherWindow,
              otherVerdict: peekOtherWindowVerdict,
              shaped,
              auroraAlertNight,
              auroraAlertLevel,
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
              olderDayLabel,
              emptyOlderDayLabel,
              olderDayLoadingLabel,
              onLoadOlder: loadOlderFromPeek,
              ratedCounts,
              auroraDoor,
            };
}

function layersOf({ bigSeasOut, doorLensStateOut, eventsOut, fieldOut, unscoredStatesOut }) {
  const { bigSeasShown } = bigSeasOut;
  const { colourKey, heatOffered, isAstroMode, isAuroraMode, stoodPoints, windowUnscored } = fieldOut;
  const { filterActiveCountWithDoor } = doorLensStateOut;
  const { legendPicks } = eventsOut;
  const { unscoredLineShown, unscoredLineText } = unscoredStatesOut;
  return {
              filterActiveCount: filterActiveCountWithDoor,
              heatOffered,
              unscoredLineShown,
              unscoredLineText,
              windowUnscored,
              colourKey,
              bigSeasShown,
              legendPicks,
              isAuroraMode,
              isAstroMode,
              stoodPoints,
            };
}

/** Prototype: MapPhonePeek's props. */
export function buildMapPhonePeekProps(shown) {
  return {
    hosts: hostsOf(shown),
    refs: refsOf(shown),
    section: sectionOf(shown),
    askMode: askModeOf(shown),
    openMapMenu: openMapMenuOf(shown),
    setOpenMapMenu: setOpenMapMenuOf(shown),
    onPeekPress: onPeekPressOf(shown),
    activeEvent: activeEventOf(shown),
    ask: askOf(shown),
    tide: tideOf(shown),
    windows: windowsOf(shown),
    layers: layersOf(shown),
  };
}
