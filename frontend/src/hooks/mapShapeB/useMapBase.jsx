import { useAuth } from '../../context/AuthContext.jsx';
import { useIsMobile } from '../useIsMobile.js';
import { useTheme } from '../useTheme.js';
import { paletteFor } from '../../utils/palette.js';
import { rampFor } from '../../utils/scoreRamp.js';
import { useMapWindowState } from '../mapShape/useMapWindowState.jsx';
import { useRef, useState } from 'react';
import { useChromeTlHeight } from '../useChromeTlHeight.js';
import { useChromeBlHeight } from '../useChromeBlHeight.js';
import { useAskPlaceSlot } from '../../context/AskPlaceSlotContext.jsx';
import { useMapReach } from '../mapShape/useMapReach.jsx';
import { usePlanDoorState } from '../mapShape/usePlanDoorState.jsx';
import { useMapScope } from '../mapShape/useMapScope.jsx';

/** Prototype: lifted from MapView by the shape codemod. */
export function useMapBase({ props }) {
  const { tideAlignmentIndex, tideLocked } = props;
  // `mapTideMode` and `saveTideMode` (map-mobile-sheet-plan.md M4) are threaded
  // — App.jsx's `useReaderSettings` → `WindowFirstMapPane` → here — one hook instance shared by
  // both phases. M5 is the first consumer: `mapTideMode` feeds `tideCuesOn`'s Auto/Always/Off rule
  // (below) and the Layers section's own segment; `saveTideMode` is that segment's press handler
  // (`handleTideModePress`, further down) — never a second `useReaderSettings` call.
  const authOut = useAuth();
  const { role } = authOut;
  const isMobile = useIsMobile();
  // The theme's colours (F4a): objects with a stable identity per theme, so they are safe in the memo deps below.
  const theme = useTheme();
  const palette = paletteFor(theme);
  const ramp = rampFor(theme);
  /**
   * The ONE choke point for every Map tide-MATCH cue (docs/engineering/tide-pro-gate-plan.md §5.1).
   * The curve and the per-location match are Pro; `tideLocked` is the derived boolean the briefing
   * context hands down (never a second `role ===` read here). With the index null, every reader of
   * it below (`getTideOnLightForLocation` → `spotOf`'s tier/shortfall/phrase and the star-floor
   * exemption, `stripModel`, the region panel rows, the callout) sees "no served fact", so no chip,
   * pin, region row, callout block or next-fit jump can draw a match or a miss. Deliberately NOT
   * folded into `tideCuesOn`, which also decides the phone peek's visibility (§5.3).
   */
  const mapTideIndex = tideLocked ? null : tideAlignmentIndex;

  const windowStateOut = useMapWindowState({ props });
  const { eventType } = windowStateOut;
  const [selectedLocationName, setSelectedLocationName] = useState(null);
  const [zoom, setZoom] = useState(9);
  // What the tab's status region says about the last toggle — see `components/map/MapStatusAndDoors.jsx`.
  const [topicAnnounce, setTopicAnnounce] = useState('');
  /** The window row the status region was last cleared for: differs from the active row only in the changing commit. */
  const clearedForRow = useRef(null);
  // Publishes the chrome-tl group's height on EVERY day (not only big-seas days) - §1.12.
  // The nonce is the label layers' repaint key: it moves when that published height does.
  const [chromeTlRef, chromeTlNonce] = useChromeTlHeight();
  // The bottom-left stack's height, on EVERY render it exists (hot-topics-by-day-plan §3 M2): its nonce joins the label
  // repaint key.
  const [chromeBlRef, chromeBlNonce] = useChromeBlHeight();
  // The label placer's repaint key once held a nonce that moved when the top-right controls finished sliding clear of
  // the docked place panel (map-place-panel-plan.md section 6 #9). Fell F5f moved them to the left-anchored toolbar, which
  // never slides, so nothing moves it and it stays 0.
  const placeShiftNonce = 0;
  // Ask's column, where the place panel may stack (map-place-panel-plan.md K5). Null outside the shell.
  const placeSlot = useAskPlaceSlot();
  /** The element that opened the stacked panel (a pick card in the dock), so Back to Ask can return focus to it. */
  const placeOpenerRef = useRef(null);
  /** The place a Pick ‹ › step is moving to: the window-follow effect reads it as a fresh choice, not a stale one. */
  const stepPlaceRef = useRef(null);

  const reachOut = useMapReach({ props, selectedLocationName });
  const {
    activeTypeFilters, darkSkyFilter, driveMinutesFor, driveOverride, driveTier, driveTierMeasured,
    effectiveDriveTimeFilter, filters, focusLensNames, minStars, setActiveTypeFilters, setDarkSkyFilter,
    setDriveTimeFilter, showStandDown, showUnrated,
  } = reachOut;

  const doorStateOut = usePlanDoorState({ props });

  const scopeOut = useMapScope({ props, selectedLocationName });
  const {
    bumpHeatFit, heatArea, jumpFitOverride, picksView, setHeatArea, setJumpFitOverride, setPicksView,
  } = scopeOut;

  return {
    activeTypeFilters, authOut, bumpHeatFit, chromeBlNonce, chromeBlRef, chromeTlNonce, chromeTlRef,
    clearedForRow, darkSkyFilter, doorStateOut, driveMinutesFor, driveOverride, driveTier, driveTierMeasured,
    effectiveDriveTimeFilter, eventType, filters, focusLensNames, heatArea, isMobile, jumpFitOverride,
    mapTideIndex, minStars, palette, picksView, placeOpenerRef, placeShiftNonce, placeSlot, ramp, reachOut, role,
    scopeOut, selectedLocationName, setActiveTypeFilters, setDarkSkyFilter, setDriveTimeFilter, setHeatArea,
    setJumpFitOverride, setPicksView, setSelectedLocationName, setTopicAnnounce, setZoom, showStandDown,
    showUnrated, stepPlaceRef, theme, topicAnnounce, windowStateOut, zoom,
  };
}