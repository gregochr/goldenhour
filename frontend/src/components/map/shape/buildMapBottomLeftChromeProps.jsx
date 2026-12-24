import { NO_TOPIC_CHIPS } from '../../../utils/mapViewConstants.js';

function isMobileOf({ isMobile }) {
  return isMobile;
}

function chromeBlRefOf({ chromeBlRef }) {
  return chromeBlRef;
}

function mapPaneRefOf({ mapPaneRef }) {
  return mapPaneRef;
}

function heatOfferedOf({ fieldOut }) {
  const { heatOffered } = fieldOut;
  return heatOffered;
}

function legendOf({
  bigSeasOut, eventsOut, fieldOut, hasHomeCoords, legendCountsProps, mapMeasurementsOut, mapReachMeasured,
  menusOut, nightOut, unscoredStatesOut,
}) {
  const { bigSeasShown } = bigSeasOut;
  const {
    colourKey, isAstroMode, isAuroraMode, legendHandoverFraction, stoodPoints, windowUnscored,
  } = fieldOut;
  const { legendPicks } = eventsOut;
  const { openMapMenu, setOpenMapMenu } = menusOut;
  const { ringsEnabled, toggleRings } = mapMeasurementsOut;
  const { unscoredLineShown, unscoredLineText } = unscoredStatesOut;
  const { viewlineShown } = nightOut;
  return {
            open: openMapMenu === 'legend',
            onOpenChange: (next) => setOpenMapMenu(next ? 'legend' : null),
            handoverFraction: legendHandoverFraction,
            ringsEnabled,
            onToggleRings: toggleRings,
            hasHome: hasHomeCoords,
            reachMeasured: mapReachMeasured,
            variant: isAuroraMode ? 'aurora' : 'solar',
            viewlineShown,
            groundKey: !isAstroMode && !isAuroraMode && !windowUnscored,
            stoodKey: stoodPoints.length > 0,
            seasKey: bigSeasShown,
            picks: legendPicks,
            // The bar's ramp, the not-scored line and the counts (Fell F5f: the old toolbar cluster and counts footer).
            colourKey,
            windowUnscored,
            unscoredLineShown,
            unscoredLineText,
            countsProps: legendCountsProps,
          };
}

function topicSkyOf({ isMobile, marksOut }) {
  const { skyChips } = marksOut;
  return isMobile ? skyChips : NO_TOPIC_CHIPS;
}

function viewlineUpsellOf({ isMobile, nightOut, ratingsOut }) {
  const { selectedLoc } = ratingsOut;
  const { setViewlineUpsellDismissed, showViewlineUpsell } = nightOut;
  return {
            // The corner on the phone, and on any width with no place open; an open place panel carries it above its
            // actions instead (Fell F5g), so it is never drawn twice.
            show: showViewlineUpsell && (isMobile || selectedLoc == null),
            onDismiss: () => setViewlineUpsellDismissed(true),
          };
}

/** Prototype: MapBottomLeftChrome's props. */
export function buildMapBottomLeftChromeProps(shown) {
  return {
    isMobile: isMobileOf(shown),
    chromeBlRef: chromeBlRefOf(shown),
    mapPaneRef: mapPaneRefOf(shown),
    heatOffered: heatOfferedOf(shown),
    legend: legendOf(shown),
    topicSky: topicSkyOf(shown),
    viewlineUpsell: viewlineUpsellOf(shown),
  };
}
