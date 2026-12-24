/** Publishes the map view's header and route (mapview-split-plan.md M4). */
import { useEffect, useMemo } from 'react';
import { buildHeaderFacts } from '../utils/mapHeader.js';
import { planCardFor } from '../utils/mapWindowPanel.js';

/** The header's best fact, one object for as long as its words are the same. */
function useHeaderBest({
  bestText, bestRatingShown, bestWithheld, bestWithin, bestSpoken,
}) {
  return useMemo(
    () => (bestText == null
      ? null
      : {
        rating: bestRatingShown,
        text: bestText,
        withheld: bestWithheld,
        within: bestWithin,
        spoken: bestWithin ? `${bestSpoken}, within ${bestWithin}` : bestSpoken,
      }),
    [bestText, bestRatingShown, bestWithheld, bestWithin, bestSpoken],
  );
}

/**
 * Two effects, in this order: the header's facts, then the route. {@code mapScreen} is the view's offer, null outside
 * the view.
 *
 * @returns {{headerLight: ?object, viewOpen: boolean}}
 */
export function useMapHeader({
  mapScreen, activeMapEvent, windowCardsByKey, mapTodayStr, selectedLoc, scoreIndex, selectedLocationName, locations,
}) {
  const headerCard = planCardFor(activeMapEvent, windowCardsByKey);
  const {
    headerTitle, headerTitleDate, headerVerdict, headerConfidence, headerLightNow, headerLightKey, headerLightPlace,
    headerLightAtBest, bestWithheld, bestWithin, bestRatingShown, bestText, bestSpoken,
  } = buildHeaderFacts({
    activeMapEvent, headerCard, mapTodayStr, selectedLoc, scoreIndex,
  });
  const headerBest = useHeaderBest({
    bestText, bestRatingShown, bestWithheld, bestWithin, bestSpoken,
  });
  const headerLight = useMemo(
    () => (headerLightNow
      ? { place: headerLightPlace, atBest: headerLightAtBest, windows: headerLightNow.map(({ label, range }) => ({ label, range })) }
      : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on the content (`headerLightKey`), not the fresh array
    [headerLightKey, headerLightPlace, headerLightAtBest],
  );
  const publishHeader = mapScreen?.publishHeader;
  useEffect(() => {
    publishHeader?.({
      title: headerTitle, titleDate: headerTitleDate, verdictLabel: headerVerdict, best: headerBest,
      confidence: headerConfidence,
    });
  }, [publishHeader, headerTitle, headerTitleDate, headerVerdict, headerBest, headerConfidence]);
  const routeDate = activeMapEvent?.date ?? null;
  const routeEventType = activeMapEvent?.eventType ?? null;
  const routeLocationId = selectedLocationName == null
    ? null
    : (locations.find((l) => l.name === selectedLocationName)?.id ?? null);
  const publishRoute = mapScreen?.publishRoute;
  // `viewOpen` is a dependency so a REOPEN republishes the route the pane is still on: the pane stays mounted behind
  // `hidden`, its route does not change, and without this the layer would take the request's seed (or none) instead.
  const viewOpen = mapScreen?.open ?? true;
  useEffect(() => {
    if (!viewOpen) return;
    publishRoute?.({ date: routeDate, eventType: routeEventType, locationId: routeLocationId });
  }, [publishRoute, routeDate, routeEventType, routeLocationId, viewOpen]);
  return { headerLight, viewOpen };
}
