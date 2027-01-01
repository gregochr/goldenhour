/**
 * The props `MapView` hands each child (not a test file): every path, and which paths are a new object or function on a
 * render in which nothing changed. Recorded from `MapView` before mapview-split-plan.md M24 moved the props into
 * builders. M25 moved eight of them out of the renewed lists: `briefingScores` left out is now
 * one value, so what is built from them (the rating accessor, the label spots, the hidden counts) is kept too.
 */
const words = (text) => text.split(/\s+/).filter(Boolean);
const under = (prefix, keys) => keys.map((key) => `${prefix}${key}`);

const FILTERS_KEYS = words(`
  eventType words
  activeCount activeTypeFilters areaLabel darkSkyFilter darkSkyThreshold doorLens driveLocked
  driveTimeFilter driveUnmeasured filteredCount hasHome hasUnrated heatArea isAstroMode
  isAuroraMode minStars onClearAll onOpenChange onSelectDriveTime onSelectMinStars onSelectScope
  onToggleDarkSky onToggleType onToggleUnrated open picksScope role scopeCount
  seasons showAdminRow showUnrated subjectChips
`);
const FILTERS_NEW = words(`
  onClearAll onOpenChange onSelectScope onToggleDarkSky onToggleType
`);
const REGIONS_KEYS = words(`
  eventType words
  activeFavourite activeRegion onOpenChange onReset onSelectFavourite onSelectRegion open resetLabel rows
`);
const REGIONS_NEW = words(`
  onOpenChange onReset onSelectFavourite onSelectRegion rows
`);
const MODEL_KEYS = words(`
  dimmed dominantWant dominantWantCount fitKnown matched namedCoastal nextFitAny nextFitRow representative
  unserved visible
`);
const MODEL_NEW = words(`
  dimmed matched namedCoastal
`);
const COLOUR = words(`
  gradient high label low
`);
const COUNTS = words(`
  hiddenPoorCount noPicks scopeOwnCount scopedOwnCount scopedRatedCount
`);

export const ON_EVERY_WIDTH = {
  canvas: {
    names: words(`
      askActive camera.askAnswerId camera.askInset camera.askPickSpots camera.askSelection
      camera.chromeTlNonce camera.doorNonce camera.fitBoundsTarget camera.flyTarget camera.overtakenAnswerId camera.paneVisible
      camera.placeCover camera.placeSelected camera.setFlyInFlight camera.stampAskMove
      camera.stampOwnCameraMove camera.stampViewTaken card.allowedIds card.astroConditionsByDate
      card.auroraAlertLevel card.auroraAlertNight card.auroraNightRows card.auroraScores card.backToAsk
      card.bestPick card.bigSeasSelection card.closeCallout card.date card.distanceMilesFor
      card.driveMinutesFor card.driveToFor card.flyInFlightRef card.getEclipseForLocation
      card.getRatingForLocation card.getTideOnLightForLocation card.isAuroraMode card.liveAuroraOnScreen
      card.mapEvents card.onSheetHeight card.outcomeRatings card.panelPickNav card.pendingNightRowIds
      card.ratingFor card.ratingKnown card.ratingRetrying card.regionGlossIndex card.role card.scoreIndex
      card.scoresKnown card.selectEvRow card.shaped card.slotIndex card.stackNode card.stampOwnCameraMove
      card.storedAuroraResults card.topicIndex card.topicMarks card.travelRanges card.viewTakenRef
      card.viewlineUpsell.mapPaneRef card.viewlineUpsell.onDismiss card.viewlineUpsell.show card.walkMinutesFor
      chrome.handleTideBounds chrome.homeCoords chrome.onOpenSettings chrome.origin chrome.resetToMyArea
      chrome.setZoom dismiss.askMode dismiss.askMoveClockRef dismiss.askPhase dismiss.closeTideUpsell dismiss.closeWarning dismiss.warningShown
      chrome.credit chrome.onCreditHeight labels.creditHeight labels.openWarningId
      dismiss.resizeNonce dismiss.setOpenMapMenu dismiss.setSelectedLocationName dismiss.sheetSection
      dismiss.tideUpsellMoveClocks dismiss.tideUpsellOpen heatBounds.bounds heatBounds.doorNonce
      heatBounds.fallbackBounds heatBounds.jumpStanding heatBounds.keepViewMark heatBounds.nonce
      heatBounds.ownMoveUntil heatBounds.padding heatBounds.readerMark heatBounds.readerPick
      heatBounds.tappedMark heatLayer.activeWindowTier heatLayer.astroConfidence heatLayer.auroraConfidence
      heatLayer.heatWindow heatLayer.isAstroMode heatLayer.outsideGround heatLayer.points heatLayer.stood
      heatLayer.unrated heatOffered homeGeo isAuroraMode isMobile labels.bigSeasChips labels.chromeBlNonce
      labels.chromeTlNonce labels.eventLabel labels.eventType labels.markOnlySpots labels.onSelect labels.onSelectAskPick
      labels.openMapMenu labels.peekTarget labels.plannedNames labels.reachMeasured labels.regionPicks labels.ruledOutSpots
      labels.selectedName labels.spots labels.topicChipsKey
      labels.warnCovered labels.warnRegions labels.words panelShown placePanelOpen ringsEnabled selection.activeMapEvent
      selection.eventType selection.hideDayCard selection.loc selection.sunriseAzimuth selection.sunsetAzimuth
      viewline.eligible viewline.viewline zoom
    `),
    renewed: words(`
      camera.askPickSpots camera.stampAskMove card.backToAsk card.closeCallout
      card.pendingNightRowIds card.selectEvRow
      card.viewlineUpsell.onDismiss chrome.resetToMyArea dismiss.closeTideUpsell dismiss.closeWarning heatBounds.fallbackBounds
      heatBounds.padding labels.onSelect
    `),
    unset: words(`
      camera.overtakenAnswerId card.allowedIds chrome.homeCoords heatBounds.readerMark homeGeo
    `),
    nulls: words(`
      camera.askAnswerId camera.askSelection camera.doorNonce camera.fitBoundsTarget camera.flyTarget
      card.auroraAlertLevel card.outcomeRatings card.panelPickNav card.regionGlossIndex card.scoreIndex
      card.slotIndex card.stackNode chrome.onOpenSettings chrome.origin dismiss.resizeNonce
      dismiss.sheetSection heatBounds.doorNonce heatLayer.astroConfidence heatLayer.auroraConfidence
      heatLayer.outsideGround labels.onSelectAskPick labels.openMapMenu labels.plannedNames labels.regionPicks labels.selectedName
      labels.warnCovered labels.openWarningId selection.loc selection.sunriseAzimuth selection.sunsetAzimuth viewline.viewline
    `),
  },
  status: {
    names: words(`
      doors.backOn doors.onBack doors.onPick doors.pickOn doors.placeOpen status.activeMapEvent
      status.getRatingForLocation status.paneVisible status.ratingRetrying status.selectedLoc
      status.tideModeSaveFailed status.topicAnnounce status.unscoredLineShown
    `),
    renewed: words(`
      doors.onBack doors.onPick
    `),
    unset: [],
    nulls: words(`
      status.selectedLoc
    `),
  },
  emptyPills: {
    names: words(`
      heatOffered hideDayCard hidesOnlyForecast noForecastLineShown placesCount
    `),
    renewed: [],
    unset: [],
    nulls: [],
  },
  drilldown: {
    names: words(`
      activeMapEvent bestBet.onClose bestBet.pick bestBet.shown region.doorFacts region.driveMap
      region.glossIndex region.onClose region.onJumpToRegion region.onSelectLocation region.onSetRegion
      region.onSetReturnTo region.picks region.points region.row region.ruledOut region.scoreIndex region.tideIndex
      region.winPillRef window.focusRegion window.onClose window.onSetRegion window.reachVerdictSource
      window.regionPicks window.rows window.scopeIsArea window.verdicts windowPanelOpen
    `),
    renewed: words(`
      bestBet.onClose region.onClose region.onJumpToRegion region.onSelectLocation window.onClose
    `),
    unset: [],
    nulls: words(`
      bestBet.pick region.doorFacts region.driveMap region.glossIndex region.picks region.row
      region.scoreIndex region.tideIndex window.focusRegion window.reachVerdictSource window.regionPicks
    `),
  },
  bottomLeft: {
    names: [
      ...words(`
      chromeBlRef heatOffered isMobile legend.countsProps.activeMapEvent legend.countsProps.bigSeasCount
      legend.countsProps.filterActiveCount legend.countsProps.secondLine legend.eventType legend.groundKey
      legend.handoverFraction legend.hasHome legend.nightSurface legend.onOpenChange legend.onToggleRings legend.open legend.picks
      legend.reachMeasured legend.ringsEnabled legend.seasKey legend.ruledOutPainted legend.unscoredLineShown
      legend.unscoredLineText legend.variant legend.viewlineShown legend.windowUnscored legend.words mapPaneRef topicSky
      viewlineUpsell.onDismiss viewlineUpsell.show
    `),
      ...under('legend.countsProps.counts.', COUNTS),
      ...under('legend.colourKey.', COLOUR),
    ],
    renewed: words(`
      legend.onOpenChange viewlineUpsell.onDismiss
    `),
    unset: [],
    nulls: words(`
      legend.countsProps.secondLine legend.picks
    `),
  },
  legendCounts: {
    names: [
      ...words(`
      activeMapEvent bigSeasCount filterActiveCount secondLine srOnly
    `),
      ...under('counts.', COUNTS),
    ],
    renewed: [],
    unset: [],
    nulls: words(`
      secondLine
    `),
  },
  toast: {
    names: words(`
      briefingScores date eventType isAstroMode isAuroraMode isMobile onFadedChange solarWindowOnScreen words
    `),
    renewed: [],
    unset: [],
    nulls: [],
  },
  container: {
    names: words(`
      bounds boundsOptions.padding style.height style.width zoomControl zoomSnap
    `),
    renewed: words(`
      boundsOptions.padding
    `),
    unset: [],
    nulls: [],
  },
};

export const ON_DESKTOP_ONLY = {
  topLeft: {
    names: words(`
      bestBet.onToggle bestBet.open bestBet.pick chromeTlRef find.area find.note find.onClearArea
      find.onDismissNote lens nightChrome olderDay.canLoad olderDay.emptyLabel olderDay.label olderDay.loadingLabel
      pulldown.bigSeas.bigSeas pulldown.bigSeas.evRow pulldown.bigSeas.events pulldown.bigSeas.hwTicks
      pulldown.bigSeas.onSelectEv pulldown.bigSeas.onSelectHw pulldown.light pulldown.onOpenChange
      pulldown.open pulldown.origin pulldown.phone pulldown.tideDetail toolbar topicSky warnings.event
      warnings.eventKey warnings.hiddenById warnings.lensWarningId warnings.locations warnings.onClose warnings.onPickPlaces
      warnings.onToggle warnings.onToggleLens warnings.openId warnings.openPlaceId warnings.scoreIndex
      warnings.slotIndex windowControl.activeIndex
      windowControl.betterNext windowControl.events windowControl.nightNav.activeIndex windowControl.nightNav.activeRow windowControl.nightNav.allRows windowControl.nightNav.layer windowControl.nightNav.mode windowControl.nightNav.modeRows windowControl.nightNav.nightEmpty windowControl.nightNav.nightOffered windowControl.nightNav.nights windowControl.nightNav.retry windowControl.nightNav.setLayer windowControl.nightNav.setMode windowControl.nightNav.showDarkSky windowControl.nightNav.status
      windowControl.onLoadOlderDay windowControl.onOpenChange windowControl.onOpenWindowPanel
      windowControl.onSelect windowControl.open windowControl.pillOverride windowControl.pillRef
      windowControl.ratedCounts windowControl.registerStep windowControl.scopeIsArea windowControl.shaped
      windowControl.thinCounts windowControl.todayStr windowControl.verdicts windowSlot
    `),
    renewed: words(`
      bestBet.onToggle find.onClearArea find.onDismissNote nightChrome pulldown.bigSeas.onSelectEv
      pulldown.bigSeas.onSelectHw pulldown.onOpenChange toolbar warnings.onClose warnings.onPickPlaces
      warnings.onToggleLens windowControl.onLoadOlderDay windowControl.onOpenChange
      windowControl.onOpenWindowPanel windowControl.onSelect windowControl.registerStep windowControl.nightNav.setLayer windowControl.nightNav.setMode windowControl.nightNav.showDarkSky
    `),
    unset: words(`
      warnings.openPlaceId windowSlot
    `),
    nulls: words(`
      bestBet.pick find.area find.note lens olderDay.emptyLabel olderDay.label olderDay.loadingLabel
      pulldown.light pulldown.origin pulldown.tideDetail warnings.lensWarningId warnings.openId
      warnings.scoreIndex warnings.slotIndex
      windowControl.betterNext windowControl.nightNav.layer windowControl.pillOverride windowControl.ratedCounts
    `),
  },
  toolbar: {
    names: [
      ...words(`
      list.offered list.onPress list.reason tide.activeRow tide.locked tide.onClose tide.onSelectEv
      tide.onToggle tide.open tide.sunriseTime tide.sunsetTime tide.tide tide.upsell.id tide.upsell.onClose
      tide.upsell.onFocusAway tide.upsell.onOpen tide.upsell.onTeaserGone tide.upsell.open
      tide.upsell.openerRef tide.upsell.rootRef topics.chips topics.doorDisabled topics.doorPopup
      topics.fallbackFocus topics.lockedTopicTypes topics.onToggle topics.selectedTypes topics.upsellId
      topics.upsellOpen warnings
    `),
      ...under('filtersPopoverProps.', FILTERS_KEYS),
      ...under('regionsJumpProps.', REGIONS_KEYS),
      ...under('tide.model.', MODEL_KEYS),
    ],
    renewed: [
      ...words(`
      list.onPress tide.onClose tide.onSelectEv tide.onToggle tide.upsell.onClose tide.upsell.onFocusAway
      tide.upsell.onOpen tide.upsell.onTeaserGone topics.fallbackFocus topics.onToggle warnings
    `),
      ...under('filtersPopoverProps.', FILTERS_NEW),
      ...under('regionsJumpProps.', REGIONS_NEW),
      ...under('tide.model.', MODEL_NEW),
    ],
    unset: words(`
      filtersPopoverProps.areaLabel topics.upsellId
    `),
    nulls: words(`
      filtersPopoverProps.doorLens filtersPopoverProps.picksScope list.reason regionsJumpProps.activeFavourite
      regionsJumpProps.activeRegion tide.model.dominantWant tide.model.representative tide.sunriseTime
      tide.sunsetTime tide.tide
    `),
  },
  topicRow: {
    names: words(`
      chips doorDisabled doorPopup fallbackFocus layout lockedTopicTypes onToggle selectedTypes upsellId
      upsellOpen
    `),
    renewed: words(`
      fallbackFocus onToggle
    `),
    unset: words(`
      upsellId
    `),
    nulls: [],
  },
};

export const ON_A_PHONE_ONLY = {
  topLeft: {
    names: words(`
      bestBet.onToggle bestBet.open bestBet.pick chromeTlRef find.area find.note find.onClearArea
      find.onDismissNote lens nightChrome olderDay.canLoad olderDay.emptyLabel olderDay.label olderDay.loadingLabel
      pulldown.bigSeas.bigSeas pulldown.bigSeas.evRow pulldown.bigSeas.events pulldown.bigSeas.hwTicks
      pulldown.bigSeas.onSelectEv pulldown.bigSeas.onSelectHw pulldown.light pulldown.onOpenChange
      pulldown.open pulldown.origin pulldown.phone pulldown.tideDetail toolbar topicSky warnings.event
      warnings.eventKey warnings.hiddenById warnings.lensWarningId warnings.locations warnings.onClose warnings.onPickPlaces
      warnings.onToggle warnings.onToggleLens warnings.openId warnings.openPlaceId warnings.scoreIndex
      warnings.slotIndex windowControl.activeIndex
      windowControl.betterNext windowControl.events windowControl.nightNav.activeIndex windowControl.nightNav.activeRow windowControl.nightNav.allRows windowControl.nightNav.layer windowControl.nightNav.mode windowControl.nightNav.modeRows windowControl.nightNav.nightEmpty windowControl.nightNav.nightOffered windowControl.nightNav.nights windowControl.nightNav.retry windowControl.nightNav.setLayer windowControl.nightNav.setMode windowControl.nightNav.showDarkSky windowControl.nightNav.status
      windowControl.onLoadOlderDay windowControl.onOpenChange windowControl.onOpenWindowPanel
      windowControl.onSelect windowControl.open windowControl.pillOverride.controlsId
      windowControl.pillOverride.expanded windowControl.pillOverride.onPress windowControl.pillRef
      windowControl.ratedCounts windowControl.registerStep windowControl.scopeIsArea windowControl.shaped
      windowControl.thinCounts windowControl.todayStr windowControl.verdicts windowSlot
    `),
    renewed: words(`
      bestBet.onToggle find.onClearArea find.onDismissNote nightChrome pulldown.bigSeas.onSelectEv
      pulldown.bigSeas.onSelectHw pulldown.onOpenChange warnings.onClose warnings.onPickPlaces
      warnings.onToggleLens windowControl.onLoadOlderDay windowControl.onOpenChange
      windowControl.onOpenWindowPanel windowControl.onSelect windowControl.pillOverride.onPress
      windowControl.registerStep windowControl.nightNav.setLayer windowControl.nightNav.setMode windowControl.nightNav.showDarkSky
    `),
    unset: words(`
      warnings.openPlaceId windowSlot
    `),
    nulls: words(`
      bestBet.pick find.area find.note lens olderDay.emptyLabel olderDay.label olderDay.loadingLabel
      pulldown.light pulldown.origin pulldown.tideDetail toolbar warnings.lensWarningId warnings.openId
      warnings.scoreIndex warnings.slotIndex
      windowControl.betterNext windowControl.nightNav.layer windowControl.ratedCounts
    `),
  },
  phonePeek: {
    names: [
      ...words(`
      activeEvent ask.canShowPick ask.onOpenSettings ask.onSeenError ask.onShowPick ask.rowOn ask.seenError
      ask.setSelectedLocationName askMode layers.bigSeasShown layers.eventType layers.filterActiveCount layers.heatOffered
      layers.isAstroMode layers.isAuroraMode layers.legendPicks layers.stoodPoints layers.unscoredLineShown
      layers.unscoredLineText layers.windowUnscored layers.words onPeekPress openMapMenu refs.askButtonRef refs.askDoorRef
      refs.layersPeekBtnRef refs.mapPaneRef refs.tidePeekBtnRef refs.windowsPeekBtnRef section setOpenMapMenu
      tide.locked tide.mode tide.onButtonBlur tide.onButtonFocus tide.onModePress tide.onPulseEnd
      tide.onSelectEv tide.pulse tide.shown tide.sunriseTime tide.sunsetTime
      windows.canLoadOlder windows.emptyOlderDayLabel windows.inNight
      windows.listSpotCount windows.nextTwo windows.noSolarEvent windows.olderDayLabel
      windows.olderDayLoadingLabel windows.onLoadOlder windows.onOpenDrilldown windows.onOpenList
      windows.onPressList windows.onSelect windows.otherRow windows.otherVerdict windows.ratedCounts
      windows.rows windows.selectedCard windows.verdicts
    `),
      ...under('hosts.filtersPopoverProps.', FILTERS_KEYS),
      ...under('hosts.regionsJumpProps.', REGIONS_KEYS),
      ...under('layers.colourKey.', COLOUR),
      ...under('tide.model.', MODEL_KEYS),
    ],
    renewed: [
      ...words(`
      ask.canShowPick ask.onShowPick onPeekPress tide.onModePress tide.onSelectEv windows.listSpotCount
      windows.nextTwo windows.onLoadOlder windows.onOpenDrilldown windows.onPressList windows.onSelect
    `),
      ...under('hosts.filtersPopoverProps.', FILTERS_NEW),
      ...under('hosts.regionsJumpProps.', REGIONS_NEW),
      ...under('tide.model.', MODEL_NEW),
    ],
    unset: words(`
      hosts.filtersPopoverProps.areaLabel
    `),
    nulls: words(`
      ask.onOpenSettings ask.seenError hosts.filtersPopoverProps.doorLens hosts.filtersPopoverProps.picksScope
      hosts.regionsJumpProps.activeFavourite hosts.regionsJumpProps.activeRegion layers.legendPicks
      openMapMenu section tide.model.dominantWant tide.model.representative tide.sunriseTime tide.sunsetTime
      windows.emptyOlderDayLabel windows.olderDayLabel
      windows.olderDayLoadingLabel windows.otherVerdict windows.ratedCounts
    `),
  },
  topicColumn: {
    names: words(`
      chips doorDisabled doorPopup fallbackFocus layout lockedTopicTypes onToggle selectedTypes upsellId
      upsellOpen
    `),
    renewed: words(`
      fallbackFocus onToggle
    `),
    unset: words(`
      upsellId
    `),
    nulls: [],
  },
};

/**
 * Paths that hold one and the same function, ref, list or index. A group lists every child it was seen in; on a width
 * that does not draw a child its paths are dropped, and a group left with one path is no longer a pair.
 */
export const SHARED_VALUES = [
  `bottomLeft:legend.countsProps.activeMapEvent.badges canvas:selection.activeMapEvent.badges
    drilldown:activeMapEvent.badges legendCounts:activeMapEvent.badges phonePeek:activeEvent.badges
    status:status.activeMapEvent.badges toolbar:tide.activeRow.badges topLeft:pulldown.bigSeas.evRow.badges
    topLeft:warnings.event.badges topLeft:windowControl.nightNav.activeRow.badges`,
  'bottomLeft:mapPaneRef canvas:card.viewlineUpsell.mapPaneRef phonePeek:refs.mapPaneRef',
  'canvas:camera.stampOwnCameraMove canvas:card.stampOwnCameraMove',
  'canvas:card.backToAsk status:doors.onBack',
  'canvas:card.getRatingForLocation status:status.getRatingForLocation',
  'canvas:card.mapEvents topLeft:pulldown.bigSeas.events topLeft:windowControl.nightNav.allRows',
  `canvas:card.selectEvRow phonePeek:tide.onSelectEv phonePeek:windows.onSelect toolbar:tide.onSelectEv
    topLeft:windowControl.onSelect`,
  'canvas:dismiss.closeTideUpsell toolbar:tide.upsell.onClose',
  'canvas:dismiss.closeWarning topLeft:warnings.onClose',
  'canvas:dismiss.setOpenMapMenu phonePeek:setOpenMapMenu',
  'canvas:dismiss.setSelectedLocationName phonePeek:ask.setSelectedLocationName',
  'canvas:dismiss.tideUpsellMoveClocks canvas:heatBounds.ownMoveUntil',
  'canvas:heatBounds.bounds container:bounds',
  `canvas:heatLayer.stood canvas:heatLayer.unrated drilldown:region.points
    phonePeek:layers.stoodPoints`,
  'drilldown:region.onClose drilldown:window.onClose',
  'drilldown:region.onJumpToRegion phonePeek:hosts.regionsJumpProps.onSelectRegion toolbar:regionsJumpProps.onSelectRegion',
  'drilldown:region.onSetRegion drilldown:window.onSetRegion',
  'drilldown:region.winPillRef topLeft:windowControl.pillRef',
  'drilldown:window.verdicts phonePeek:windows.verdicts topLeft:windowControl.verdicts',
  'phonePeek:windows.onOpenDrilldown topLeft:windowControl.onOpenWindowPanel',
  // The window control and the phone sheet move over the mode's own rows, not the all-rows list above.
  'phonePeek:windows.rows topLeft:windowControl.events topLeft:windowControl.nightNav.modeRows',
  'toolbar:topics.chips topicRow:chips',
  'toolbar:topics.fallbackFocus topicRow:fallbackFocus',
  'toolbar:topics.lockedTopicTypes topicRow:lockedTopicTypes',
  'toolbar:topics.onToggle topicRow:onToggle',
  'toolbar:topics.selectedTypes topicRow:selectedTypes',
];
