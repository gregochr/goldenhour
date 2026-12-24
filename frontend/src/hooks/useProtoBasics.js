import { useId, useRef } from 'react';
import { useAsk } from '../context/AskContext.jsx';
import { useGuide } from '../context/GuideContext.jsx';
import useAskSurface from './useAskSurface.js';
import useAskChoiceSuperseded from './useAskChoiceSuperseded.js';
import useMapViewState from './useMapViewState.js';
import useScreenReport from './useScreenReport.js';
import { useFavourites } from '../context/FavouritesContext.jsx';
import useFurtherAheadFeed from './useFurtherAheadFeed.js';
import useFurtherAheadShellState from './useFurtherAheadShellState.js';

export function useShellAskHost(mapHandoff) {
  const askTriggerRef = useRef(null);
  const askUpsellId = useId();
  const askUpsellRootRef = useRef(null);
  const askDockInputRef = useRef(null);
  const ask = useAsk();
  const overtaken = useAskChoiceSuperseded(
    mapHandoff?.nonce ?? null, ask.latestSelectionNonce, ask.latestAnswerId,
  );
  const askSurface = useAskSurface();
  const guide = useGuide();
  return {
    askTriggerRef, askUpsellId, askUpsellRootRef, askDockInputRef, ask, ...overtaken, askSurface, guide,
  };
}

export function useShellScreen({ mapPane, operationsOpen, operationsPane, onScreenChange }) {
  const hasMapPane = mapPane != null;
  const operationsShown = operationsOpen && operationsPane != null;
  const view = useMapViewState({ hasMapPane, operationsShown });
  useScreenReport(operationsShown ? 'operations' : (view.mapOpen ? 'map' : 'plan'), onScreenChange);
  return { ...view, hasMapPane, operationsShown };
}

export function useShellFurtherAhead({ todayStr, comingUpLastSeenDate, setComingUpLastSeenAt }, closeShellLayers) {
  const favouritesState = useFavourites();
  const feed = useFurtherAheadFeed({ todayStr, comingUpLastSeenDate, setComingUpLastSeenAt, favouritesState });
  const state = useFurtherAheadShellState();
  const goToPlan = () => {
    closeShellLayers();
    state.scrollToThisWeek();
  };
  const openFurtherAhead = () => {
    state.requestFurtherAheadFocus();
    closeShellLayers();
  };
  return { ...feed, ...state, favouritesState, goToPlan, openFurtherAhead };
}
