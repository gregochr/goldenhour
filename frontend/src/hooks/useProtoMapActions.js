import { useMemo } from 'react';
import useFindKeys from './useFindKeys.js';
import useFindPicks from './useFindPicks.js';
import { weekBestOf } from '../utils/weekBest.js';
import { areaMapWindow } from '../utils/areaFind.js';
import { mapFindWindowsOf } from '../utils/shellDerivations.js';
import { topWindowFor } from '../utils/planSearch.js';
import { HOME_AND_PLACE } from '../utils/protoConsts.js';

function useOpenWindowOnMap(showOnMap) {
  const openWindowOnMap = (key, topicType = null) => {
    if (!showOnMap) return;
    const [date, eventType] = String(key).split(':');
    if (!date || !eventType) return;
    showOnMap({
      kind: 'event', date, eventType, frame: HOME_AND_PLACE,
      ...(topicType ? { topicType: String(topicType).toUpperCase() } : {}),
    });
  };
  return openWindowOnMap;
}

export default function useShellMapActions({ p, brief, layers, screen, sheets, host, doors, ask, areaFind, shellRef }) {
  const { openMap, showOnMap } = doors;
  const { heatStripCards, heatSpots, todayStr, setOrigin } = brief;
  const { forecastDates } = p;
  const { detailScoreIndex, areaFromFindRef, stackedOverLayer } = sheets;
  const { setAreaSheet, openSheetLayer } = layers;
  const openWindowOnMap = useOpenWindowOnMap(showOnMap);
  const findOffered = !screen.operationsShown;
  const openFind = useFindKeys({
    searchSeed: layers.searchSeed, setSearchSeed: layers.setSearchSeed, findOffered, stackedOverLayer,
    guideModal: host.guide.guideModal, setLensPopover: layers.setLensPopover, shellRef, mapOpen: screen.mapOpen,
    onFindOpenChange: p.onFindOpenChange, sheetKey: layers.sheetKey, areaSheet: layers.areaSheet,
  });
  const findButton = () => shellRef.current?.querySelector('[data-testid="window-first-search"]') ?? null;
  const openPlaceOnMap = (place, from) => {
    const best = topWindowFor(place, mapFindWindowsOf(heatStripCards, forecastDates), detailScoreIndex);
    openMap({
      window: best ? { date: best.date, eventType: best.targetType } : null,
      focus: { kind: 'location', id: place.id ?? null, name: place.name },
      from,
    });
  };
  const picks = useFindPicks({
    heatStripCards, forecastDates, mapOpen: screen.mapOpen, overtake: host.overtake, onFindOnMap: p.onFindOnMap,
    areaFromFindRef, openSheetLayer, openPlace: (spot) => openPlaceOnMap(spot, findButton()), openWindowOnMap,
    setOrigin, setAreaSheet,
  });
  const openYourPlace = ({ window: win, focus, from }) => {
    if (focus?.kind === 'area') {
      const members = new Set(focus.area.locationIds);
      const names = heatSpots.filter((spot) => members.has(spot.id)).map((spot) => spot.name);
      openMap({ window: win, focus: { kind: 'names', focusNames: names }, from });
      return;
    }
    openMap({ window: win, focus, from, frame: HOME_AND_PLACE });
  };
  /**
   * The week's best, named in This week's bar (screen-spec.md D3): the card whose served pick is the Best bet, within
   * the days this screen shows. Withheld with no map door (the press goes to the map) and, by the card's own pick,
   * for a Lite reader or an origin that has scoped the pick away. Never ranked here (`utils/weekBest.js`).
   */
  const weekBest = useMemo(
    () => (showOnMap ? weekBestOf(heatStripCards, forecastDates, todayStr) : null),
    [showOnMap, heatStripCards, forecastDates, todayStr],
  );
  /** The bar's best button: the map view on that window, framing home and the pick's place, focus returning to it. */
  const openWeekBest = (event) => {
    if (!weekBest) return;
    openMap({
      window: { date: weekBest.date, eventType: weekBest.eventType },
      focus: weekBest.locationId != null
        ? { kind: 'location', id: weekBest.locationId, name: weekBest.place }
        : null,
      from: event.currentTarget,
      frame: HOME_AND_PLACE,
    });
  };
  /** The area sheet's foot: the Map on the area's best window, with the area's spots as the named-spot lens. */
  const showAreaOnMap = (area) => {
    const target = areaMapWindow(heatStripCards, areaFind.outlook?.get(area.id));
    if (!target) return;
    const members = new Set(area.locationIds);
    const names = heatSpots.filter((spot) => members.has(spot.id)).map((spot) => spot.name);
    setAreaSheet(null);
    openMap({
      window: { date: target.date, eventType: target.targetType },
      focus: { kind: 'names', focusNames: names },
    });
  };
  const openAreaSpot = (spot) => openPlaceOnMap(
    spot, areaFromFindRef.current ? findButton() : sheets.areaOpenerRef.current,
  );
  return {
    ...picks, openWindowOnMap, findOffered, openFind, openPlaceOnMap, openYourPlace, weekBest, openWeekBest,
    showAreaOnMap, openAreaSpot, ask,
  };
}
