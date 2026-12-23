import { useWindowFirstBriefing } from '../context/WindowFirstBriefingContext.jsx';
import { useSubRegionStatus } from '../context/SubRegionStatusContext.jsx';
import useShellDerivations from './useShellDerivations.js';
import usePendingSlow from './usePendingSlow.js';
import useShellLayerState from './useShellLayerState.js';
import useAreaFind from './useAreaFind.js';
import { useIsMobile } from './useIsMobile.js';
import { useRef, useId } from 'react';
import { useAsk } from '../context/AskContext.jsx';
import useAskChoiceSuperseded from './useAskChoiceSuperseded.js';
import useAskSurface from './useAskSurface.js';
import { useGuide } from '../context/GuideContext.jsx';
import useMapViewState from './useMapViewState.js';
import useScreenReport from './useScreenReport.js';
import { useFavourites } from '../context/FavouritesContext.jsx';
import useFurtherAheadFeed from './useFurtherAheadFeed.js';
import useFurtherAheadShellState from './useFurtherAheadShellState.js';
import useShellScreenJumps from './useShellScreenJumps.js';
import useShellLens from './useShellLens.js';

/** First slice of the shell's hooks: the briefing, the layers, the map view and Further ahead. */
export default function useShellScreenModel(input) {
  const { mapHandoff, mapPane, operationsOpen, operationsPane, onScreenChange } = input;
  const data = useWindowFirstBriefing();
  const {
    heatSpots, reachById, windowCards, loading, briefing, evaluationScores, scoreRows, todayStr, reachLens,
    ratingLens, origin, regions, reachMeasured, comingUpLastSeenDate, setComingUpLastSeenAt, allowedLocationIds,
  } = data;
  const { openSubRegions } = useSubRegionStatus();
  const derived = useShellDerivations({
    allowedLocationIds, heatSpots, briefing, reachById, origin, windowCards,
  });
  const { outlierKeys, planWindowKeys } = derived;
  const pendingSlow = usePendingSlow(loading);
  const layers = useShellLayerState();
  const {
    searchSeed, areaSheet, closeShellLayers, setSheetSpot, setSheetWindowKey, sheetSpot, setLensPopover, lensPopover,
  } = layers;
  // The area directory and the reader's outlook, fetched lazily: nothing is requested until Find first opens.
  const areaFind = useAreaFind(searchSeed != null || areaSheet != null);
  // The masthead's ☰ menu (one-screen-plan.md D9, D14), at every width: whether it is open, and its button, which is
  // also the focus fallback for the masthead's light when its nudge leaves and where Operations returns focus.
  const isMobile = useIsMobile();
  /** The Ask bar or field that is on screen, where closing the sheet or the dock returns focus. */
  const askTriggerRef = useRef(null);
  const askUpsellId = useId();
  const askUpsellRootRef = useRef(null);
  /** The dock's question field, so `/` can focus it when the dock is already open. */
  const askDockInputRef = useRef(null);
  const ask = useAsk();
  // Which was pressed later, an Ask pick or a door onto the map. Held here because the map pane can mount later.
  const { overtakenNonce, overtakenAnswerId, overtake } = useAskChoiceSuperseded(
    mapHandoff?.nonce ?? null, ask.latestSelectionNonce, ask.latestAnswerId,
  );
  const askSurface = useAskSurface();
  /** The in-app guide (G2): its door here is the ☰ menu's Guide row. */
  const guide = useGuide();
  const { guideModal } = guide;

  const hasMapPane = mapPane != null;
  /** Whether Operations is showing: the page's address says so and `App` handed over the pane (admin only). */
  const operationsShown = operationsOpen && operationsPane != null;
  // The map view's state, its refs, the render-phase release, the two map layout effects and the screen's focus targets
  // (shell-app-split-plan.md W7a). Called where the state block sat, so the release is still the first adjustment.
  const view = useMapViewState({ hasMapPane, operationsShown });
  const {
    setMapView, mapMounted, setMapRoute, setMapNote, mapOpen, mapOpenRef, mapFromRef, mapFocusReturnRef, mapTitleRef,
    screenHeadingNode,
  } = view;
  /**
   * The shell→App channel for the guide and the aurora door: {@code 'operations'} while Operations is open,
   * {@code 'map'} while the map view is, otherwise {@code 'plan'}. Fired on mount too, so `App` learns the opening
   * state rather than starting from a guess.
   */
  const reportedScreen = operationsShown ? 'operations' : (mapOpen ? 'map' : 'plan');
  useScreenReport(reportedScreen, onScreenChange);
  // The Further ahead feed and the screen's state around it (shell-app-split-plan.md W4a). `useFavourites` stays here
  // because the sheets read it too; the feed hook takes it for the "watching" count.
  const favouritesState = useFavourites();
  const feed = useFurtherAheadFeed({ todayStr, comingUpLastSeenDate, setComingUpLastSeenAt, favouritesState });
  const ahead = useFurtherAheadShellState();
  const { openFurtherAhead, goToPlan } = useShellScreenJumps({ layers, ahead });
  /**
   * The arm's root, and the element that hosts `--wf-lens-reserve` and `--wf-lens-h`.
   *
   * <p>Both are written imperatively by {@code useLensReserve} rather than through the `style` prop
   * below, and the two coexist because React updates a style object key by key: it never rewrites
   * `cssText`, so a custom property it does not know about survives every re-render. The
   * alternative — measuring into state and rendering it — puts a `setState` inside a
   * `ResizeObserver` callback for properties that affect no layout of their own.
   */
  const shellRef = useRef(null);
  const lens = useShellLens();
  const { lensSentinelRef, lensStuck, weekNode } = lens;
  return {
    layers, data, operationsShown, hasMapPane, mapOpen, mapOpenRef, mapFromRef, mapFocusReturnRef, mapTitleRef,
    setMapView, setMapRoute, setMapNote, outlierKeys, ratingLens, reachLens, closeShellLayers, view, setSheetSpot,
    setSheetWindowKey, screenHeadingNode, sheetSpot, briefing, searchSeed, areaSheet, favouritesState, scoreRows,
    regions, evaluationScores, guideModal, ask, askSurface, shellRef, guide, askUpsellRootRef, askTriggerRef,
    askDockInputRef, loading, todayStr, planWindowKeys, overtake, areaFind, windowCards, reachMeasured, weekNode,
    isMobile, askUpsellId, lensSentinelRef, lensStuck, lensPopover, setLensPopover, lens, feed, openFurtherAhead,
    derived, ahead, pendingSlow, goToPlan, mapMounted, overtakenNonce, overtakenAnswerId, openSubRegions,
  };
}
