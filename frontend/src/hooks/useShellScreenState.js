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
 * state (`useMapViewState`) and the report of the screen to `App` (`shell-app-split-plan.md` F6).
 *
 * @param {object} input
 * @param {?object} [input.mapPane]
 * @param {boolean} input.operationsOpen the page's address says Operations
 * @param {?object} [input.operationsPane] handed over for an admin only
 * @param {?function} [input.onScreenChange]
 * @returns {object} `hasMapPane`, `operationsShown` and everything `useMapViewState` returns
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
  return {
    hasMapPane, operationsShown, mapView, setMapView, mapMounted, mapRoute, setMapRoute, mapNote, setMapNote, mapOpen,
    mapOpenRef, mapFromRef, mapFocusReturnRef, mapTitleRef, screenHeadingNode, screenFocusNode,
  };
}
