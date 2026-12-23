import useShellSheetCard from './useShellSheetCard.js';
import useShellCloseEdges from './useShellCloseEdges.js';
import useMapDoors from './useMapDoors.js';
import useShellCloseRegistration from './useShellCloseRegistration.js';
import { useRef } from 'react';
import useLocationSheetHandoff from './useLocationSheetHandoff.js';
import useLocationSheetIndexes from './useLocationSheetIndexes.js';
import useShellBackLayers from './useShellBackLayers.js';
import useLiftToApp from './useLiftToApp.js';

/** Second slice: the map doors, the sheets and the Back layers. */
export default function useShellDoorsModel(input) {
  const {
    screen, p, locations, onOpenMapTab, registerOpenMap, locationSheetHandoff, onEvaluationScoresChange,
    onSeasonalFeaturesChange,
  } = input;
  const {
    layers, data, operationsShown, hasMapPane, mapOpen, mapOpenRef, mapFromRef, mapFocusReturnRef, mapTitleRef,
    setMapView, setMapRoute, setMapNote, outlierKeys, ratingLens, reachLens, closeShellLayers, view, setSheetSpot,
    setSheetWindowKey, screenHeadingNode, sheetSpot, briefing, searchSeed, areaSheet, favouritesState, scoreRows,
    regions, evaluationScores } = screen;
  const { origin } = data;
  const { sheetCard, sheetCardShown } = useShellSheetCard({ layers, data });
  useShellCloseEdges({ p, layers, operationsShown });
  // The map view's doors: `openMap` and its body, `closeMap`, the animated close, `showOnMap` and the registration with
  // `App` (shell-app-split-plan.md W7b). Called at `resolveFrom`'s old slot; its register runs ahead of the `mapFromRef` copy, the `closeOwnDialogs` refresh and
  // `registerCloseDialogs` (independent refs, read only from click handlers), and after its own refresh.
  const doors = useMapDoors({
    hasMapPane, mapOpen, mapOpenRef, mapFromRef, mapFocusReturnRef, mapTitleRef, setMapView, setMapRoute, setMapNote,
    locations, outlierKeys, ratingLens, reachLens, onOpenMapTab, closeShellLayers, registerOpenMap,
  });
  const { openMap, closeMap } = doors;
  useShellCloseRegistration({ view, operationsShown, layers, p });

  // Declared before the handoff effect that sets them (`react-hooks/immutability`).
  // True while the location sheet up was opened from Ask's SHEET (set by `askOpenInPlan`).
  const askSheetReturnRef = useRef(false);
  /**
   * The control in the DOCK that "Open in Plan ›" was pressed on, so closing the location sheet it opened
   * can put focus back there (null on every other host, where the pressed control went with its surface).
   */
  const askOpenerRef = useRef(null);
  // True while the sheet up came from an `inPlan` handoff (set by the handoff effect).
  const sheetTabReturnRef = useRef(false);
  // True while the location sheet up was opened by a Find pick: its close returns focus to the Find button.
  const sheetFromFindRef = useRef(false);
  // True while the area sheet up was opened by a Find pick: its close returns focus to the Find button.
  const areaFromFindRef = useRef(false);
  // The Map callout's handoff into the four-day sheet, its effect at this slot (`useLocationSheetHandoff`).
  useLocationSheetHandoff({
    locationSheetHandoff, mapOpen, closeMap, closeShellLayers, setSheetSpot, setSheetWindowKey, screenHeadingNode,
    askOpenerRef, sheetTabReturnRef,
  });

  // ⚠️ A key whose card has gone stops rendering but is not released, and the effect that would
  // release it is a `setState` inside `useEffect` that `react-hooks/set-state-in-effect` rejects.
  // The residual is that a window which disappears and returns would re-show the dialog — and it is
  // left undefended deliberately, because the only way a key leaves `windowCards` is the past-event
  // filter or the travel-day set, and `isEventPast` is monotonic in time: an event that has passed
  // does not come back. Fighting the linter for a state the clock cannot produce is the wrong trade.
  // (An admin's rewind — `utils/rewind.js` — is the one thing that moves the clock backwards, and
  // it remounts the whole app rather than relying on this: see `RewindGate` in `App.jsx`.)
  const sheet = useLocationSheetIndexes({
    locations, sheetSpot, briefing, searchSeed, areaSheet, favouritesState, scoreRows, regions, origin,
  });
  useShellBackLayers({ sheetCard, layers, view, doors });

  useLiftToApp({
    evaluationScores, onEvaluationScoresChange, seasonalFeatures: briefing?.seasonalFeatures, onSeasonalFeaturesChange,
  });
  return {
    sheetCard, doors, askSheetReturnRef, sheetFromFindRef, sheetTabReturnRef, areaFromFindRef, askOpenerRef, openMap,
    sheet, sheetCardShown,
  };
}
