import { useCallback, useRef } from 'react';
import useMapViewState from './useMapViewState.js';
import useScreenReport from './useScreenReport.js';

/**
 * The shell→App channel for the guide and the aurora door: {@code 'operations'} while Operations is open,
 * {@code 'map'} while the map view is, otherwise {@code 'plan'}. Fired on mount too, so `App` learns the opening
 * state rather than starting from a guess.
 */
function reportedScreen(operationsShown, mapOpen) {
  if (operationsShown) return 'operations';
  if (mapOpen) return 'map';
  return 'plan';
}

/**
 * Which of `WindowFirstShell`'s screens is showing: whether there is a Map pane and Operations is up, the map view's
 * state (`useMapViewState`), the handler for the pane's route, the ☰ menu's button and the report of the screen to `App`
 * (`shell-app-split-plan.md` F6, F7).
 *
 * @param {object} input
 * @param {?object} [input.mapPane]
 * @param {boolean} input.operationsOpen the page's address says Operations
 * @param {?object} [input.operationsPane] handed over for an admin only
 * @param {?function} [input.onScreenChange]
 * @returns {object} `hasMapPane`, `operationsShown`, `handleMapRoute`, `menuBtnRef` and everything `useMapViewState`
 *   returns
 */
export default function useShellScreenState({ mapPane, operationsOpen, operationsPane, onScreenChange }) {
  const hasMapPane = mapPane != null;
  /** Whether Operations is showing: the page's address says so and `App` handed over the pane (admin only). */
  const operationsShown = operationsOpen && operationsPane != null;
  // The map view's state, its refs, the render-phase release, the two map layout effects and the screen's focus targets
  // (shell-app-split-plan.md W7a). Called where the state block sat, so the release is still the first adjustment.
  const {
    mapView, setMapView, mapMounted, mapRoute, setMapRoute, mapNote, setMapNote, mapOpen, mapOpenRef, mapFromRef,
    mapFocusReturnRef, mapTitleRef, screenHeadingNode, screenFocusNode,
  } = useMapViewState({ hasMapPane, operationsShown });
  useScreenReport(reportedScreen(operationsShown, mapOpen), onScreenChange);
  /** The pane's live `{date, eventType, locationId}`, kept as the same object while nothing changed. */
  const handleMapRoute = useCallback((route) => {
    setMapRoute((prev) => (prev && route
      && prev.date === route.date && prev.eventType === route.eventType && prev.locationId === route.locationId
      ? prev : route));
  }, [setMapRoute]);
  // The ☰ menu's button: also the focus fallback for the masthead's light when its nudge leaves, and where Operations
  // returns focus.
  const menuBtnRef = useRef(null);
  return {
    hasMapPane, operationsShown, mapView, setMapView, mapMounted, mapRoute, setMapRoute, mapNote, setMapNote, mapOpen,
    mapOpenRef, mapFromRef, mapFocusReturnRef, mapTitleRef, screenHeadingNode, screenFocusNode, handleMapRoute,
    menuBtnRef,
  };
}
