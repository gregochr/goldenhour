import React, { useState, useEffect, useMemo, useRef } from 'react';
import { MapContainer } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import { useAuth } from '../context/AuthContext.jsx';
import { useIsMobile } from '../hooks/useIsMobile.js';
import {
  useMapNight, useMapNightPreview, useMapLiveNight, useMapNightOnScreen,
} from '../hooks/useMapNight.js';
import { auroraUpsellLabel } from './shared/ProUpsell.jsx';
import { fetchTravelDayRanges } from '../api/travelDayApi.js';
import { buildBriefingScoreIndex } from '../utils/briefingScoreIndex.js';
import { isStillCurrent } from '../utils/mapDates.js';
import { appNow } from '../utils/rewind.js';
import { rampFor } from '../utils/scoreRamp.js';
import { paletteFor } from '../utils/palette.js';
import { useTheme } from '../hooks/useTheme.js';
import { MapSurfaceThemeContext } from '../hooks/useMapSurfaceTheme.js';
import MapTopLeftChrome from './map/MapTopLeftChrome.jsx';
import MapPhonePeek from './map/MapPhonePeek.jsx';
import { useMapWarnings } from './map/MapWarningChips.jsx';
import {
  regionWarningLines,
} from '../utils/warningLens.js';
import MapCanvasLayers from './map/MapCanvasLayers.jsx';
import { useChromeTlHeight } from '../hooks/useChromeTlHeight.js';
import { useChromeBlHeight } from '../hooks/useChromeBlHeight.js';
import { useHighWaterExpiry } from '../hooks/useHighWaterExpiry.js';
import { useMapTopics, useMapTopicMarks } from '../hooks/useMapTopics.js';
import { useMapTopicData } from '../hooks/useMapTopicData.js';
import MapStatusAndDoors from './map/MapStatusAndDoors.jsx';
import { useMapScreen } from '../context/MapScreenContext.jsx';
import { useAskPlaceSlot } from '../context/AskPlaceSlotContext.jsx';
import usePlaceBesideAsk from '../hooks/usePlaceBesideAsk.js';
import { buildDialogActions } from '../utils/mapDialogActions.js';
import { buildEscapeLadder } from '../utils/mapEscapeLadder.js';
import { otherWindow } from '../utils/mapPeek.js';
import MapLensLine from './map/MapLensLine.jsx';
import MapLegendCounts from './map/MapLegendCounts.jsx';
import MapScoredToast from './map/MapScoredToast.jsx';
import MapBottomLeftChrome from './map/MapBottomLeftChrome.jsx';
import MapToolbar from './map/MapToolbar.jsx';
import MapTopicChips from './map/MapTopicChips.jsx';
import MapEmptyPills from './map/MapEmptyPills.jsx';
import {
  isHighWaterRow, nightLabel,
} from '../utils/mapEvents.js';
import { olderDayLabels } from '../utils/mapOlderDayLabels.js';
import {
  useMapSentenceState, useMapSentenceClears, useMapSentenceTimeout,
} from '../hooks/useMapSentence.js';
import { useOlderDayLanding } from '../hooks/useOlderDayLanding.js';
import { useNightDoor, usePlanDoor } from '../hooks/usePlanDoor.js';
import {
  placePanelNarrow,
} from '../utils/mapCallout.js';
import MapDrilldown from './map/MapDrilldown.jsx';
import { useMapCamera } from '../hooks/useMapCamera.js';
import { useMapScope } from '../hooks/useMapScope.js';
import { useMapDialogs, useMapDialogRescues, useMapSheetReleases } from '../hooks/useMapDialogs.js';
import { useBestBetArrival } from '../hooks/useBestBetArrival.js';
import { useWarningLensState, useWarningLensFacts, useWarningLens } from '../hooks/useWarningLens.js';
import { useMapAsk, followAskChoice, mapAskHandlers } from '../hooks/useMapAsk.js';
import { useMapSelectionState, mapSelectionActions } from '../hooks/useMapSelection.js';
import {
  askPlaceName as placeNameFor, askSelectionFor, askInsetFor, askPlaceCoverFor, panelPickNavFor,
} from '../utils/mapAsk.js';
import { useMapFind } from '../hooks/useMapFind.js';
import {
  useAuroraAutoJump, useLiveOnlyNight, useMapRowWriters, useMapWindowResets, useMapWindowState,
} from '../hooks/useMapWindow.js';
import { buildMapFrame } from '../utils/mapFrame.js';
import { useMapFilters } from '../hooks/useMapFilters.js';
import { buildDoorLens, useDoorLens, useDoorLensLifetime } from '../hooks/useDoorLens.js';
import { useMapReach } from '../hooks/useMapReach.js';
import { buildReachFacts } from '../utils/mapReachFacts.js';
import { buildFilterSummary } from '../utils/mapFilterSummary.js';
import { useMapMeasurements } from '../hooks/useMapMeasurements.js';
import { askPeekMode, peekRestingHeight, peekTargetHeight } from '../utils/askPeek.js';
import withDefaults from '../utils/withDefaults.js';
import { MAP_VIEW_DEFAULTS } from './map/mapViewDefaults.js';
import {
  toolbarRoomStyle,
} from '../utils/mapViewHelpers.js';
import { buildUnscoredStates, buildHidesOnlyStates } from '../utils/mapEmptyStates.js';
import { buildPlacePlacement } from '../utils/mapPlacePlacement.js';
import { buildRegionJumpRows } from '../utils/mapJumpRows.js';
import { buildMarkerGeometry, buildScopeCounts, buildLegendCountsProps } from '../utils/mapScopeCounts.js';
import { buildSelectedWindow, buildWindowRows } from '../utils/mapWindowPanel.js';
import { buildMapList } from '../utils/mapList.js';
import { useBigSeasChips, useMapSpots } from '../hooks/useMapSpots.js';
import {
  useMapTideBounds, useMapTideCues, useTideHandOff, useTidePulse,
} from '../hooks/useMapTide.js';
import { buildTideStripView } from '../utils/mapTideStripView.js';
import { useTideUpsell, useTideUpsellAnchors } from '../hooks/useTideUpsell.js';
import { useMapDates } from '../hooks/useMapDates.js';
import { useMapField } from '../hooks/useMapField.js';
import { useMapPlacePools } from '../hooks/useMapPlacePools.js';
import { useMapRatings } from '../hooks/useMapRatings.js';
import { useMapHeader } from '../hooks/useMapHeader.js';
import { useMapViewDoors } from '../hooks/useMapViewDoors.js';
import { useMapClockTicks, usePastnessTimer } from '../hooks/useMapClockTicks.js';
import {
  useMapScopePool, useMapEventRows, useScopedMapEvents, useMapVerdicts, useShapedPickFacts,
} from '../hooks/useMapWindowEvents.js';
import { buildPendingNightRowIds, buildWindowPosition } from '../utils/mapWindowRows.js';
import { buildRegionsJumpProps, buildFiltersPopoverProps, buildWindowControlProps } from '../utils/mapBarProps.js';
import { buildMapCanvasProps } from './map/mapCanvasProps.js';
import { buildPlaceCardProps } from './map/mapCardProps.js';
import { buildTopLeftChromeProps } from './map/mapTopLeftProps.js';
import { buildMapToolbarProps } from './map/mapToolbarProps.js';
import { buildPhonePeekProps } from './map/mapPhonePeekProps.js';
import { buildBottomLeftChromeProps } from './map/mapBottomLeftProps.js';
import { mapViewPropTypes } from './MapView.propTypes.js';

/**
 * Map view showing all locations as a score field with label chips for a given date.
 * Selecting a location draws an orange (sunrise) or purple (sunset) azimuth line off the edge of the map.
 *
 * <p>The selection callout's five new props (map-tab-v2-plan.md §3 P9):
 *
 * - `scoreIndex`/`scoresKnown` — from `utils/locationSheet.buildScoreIndex` over the SAME
 *   `scoreRows` the screen reads (`WindowFirstBriefingContext`), so the card's reason prose and
 *   its "every window" strip can never disagree with it about what this location was rated.
 * - `slotIndex` — from `utils/locationSheet.buildSlotIndex` over the briefing's `days`; the callout
 *   reads only a slot's served `displayVerdict` from it, as the fallback behind `scoreIndex`'s for a
 *   slot the scores endpoint has no row for (unrated-verdict-plan.md U2, Codex #1140 round 2).
 * - `regionGlossIndex` — from `utils/mapCallout.buildRegionGlossIndex`, the reason prose's fallback
 *   when this location's own window carries no served summary.
 * - `reachById` — the per-user HOME reach map (`{driveMinutes, distanceMiles}`). Originally read
 *   ONLY for the callout's straight-line miles fact; since D1 (plan-to-map-doors-plan.md) it is
 *   ALSO the tab's home-path source for `driveMinutesFor`, the Regions jump list and
 *   `mapReachMeasured` — see `driveMinutesFor`'s own doc block (`hooks/useMapReach.js`) for the unification. Deliberately
 *   separate from `heat.driveOverrideById` (the AWAY origin's drive minutes, already plumbed): an
 *   away origin's map has no `distanceMiles` at all (`utils/planOrigin.js`'s own rule — those miles
 *   are measured from home, and printing them under an away drive would put two journeys on one
 *   line), so this prop is never consulted for MINUTES once `driveOverride` is set (it stays the
 *   miles source regardless, since `driveOverride` never carries miles either).
 * - `tideAlignmentIndex` — from `utils/locationSheet.buildTideAlignmentIndex` over the SAME
 *   `briefing.days` `regionGlossIndex`/`regionBestIndex` already read (bundle rev 2's tide-chip
 *   tweak): whether THIS window's water lands on the light for a location, read through
 *   {@link lookupForWindow} exactly like `scoreIndex` — never {@code tideAligned}, a different
 *   question (see that function's own doc).
 * - `eclipseIndex` — from `utils/locationSheet.buildEclipseIndex` (L4), over the SAME
 *   `briefing.days` (L7, `docs/engineering/lunar-eclipse-plan.md` §3 L7): the callout's per-location
 *   eclipse line, read through {@link lookupForWindow} exactly like `tideAlignmentIndex` above.
 *
 * `origin` (doors D1, plan-to-map-doors-plan.md §3) — `{id, name, baseName}` from
 * `WindowFirstBriefingContext`, or null at home; the pane passes the context's live value. Gates
 * home geography - see
 * `homeGeo` below.
 *
 * <h2>Ask PhotoCast's six props (`docs/engineering/ask-photocast-plan.md` §2.7, F3)</h2>
 * With none passed this component draws exactly what it drew before they existed.
 * <ul>
 *   <li>{@code askPicks} — the answer's picks as {@code {rank, locationId, name, date, eventType,
 *       shortWindow, rating, verdict, label}}, each already joined to the briefing (the card's own
 *       facts: the rating and verdict are the PICK'S window's, not the active one's). They become the
 *       numbered chips and pins, and dim everything else, while any is on the map.</li>
 *   <li>{@code askSelectedRank}, {@code onSelectAskPick} — the chosen card's rank, and the chip's way
 *       of choosing one.</li>
 *   <li>{@code askWindow} — {@code {date, eventType, nonce, callout, locationId}}: the window a chosen pick
 *       names, and — when {@code callout} is true (a pick chip on the phone) — the place whose callout
 *       to open once it is followed. Its own
 *       channel and its own effect, NOT {@code planHandoff}: that effect applies the Plan lens (rating
 *       floor, reach tier, scope) and mounts the breadcrumb for every source that is not
 *       {@code 'map'}, and is one slot a second writer would clobber. This one sets the window and
 *       nothing else (no lens, no scope, no camera, no breadcrumb).</li>
 *   <li>{@code askAnswerId} — the answer on screen, so the camera fits ONCE per answer.</li>
 *   <li>{@code onAskContext} — called with the facts a question asked from here carries (the region in
 *       scope, the window on the pill), whenever they change.</li>
 * </ul>
 *
 * <h2>…and the phone's three (F4, plan §2.7's phone paragraph and state table)</h2>
 * <ul>
 *   <li>{@code askOffered} — the peek sheet draws the Ask button (Ask is on, locked (a live door to the upsell), or
 *       unreachable and shown disabled; never while rewound). False draws the sheet exactly as it was before Ask.</li>
 *   <li>{@code askPhase} — {@code AskContext.phase}. Whether an answer is SETTLED decides whether the
 *       buttons or the minimised line are drawn (the resting height is 74 either way), and a map touch
 *       leaves an answer that is still being fetched alone.</li>
 *   <li>{@code panelShown} — the shell is showing this pane's tab. Going false closes the Ask section
 *       (the table's "tab switch away and back": closed with nothing settled, minimised with an answer),
 *       which `closeShellLayers` cannot do: the pane is mounted but hidden between visits and `openMapMenu` is
 *       this component's own state.</li>
 * </ul>
 *
 * <h2>…and the older-day fetch's five (outcome-rating-plan.md §2 #2, O3b; §4 #15 as amended)</h2>
 * <ul>
 *   <li>{@code canLoadOlder} / {@code olderDayDate} — the pane's verdict on whether one more stored
 *       past day can be fetched, and which (the day before the oldest it holds, never older than T-4,
 *       never under a rewind). This component only names the day ({@code Thu 13}) to the window
 *       control and the peek sheet.</li>
 *   <li>{@code emptyOlderDayDate} — the most recently loaded older day when it came back with no rows
 *       (the pane's {@code emptyOlderDay}); named to the menus as {@code Fri 16}, which say there is no
 *       stored forecast for it (added 2026-10-17).</li>
 *   <li>{@code olderDayLoading} — the date being fetched, or null. Puts the control in its loading
 *       state and, on its way back to null, lands the selection on the new day (below).</li>
 *   <li>{@code onLoadOlderDay} — {@code (date) => void}; the fetch itself lives in {@code useForecasts}.</li>
 * </ul>
 *
 * <h2>…and the counts and the badge (outcome-rating-plan.md §2 #6, O4b)</h2>
 * <ul>
 *   <li>{@code ratedCounts} — row id to the reader's rated-location count, built in the pane
 *       ({@code utils/outcomeRatingJoin.ratedCountByWindow}); forwarded untouched to the window
 *       control and the phone peek sheet. An id it lacks is unknown and prints nothing.</li>
 *   <li>{@code outcomeRatings} also feeds {@code spot.myRating} in {@code labelSpots}: the reader's
 *       own record for a place, set ONLY while the window on screen is past, which {@code MapLabels}
 *       draws as the corner badge. Per-user joins, not derivations.</li>
 * </ul>
 *
 * @param {object} props
 * @param {Array<{name: string, lat: number, lon: number, forecastsByDate: Map}>} props.locations
 * @param {string|null} props.date - The target date (YYYY-MM-DD) to display ratings for.
 */
function MapView(props) {
  const {
    locations, date, autoEventType, homeCoords,
    dateChoice, onSelectDate, forecastDates, pastSolarWindows,
    canLoadOlder, olderDayDate, emptyOlderDayDate, olderDayLoading, onLoadOlderDay,
    heat, briefingScores, scoreIndex, slotIndex, scoresKnown, regionGlossIndex, regionBestIndex, regionVerdictIndex,
    shapedLeadIndex, tideAlignmentIndex, eclipseIndex, windowCardsByKey, baseLight,
    seasonalFeatures, bigSeas, hotTopics,
    origin, reachById, reachLens, reachMeasured, reachScope, driveLocked, mapTideMode, saveTideMode, tideLocked,
    outcomeRatings, ratedCounts,
    planHandoff, findPick, findOpen, onOpenList, onOpenSettings,
    askPicks, askSelectedRank, onSelectAskPick, askWindow, askAnswerId, onAskContext, askOffered, askPhase,
    resizeNonce, paneVisible, panelShown,
  } = withDefaults(props, MAP_VIEW_DEFAULTS);
  // `mapTideMode` and `saveTideMode` (map-mobile-sheet-plan.md M4) are threaded
  // — App.jsx's `useReaderSettings` → `WindowFirstMapPane` → here — one hook instance shared by
  // both phases. M5 is the first consumer: `mapTideMode` feeds `tideCuesOn`'s Auto/Always/Off rule
  // (below) and the Layers section's own segment; `saveTideMode` is that segment's press handler
  // (`handleTideModePress`, further down) — never a second `useReaderSettings` call.
  const { role } = useAuth();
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
  // The window on screen, as state: `hooks/useMapWindow.js`.
  const {
    userHasOverriddenEvent, setUserHasOverriddenEvent, eventType, setEventType, localNightDate, setLocalNightDate,
    forwardedDateRef, auroraJumpSpentRef, nightDate,
  } = useMapWindowState({ locations, date, dateChoice, isLite: role === 'LITE_USER' });
  // The map's one selected place, with what remembers how it was chosen (`hooks/useMapSelection.js`).
  const { selectedLocationName, setSelectedLocationName, placeOpenerRef, stepPlaceRef } = useMapSelectionState();
  const [zoom, setZoom] = useState(9);
  // The map's one status sentence: its state here, early, because earlier hooks read it (`hooks/useMapSentence.js`).
  const {
    topicAnnounce, setTopicAnnounce, clearedForRow, pendingTopicAnnounceRef,
  } = useMapSentenceState();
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
  // The reader's filters (place types, the persisted rating floor, unrated, the persisted stand-down lens and
  // dark-sky) live in `hooks/useMapFilters.js`, which owns the state and the two storage keys.
  const filters = useMapFilters();
  const {
    activeTypeFilters, minStars, showUnrated, showStandDown, darkSkyFilter,
    setActiveTypeFilters, setShowUnrated, setDarkSkyFilter,
  } = filters;
  // Drive and reach: the accessors, the shared tier and a Find pick's relaxation (`hooks/useMapReach.js`).
  const reach = useMapReach({ heat, reachById, reachLens, reachMeasured, driveLocked, selectedLocationName });
  const {
    driveOverride, driveMinutesFor, reachEntryFor, driveTier, driveTierMeasured,
    effectiveDriveTimeFilter, setDriveTimeFilter, setDriveRelaxedFor,
  } = reach;
  // Travel-day ranges — drive the "forecast not executed (away)" popup badge.
  const [travelRanges, setTravelRanges] = useState([]);
  useEffect(() => { fetchTravelDayRanges().then(setTravelRanges).catch(() => {}); }, []);
  /**
   * The door's TEMPORARY spot-set lens (overlay convergence C1, `planHandoff.focusNames`): the exact
   * spots a Coming up card named, as a Set of location names, or null. ⚠️ A NAMED lens, never a
   * hidden filter bypass (plan §4 #3): it narrows the pins, labels, counts AND the heat field to
   * those spots, the breadcrumb says "showing N spots", and its `clear` removes it so the field is
   * whole again. It is an INTERSECTION with the reader's other filters, not an override of them
   * (the retired overlay's `focus.names` override ignored every filter, which is the thing this
   * replaced).
   */
  const [focusLensNames, setFocusLensNames] = useState(null);
  /** The last `planHandoff` night this map followed - see `useNightDoor`. */
  const appliedPlanNightNonce = useRef(null);
  /**
   * The last `planHandoff` nonce whose topic door (`planHandoff.topicType`) is SPENT: applied, cancelled by a
   * reader's window or topic choice, or found not to match the window the map landed on. See the topic-door
   * effect. {@link spendTopicDoor} is the one writer besides that effect.
   */
  const appliedTopicNonce = useRef(null);
  /**
   * The selection the last placeless door cleared, with that door's nonce. Declared here, above the door landing that
   * writes it, and handed to `useBestBetArrival`, which is called below the camera's slot and reads it.
   */
  const droppedSelectionRef = useRef(null);
  /** Spends the standing topic door, if any: the reader has acted, so the door must not fire later. */
  function spendTopicDoor() {
    if (planHandoff) appliedTopicNonce.current = planHandoff.nonce;
  }
  const camera = useMapCamera(selectedLocationName, planHandoff?.nonce ?? null);
  const {
    setFlyTarget, setFitBoundsTarget, heatFitNonce, bumpHeatFit, forgetReaderFit, markLateArrival, nextJumpFitNonce,
    ownCameraMoveRef,
  } = camera;
  /** The door already waiting when this map first mounted: its fit jumps (see `FitBoundsController`'s `instant`). */
  const [mountDoorNonce] = useState(() => planHandoff?.nonce ?? null);
  /** Moves with each place the reader taps: the area fit counts the view as theirs. */
  const [tappedMark, setTappedMark] = useState(0);
  /**
   * This pane's own root. The Escape rules read it (`utils/mapEscapeLadder.js`); see `handleMapPaneKeyDown`'s ⚠️
   * there for why "is the open modal one of MINE" has to be answered by containment rather than by a flag.
   */
  const mapPaneRef = useRef(null);
  const hasPane = Boolean(date) && locations.length > 0;
  const {
    placeSheetHeight, setPlaceSheetHeight,
    paneWidth, ringsEnabled, toggleRings,
  } = useMapMeasurements({ mapPaneRef, hasPane });
  const placeBeside = usePlaceBesideAsk(placeSlot?.band ?? null, paneWidth);
  // The map's menus and panels, and the buttons focus goes back to (`hooks/useMapDialogs.js`).
  const {
    openMapMenu, setOpenMapMenu, openWarningId, setOpenWarningId, bestBetKey, setBestBetKey, warningOpenerRef,
    bestBetOpenerRef, toggleWarning, panelRegion, setPanelRegion, panelReturnTo, setPanelReturnTo, winPillRef,
    layersPeekBtnRef, windowsPeekBtnRef, tidePeekBtnRef,
  } = useMapDialogs();
  const {
    heatArea, setHeatArea, picksView, setPicksView, jumpFitOverride, setJumpFitOverride,
    resetToMyArea, jumpToRegion, fitToSpots, clearRegionJump, jumpResetLabel,
    dropRegionJump, dropRegionJumpInPlace, keepViewMark,
  } = useMapScope({ heat, bumpHeatFit, nextJumpFitNonce, setOpenMapMenu });
  // The warning lens's own state (`hooks/useWarningLens.js`); what reads and drives it is called further down.
  const { warnFilter, setWarnFilter, warnFocusRef, warnStripRef } = useWarningLensState();
  /**
   * The end of the Ask camera's own latest move (a `Date.now()` stamp), shared between the camera
   * (writes it) and the peek sheet's map-touch listener (reads it) — see `SheetDismissOnMapTouch`.
   */
  const askMoveClockRef = useRef(0);
  // The tide upsell popover's refs, id and move clocks (`hooks/useTideUpsell.js`).
  const tideUpsellAnchors = useTideUpsellAnchors({ askMoveClockRef, ownCameraMoveRef });
  const { tideUpsellMoveClocks, tideUpsellId } = tideUpsellAnchors;
  /** The Ask peek button — the sheet's other focus-return routes fall back to it (S1: never while minimised). */
  const askButtonRef = useRef(null);
  /** Which refusal the open Ask section last showed — read by the Ask button, written by the Ask body (`unseenRefusal`). */
  const [askSeenError, setAskSeenError] = useState(null);
  /**
   * The minimised line's Layers door (`phone-pick-callout-plan.md` §3 P2). While an answer is minimised
   * the four peek buttons are not drawn, so it is where focus returns when Layers, Regions or Filters
   * close back onto the line, and the sheet's rescue target when the buttons unmount holding focus.
   */
  const askDoorRef = useRef(null);
  // What puts focus and the menu right after a close nobody pressed (`hooks/useMapDialogs.js`).
  const {
    handleTideButtonFocus, handleTideButtonBlur, tideCloseGateRef, drilldownOpenRef,
  } = useMapDialogRescues({ mapPaneRef, winPillRef, windowsPeekBtnRef, setOpenMapMenu });
  // The viewport Leaflet reports, and the handler it reports to (`hooks/useMapTide.js`).
  const {
    tideBoundsRef, tideRenderedSigRef, tidePoolsRef, tideBoundsVersion, handleTideBounds,
  } = useMapTideBounds();
  // The two render keys the clock bumps (`hooks/useMapClockTicks.js`); declared here because the event list
  // (`useMapEventRows`) reads them and both timers write them.
  const clockTicks = useMapClockTicks();
  // The aurora alert, the viewline and the night answers: `hooks/useMapNight.js`.
  const night = useMapNight({ role, eventType, nightDate });
  const {
    auroraNight, auroraAlertNight, auroraAlertLevel, liveAuroraOnScreen, auroraScores, storedAuroraAnswer,
    storedAuroraRetry, astroAnswer, astroRetry, auroraAvailableDates, astroAvailableDates, auroraNightsServed,
    auroraAvailable,
  } = night;

  // Dates and pastness, above the effects that read them.
  const {
    mapTodayStr, horizonDates, solarRowExists, activeWindowPast,
  } = useMapDates({ heat, forecastDates, pastSolarWindows, eventType, date });

  useMapWindowResets({
    eventType, setEventType, setLocalNightDate, auroraAvailable, setShowUnrated, autoEventType, userHasOverriddenEvent,
    locations, date, forecastDates, onSelectDate, forwardedDateRef, auroraJumpSpentRef, localNightDate, auroraNight,
    auroraAvailableDates, astroAvailableDates,
  });

  // The door's filter lens (`hooks/useDoorLens.js`): the last plan door and what it applied, above the landing that
  // applies it. Plain functions, new on every render.
  const {
    planDoor, dropPlanDoor, appliedDoorLensRef, applyDoorFilterLens, clearDoorLens, endDoorFilterLens,
    toggleTypeFilter, toggleDarkSky,
  } = useDoorLens({
    planHandoff, locations, setSelectedLocationName, setFocusLensNames, setWarnFilter, filters,
  });

  // A door landing: its window, floor, scope, lens and place (`hooks/usePlanDoor.js`).
  usePlanDoor({
    planHandoff, locations, heat, origin, homeCoords, eventType, setEventType, setLocalNightDate,
    setUserHasOverriddenEvent, autoEventType, activeWindowPast, date, mapTodayStr, onSelectDate, filters, jumpToRegion,
    resetToMyArea, dropRegionJumpInPlace, forgetReaderFit, setWarnFilter, setFitBoundsTarget, setFlyTarget,
    mountDoorNonce, windowCardsByKey, selectedLocationName, setSelectedLocationName, droppedSelectionRef, isMobile,
    mapPaneRef, placeSheetHeight, applyDoorFilterLens,
  });

  useDoorLensLifetime({ planHandoff, focusLensNames, warnFilter, appliedDoorLensRef, clearDoorLens });

  // What the phone's sheets and Ask's section let go of (`hooks/useMapDialogs.js`).
  useMapSheetReleases({
    isMobile, selectedLocationName, panelShown, askOffered, setOpenMapMenu, setOpenWarningId, setBestBetKey,
  });

  // The preview nights and the rows drawn for the night on screen (the horizon above bounds them).
  const {
    astroPreviewDates, auroraPreviewDates, astroConditionsByDate, auroraResultsByDate, storedAuroraResults,
    astroScores,
  } = useMapNightPreview({ night, eventType, nightDate, mapTodayStr, horizonDates });

  // Index briefing scores once per map so the per-location lookup is O(1), instead of scanning the
  // whole Map for every location.
  // The compiler cannot prove a map that came through `withDefaults` is never written to; nothing here writes it.
  // eslint-disable-next-line react-hooks/preserve-manual-memoization
  const briefingScoreIndex = useMemo(() => buildBriefingScoreIndex(briefingScores), [briefingScores]);

  const isAuroraMode = eventType === 'AURORA';
  // The map SURFACE's theme (Fell F4b, aurora "lit" addendum A, the night island): an aurora window paints the basemap and
  // every painter inside the map dark even on a light page. The toolbar, legend, panels, peek sheet and header keep
  // `theme`. `MapSurfaceThemeContext` carries it to the painters; `data-map-surface` scopes the CSS-drawn chrome's block.
  const mapSurfaceTheme = isAuroraMode ? 'dark' : theme;
  const isAstroMode = eventType === 'ASTRO';

  // The heat field's model: the window it paints, its points and whether anything there is rated.
  const field = useMapField({
    heat, date, eventType, activeWindowPast, darkSkyFilter, focusLensNames, isAstroMode, isAuroraMode, astroScores,
    liveAuroraOnScreen, auroraScores, storedAuroraResults, nightDate, mapTodayStr, regionVerdictIndex, ramp, zoom,
  });
  const { heatOffered, heatWindow, shaped, activeStates, standGround, windowUnscored } = field;

  const frame = buildMapFrame({
    shaped, heat, picksView, jumpFitOverride, heatArea, heatFitNonce,
  });
  const { picksSegment, openingBounds } = frame;

  useAuroraAutoJump({
    isAuroraMode, localNightDate, auroraAvailableDates, auroraNight, date, onSelectDate, auroraJumpSpentRef,
  });

  // What the map reads about each place in the window on screen.
  const ratings = useMapRatings({
    eventType, date, heat, forecastDates, solarRowExists, briefingScoreIndex, activeWindowPast, standGround,
    locations, driveMinutesFor, storedAuroraResults, auroraScores, astroScores, liveAuroraOnScreen, astroAnswer,
    storedAuroraAnswer, astroRetry, storedAuroraRetry, nightDate, scoresKnown, mapTideIndex, eclipseIndex,
  });
  const {
    solarWindowOnScreen, anySolarRowServed, isStandDownLocation, stoodPlaces, getRatingForLocation,
    ratingRetrying, getTideOnLightForLocation,
  } = ratings;

  // The place pools: typed, drawn and scoped, with their counts.
  const {
    typeFiltered, hasStandDown, hasUnrated, visibleLocations, selectedLoc, scopedVisibleLocations, scopedRatedCount,
    scopedOwnCount, fillerHasRatings,
  } = useMapPlacePools({
    activeTypeFilters, locations, eventType, isStandDownLocation, getRatingForLocation, getTideOnLightForLocation,
    focusLensNames, activeStates, showStandDown, anySolarRowServed, solarWindowOnScreen, showUnrated, minStars,
    effectiveDriveTimeFilter, driveMinutesFor, darkSkyFilter, isAstroMode, selectedLocationName, heatOffered,
    heatArea, heat, isAuroraMode, heatWindow,
  });

  /**
   * ⚠️ Hoisted ABOVE `labelSpots` below (map-mobile-sheet-plan.md §3 M5 task 1): the phone tide
   * rule (`tideCuesOn`, just below this block) reads the active window's own served verdict
   * tier off `evVerdicts`/`activeMapEvent`, and `labelSpots` reads `tideCuesOn` to decide whether
   * to carry `tideTier` at all — so this block (unchanged from its previous position further
   * down the render) has to exist before `labelSpots`'s own `useMemo` runs. Every input below
   * (`heat`, `forecastDates`, `mapTodayStr`, `auroraNight`, `eventType`/`nightDate`,
   * `astroAvailableDates`/`astroConditionsByDate`, `auroraAvailableDates`/`auroraResultsByDate`,
   * `role`, `regionVerdictIndex`, `heatArea`, `locations`) is already in scope this early in the
   * render — none of it is itself derived from `labelSpots` or from anything declared between the
   * two positions. The block opens with the scope pool, which the rows' solar times read.
   */
  // The pool the verdicts are about (`hooks/useMapWindowEvents.js`, with the rows and verdicts below).
  const scopePool = useMapScopePool({
    heat, heatArea, origin, reachScope, reachEntryFor, driveTierMeasured,
  });
  const { verdictScopePool, regionsInScope, reachVerdictSource } = scopePool;

  // The live night's row, for a real alert with nothing stored yet (`hooks/useMapNight.js`).
  const liveNight = useMapLiveNight({ night, role, auroraResultsByDate });
  const { realAlert, liveNightOffered, auroraNightRows } = liveNight;

  usePastnessTimer({ clockTicks, tideByWindow: heat?.tideByWindow, pastSolarWindows, bigSeas });
  const onScreen = useMapNightOnScreen({
    night, isAstroMode, isAuroraMode, eventType, nightDate, liveNightOffered,
  });
  const eventRows = useMapEventRows({
    night, liveNight, onScreen, astroConditionsByDate, heat, forecastDates, pastSolarWindows, mapTodayStr,
    role, bigSeas, clockTicks, locations,
  });
  const { noForecastAtAll } = eventRows;
  /**
   * The Lite aurora Pro door: the soonest served night, labelled the way the Pro row for it is. D-14's rule
   * (`isNightOffered`): while the served current night has not ended every served night stays (last night
   * until dawn); once `currentNightEndsAt` has passed, nights before today go. A null end never ends it.
   * A filter and a select over a served list; nothing is rated here.
   */
  const auroraDoor = (() => {
    if (role !== 'LITE_USER') return null;
    const { nights, currentNightEndsAt } = auroraNightsServed;
    const ended = !isStillCurrent(currentNightEndsAt, appNow());
    const soonest = nights.find((served) => !ended || served >= mapTodayStr);
    if (!soonest) return null;
    return { label: auroraUpsellLabel(nightLabel(soonest, mapTodayStr)) };
  })();
  const scopedEvents = useScopedMapEvents({
    eventRows, scopePool, locations, baseLight, selectedLoc, slotIndex, scoreIndex,
  });
  const { mapEvents } = scopedEvents;
  // A plain const, built fresh every render and above the early return (map-mobile-sheet-plan.md M5 task 1).
  const pendingNightRowIds = buildPendingNightRowIds({
    mapEvents, astroPreviewDates, astroConditionsByDate, auroraPreviewDates, auroraResultsByDate,
  });
  const verdictsModel = useMapVerdicts({
    scopedEvents, scopePool, regionVerdictIndex, shaped, shapedLeadIndex, heat,
  });
  const { evVerdicts, thinCounts } = verdictsModel;
  const pickFacts = useShapedPickFacts({
    shaped, heat, heatOffered, zoom,
  });
  const {
    regionPicks, legendPicks, doorFacts, regionPickCounts,
  } = pickFacts;
  const windowPosition = buildWindowPosition({
    mapEvents, evVerdicts, thinCounts, eventType, nightDate, isMobile, selectedLoc, locations, slotIndex, scoreIndex,
  });
  const {
    nextTwo, activeEvIndex, betterNext, mapEventLabel, activeMapEvent, activeMapEventId,
  } = windowPosition;
  /**
   * Whether the open warning's panel is actually on screen: the id still matches a warning in force for the window
   * shown. A poll that withdraws it, or a window move, makes this false while the id lingers, so the Escape rung
   * ignores it and the stale id is cleared (else the same id returning would reopen the panel by itself).
   */
  const { served: mapServed, warnings: mapWarnings, applies: mapWarningsApply } = useMapWarnings({
    event: activeMapEvent, locations, slotIndex, scoreIndex,
  });
  // The warning lens's facts, read from the live polled warning (`hooks/useWarningLens.js`).
  const {
    lensWarning, warnCoverage, warnApplies, warnCovered, warnHidden, warnHiddenById,
  } = useWarningLensFacts({
    warnFilter, mapServed, mapWarnings, mapWarningsApply, locations, visibleLocations, getRatingForLocation,
    isStandDownLocation, activeStates,
  });
  // The region labels' warning lines (WG1): only while a warning applies to the window on screen, so they come and go
  // with the warning row.
  const warnRegionLines = useMemo(
    () => (mapWarningsApply && mapWarnings.length > 0 ? regionWarningLines(mapWarnings) : null),
    [mapWarningsApply, mapWarnings],
  );
  const warningShown = openWarningId != null && mapWarningsApply
    && mapWarnings.some((w) => w.warningId === openWarningId);
  useEffect(() => {
    if (openWarningId == null || warningShown) return;
    void (async () => { setOpenWarningId(null); })();
  }, [openWarningId, warningShown, setOpenWarningId]);
  const [yieldSeenRowId, setYieldSeenRowId] = useState(activeMapEventId);
  if (activeMapEventId !== yieldSeenRowId) {
    setYieldSeenRowId(activeMapEventId);
    // A warning opened in place belongs to the window it was opened on (map-warning-row-plan.md M2): another event or
    // date closes it even when the same warning still applies there.
    setOpenWarningId(null);
    // A step to a window the lens's warning does not apply to ends the lens; one it applies to keeps it. Not while
    // the entry is still choosing its window (`pending`), whose own step passes through the windows on the way.
    // The two steps a pending entry makes itself are its own (its target window, and a door's landing window); any other
    // step ends it, as it ends a settled one.
    const ownStep = warnFilter?.pending === true && (
      (warnFilter.targetId != null && warnFilter.targetId === activeMapEventId)
      || (warnFilter.doorNonce != null && planHandoff?.nonce === warnFilter.doorNonce
        && activeMapEvent?.date === planHandoff.date && activeMapEvent?.eventType === planHandoff.eventType));
    if (warnFilter && !ownStep && !warnApplies) setWarnFilter(null);
  }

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
  // The ways a row becomes the window, above the first effect that calls one.
  const { followWindowRow, selectEvRow, applyEvRow } = useMapRowWriters({
    mapTodayStr, auroraNight, date, eventType, setEventType, setUserHasOverriddenEvent, setLocalNightDate,
    forwardedDateRef, appliedPlanNightNonceRef: appliedPlanNightNonce, planHandoff, spendTopicDoor, onSelectDate,
    mapScreen, filters, setShowUnrated,
  });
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
  const { headerLight, viewOpen } = useMapHeader({
    mapScreen, activeMapEvent, windowCardsByKey, mapTodayStr, selectedLoc, scoreIndex, selectedLocationName, locations,
  });
  // Best bet on arrival (Fell F5g): `hooks/useBestBetArrival.js`.
  const { arrivalSpentNonceRef, arrivalOpenNameRef } = useBestBetArrival({
    isMobile, planHandoff, droppedSelectionRef, selectedLocationName, setSelectedLocationName, activeMapEvent,
    windowCardsByKey, locations, markLateArrival, mapPaneRef,
  });
  // The warning lens's lifetime, entry, camera and actions (`hooks/useWarningLens.js`).
  const { pickOutWarning, toggleWarnLens, clearWarnLens } = useWarningLens({
    warnFilter, setWarnFilter, warnFocusRef, warnStripRef, lensWarning, warnCoverage, warnApplies, viewOpen, mapServed,
    mapEvents, activeEvIndex, activeMapEvent, planHandoff, locations, visibleLocations, slotIndex, scoreIndex,
    followWindowRow, setOpenWarningId, setTopicAnnounce, clearedForRowRef: clearedForRow,
    pendingTopicAnnounceRef, selectedLoc, panelRegion, jumpFitOverride, tideBoundsRef, mapPaneRef,
    isMobile, placeSheetHeight, mountDoorNonce, setFitBoundsTarget,
  });
  const { escapeCloseRef, stepControlRef } = useMapViewDoors(mapScreen);

  useLiveOnlyNight({
    realAlert, noForecastAtAll, autoEventType, mapEvents, auroraNight, userHasOverriddenEvent, eventType, setEventType,
  });

  // Ask on the Map: what a question from here carries, and the newest choice (`hooks/useMapAsk.js`).
  const { askSuperseded, askRowFound, appliedAskNonceRef, lastAskNonceRef, tappedOverAskNonceRef } = useMapAsk({
    askWindow, mapScreen, mapEvents, activeMapEvent, onAskContext, jumpFitOverride, heat, heatArea, regionsInScope,
  });

  /** The name a pick's (or a found place's) location is selected under: `utils/mapAsk.js`, over this render's list. */
  function askPlaceName(locationId, fallbackName) {
    return placeNameFor(locations, locationId, fallbackName);
  }

  // A chosen pick is followed (`followAskChoice` says how).
  useEffect(() => {
    followAskChoice({
      askWindow, paneVisible, askSuperseded, askRowFound, askMayOpenPlace, askPicks, askSelectedRank, askPlaceName,
      selectedLocationName, openMapMenu, mapEvents, followWindowRow, setSelectedLocationName, stepPlaceRef,
      appliedAskNonceRef, tappedOverAskNonceRef,
    });
    // The nonce IS the trigger (every other handoff effect here reasons the same way), the pane
    // being on screen is the other, and a night row's arrival the third; the rest are read at the
    // moment it fires.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [askWindow?.nonce, paneVisible, askRowFound]);

  // Find's side of the map (`hooks/useMapFind.js`): the area lens, the pick effect and the note.
  const {
    applyAreaLens, findNoteShown, findAreaShown, setFindNote, setFindAreaLens,
  } = useMapFind({
    findPick, findOpen, paneVisible, locations, heat, heatArea, selectedLocationName, setSelectedLocationName,
    focusLensNames, setFocusLensNames, setOpenMapMenu, setTopicAnnounce, filters, minStars, activeTypeFilters,
    setActiveTypeFilters, darkSkyFilter, effectiveDriveTimeFilter, driveMinutesFor, setDriveRelaxedFor,
    getRatingForLocation, jumpToRegion, fitToSpots, setFlyTarget, clearDoorLens, toggleDarkSky,
  });

  // A door that names a night is followed once its row arrives.
  useNightDoor({ planHandoff, mapEvents, followWindowRow, appliedPlanNightNonceRef: appliedPlanNightNonce });

  // The older-day fetch: its start (‹, ← and the Load rows) and the landing when the day arrives.
  const { startOlderLoad, loadOlderFromPeek } = useOlderDayLanding({
    canLoadOlder, olderDayDate, olderDayLoading, onLoadOlderDay, activeMapEvent, mapEvents, applyEvRow, mapScreen,
    winPillRef, setOpenMapMenu,
  });
  const olderDayNames = olderDayLabels({
    olderDayDate, emptyOlderDayDate, olderDayLoading, mapTodayStr,
  });

  /**
   * The peek sheet's "Other windows" button value (map-mobile-sheet-plan.md §3 M2 task 3) — a scan
   * over the SAME `mapEvents`/`evVerdicts` the pill and the Windows section both already read, never
   * a second roster. Phone only; harmless to compute on desktop (it is simply never rendered there).
   */
  const peekOtherWindow = otherWindow(mapEvents, activeEvIndex, evVerdicts);
  const peekOtherWindowVerdict = peekOtherWindow ? (evVerdicts.get(peekOtherWindow.id) ?? null) : null;

  /* eslint-disable react-hooks/refs -- From here to the `return`: one ref is read at render and three hold the latest
     value for an effect or a handler, which must not run on an empty render; every other ref is only handed to a
     builder, which reads it in a handler (docs/engineering/mapview-split-plan.md, D5 and Appendix C). */
  // The latest report, read at render. A ref read is safe here because a changed answer always arrives with
  // a `tideBoundsVersion` bump (see `handleTideBounds`); `tideBoundsSeen` is the null-then-first-report gate.
  const tideBoundsSeen = tideBoundsVersion > 0;
  const tideViewBounds = tideBoundsSeen ? tideBoundsRef.current : null;
  // The tide gate (`hooks/useMapTide.js`), computed from the undecorated spot list, never from `labelSpots`.
  const { tideGatePool, activeWindowTier, tideCuesOn, tidePeekShown } = useMapTideCues({
    activeMapEvent, scopedVisibleLocations, tideViewBounds, evVerdicts, isMobile, mapTideMode, tideLocked,
  });

  // The tide upsell and the Tide strip's toggle: `hooks/useTideUpsell.js`.
  const tideUpsell = useTideUpsell({
    anchors: tideUpsellAnchors, isMobile, tideLocked, openMapMenu, setOpenMapMenu, mapPaneRef, winPillRef,
    tidePeekBtnRef, tidePeekShown, selectedLocationName, setSelectedLocationName, activeMapEvent,
  });
  const { lockedTopicTypes, tideUpsellOpen, openTideUpsell, returnTideUpsellFocus } = tideUpsell;

  // The Tide peek button's one-shot pulse (`hooks/useMapTide.js`); its state outlives the phone width.
  const { tidePulse, clearTidePulse } = useTidePulse({ tidePeekShown, tideBoundsSeen });
  /**
   * The Layers Tide segment's own save-failure announcement (map-mobile-sheet-plan.md §3 M5 task
   * 4) — folded into the tab's ONE status region (`components/map/MapStatusAndDoors.jsx`), never a second live region.
   * `saveTideMode` itself already reverts `mapTideMode` to the hook's last-persisted baseline on a
   * failure (`useReaderSettings.js`'s own doc), so this state carries only the WORDS a screen
   * reader needs, cleared the instant a later press succeeds or is itself in flight.
   */
  const [tideModeSaveFailed, setTideModeSaveFailed] = useState(false);

  // The label spots and Ask's pick spots among them (`hooks/useMapSpots.js`).
  const { spotOf, labelSpots, askPickSpots, askActive } = useMapSpots({
    getTideOnLightForLocation, getRatingForLocation, driveMinutesFor, tideCuesOn, activeStates, activeWindowPast,
    outcomeRatings, date, eventType, scopedVisibleLocations, selectedLoc, locations, askPicks, askSelectedRank,
    stoodPlaces,
  });
  // The pools on screen, handed to the bounds handler in a layout effect (`hooks/useMapTide.js`).
  useTideHandOff({
    tideGatePool, labelSpots, tideBoundsVersion, tideBoundsRef, tideRenderedSigRef, tidePoolsRef,
  });
  // The big-seas chips for the window on screen.
  const seasChips = useBigSeasChips({
    bigSeas, activeMapEvent, mapEvents, locations, driveMinutesFor, labelSpots, zoom, heatOffered,
  });
  const { bigSeasDay, bigSeasChips, bigSeasShown } = seasChips;
  // The hot-topic chips and the four-day grid (hot-topics-by-day-plan §3 M1/M2): `hooks/useMapTopicData.js`.
  const {
    topicRoster, locationsById, topicChips, topicGrid, pulldownHwTicks,
  } = useMapTopicData({
    hotTopics, heat, heatArea, reachById, origin, locations, activeMapEvent, palette, bigSeasDay, tideLocked,
    mapEvents, bigSeas, mapTodayStr, auroraNight,
  });
  const topicRowId = activeMapEvent?.id ?? null;
  // When the sentence is dropped, and the parked one spoken. ⚠️ Called here, after the row id and before the topic
  // selection: on a row change the clear runs first, so what is said afterwards is the one heard.
  const { announceTopic } = useMapSentenceClears({
    topicRowId, paneVisible, ratingRetrying, setTopicAnnounce,
    clearedForRowRef: clearedForRow, pendingTopicAnnounceRef,
  });
  // ── The selected hot topics (map-topics-back-plan.md T3): a SET, written only through `useTopicSelection`'s
  // actions (the reader's press, the This week door, the daylight High-water row's arrival and leave, and the
  // reconciliation that drops what is not on the window). The row-change clear above is declared BEFORE this, so a
  // sentence the hook appends on a row change is the one that is spoken, once. ──
  const onHighWaterRow = isHighWaterRow(activeMapEvent);
  // The selection and the doors onto it (`hooks/useMapTopics.js`). ⚠️ Called here, after the row-change clear and
  // before the High-water expiry: the order of the effects is behaviour.
  const { topicSel, toggleTopic } = useMapTopics({
    topicChips, topicRowId, onHighWaterRow, mapEvents, hotTopics, topicRoster, lockedTopicTypes, announceTopic,
    planHandoff, appliedTopicNonceRef: appliedTopicNonce, spendTopicDoor, eventType, activeMapEvent, openTideUpsell,
  });
  // The High-water row that goes while it is on screen, and the deadline that drops it (`hooks/useHighWaterExpiry.js`).
  useHighWaterExpiry({
    onHighWaterRow, activeMapEvent, eventType, activeEvIndex, mapEvents, paneVisible, date, autoEventType,
    setEventType, setLocalNightDate, mapTodayStr, auroraNight, onSelectDate, clockTicks,
    forwardedDateRef, pendingTopicAnnounceRef,
  });
  useMapSentenceTimeout({ topicAnnounce, setTopicAnnounce });
  // What the selected topics draw on the map, and the chips' props (`hooks/useMapTopics.js`).
  const marks = useMapTopicMarks({
    topicSel, toggleTopic, heatOffered, topicChips, locations, locationsById, selectedLoc, labelSpots, spotOf,
    warnCovered, lockedTopicTypes, isMobile, openMapMenu, tideUpsellOpen, tideUpsellId, tidePeekShown, mapPaneRef,
  });
  const {
    selectedTopicTypes, topicMarksDrawn, topicChipProps,
    skyChips, topicColumnShown,
  } = marks;
  /** The big-seas line's jump from inside the pull-down: the same move, the pull-down closes, focus to the pill. */
  function selectEvFromPulldown(row) {
    winPillRef.current?.focus({ preventScroll: true });
    setOpenMapMenu(null);
    selectEvRow(row);
  }
  /**
   * A press on a High-water time in the pull-down's big-seas chip (Fell F5e; moved here from the topic strip's tick):
   * move to that daylight High-water row through the same {@code selectEvRow} the window control uses (so a FUTURE
   * row hands its date to {@code onSelectDate} and the parent and the pane stay in step). The pull-down has parked
   * focus on its own opener already. Arriving on the row auto-selects Big seas (the effect above), and the sentence
   * the press built ("Window moved to Fri high water 12:40") is spoken after the row-change clear. The pull-down
   * closes with the move.
   */
  function selectHwFromPulldown(row, movedMessage = null) {
    // Focus goes to the window pill first (the pull-down is about to unmount with the press inside it), the order
    // the menu's own rows use.
    winPillRef.current?.focus({ preventScroll: true });
    setOpenMapMenu(null);
    if (!row || row.id === activeMapEvent?.id) return;
    pendingTopicAnnounceRef.current = movedMessage;
    selectEvRow(row);
  }
  // Whether a desktop Legend panel is mounted at all: whenever heat is offered.
  const legendMounted = heatOffered && !isMobile;
  useEffect(() => {
    if (openMapMenu !== 'legend' || legendMounted) return;
    // The panel that held the open menu is gone, and with it the focus (to <body>, where the pane's
    // Escape rule cannot hear): park focus on the pane, then close the menu so it does not reopen
    // on a later mount.
    const active = document.activeElement;
    if (!active || active === document.body) mapPaneRef.current?.focus({ preventScroll: true });
    // A one-shot reconciliation of a menu with the panel that vanished under it; it ends the
    // condition that fired it, so it cannot cascade.
    setOpenMapMenu(null);
  }, [openMapMenu, legendMounted, setOpenMapMenu]);

  /** The chosen pick, as the camera flies to it: `askWindow.nonce` is new on every choice. */
  const askSelection = askSelectionFor({ askWindow, askSuperseded, askPickSpots, askMayOpenPlace });

  // The reach map in force and what is known about home (`utils/mapReachFacts.js`).
  const { activeDriveMap, mapReachMeasured, homeGeo, hasHomeCoords } = buildReachFacts({
    driveOverride, reachById, origin, homeCoords,
  });

  if (!date || locations.length === 0) {
    return (
      <p className="text-ink-3 text-sm text-center py-8">
        No forecast data available.
      </p>
    );
  }

  const { bounds, sunriseAzimuth, sunsetAzimuth } = buildMarkerGeometry({ locations, selectedLoc, date });

  const {
    scopeOwnCount, standFooterCount, countsSecondLine,
  } = buildScopeCounts({
    heatOffered, heatArea, heat, activeStates, standGround,
  });

  // The Tide strip's model and its two clock times: `utils/mapTideStripView.js`.
  const tideStrip = buildTideStripView({
    activeMapEvent, labelSpots, tideViewBounds, mapEvents, activeEvIndex, mapTideIndex,
  });
  /**
   * The window panel's rows and its note — the drilldown's first level (map-landing-plan.md §3 L5).
   *
   * <p>Built only while the panel is open: nothing outside the panel reads either value.
   *
   * <p><b>The points go in un-narrowed; `buildPanelRegionRows` scopes them by region name.</b>
   * ⚠️ An earlier cut filtered them by location ID first, under a comment claiming a region could be
   * "partly in scope" — which is false, and a review lens caught it: every scope pool this app has
   * is region-grained (`planningArea.areaRegions` says so in as many words, "A region is in or out
   * as a unit"; `planOrigin.scopeSpots` filters on `regionName`; "Everywhere" is the whole
   * catalogue). So the id filter could never change an answer, and it minted a THIRD spot-identity
   * rule beside this file's own `heatSpotKey` — one that collapses every id-less spot onto a single
   * `undefined` key.
   *
   * <p>The population is still scope-only, before every reader filter, exactly as the verdict is:
   * `heat.pointsByKey` is the unfiltered set (the lens-filtered one is the separate `heatPoints`).
   */
  /**
   * ⚠️ **`served` belongs HERE, not only on the entry.** Gating `onOpenWindowPanel` stops a filler
   * window's drilldown being OPENED; it does nothing about one already open when the window becomes
   * a filler — which the briefing's own refresh causes on a schedule, by withdrawing a window whose
   * event has passed. `buildMapEvents` then replaces it with the same-id `served: false` row, so
   * `activeMapEvent` stays truthy and both mounts went on rendering: `panelRows` joins the broad
   * verdict index while `panelPoints` is empty, printing each region's served verdict beside
   * `0 of N at 4★+`. Putting the condition on this one derived value closes the whole family at
   * once — the points, the rows, the region level and both mounts all read it. Raised as a
   * SECOND-round finding by the cross-vendor review on #792, which named the entry-only gate as its
   * own baseline (§4 #43).
   */
  const windowPanelOpen = openMapMenu === 'window-panel' && activeMapEvent?.served !== false;
  // Read by the orphaned-focus effect above, which is declared before this file's early return.
  drilldownOpenRef.current = windowPanelOpen;
  const {
    panelPoints, selectedCard, regionOnlyPick, bestBetShown,
  } = buildSelectedWindow({
    windowPanelOpen, activeMapEvent, heat, windowCardsByKey, bestBetKey,
  });
  // The warning, Best bet and drilldown closes and opens (`utils/mapDialogActions.js`): plain functions, new on every
  // render.
  const {
    closeWarning, closeBestBet, toggleBestBet, openDrilldown, closeDrilldown,
  } = buildDialogActions({
    warningOpenerRef, bestBetOpenerRef, setOpenWarningId, setBestBetKey, setOpenMapMenu, selectedCard, setPanelRegion,
    setPanelReturnTo, winPillRef,
  });
  // What selects and deselects a place (`hooks/useMapSelection.js`): plain functions, new on every render.
  const selectionActions = mapSelectionActions({
    setTappedMark, tappedOverAskNonceRef, lastAskNonceRef, selectedLocationName, setSelectedLocationName,
    placeOpenerRef, mapPaneRef, placeSlot, setOpenMapMenu, selectionFocusTarget,
  });
  const {
    selectMapLocation, clearSelectionKeepingFocus, backToAsk, handlePeekPress,
  } = selectionActions;
  const { mapListSpotCount, pressMapList } = buildMapList({
    heatOffered, heatArea, heat, typeFiltered, focusLensNames, darkSkyFilter, effectiveDriveTimeFilter, driveMinutesFor,
    selectedCard, minStars, onOpenList, mapPaneRef, warnApplies, warnCoverage, selectMapLocation, askPlaceName,
    isMobile, setOpenMapMenu, setOpenWarningId, setBestBetKey,
  });

  const { panelRows, jumpMenuRows, panelRegionRow } = buildWindowRows({
    regionVerdictIndex, activeMapEvent, regionsInScope, activeDriveMap, regionPicks, verdictScopePool, activeStates,
    windowPanelOpen, panelPoints, openMapMenu, heat, panelRegion,
  });

  const {
    noPicks, unscoredLineShown, unscoredLineText, noForecastLineShown,
  } = buildUnscoredStates({
    shaped, heat, windowUnscored, fillerHasRatings, eventType, isAstroMode, activeMapEvent, ratingRetrying,
    standGround,
  });
  const {
    noSolarEvent, hideDayCard, hidesOnlyForecast,
  } = buildHidesOnlyStates({
    mapEvents, selectedLoc, locations,
  });

  const {
    placePanelAny, stackNode, placePanelOpen, placeWouldStack, panelWouldDock, askPanelRoom,
  } = buildPlacePlacement({
    isMobile, selectedLoc, activeMapEvent, hideDayCard, placeBeside, mapScreen, panelShown, placeSlot, planHandoff,
    arrivalSpentNonce: arrivalSpentNonceRef, windowCardsByKey, locations, selectedLocationName,
  });

  const {
    jumpRows,
  } = buildRegionJumpRows({
    activeMapEvent, astroConditionsByDate, auroraNightRows, heat, regionBestIndex, activeDriveMap, jumpMenuRows,
  });
  // What the door narrowed the map by, in words, with the one Clear that lifts it (`buildDoorLens`).
  const { doorLens, doorLensStanding, liftDoorLens } = buildDoorLens({
    planDoor, dropPlanDoor, filters, clearDoorLens,
    drive: { effectiveDriveTimeFilter, setDriveTimeFilter },
    scope: { jumpFitOverride, resetToMyArea },
    spots: { focusLensNames, findAreaShown, visibleLocations, locations, getRatingForLocation },
    focus: { mapScreen, mapPaneRef },
  });
  // The Filters count and the popover's "Clear all" (`utils/mapFilterSummary.js`).
  const { filterActiveCountWithDoor, clearAllMapFilters } = buildFilterSummary({
    minStars, activeTypeFilters, effectiveDriveTimeFilter, darkSkyFilter, doorLens, doorLensStanding,
    setActiveTypeFilters, resetMinStars: filters.resetMinStars, setDriveTimeFilter, setDarkSkyFilter,
    endDoorFilterLens, liftDoorLens,
  });

  /** The visible selected chip, label or badges alone, or null. */
  function selectionFocusTarget() {
    // Only a VISIBLE match: a label the placer has hidden (`display: none`, or still off-screen
    // measuring) is not focusable, and focusing it would drop focus to <body>.
    const origin = [...(mapPaneRef.current?.querySelectorAll(
      '[data-testid="map-label-chip"][data-selected="true"], [data-testid="map-label-stood"][data-selected="true"], [data-testid="map-topic-alone"][data-selected="true"]',
    ) ?? [])].find((el) => el.style.display !== 'none' && el.style.visibility !== 'hidden');
    return origin instanceof HTMLElement && origin.isConnected ? origin : null;
  }

  /**
   * The peek sheet's own open section — a VALUE of `openMapMenu`, not a second piece of state
   * (map-mobile-sheet-plan.md §5 D-1). `'peek:win' | 'peek:tide' | 'peek:lay'` strip down to
   * `'win' | 'tide' | 'lay'` for `MapPeekSheet`'s own prop; every other `openMapMenu` value (the
   * desktop dropdown, `'jump'`, `'filters'`, `'legend'`, `'window-panel'`) reads as collapsed here,
   * which is exactly the exclusivity rule §1 #9 draws attention to. Phone only — desktop never sets
   * a `'peek:'` value at all, so this is always null there regardless of the `isMobile` guard.
   */
  const sheetSection = isMobile && typeof openMapMenu === 'string' && openMapMenu.startsWith('peek:')
    && openMapMenu !== 'peek:ask'
    ? openMapMenu.slice(5)
    : null;

  // ── The Ask button and body of the sheet (F4, plan §2.7's phone paragraph; C2 moved Ask into the row) ──
  // Three facts, one derivation (`utils/askPeek.js`): is the Ask section EXPANDED (a value of
  // `openMapMenu`, D-1's one gate), is another section open, and is an answer SETTLED (Ask's state).
  // "Minimised" is no flag: it is a settled answer with nothing open. The button exists only on a phone,
  // and while Ask is offered.
  const askMode = askPeekMode({
    offered: askRowOn,
    expanded: askRowOn && openMapMenu === 'peek:ask',
    section: sheetSection,
    phase: askPhase,
  });
  /** What the sheet RESTS at — `--psh`, the place sheet's floor and the chrome's. See `peekRestingHeight`. */
  const peekResting = isMobile ? peekRestingHeight() : null;
  /** What the sheet is heading for — the camera's inset, and the label placer's obstacle. */
  const peekTarget = peekTargetHeight(askMode, sheetSection != null);

  // What the phone's sheets cover, for Ask's camera (`utils/mapAsk.js`).
  const askInset = askInsetFor({ isMobile, askActive, peekTarget });
  const askPlaceCover = askPlaceCoverFor({ isMobile, selectedLocationName, placeSheetHeight, peekResting });

  // The Ask camera's stamp and a pick's press (`hooks/useMapAsk.js`): plain functions, new on every render.
  const { stampAskMove, handleSelectAskPick } = mapAskHandlers({
    askMayOpenPlace, onSelectAskPick, askPicks, locations, selectedLocationName, setSelectedLocationName,
    setOpenMapMenu, stepPlaceRef, placeOpenerRef, askMoveClockRef,
  });

  const panelPickNav = panelPickNavFor({
    placePanelAny, dockPickOn, askPicks, locations, selectedLocationName, askSelectedRank,
    onStep: (rank) => handleSelectAskPick(rank, { step: true }),
  });

  /**
   * The Layers Tide segment's press handler (map-mobile-sheet-plan.md §3 M5 task 4) — the segment
   * moves at once (`saveTideMode` sets `mapTideMode` synchronously before its own save resolves,
   * `useReaderSettings.js`'s own doc), and this only has to react to the OUTCOME: clear a standing
   * failure message on a save that succeeds or is itself superseded/ended by a newer press, or show
   * one when this reader's own choice comes back `'failed'` (the hook has already reverted the
   * shown/stored mode to its last-persisted baseline by the time the promise settles).
   */
  function handleTideModePress(mode) {
    // A locked (LITE) reader never writes the tide mode: the segment is disabled, and this is the belt.
    if (!saveTideMode || tideLocked) return;
    // Clear a standing failure message the instant a fresh press is made — a reader retrying should
    // not keep reading the previous attempt's outcome while this one is still in flight.
    setTideModeSaveFailed(false);
    saveTideMode(mode).then((outcome) => {
      setTideModeSaveFailed(outcome === 'failed');
    });
  }

  /**
   * The Tide section's close-and-rescue gate, freshly written every render (map-mobile-sheet-
   * plan.md §3 M3 task 4, reused UNCHANGED here per §3 M5 task 2 — only the gate's SOURCE changed,
   * `tideStripModel.visible` → `tideCuesOn`). The `‹ ›` steppers can land the pill on a night row, a
   * solar window with no coastal spot in the padded viewport, a Poor window in Auto, or an
   * Off/mode change while `'peek:tide'` is open; the Tide button that opened it is gated on the
   * SAME test, so it unmounts on the very render this value also goes stale — an open body with
   * nothing left to have opened it. The actual close-and-rescue EFFECT lives next to
   * `tideCloseGateRef`'s own declaration, ahead of this component's early return (that comment
   * explains why, and `tideButtonHadFocusRef`'s own doc explains why focus itself is tracked
   * separately, by DOM events, rather than here); this plain assignment is the hand-off, never a
   * hook itself, so it is exactly as safe to place after the early return as any other derived
   * `const`.
   */
  tideCloseGateRef.current = {
    active: isMobile && sheetSection === 'tide',
    tideVisible: tidePeekShown,
  };

  const regionsJumpProps = buildRegionsJumpProps({
    openMapMenu, setOpenMapMenu, jumpRows, jumpToRegion, applyAreaLens, findAreaShown, jumpFitOverride, jumpResetLabel,
    clearRegionJump,
  });
  const filtersPopoverProps = buildFiltersPopoverProps({
    openMapMenu, setOpenMapMenu, minStars, handleMinStarsClick: filters.setMinStarsPersisted, activeTypeFilters,
    toggleTypeFilter, seasonalFeatures,
    role, driveLocked, driveTier, driveTierMeasured, setDriveTimeFilter, darkSkyFilter, toggleDarkSky, heat, heatArea,
    resetToMyArea, setJumpFitOverride, dropRegionJump, setPicksView, setHeatArea, bumpHeatFit, picksSegment, picksView,
    isAuroraMode, isAstroMode, showStandDown, toggleShowStandDown: filters.toggleShowStandDown, hasStandDown,
    showUnrated, toggleShowUnrated: filters.toggleShowUnrated,
    hasUnrated, filterActiveCountWithDoor, isMobile, doorLens, scopedOwnCount, scopeOwnCount, clearAllMapFilters,
  });
  const windowControlProps = buildWindowControlProps({
    shaped, auroraAlertNight, auroraAlertLevel, mapEvents, activeEvIndex, selectEvRow, openMapMenu, setOpenMapMenu,
    evVerdicts, heatArea, heat, activeMapEvent, openDrilldown, winPillRef, stepControlRef, startOlderLoad,
    ratedCounts, mapTodayStr, thinCounts, betterNext, isMobile, auroraDoor, handlePeekPress, sheetSection,
  });

  // The Escape ladder and the pane's key handler (`utils/mapEscapeLadder.js`): plain functions, new on every render.
  const { closeInnerLayer, handleMapPaneKeyDown } = buildEscapeLadder({
    panelRegionRow, setPanelReturnTo, setPanelRegion, warningShown, closeWarning, bestBetShown, closeBestBet,
    openMapMenu, setOpenMapMenu, returnTideUpsellFocus, mapPaneRef, selectedLocationName, setSelectedLocationName,
    arrivalOpenNameRef, placeOpenerRef, clearSelectionKeepingFocus, spendTopicDoor, selectedTopicTypes, topicSel,
    lensWarning, clearWarnLens,
  });
  escapeCloseRef.current = closeInnerLayer;
  const legendCountsProps = buildLegendCountsProps({
    activeMapEvent, bigSeasChips, filterActiveCountWithDoor, noPicks, scopedOwnCount, scopeOwnCount, scopedRatedCount,
    standFooterCount, countsSecondLine,
  });
  // What each child of the screen is handed, one builder each beside the component it feeds (`components/map/`).
  const canvasProps = buildMapCanvasProps({
    field, night, marks, ratings, camera, frame, tideUpsell, selectionActions, isAuroraMode, isAstroMode, isMobile,
    askActive, panelShown, placePanelOpen, homeGeo, ringsEnabled, zoom, jumpFitOverride, keepViewMark,
    tideUpsellMoveClocks, heat, planHandoff, tappedMark, bounds, activeWindowTier, mapReachMeasured,
    selectedLocationName, onSelectAskPick, handleSelectAskPick, mapEventLabel, bigSeasChips, chromeTlNonce,
    chromeBlNonce, placeShiftNonce, openMapMenu, regionPickCounts, warnCovered, warnRegionLines, peekTarget,
    paneVisible, askAnswerId, askPickSpots, askSelection, askInset, askPlaceCover, stampAskMove, panelWouldDock,
    askPanelRoom, mapScreen, setZoom, homeCoords, origin, resetToMyArea, onOpenSettings, handleTideBounds,
    sheetSection, askMode, askPhase, setOpenMapMenu, askMoveClockRef, setSelectedLocationName, resizeNonce,
    selectedLoc, activeMapEvent, hideDayCard, sunriseAzimuth, sunsetAzimuth, eventType,
    card: buildPlaceCardProps({
      night, storedAuroraResults, ratings, reach, camera, selectionActions, seasChips, marks, isAuroraMode,
      mapPaneRef, selectedCard, scoreIndex, slotIndex, scoresKnown, shaped, heat, regionGlossIndex, outcomeRatings, role,
      mapEvents,
      astroConditionsByDate, auroraNightRows, pendingNightRowIds, setPlaceSheetHeight, travelRanges, date,
      selectEvRow, stackNode, panelPickNav,
    }),
  });
  const topLeftProps = buildTopLeftChromeProps({
    chromeTlRef, isMobile, skyChips, mapScreen, windowControlProps, canLoadOlder, olderDayNames, regionOnlyPick,
    bestBetShown, toggleBestBet, openMapMenu, setOpenMapMenu, headerLight, topicGrid, bigSeas, activeMapEvent,
    mapEvents, selectEvFromPulldown, pulldownHwTicks, selectHwFromPulldown, activeMapEventId, locations, slotIndex,
    scoreIndex, openWarningId, selectedLoc, toggleWarning, pickOutWarning, warnFilter, warnHiddenById,
    toggleWarnLens, lensWarning, warnStripRef, warnApplies, warnHidden, mapWarningsApply, mapWarnings, mapServed,
    clearWarnLens, findAreaShown, setFocusLensNames, setFindAreaLens, findNoteShown, mapPaneRef, setFindNote,
  });
  // Built only where the toolbar is drawn: the phone has none.
  const toolbarProps = isMobile ? null : buildMapToolbarProps({
    topicChipProps, regionsJumpProps, filtersPopoverProps, onOpenList, activeMapEvent, selectedCard, pressMapList,
    tideStrip, tideLocked, tideUpsell, tideUpsellAnchors, selectEvRow,
  });
  const phonePeekProps = isMobile ? buildPhonePeekProps({
    regionsJumpProps, filtersPopoverProps, layersPeekBtnRef, askDoorRef, askButtonRef, windowsPeekBtnRef,
    tidePeekBtnRef, mapPaneRef, sheetSection, askMode, openMapMenu, setOpenMapMenu, handlePeekPress, activeMapEvent,
    askRowOn, askSeenError, setAskSeenError, handleSelectAskPick, locations, askPlaceName, onOpenSettings,
    setSelectedLocationName, tidePeekShown, tidePulse, clearTidePulse, handleTideButtonFocus, handleTideButtonBlur,
    tideStrip, tideLocked, selectEvRow, mapTideMode, handleTideModePress, peekOtherWindow, peekOtherWindowVerdict,
    shaped, night, nextTwo, noSolarEvent, mapEvents, evVerdicts, openDrilldown, onOpenList, selectedCard,
    mapListSpotCount, pressMapList, canLoadOlder, olderDayNames, loadOlderFromPeek, ratedCounts, auroraDoor,
    filterActiveCountWithDoor, field, unscoredLineShown, unscoredLineText, bigSeasShown, legendPicks, isAuroraMode,
    isAstroMode,
  }) : null;
  const bottomLeftProps = buildBottomLeftChromeProps({
    isMobile, chromeBlRef, mapPaneRef, field, skyChips, night, selectedLoc, openMapMenu, setOpenMapMenu,
    ringsEnabled, toggleRings, hasHomeCoords, mapReachMeasured, isAuroraMode, isAstroMode, bigSeasShown,
    legendPicks, unscoredLineShown, unscoredLineText, legendCountsProps,
  });
  /* eslint-enable react-hooks/refs */
  return (
    // The pane root is a programmatic-only focus target (`tabIndex -1`) that hears Escape from
    // anything inside it, so it is not an interactive control in its own right.
    // eslint-disable-next-line jsx-a11y/no-static-element-interactions
    <div
      ref={mapPaneRef}
      // ⚠️ `wf-map-tab` IS NO LONGER A PURE CSS HOOK, and this comment said it was until the §4 #37
      // fix. It is `MAP_PANE_SELECTOR` (`utils/mapForeignModal.js`): every Escape rule on this tab,
      // and `useOutsideDismiss`, resolve this pane by `closest('.wf-map-tab')` from their own root.
      // Moving the class to an inner wrapper for a CSS reason — which the paragraph below actively
      // invites — makes `closest` return null in all of them, and their fallback is to stand down
      // for ANY modal anywhere: the one state where the pane and panel handlers disagree.
      // `mapForeignModal.test.js` pins the class ONTO THIS ELEMENT, not merely the constant's value.
      // Its original job stands too — the phone media
      // query needs to hide Leaflet's OWN zoom control (a real `.leaflet-control-zoom` DOM node
      // this component never renders itself, so there is no React-owned element to gate).
      className="flex flex-col flex-1 min-h-0 wf-map-tab"
      // While a hot topic is selected the ordinary name chips step back (index.css).
      data-topic-selected={topicMarksDrawn ? 'true' : undefined}
      // The phone's topic column is showing: the top-left chrome gives up its right 52px (index.css).
      data-topic-column={topicColumnShown ? 'true' : undefined}
      // A Met Office warning's places are picked out: every chip outside it fades (index.css, the warning lens).
      data-warn-lens={warnCovered ? 'true' : undefined}
      // The docked place panel is open: index.css moves the right-hand controls by `--wf-place-w` while it is.
      // An aurora window is a night island on a light page: index.css gives the map's panes the dark tokens while this is set.
      data-map-surface={isAuroraMode ? 'night' : undefined}
      data-place-panel={placePanelOpen ? 'open' : undefined}
      // Too little clear map beside the panel for the legend bar and the scored toast together: the toast stands down (index.css).
      data-place-narrow={placePanelOpen && paneWidth > 0 && placePanelNarrow(paneWidth) ? 'true' : undefined}
      // It exists so a test can pin that `MAP_PANE_SELECTOR`'s class sits on THIS element, the one
      // carrying `mapPaneRef` and the pane's key handler, rather than merely existing somewhere in
      // the tree.
      data-testid="wf-map-pane"
      // The peek sheet's RESTING height, published for everything that clears it (`index.css`'s
      // lifted stack, the Leaflet corner's padding, the place sheet's `bottom`) and for the sheet's pan, which reads
      // it off this element. 74 in every resting state (the minimised line included) since C2;
      // it was state-driven (74 / 126 / 112) while the Ask row stood above the buttons. Phone only — unset elsewhere, so desktop and tablet
      // see exactly the stylesheet's own value (none), as before.
      // Desktop and tablet publish the map room the docked place panel leaves (`--wf-room-w`), which bounds the toolbar's
      // dropdowns so none runs under the panel (index.css).
      style={isMobile ? { '--psh': `${peekResting}px` } : toolbarRoomStyle(paneWidth, placePanelOpen)}
      onKeyDown={handleMapPaneKeyDown}
      // A programmatic-only focus target (never a tab stop): where focus goes when the callout's ✕ unmounts.
      tabIndex={-1}
    >
      {/* All-overcast message now shown inside AuroraBanner */}

      {/* Phone only: what a Plan door narrowed the field to, and the one control that lifts it, above the map frame and
          outside the Leaflet container as the lens note always was. Desktop and tablet state it in the Filters panel
          (Fell F5f) and count it on the badge; a silent narrowing is what the doors plan forbids on every width. */}
      {isMobile && doorLens && <MapLensLine text={doorLens.text} onClear={doorLens.onClear} />}

      {/* Map.
          It is `flex:1; min-height:0` rather than a pixel height (map-tab-v2-plan.md §3 P7): the
          pane fills whatever the shell's viewport-height chain gives it, and every chrome chip
          below (window control, filters, legend, counts) is absolutely positioned
          INSIDE this same `position:relative` box rather than occupying page-flow rows above it —
          which is what lets the map own the whole frame with no page scroll. */}
      <div
        data-testid="map-container"
        className="flex-1 min-h-0"
        style={{
          position: 'relative',
          zIndex: 0,
        }}
      >
        <MapSurfaceThemeContext.Provider value={mapSurfaceTheme}>
        <MapContainer
          /* The heat arm opens on the PLANNING AREA, not on every location the roster holds (§4.5).
             Framing the whole catalogue would open on a box wide enough to make the field a smudge
             and every marker a cluster, which is the overload the feature removes.

             Falls back to the default framing (the whole catalogue, 60px padding) when no box
             could be derived at all — no spots, a failed scores fetch, a briefing that has not
             landed. ⚠️ NOT when there is no home: with no postcode `planningArea` treats every
             unmeasured region as in-area, so the box is the catalogue's own, padded 0.12° and at
             28px rather than the 60px default. That is a deliberate difference from the fallback,
             not a fallback itself, and it is written down because the first cut's comment claimed
             the opposite.

             Gated on `heat.enabled` rather than on `heatOffered` (since aurora heat A2 the two agree, but
             this is the construction-time read, so it names its own input): `MapContainer` reads `bounds` once at construction, so a tab that
             happened to mount in aurora mode would have taken the heat framing and kept it for the
             session. */
          bounds={openingBounds || bounds}
          boundsOptions={openingBounds ? { padding: [28, 28] } : { padding: [60, 60] }}
          style={{ height: '100%', width: '100%' }}
          zoomControl
          /* Fractional zoom (map-tab-v2-plan.md §3 P3) — without it, every zoom threshold this
             redesign added (the reference layer's 11.8, later phases' 11.5/11.2/10.6/10.4) becomes a
             whole-number step instead of a gradient. `zoomSnap` is a Leaflet map OPTION read once
             at `L.map()` construction.

             ⚠️ An explicit `0`, never `undefined`: Leaflet's `_limitZoom` reads `options.zoomSnap` as
             a bare truthy check, and `L.Util.setOptions` copies own keys even when their value is
             `undefined`, which would shadow the prototype's default of `1` as falsy. */
          zoomSnap={0}
        >
          <MapCanvasLayers {...canvasProps} />
        </MapContainer>
        </MapSurfaceThemeContext.Provider>

        {/* The status region and the Ask doors: `components/map/MapStatusAndDoors.jsx`. */}
        <MapStatusAndDoors
          status={{
            tideModeSaveFailed, paneVisible, ratingRetrying, unscoredLineShown, selectedLoc, activeMapEvent,
            getRatingForLocation, topicAnnounce,
          }}
          doors={{
            pickOn: dockPickOn,
            backOn: stackNode != null,
            placeOpen: placeWouldStack,
            onPick: handleSelectAskPick,
            onBack: backToAsk,
          }}
        />
        {/* ── Full-frame map chrome (map-tab-v2-plan.md §3 P7/P10/P11) ──
            Every corner is claimed exactly once, per the plan's z-ladder (index.css): chrome
            1100, menus 1500 (a menu must beat every other chip so its own dropdown/panel is
            never hidden under a sibling). Fell F5f: the toolbar (Regions, List, Tide, Filters) top-left, the first
            row of the top-left group (the window control rides in the view header); the legend bar bottom-left
            (P10 — it shares its corner with the LITE viewline-upsell chip, which stacks above it; its popover
            carries the counts); zoom and the scored-locations toast bottom-right. */}
        {/* The two centre-body empty-state pills: `components/map/MapEmptyPills.jsx`. */}
        <MapEmptyPills
          noForecastLineShown={noForecastLineShown}
          hideDayCard={hideDayCard}
          hidesOnlyForecast={hidesOnlyForecast}
          heatOffered={heatOffered}
          placesCount={visibleLocations.length}
        />

        <MapTopLeftChrome
          {...topLeftProps}
          toolbar={isMobile ? null : <MapToolbar {...toolbarProps} />}
        />

      {/* The drilldown, at whichever of its two levels is in force (map-landing-plan.md §3 L5,
          L6) — a FRAME-level sibling of the chrome corners, at z-index 1150: above the chrome
          (1100) and everything nested in it, below the callout (1350).

          ⚠️ The panel was first mounted INSIDE `.wf-map-chrome-tl`, on the reasoning that the
          chrome is a stacking context so it would land above the 1050 card for free. True, and
          it cost two measured defects: that box is ~36px tall, so `max-height` had no
          percentage basis and fell back to `vh` — the VIEWPORT, taller than the frame by the
          whole masthead — so rows were clipped by `.wf-body--map`'s `overflow: hidden` with no
          scrollbar to reach them; and the bottom chrome (scored-legend chip,
          legend bar, phone bar — all 1100 and later in DOM order) painted straight over the
          last rows. Out here `100%` is the frame and 1150 beats the lot.
          */}
        <MapDrilldown
          activeMapEvent={activeMapEvent}
          windowPanelOpen={windowPanelOpen}
          bestBet={{ shown: bestBetShown, pick: regionOnlyPick, onClose: closeBestBet }}
          region={{
            row: panelRegionRow,
            points: panelPoints,
            driveMap: activeDriveMap,
            scoreIndex,
            tideIndex: mapTideIndex,
            glossIndex: regionGlossIndex,
            picks: regionPicks,
            doorFacts,
            winPillRef,
            onSetRegion: setPanelRegion,
            onSetReturnTo: setPanelReturnTo,
            onClose: closeDrilldown,
            onJumpToRegion: jumpToRegion,
            // A panel row: the drilldown closes first (it would cover the card), then the place is selected.
            onSelectLocation: (place) => {
              closeDrilldown();
              selectMapLocation(askPlaceName(place.id ?? null, place.name));
            },
          }}
          window={{
            rows: panelRows,
            verdicts: evVerdicts,
            regionPicks,
            scopeIsArea: heatArea && Boolean(heat?.hasHome),
            reachVerdictSource,
            focusRegion: panelReturnTo,
            onClose: closeDrilldown,
            onSetRegion: setPanelRegion,
          }}
        />

        {/* Phone only: the peek sheet and its two chip-hidden hosts mount from `components/map/MapPhonePeek.jsx`
            (code-quality-plan.md Phase 2f-6; the ⚠️ on why the hosts sit outside the peek body lives there). The
            section state, `handlePeekPress` and the Escape order stay here. */}
        {isMobile && <MapPhonePeek {...phonePeekProps} />}

        {/* The phone's topic column (Fell F5j T3): a FRAME-LEVEL sibling of the chrome groups, never inside
            `wf-map-chrome-tl` (on the phone that group is full width, and its warning rows reach the right edge). */}
        {isMobile && <MapTopicChips {...topicChipProps} layout="column" />}

        {/* Bottom-left chrome: `components/map/MapBottomLeftChrome.jsx`. Mounted unconditionally: it owns the
            tide strip's and the topic strip's session state and decides itself whether the corner is occupied. */}
        <MapBottomLeftChrome {...bottomLeftProps} />

        {/* The scored-locations toast and its phone fade: `components/map/MapScoredToast.jsx`. */}
        <MapScoredToast
          isMobile={isMobile}
          briefingScores={briefingScores}
          date={date}
          eventType={eventType}
          isAuroraMode={isAuroraMode}
          isAstroMode={isAstroMode}
          solarWindowOnScreen={solarWindowOnScreen}
        />

        {/* The counts moved into the legend popover's footer (Fell F5f). The phone has no popover, so it keeps the
            count in the accessibility tree as a visually hidden line, as its clipped footer always did. */}
        {isMobile && heatOffered && <MapLegendCounts srOnly {...legendCountsProps} />}

        {/* ⚠️ The phone MapTideStrip mount that used to live here (tide-window-plan.md §3 T7)
            is RETIRED (map-mobile-sheet-plan.md §3 M3 task 5) — its content is now the peek
            sheet's Tide section (`MapPeekTideSection`, mounted above inside `MapPeekSheet`'s
            `tideBody`); the desktop mount below is the only `MapTideStrip` caller left. */}
      </div>
    </div>
  );
}

MapView.propTypes = mapViewPropTypes;

export default React.memo(MapView);
