/** `MapBottomLeftChrome`'s props: the legend bar and the viewline offer (mapview-split-plan.md M24). */
import { NO_TOPIC_CHIPS } from '../../utils/mapViewConstants.js';

/** The legend bar and its popover. */
function legendProps({
  openMapMenu, setOpenMapMenu, field, ringsEnabled, toggleRings, hasHomeCoords, mapReachMeasured, isAuroraMode,
  isAstroMode, ratingWords, eventType, night, bigSeasShown, legendPicks, unscoredLineShown, unscoredLineText, legendCountsProps,
}) {
  return {
    open: openMapMenu === 'legend',
    onOpenChange: (next) => setOpenMapMenu(next ? 'legend' : null),
    handoverFraction: field.legendHandoverFraction,
    ringsEnabled,
    onToggleRings: toggleRings,
    hasHome: hasHomeCoords,
    reachMeasured: mapReachMeasured,
    variant: isAuroraMode ? 'aurora' : 'solar',
    nightSurface: isAstroMode || isAuroraMode,
    viewlineShown: night.viewlineShown,
    groundKey: !isAstroMode && !isAuroraMode && !field.windowUnscored,
    ruledOutPainted: field.stoodPoints.length > 0,
    seasKey: bigSeasShown,
    picks: legendPicks,
    words: ratingWords,
    eventType,
    // The bar's ramp, the not-scored line and the counts (Fell F5f: the old toolbar cluster and counts footer).
    colourKey: field.colourKey,
    windowUnscored: field.windowUnscored,
    unscoredLineShown,
    unscoredLineText,
    countsProps: legendCountsProps,
  };
}

/**
 * @param {object} args the Map's state; `field` and `night` are whole results
 * @returns {object} the props
 */
export function buildBottomLeftChromeProps(args) {
  const {
    isMobile, chromeBlRef, mapPaneRef, field, skyChips, night, selectedLoc, nightFacts,
  } = args;
  return {
    isMobile,
    chromeBlRef,
    mapPaneRef,
    // No heat and no key on a night that is not scored, or with no night at all.
    heatOffered: field.heatOffered && !nightFacts?.hidden,
    legend: legendProps(args),
    topicSky: isMobile ? skyChips : NO_TOPIC_CHIPS,
    viewlineUpsell: {
      // The corner on the phone, and on any width with no place open; an open place panel carries it above its
      // actions instead (Fell F5g), so it is never drawn twice.
      show: night.showViewlineUpsell && !nightFacts?.auroraEventOnScreen && (isMobile || selectedLoc == null),
      onDismiss: () => night.setViewlineUpsellDismissed(true),
    },
  };
}
