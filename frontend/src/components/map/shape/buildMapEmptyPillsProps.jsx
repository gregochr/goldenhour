

function noForecastLineShownOf({ unscoredStatesOut }) {
  const { noForecastLineShown } = unscoredStatesOut;
  return noForecastLineShown;
}

function hideDayCardOf({ hidesOnlyStatesOut }) {
  const { hideDayCard } = hidesOnlyStatesOut;
  return hideDayCard;
}

function hidesOnlyForecastOf({ hidesOnlyStatesOut }) {
  const { hidesOnlyForecast } = hidesOnlyStatesOut;
  return hidesOnlyForecast;
}

function heatOfferedOf({ fieldOut }) {
  const { heatOffered } = fieldOut;
  return heatOffered;
}

function placesCountOf({ ratingsOut }) {
  const { visibleLocations } = ratingsOut;
  return visibleLocations.length;
}

/** Prototype: MapEmptyPills's props. */
export function buildMapEmptyPillsProps(shown) {
  return {
    noForecastLineShown: noForecastLineShownOf(shown),
    hideDayCard: hideDayCardOf(shown),
    hidesOnlyForecast: hidesOnlyForecastOf(shown),
    heatOffered: heatOfferedOf(shown),
    placesCount: placesCountOf(shown),
  };
}
