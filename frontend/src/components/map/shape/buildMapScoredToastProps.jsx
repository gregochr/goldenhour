

function isMobileOf({ isMobile }) {
  return isMobile;
}

function briefingScoresOf({ props }) {
  const { briefingScores } = props;
  return briefingScores;
}

function dateOf({ props }) {
  const { date } = props;
  return date;
}

function eventTypeOf({ windowStateOut }) {
  const { eventType } = windowStateOut;
  return eventType;
}

function isAuroraModeOf({ fieldOut }) {
  const { isAuroraMode } = fieldOut;
  return isAuroraMode;
}

function isAstroModeOf({ fieldOut }) {
  const { isAstroMode } = fieldOut;
  return isAstroMode;
}

function solarWindowOnScreenOf({ ratingsOut }) {
  const { solarWindowOnScreen } = ratingsOut;
  return solarWindowOnScreen;
}

/** Prototype: MapScoredToast's props. */
export function buildMapScoredToastProps(shown) {
  return {
    isMobile: isMobileOf(shown),
    briefingScores: briefingScoresOf(shown),
    date: dateOf(shown),
    eventType: eventTypeOf(shown),
    isAuroraMode: isAuroraModeOf(shown),
    isAstroMode: isAstroModeOf(shown),
    solarWindowOnScreen: solarWindowOnScreenOf(shown),
  };
}
