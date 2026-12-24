import useFindKeys from './useFindKeys.js';
import useFindPicks from './useFindPicks.js';
import { mapFindWindowsOf } from '../utils/shellDerivations.js';
import { topWindowFor } from '../utils/planSearch.js';
import { HOME_AND_PLACE } from '../utils/shellTables.js';

/**
 * `WindowFirstShell`'s doors onto the map that Find uses: a window, a place, Find itself (`useFindKeys`, whose three
 * effects run in this slot) and what each pick does (`shell-app-split-plan.md` F6).
 *
 * @param {object} input the shell's own names; see `useFindKeys` and `useFindPicks` for what they are handed
 * @returns {object} `openWindowOnMap`, `findOffered`, `openFind`, `findButton`, `openPlaceOnMap`, Find's windows and
 *   its four picks
 */
export default function useShellFindDoors({
  showOnMap, operationsShown, searchSeed, setSearchSeed, stackedOverLayer, guideModal, setLensPopover, shellRef,
  mapOpen, onFindOpenChange, sheetCard, areaSheet, heatStripCards, forecastDates, detailScoreIndex, openMap, overtake,
  onFindOnMap, areaFromFindRef, openSheetLayer, setOrigin, setAreaSheet,
}) {
  /**
   * A window opened on the Map (G2a, glance-to-map-plan.md): a Glance card, a lane's tap-through and a warning lane
   * all land here. The window selects on the Map through the one {@code kind: 'event'} door ({@link showOnMap}, which
   * closes the Plan dialogs first and merges the live lens), and the tapped topic, when there is one, rides it so the
   * Map selects that chip.
   *
   * <p>The view's own Back layer is the way back (D3): Back, Escape and ✕ return the reader to the card they pressed.
   * Pressed while the view is already open (a Find pick) it re-targets the window and pushes nothing. With no Map door
   * (no forecast) the press does nothing, as the Map has nothing to show.
   *
   * @param {string}  key       the `date:TYPE` window key
   * @param {?string} topicType the tapped lane's HotTopic type, or null
   */
  const openWindowOnMap = (key, topicType = null) => {
    if (!showOnMap) return;
    const [date, eventType] = String(key).split(':');
    if (!date || !eventType) return;
    showOnMap({
      kind: 'event', date, eventType, frame: HOME_AND_PLACE,
      ...(topicType ? { topicType: String(topicType).toUpperCase() } : {}),
    });
  };
  /** Find is not offered on Operations, where the masthead is hidden under it. */
  const findOffered = !operationsShown;
  // The key, the report to the map and focus after closing: `useFindKeys` (its three effects stay in this slot).
  const openFind = useFindKeys({
    searchSeed, setSearchSeed, findOffered, stackedOverLayer, guideModal, setLensPopover, shellRef, mapOpen,
    onFindOpenChange, sheetCard, areaSheet,
  });
  // What a pick in Find does, on the screen and over the map view.
  /** The masthead's Find button, where a place or an area opened through Find returns focus. */
  const findButton = () => shellRef.current?.querySelector('[data-testid="window-first-search"]') ?? null;
  /**
   * The map on one place: at its best rated window among those the map accepts, else on the window the map is on.
   * The one door for a place with no window of its own to open (a quiet or unrated place on Your places, a Find pick,
   * an area sheet's row).
   *
   * @param {{id: *, name: string}} place the heat spot
   * @param {?Element} from the control focus returns to when the map view closes
   */
  const openPlaceOnMap = (place, from) => {
    const best = topWindowFor(place, mapFindWindowsOf(heatStripCards, forecastDates), detailScoreIndex);
    openMap({
      window: best ? { date: best.date, eventType: best.targetType } : null,
      focus: { kind: 'location', id: place.id ?? null, name: place.name },
      from,
    });
  };
  const {
    mapFindWindows, pickFindLocation, pickFindWindow, pickFindRegion, pickFindArea,
  } = useFindPicks({
    heatStripCards, forecastDates, mapOpen, overtake, onFindOnMap, areaFromFindRef, openSheetLayer,
    openPlace: (spot) => openPlaceOnMap(spot, findButton()), openWindowOnMap, setOrigin, setAreaSheet,
  });
  return {
    openWindowOnMap, findOffered, openFind, findButton, openPlaceOnMap, mapFindWindows, pickFindLocation,
    pickFindWindow, pickFindRegion, pickFindArea,
  };
}
