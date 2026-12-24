import { useMapScreen } from '../../context/MapScreenContext.jsx';
import { useMapHeader } from '../useMapHeader.js';
import { useBestBetArrival } from '../mapShape/useBestBetArrival.jsx';
import { useRef } from 'react';
import { useMapSelection } from '../mapShape/useMapSelection.jsx';
import { useWarningLens } from '../mapShape/useWarningLens.jsx';
import { useSelectEvRow } from '../mapShape/useSelectEvRow.jsx';
import { useMapViewDoors } from '../useMapViewDoors.js';
import { useLiveNight } from '../mapShape/useLiveNight.jsx';
import { useMapAsk } from '../mapShape/useMapAsk.jsx';
import { useMapFind } from '../mapShape/useMapFind.jsx';
import { useNightDoor } from '../mapShape/useNightDoor.jsx';
import { useOlderDayLanding } from '../mapShape/useOlderDayLanding.jsx';

/** Prototype: lifted from MapView by the shape codemod. */
export function useMapPanels({ baseOut, dataOut, frameOut, props }) {
  const { activeMapEvent, eventsOut, nightRowsOut, ratingsOut, selectedLoc, warningsOut } = dataOut;
  const { askOffered, locations, panelShown, scoreIndex, windowCardsByKey } = props;
  const {
    bounds_Out, datesOut, dialogsOut, droppedSelection, jumpsOut, mapPaneRef, mapTodayStr, menusOut, nightOut,
    placeSheetHeight, rowWritersOut,
  } = frameOut;
  const {
    clearedForRow, doorStateOut, isMobile, placeOpenerRef, placeSlot, reachOut, scopeOut, selectedLocationName,
    setSelectedLocationName, setTopicAnnounce, stepPlaceRef, windowStateOut,
  } = baseOut;
  /**
   * What the map VIEW around this pane needs from it (`components/MapScreen.jsx`, one-screen-plan.md D4, D12): the
   * served fields of the window on screen for its header, the route (window + selected place) for the layer's
   * `#map/...` url, and the way to close this pane's innermost layer on Escape. All null-safe: outside the view
   * (every test that renders `MapView` alone) there is no context and none of this runs.
   *
   * <p>The header's figures come from the Plan's own card for the window (`windowCardsByKey`, the same card the Best
   * bet pill reads); a night, a past window or a filler has none, so the header names the window and states nothing
   * about it.
   */
  const mapScreen = useMapScreen();
  /**
   * Ask's dock is beside this map and the map is on screen: a pick (its card in the dock, its numbered marker, the
   * panel's own ‹ ›) now OPENS its place's panel instead of only choosing the card (K5). Not on the phone, whose chips
   * have their own rule, and not on the tablet, which has no dock. `panelShown`, not `paneVisible`: the latter also
   * folds in window focus and modals, and would flip the panel between columns under a dialog.
   */
  const dockPickOn = !isMobile && placeSlot?.dockShown === true && (mapScreen == null || mapScreen.open)
    && panelShown;
  // Declared above the Ask effects and the no-places return, which read them on a map with no places yet. The Ask
  // button and body of the phone's sheet are derived from `askRowOn` further down.
  const askRowOn = isMobile && askOffered;
  /** A pick may OPEN its place: the phone's chips (`askRowOn`) and, beside Ask's dock, the laptop's cards and markers. */
  const askMayOpenPlace = askRowOn || dockPickOn;
  // The view's header and address: what the map view's title row and `#map/...` url are told.
  const mapHeaderOut = useMapHeader({
    mapScreen, activeMapEvent, windowCardsByKey, mapTodayStr, selectedLoc, scoreIndex, selectedLocationName, locations,
  });
  const { viewOpen } = mapHeaderOut;

  const arrivalOut = useBestBetArrival({
    droppedSelection, eventsOut, isMobile, mapPaneRef, props, scopeOut, selectedLocationName,
    setSelectedLocationName,
  });
  const { arrivalSpentNonce } = arrivalOut;

  /**
   * What a question asked from this tab is sent with (F3, plan §2.6 "Scope follows the Map's scope,
   * never the camera") — published up whenever it changes, never read back. A focused region (a
   * Regions jump that still stands) is that region; otherwise "My area" is the regions the scope pool
   * holds — and only when the segment narrows anything (a home or an origin exists; with neither it is
   * the whole catalogue whatever the segment says, the rule {@code jumpResetArea} applies) — and
   * "Everywhere" is all of them. The window is the pill's, for a SOLAR row the briefing served only.
   * The CAMERA is never an input: a reader who pans away has not changed what they are asking about.
   *
   * <p>Keyed on primitives, not on a fresh facts object, so a render that changed none of them
   * publishes nothing. The pane turns names into region ids and words (`utils/askMapContext.js`).
   */
  /** The last `askWindow` nonce this map applied — see the window-follow effect below. */
  const appliedAskNonce = useRef(null);
  /**
   * The newest Ask choice seen, kept while {@code askWindow} is null (a typed follow-up out: a refusal brings the
   * same nonce back), and the one that stood when the reader last tapped a place ({@code selectMapLocation}).
   */
  const lastAskNonce = useRef(null);
  const tappedOverAskNonce = useRef(null);
  const pendingTopicAnnounce = useRef(null);

  const selectionOut = useMapSelection({
    lastAskNonce, mapPaneRef, placeOpenerRef, placeSlot, props, scopeOut, selectedLocationName,
    setSelectedLocationName, tappedOverAskNonce,
  });
  const { askPlaceName, selectMapLocation } = selectionOut;

  const lensOut = useWarningLens({
    bounds_Out, clearedForRow, dialogsOut, eventsOut, isMobile, mapPaneRef, menusOut, pendingTopicAnnounce,
    placeSheetHeight, props, ratingsOut, rowWritersOut, scopeOut, setTopicAnnounce, viewOpen, warningsOut,
  });
  

  const rowPickOut = useSelectEvRow({ mapScreen, rowWritersOut });
  const { selectEvRow } = rowPickOut;
  const mapViewDoorsOut = useMapViewDoors(mapScreen);
  const { escapeCloseRef, stepControlRef } = mapViewDoorsOut;

  useLiveNight({ eventsOut, nightOut, nightRowsOut, props, windowStateOut });

  const mapAskOut = useMapAsk({
    appliedAskNonce, askMayOpenPlace, eventsOut, lastAskNonce, mapScreen, menusOut, props, ratingsOut,
    rowWritersOut, scopeOut, selectedLocationName, selectionOut, setSelectedLocationName, stepPlaceRef,
    tappedOverAskNonce,
  });
  const {
  askSuperseded,
} = mapAskOut;

  const findOut = useMapFind({
    jumpsOut, menusOut, props, ratingsOut, reachOut, scopeOut, selectedLocationName, setSelectedLocationName,
    setTopicAnnounce,
  });
  const { applyAreaLens, findAreaShown } = findOut;

  useNightDoor({ doorStateOut, eventsOut, props, rowWritersOut });

  const olderDayLandingOut = useOlderDayLanding({ datesOut, dialogsOut, eventsOut, mapScreen, menusOut, props, rowWritersOut });
  const { emptyOlderDayLabel, olderDayLabel, olderDayLoadingLabel, startOlderLoad } = olderDayLandingOut;

  return {
    applyAreaLens, arrivalOut, arrivalSpentNonce, askMayOpenPlace, askPlaceName, askRowOn, askSuperseded,
    dockPickOn, emptyOlderDayLabel, escapeCloseRef, findAreaShown, findOut, lensOut, mapHeaderOut, mapScreen,
    olderDayLabel, olderDayLandingOut, olderDayLoadingLabel, pendingTopicAnnounce, rowPickOut, selectEvRow,
    selectMapLocation, selectionOut, startOlderLoad, stepControlRef,
  };
}