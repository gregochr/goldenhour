import React, { useState, useRef } from 'react';

import { MapContainer } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import { useAuth } from '../context/AuthContext.jsx';
import { useIsMobile } from '../hooks/useIsMobile.js';
import { rampFor } from '../utils/scoreRamp.js';
import { paletteFor } from '../utils/palette.js';
import { useTheme } from '../hooks/useTheme.js';
import { MapSurfaceThemeContext } from '../hooks/useMapSurfaceTheme.js';

import MapTopLeftChrome from './map/MapTopLeftChrome.jsx';
import MapPhonePeek from './map/MapPhonePeek.jsx';
import MapCanvasLayers from './map/MapCanvasLayers.jsx';
import { useChromeTlHeight } from '../hooks/useChromeTlHeight.js';
import { useChromeBlHeight } from '../hooks/useChromeBlHeight.js';
import MapStatusAndDoors from './map/MapStatusAndDoors.jsx';
import { useMapScreen } from '../context/MapScreenContext.jsx';
import { useAskPlaceSlot } from '../context/AskPlaceSlotContext.jsx';
import usePlaceBesideAsk from '../hooks/usePlaceBesideAsk.js';
import MapLensLine from './map/MapLensLine.jsx';
import MapLegendCounts from './map/MapLegendCounts.jsx';
import MapScoredToast from './map/MapScoredToast.jsx';
import MapBottomLeftChrome from './map/MapBottomLeftChrome.jsx';

import MapTopicChips from './map/MapTopicChips.jsx';
import MapEmptyPills from './map/MapEmptyPills.jsx';

import { placePanelNarrow } from '../utils/mapCallout.js';

import { stripModel, siblingEventTime } from '../utils/mapTideFit.js';
import MapDrilldown from './map/MapDrilldown.jsx';
import { DEFAULT_MIN_STARS } from '../hooks/useMapFilters.js';
import { useMapMeasurements } from '../hooks/useMapMeasurements.js';

import { toolbarRoomStyle } from '../utils/mapViewHelpers.js';
import { buildUnscoredStates, buildHidesOnlyStates } from '../utils/mapEmptyStates.js';
import { buildPlacePlacement } from '../utils/mapPlacePlacement.js';
import { buildRegionJumpRows } from '../utils/mapJumpRows.js';
import { buildMarkerGeometry, buildLegendCountsProps } from '../utils/mapScopeCounts.js';
import { buildSelectedWindow, buildWindowRows } from '../utils/mapWindowPanel.js';
import { buildMapList } from '../utils/mapList.js';
import { useMapHeader } from '../hooks/useMapHeader.js';
import { useMapViewDoors } from '../hooks/useMapViewDoors.js';
import { buildRegionsJumpProps, buildFiltersPopoverProps, buildWindowControlProps } from '../utils/mapBarProps.js';
import { mapViewPropTypes } from './MapView.propTypes.js';
import { useMapWindowState } from '../hooks/mapShape/useMapWindowState.jsx';
import { useMapReach } from '../hooks/mapShape/useMapReach.jsx';
import { usePlanDoorState } from '../hooks/mapShape/usePlanDoorState.jsx';
import { useMapScope } from '../hooks/mapShape/useMapScope.jsx';
import { useMapMenuState } from '../hooks/mapShape/useMapMenuState.jsx';
import { useMapAskRefs } from '../hooks/mapShape/useMapAskRefs.jsx';
import { useMapDialogs } from '../hooks/mapShape/useMapDialogs.jsx';
import { useTideBounds } from '../hooks/mapShape/useTideBounds.jsx';
import { useMapClockState } from '../hooks/mapShape/useMapClockState.jsx';
import { useMapNight } from '../hooks/mapShape/useMapNight.jsx';
import { useMapJumps } from '../hooks/mapShape/useMapJumps.jsx';
import { useMapAutoEvent } from '../hooks/mapShape/useMapAutoEvent.jsx';
import { usePlanDoor } from '../hooks/mapShape/usePlanDoor.jsx';
import { useSheetReleases } from '../hooks/mapShape/useSheetReleases.jsx';
import { useMapDates } from '../hooks/mapShape/useMapDates.jsx';
import { useMapRowWriters } from '../hooks/mapShape/useMapRowWriters.jsx';
import { useMapNightRuns } from '../hooks/mapShape/useMapNightRuns.jsx';
import { useMapField } from '../hooks/mapShape/useMapField.jsx';
import { useAuroraJump } from '../hooks/mapShape/useAuroraJump.jsx';
import { useMapRatings } from '../hooks/mapShape/useMapRatings.jsx';
import { useMapNightRows } from '../hooks/mapShape/useMapNightRows.jsx';
import { useMapClock } from '../hooks/mapShape/useMapClock.jsx';
import { useMapWindowEvents } from '../hooks/mapShape/useMapWindowEvents.jsx';
import { useWarningState } from '../hooks/mapShape/useWarningState.jsx';
import { useBestBetArrival } from '../hooks/mapShape/useBestBetArrival.jsx';
import { useMapSelection } from '../hooks/mapShape/useMapSelection.jsx';
import { useWarningLens } from '../hooks/mapShape/useWarningLens.jsx';
import { useLiveNight } from '../hooks/mapShape/useLiveNight.jsx';
import { useMapAsk } from '../hooks/mapShape/useMapAsk.jsx';
import { useMapFind } from '../hooks/mapShape/useMapFind.jsx';
import { useNightDoor } from '../hooks/mapShape/useNightDoor.jsx';
import { useOlderDayLanding } from '../hooks/mapShape/useOlderDayLanding.jsx';
import { useTideCues } from '../hooks/mapShape/useTideCues.jsx';
import { useTideUpsell } from '../hooks/mapShape/useTideUpsell.jsx';
import { useMapSpots } from '../hooks/mapShape/useMapSpots.jsx';
import { useMapBigSeas } from '../hooks/mapShape/useMapBigSeas.jsx';
import { useMapTopicData } from '../hooks/mapShape/useMapTopicData.jsx';
import { useSelectEvRow } from '../hooks/mapShape/useSelectEvRow.jsx';
import { useMapTopics } from '../hooks/mapShape/useMapTopics.jsx';
import { useHighWaterExpiry } from '../hooks/mapShape/useHighWaterExpiry.jsx';
import { useTopicMarks } from '../hooks/mapShape/useTopicMarks.jsx';
import { useLegendRelease } from '../hooks/mapShape/useLegendRelease.jsx';
import { buildDoorLensState } from '../utils/mapShape/buildDoorLensState.jsx';
import { buildMapPresses } from '../utils/mapShape/buildMapPresses.jsx';
import { buildAskPanelState } from '../utils/mapShape/buildAskPanelState.jsx';
import { buildMapKeys } from '../utils/mapShape/buildMapKeys.jsx';
import { buildClearFilters } from '../utils/mapShape/buildClearFilters.jsx';
import { buildOverlayClosers } from '../utils/mapShape/buildOverlayClosers.jsx';
import { withMapDefaults } from '../utils/mapShape/withMapDefaults.js';
import { buildMapCanvasLayersProps } from './map/shape/buildMapCanvasLayersProps.jsx';
import { buildMapStatusAndDoorsProps } from './map/shape/buildMapStatusAndDoorsProps.jsx';
import { buildMapEmptyPillsProps } from './map/shape/buildMapEmptyPillsProps.jsx';
import { buildMapTopLeftChromeProps } from './map/shape/buildMapTopLeftChromeProps.jsx';
import { buildMapDrilldownProps } from './map/shape/buildMapDrilldownProps.jsx';
import { buildMapPhonePeekProps } from './map/shape/buildMapPhonePeekProps.jsx';
import { buildMapBottomLeftChromeProps } from './map/shape/buildMapBottomLeftChromeProps.jsx';
import { buildMapScoredToastProps } from './map/shape/buildMapScoredToastProps.jsx';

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
 *   `mapReachMeasured` — see `driveMinutesFor`'s own doc block for the full unification. Deliberately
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
function MapView(rawProps) {
  const props = withMapDefaults(rawProps);
  const {
    locations, date, seasonalFeatures, homeCoords, origin, heat, scoreIndex, regionBestIndex,
    regionVerdictIndex, tideAlignmentIndex, reachById, planHandoff, askWindow, askOffered, tideLocked,
    driveLocked, panelShown, ratedCounts, canLoadOlder, windowCardsByKey, onOpenList,
  } = props;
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
  /**
   * This pane's own root, read by {@link handleMapPaneKeyDown} alone — see that function's ⚠️ for
   * why "is the open modal one of MINE" has to be answered by containment rather than by a flag.
   */
  const mapPaneRef = useRef(null);
  const hasPane = Boolean(date) && locations.length > 0;
  const mapMeasurementsOut = useMapMeasurements({ mapPaneRef, hasPane });
  const { placeSheetHeight, paneWidth } = mapMeasurementsOut;
  const placeBeside = usePlaceBesideAsk(placeSlot?.band ?? null, paneWidth);

  const menusOut = useMapMenuState();
  const { bestBetKey, openMapMenu, setBestBetKey, setOpenMapMenu, setOpenWarningId } = menusOut;

  const askRefsOut = useMapAskRefs({ scopeOut });
  

  const dialogsOut = useMapDialogs({ mapPaneRef, menusOut });
  const { drilldownOpenRef, panelRegion, tideCloseGateRef, winPillRef } = dialogsOut;

  const bounds_Out = useTideBounds();
  

  const clockStateOut = useMapClockState();

  const jumpsOut = useMapJumps({ doorStateOut, menusOut, props, reachOut, scopeOut });
  const {
    endDoorFilterLens, handleMinStarsClick, jumpToRegion, resetToMyArea, toggleDarkSky, toggleShowStandDown,
    toggleShowUnrated, toggleTypeFilter,
  } = jumpsOut;

  const nightOut = useMapNight({ role, windowStateOut });
  const { auroraAlertLevel, auroraAlertNight } = nightOut;

  useMapAutoEvent({ nightOut, props, reachOut, windowStateOut });

  const datesOut = useMapDates({ nightOut, props, windowStateOut });
  const { mapTodayStr } = datesOut;
  /**
   * The last door nonce whose arrival is SPENT (Fell F5g): the best bet opened, or the door named a place of its own, or
   * the reader chose something first. One chance per door.
   */
  /** The selection the last placeless door cleared, with that door's nonce. */
  const droppedSelection = useRef(null);

  usePlanDoor({
    datesOut, doorStateOut, droppedSelection, isMobile, jumpsOut, mapPaneRef, menusOut, placeSheetHeight, props,
    reachOut, scopeOut, selectedLocationName, setSelectedLocationName, windowStateOut,
  });

  useSheetReleases({ isMobile, menusOut, props, selectedLocationName });

  const rowWritersOut = useMapRowWriters({ datesOut, doorStateOut, nightOut, props, reachOut, windowStateOut });

  const nightRunsOut = useMapNightRuns({ datesOut, nightOut, windowStateOut });
  const { astroConditionsByDate } = nightRunsOut;

  const fieldOut = useMapField({
    datesOut, nightOut, nightRunsOut, props, ramp, reachOut, scopeOut, theme, windowStateOut, zoom,
  });
  const {
    activeStates, heatOffered, isAstroMode, isAuroraMode, mapSurfaceTheme, openingBounds, picksSegment, shaped,
    standGround, windowUnscored,
  } = fieldOut;

  useAuroraJump({ fieldOut, nightOut, props, windowStateOut });

  const ratingsOut = useMapRatings({
    datesOut, fieldOut, mapTideIndex, nightOut, nightRunsOut, props, reachOut, scopeOut, selectedLocationName,
    windowStateOut,
  });
  const {
    fillerHasRatings, hasStandDown, hasUnrated, ratingRetrying, regionsInScope, scopedOwnCount,
    scopedRatedCount, selectedLoc, typeFiltered, verdictScopePool,
  } = ratingsOut;

  const nightRowsOut = useMapNightRows({ nightOut, nightRunsOut, props, ratingsOut, reachOut, role, scopeOut });
  const { auroraNightRows } = nightRowsOut;

  useMapClock({ clockStateOut, props });

  const eventsOut = useMapWindowEvents({
    clockStateOut, datesOut, fieldOut, isMobile, nightOut, nightRowsOut, nightRunsOut, props, ratingsOut, role,
    windowStateOut, zoom,
  });
  const {
    activeEvIndex, activeMapEvent, auroraDoor, betterNext, evVerdicts, mapEvents, regionPicks, thinCounts,
  } = eventsOut;

  const warningsOut = useWarningState({ eventsOut, fieldOut, menusOut, props, ratingsOut });
  const { warnApplies, warnCoverage, warnCovered } = warningsOut;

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

  const tideCuesOut = useTideCues({ bounds_Out, eventsOut, isMobile, props, ratingsOut });
  const { tidePeekShown, tideViewBounds } = tideCuesOut;

  const upsellOut = useTideUpsell({
    askRefsOut, dialogsOut, eventsOut, isMobile, mapPaneRef, menusOut, props, selectedLocationName,
    setSelectedLocationName, tideCuesOut,
  });
  

  const spotsOut = useMapSpots({ bounds_Out, datesOut, fieldOut, props, ratingsOut, reachOut, tideCuesOut, windowStateOut });
  const { labelSpots } = spotsOut;

  const bigSeasOut = useMapBigSeas({ eventsOut, fieldOut, props, reachOut, spotsOut, zoom });
  const { askPickSpots, bigSeasChips } = bigSeasOut;

  const topicDataOut = useMapTopicData({ bigSeasOut, datesOut, eventsOut, nightOut, palette, props, scopeOut });
  

  const topicsOut = useMapTopics({
    clearedForRow, doorStateOut, eventsOut, pendingTopicAnnounce, props, ratingsOut, setTopicAnnounce,
    topicDataOut, upsellOut, windowStateOut,
  });

  const highWaterOut = useHighWaterExpiry({
    clockStateOut, datesOut, eventsOut, fieldOut, nightOut, pendingTopicAnnounce, props, setTopicAnnounce,
    topicAnnounce, topicsOut, windowStateOut,
  });

  const marksOut = useTopicMarks({
    askRefsOut, dialogsOut, doorStateOut, eventsOut, fieldOut, highWaterOut, isMobile, mapPaneRef, menusOut,
    pendingTopicAnnounce, props, ratingsOut, rowPickOut, spotsOut, tideCuesOut, topicDataOut, topicsOut,
    upsellOut, warningsOut,
  });
  const { topicChipProps, topicColumnShown, topicMarksDrawn } = marksOut;

  useLegendRelease({ mapPaneRef, marksOut, menusOut });

  /** The chosen pick, as the camera flies to it: `askWindow.nonce` is new on every choice. */
  const askSelectedSpot = askPickSpots.find((spot) => spot.askPick.selected) ?? null;
  const askSelection = askWindow && !askSuperseded && askSelectedSpot
    ? {
      lat: askSelectedSpot.lat,
      lng: askSelectedSpot.lng,
      nonce: askWindow.nonce,
      // A phone chip choice (the one that opens the pick's callout): the chip was on screen to be tapped,
      // so the camera stays where the reader has it — flying would only move a point already on screen.
      // `MapCallout`'s own one-shot pan keeps it above the place sheet, as for an ordinary chip.
      still: askWindow.callout === true && askMayOpenPlace,
    }
    : null;

  /**
   * The map "in force" for reach-MEASUREMENT purposes (D1, plan-to-map-doors-plan.md §3) — the
   * SAME precedence {@code driveMinutesFor} applies (`driveOverride` away,
   * `reachById` at home), computed once here and reused by `mapReachMeasured` below and by the
   * Regions menu's jump rows (`utils/mapJumpRows.js`), so there is exactly one place that
   * answers "which map is in force" (§1 #1 leak 1 — the jump list used to run its own second
   * precedence expression).
   */
  const activeDriveMap = driveOverride ?? reachById ?? null;

  /**
   * The ring labels' own {@code reachMeasured} — "a real drive time gated this screen's reach
   * lens" (§5.2), the same honesty rule the since-deleted {@code WindowRowFieldMap}'s ring labels apply.
   *
   * <p>⚠️ Read off the FULL {@code activeDriveMap} in force, never off {@code labelSpots} (map-tab-
   * v2-plan.md §3 P8 review, a confirmed finding): {@code labelSpots} is built from
   * {@code scopedVisibleLocations}, which the reader's own rating/subject/drive/dark-sky filters
   * narrow — so filtering away every measured location would flip this flag from true to false
   * while nothing about whether a drive time exists actually changed, and the ring label would
   * then silently swap from a duration back to a bare distance for a reason that has nothing to do
   * with reach honesty. "Was a drive time measured for this reader at all" is a fact about the
   * FETCH, not about which pins the filters currently allow through.
   *
   * <p><b>D1:</b> "the map in force has at least one finite `driveMinutes`", additionally gated on
   * `homeCoords` ONLY at home (the ring labels' own reason for the coordinate check — see
   * `hasHomeCoords` below). Under an away origin with a measured region-base matrix this must read
   * true even with no home postcode saved at all: the reader is planning from a base, not from
   * home, so a missing HOME coordinate says nothing about whether THIS screen's drives are
   * measured — the Filters popover's drive segment and the callout's duration wording must still
   * be offered.
   *
   * <p>Three "is home known" reads live within a few lines of each other and answer three DIFFERENT
   * questions on purpose — a future edit should reach for the right one rather than assume they are
   * interchangeable: the bare {@code Boolean(homeCoords)} here asks "is a postcode saved at all"
   * (short-circuited by `origin != null` first, so it only matters at home); `homeGeo` below is the
   * origin-GATED coordinate fed to the drawn geography; `hasHomeCoords` further down is a
   * shape-validity check on `homeGeo` specifically (`lat`/`lon` both present), for the Legend
   * toggle's presence and `CentreOnHomeControl`'s `actionable` reasoning it doc-mirrors.
   */
  const mapReachMeasured = Boolean(activeDriveMap)
    && Array.from(activeDriveMap.values()).some((entry) => Number.isFinite(entry?.driveMinutes))
    && (origin != null || Boolean(homeCoords));

  /**
   * The home-geography gate (D1, plan-to-map-doors-plan.md §3) — the HOME marker, the reach rings,
   * their labels and the legend's rings toggle draw ONLY at home. An away origin measures every
   * drive from its own base town, so a HOME dot and rings drawn round the reader's actual house
   * beside Keswick's drive times would be two origins' journeys on one screen — precisely what the
   * increment's origin rule forbids
   * (`docs/design/map-tab-v2/INCREMENT_plan_to_map_doors.md`: "origin changes every number").
   * The app has no coordinate to draw for an away base at all — `toOrigin` carries only
   * `{id, name, baseName}` (`utils/planOrigin.js`) — so "no marker" is the honest answer while
   * away, not a gap; O-D4 tracks adding one, for both tabs together, if base coordinates are ever
   * wired up.
   *
   * <p>{@code CentreOnHomeControl} deliberately keeps reading the RAW {@code homeCoords} prop, not
   * this — see its own doc block (O-D5): it ALSO takes `origin` directly (not `homeGeo`) so its ⌂
   * reads "Reset to My area" while away REGARDLESS of whether a postcode is saved, because its
   * action (`resetToMyArea`) already refits to the origin's own region rather than to literal home
   * and needs no home coordinate to do so.
   */
  const homeGeo = origin ? null : homeCoords;

  /**
   * Whether a real home COORDINATE exists FOR THIS SCREEN — the exact test `MapHeatLayer`'s
   * reach-ring paint and `MapLabels`' ring-label candidates both gate on (`homeGeo?.lat != null &&
   * homeGeo?.lon != null`), and what the Legend panel's rings toggle must gate its own PRESENCE on
   * too (adversarial review C4). Reads {@code homeGeo}, never the raw {@code homeCoords} prop
   * (D1) — so this is false under an away origin even when the reader HAS a saved postcode: the
   * marker and the rings are a home-ONLY feature, not a "postcode exists" one.
   * ⚠️ Deliberately NOT `heat?.hasHome` — that field answers a different question (the
   * roster/reach-matrix's own "is there a home for planning-area purposes" signal, which is what
   * `FiltersPopover`'s scope segment keys on) and can diverge from
   * whether a home COORDINATE itself has resolved — a toggle gated on the wrong one is exactly the
   * "control whose every press does nothing" the coherence rule elsewhere in this file already
   * bans, just for a different control.
   */
  const hasHomeCoords = homeGeo?.lat != null && homeGeo?.lon != null;

  if (!date || locations.length === 0) {
    return (
      <p className="text-ink-3 text-sm text-center py-8">
        No forecast data available.
      </p>
    );
  }

  const markerGeometryOut = buildMarkerGeometry({ locations, selectedLoc, date });
  const { bounds } = markerGeometryOut;

  // ── Map tab chrome: FiltersPopover + the legend popover's counts (map-tab-v2-plan.md §3 P7) ──
  // The popover's chip shows a COUNT, never a text summary, and the count deliberately EXCLUDES scope — switching "My area" ⇄
  // "Everywhere" reframes the camera rather than hiding anything the reader asked to see
  // (README §4: "N = count of active filters, scope not counted").
  //
  // ⚠️ Admin stand-down/unknown toggles get the EXACT SAME treatment as scope — present, sticky,
  // uncounted — adjudicated on review: they are debug LENSES that widen the pool back out to
  // triaged/unrated locations a reader's own filters already excluded, not filters a reader chose
  // to narrow anything by. Counting them would make "Filters (1)" mean "an admin is looking at
  // triage data" as often as it means "this reader narrowed something", and Clear all resetting
  // them would fight the exact debugging session they exist for. D-8 ("ride along" in an
  // admin-only row) describes where they LIVE in the popover, not how the count or Clear all
  // treat them.
  const filterActiveCount = (minStars !== DEFAULT_MIN_STARS ? 1 : 0)
    + activeTypeFilters.size
    + (effectiveDriveTimeFilter > 0 ? 1 : 0)
    + (darkSkyFilter ? 1 : 0);

  /**
   * The popover's "Clear all" — every READER filter, but never scope and never the admin
   * stand-down/unknown lenses (both excluded for the reason `filterActiveCount` states above).
   */
  function clearAllMapFilters() {
    setActiveTypeFilters(new Set());
    filters.resetMinStars();
    setDriveTimeFilter(0);
    setDarkSkyFilter(false);
    // "Clear all" leaves nothing of the reader's filters to hand back, and the door's own filter is
    // gone with them, so the door's filter lens ends here: a stale snapshot would otherwise be
    // unioned back in by the breadcrumb's `clear` or by the next door, resurrecting a filter the
    // reader explicitly cleared. The spot-set lens (`focusLensNames`) is the breadcrumb's, not a
    // reader filter, and stays.
    endDoorFilterLens();
    // A door's own narrowing (named spots, carried floor/reach/scope) is a filter the reader can see in the
    // badge, so "Clear all" lifts it too: a standing lens with nothing else set must not survive the button.
    if (doorLens) liftDoorLens();
  }

  const clearFiltersOut = buildClearFilters({ fieldOut, props, scopeOut });
  const {
  countsSecondLine, scopeOwnCount, standFooterCount,
} = clearFiltersOut;

  /**
   * The tide strip's own per-render model (tide-window-plan.md T6) — one call into the pure
   * {@code mapTideFit.stripModel}, built fresh every render like {@code mapEvents}/{@code
   * evVerdicts}/{@code nextTwo} above and for the identical reason: {@code mapEvents} is a new
   * array every render, so a {@code useMemo} listing it could never hit (T3's own documented tension
   * over the "two independent memos" split — inert until a measured cost says otherwise).
   *
   * <p>{@code labelSpots} is the same pool `MapLabels` draws from, so the strip's counts
   * can never disagree with a chip a reader is looking at. {@code tideViewBounds} is the TAB's own
   * Leaflet viewport (declared above).
   */
  const tideStripModel = stripModel({
    row: activeMapEvent,
    spots: labelSpots,
    bounds: tideViewBounds,
    evRows: mapEvents,
    evIndex: activeEvIndex,
    idx: mapTideIndex,
  });

  /**
   * The sunrise/sunset clock times the strip's chart labels — a lookup over the SAME EV list
   * (tide-window-plan.md T6, `mapTideFit.siblingEventTime`), never a client-side formula:
   * {@code BriefingWindowTide} states WHERE the sun rises/sets on the tide axis but not the clock
   * time itself, and the sibling SUNRISE/SUNSET row for this date already carries it, served.
   * Skipped entirely while the strip is not visible — there is nothing for either label to draw.
   */
  const tideStripSunriseTime = tideStripModel.visible
    ? siblingEventTime(mapEvents, activeMapEvent?.date, 'SUNRISE') : null;
  const tideStripSunsetTime = tideStripModel.visible
    ? siblingEventTime(mapEvents, activeMapEvent?.date, 'SUNSET') : null;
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
  const selectedWindowOut = buildSelectedWindow({
    windowPanelOpen, activeMapEvent, heat, windowCardsByKey, bestBetKey,
  });
  const { panelPoints, selectedCard, bestBetShown } = selectedWindowOut;

  const closersOut = buildOverlayClosers({ menusOut, selectedCard });
  
  const mapListOut = buildMapList({
    heatOffered, heatArea, heat, typeFiltered, focusLensNames, darkSkyFilter, effectiveDriveTimeFilter, driveMinutesFor,
    selectedCard, minStars, onOpenList, mapPaneRef, warnApplies, warnCoverage, selectMapLocation, askPlaceName,
    isMobile, setOpenMapMenu, setOpenWarningId, setBestBetKey,
  });
  

  const windowRowsOut = buildWindowRows({
    regionVerdictIndex, activeMapEvent, regionsInScope, activeDriveMap, regionPicks, verdictScopePool, activeStates,
    windowPanelOpen, panelPoints, openMapMenu, heat, panelRegion,
  });
  const { jumpMenuRows, panelRegionRow } = windowRowsOut;

  const unscoredStatesOut = buildUnscoredStates({
    shaped, heat, windowUnscored, fillerHasRatings, eventType, isAstroMode, activeMapEvent, ratingRetrying,
    standGround,
  });
  const { noPicks } = unscoredStatesOut;
  const hidesOnlyStatesOut = buildHidesOnlyStates({
    mapEvents, selectedLoc, locations,
  });
  const { hideDayCard } = hidesOnlyStatesOut;

  const placePlacementOut = buildPlacePlacement({
    isMobile, selectedLoc, activeMapEvent, hideDayCard, placeBeside, mapScreen, panelShown, placeSlot, planHandoff,
    arrivalSpentNonce, windowCardsByKey, locations, selectedLocationName,
  });
  const { placePanelAny, placePanelOpen } = placePlacementOut;

  const regionJumpRowsOut = buildRegionJumpRows({
    activeMapEvent, astroConditionsByDate, auroraNightRows, heat, regionBestIndex, activeDriveMap, jumpMenuRows,
  });
  const {
    jumpRows,
  } = regionJumpRowsOut;

  const doorLensStateOut = buildDoorLensState({
    doorStateOut, filterActiveCount, findOut, jumpsOut, mapPaneRef, mapScreen, props, ratingsOut, reachOut,
    scopeOut,
  });
  const {
  doorLens, filterActiveCountWithDoor, liftDoorLens,
} = doorLensStateOut;

  /**
   * What the reset row SAYS, and — separately — what its press DOES. ⚠️ **Two expressions on
   * purpose, and collapsing them onto one is a regression that has already been made once here.**
   *
   * <p>They share the `restoreArea ?? heatArea` core and differ only in their gate, because they
   * answer different questions. The LABEL asks "is there a narrowing area frame worth naming" —
   * `heat.hasHome`, which is exactly that (`WindowFirstMapPane`: a home or an origin, AND a frame
   * that is non-empty AND smaller than the catalogue). With no postcode `areaSpots` IS the whole
   * catalogue, so "My area" would name a filter that is not running; the row says Everywhere, which
   * is what the reader is looking at.
   *
   * <p>The PRESS asks a narrower question — "does the scope I would restore have a box to fit" —
   * and must NOT read `hasHome`. `heatArea` is not only a camera input, it is the tab's scope
   * state: gating the press on `hasHome` writes `false` for a no-postcode reader whose jump never
   * touched scope, and that write is **sticky** (the scope segment is withheld without a home,
   * `⌂` is inert without one and hidden on the phone, and a further jump-and-reset repeats it), so
   * the counts footer starts asserting *"Everywhere — including regions beyond your usual drive"*
   * to somebody with no measured drive at all — the reach-honesty rule CLAUDE.md states as "none
   * of them may say 'within reach' unless a drive time exists to have gated on". Found by
   * adversarial review, against the one-expression version.
   *
   * <p>`areaBounds` is the right gate for the press because it is null in precisely the case the
   * camera cannot honour — an away origin whose region contributes no heat spots leaves `areaSpots`
   * empty, so restoring that scope would promise a move to a box that does not exist. Everywhere is
   * the honest landing there, and the label already says so.
   */
  const jumpResetArea = Boolean(heat?.hasHome) && (jumpFitOverride?.restoreArea ?? heatArea);
  const jumpResetLabel = jumpResetArea ? (heat?.areaLabel || 'My area') : 'Everywhere';
  const jumpResetScope = Boolean(heat?.areaBounds) && (jumpFitOverride?.restoreArea ?? heatArea);

  const mapPressesOut = buildMapPresses({ dialogsOut, jumpResetScope, menusOut, props, scopeOut, spotsOut });
  const { clearRegionJump, openDrilldown } = mapPressesOut;

  const askPanelStateOut = buildAskPanelState({
    askMayOpenPlace, askRefsOut, askRowOn, bigSeasOut, dockPickOn, isMobile, menusOut, placeOpenerRef,
    placePanelAny, placeSheetHeight, props, selectedLocationName, selectionOut, setSelectedLocationName,
    stepPlaceRef,
  });
  const { handlePeekPress, peekResting, sheetSection } = askPanelStateOut;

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
    openMapMenu, setOpenMapMenu, minStars, handleMinStarsClick, activeTypeFilters, toggleTypeFilter, seasonalFeatures,
    role, driveLocked, driveTier, driveTierMeasured, setDriveTimeFilter, darkSkyFilter, toggleDarkSky, heat, heatArea,
    resetToMyArea, setJumpFitOverride, setPicksView, setHeatArea, bumpHeatFit, picksSegment, picksView,
    isAuroraMode, isAstroMode, showStandDown, toggleShowStandDown, hasStandDown, showUnrated, toggleShowUnrated,
    hasUnrated, filterActiveCountWithDoor, isMobile, doorLens, scopedOwnCount, scopeOwnCount, clearAllMapFilters,
  });
  const windowControlProps = buildWindowControlProps({
    shaped, auroraAlertNight, auroraAlertLevel, mapEvents, activeEvIndex, selectEvRow, openMapMenu, setOpenMapMenu,
    evVerdicts, heatArea, heat, activeMapEvent, openDrilldown, winPillRef, stepControlRef, startOlderLoad,
    ratedCounts, mapTodayStr, thinCounts, betterNext, isMobile, auroraDoor, handlePeekPress, sheetSection,
  });

  // The four older-day values (one object, shared with the peek sheet's Windows section in a later phase).
  const olderDay = {
    canLoad: canLoadOlder,
    label: olderDayLabel,
    emptyLabel: emptyOlderDayLabel,
    loadingLabel: olderDayLoadingLabel,
  };

  const mapKeysOut = buildMapKeys({
    arrivalOut, bestBetShown, closersOut, dialogsOut, doorStateOut, lensOut, mapPaneRef, marksOut, menusOut,
    panelRegionRow, placeOpenerRef, selectedLocationName, selectionOut, setSelectedLocationName, topicsOut,
    upsellOut, warningsOut,
  });
  const {
  closeInnerLayer, handleMapPaneKeyDown,
} = mapKeysOut;
  escapeCloseRef.current = closeInnerLayer;
  const legendCountsProps = buildLegendCountsProps({
    activeMapEvent, bigSeasChips, filterActiveCountWithDoor, noPicks, scopedOwnCount, scopeOwnCount, scopedRatedCount,
    standFooterCount, countsSecondLine,
  });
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
          <MapCanvasLayers
          {...buildMapCanvasLayersProps({
            askPanelStateOut, askRefsOut, askSelection, authOut, bigSeasOut, bounds_Out, chromeBlNonce, chromeTlNonce,
            eventsOut, fieldOut, hidesOnlyStatesOut, homeGeo, isMobile, jumpsOut, mapMeasurementsOut, mapPaneRef,
            mapReachMeasured, mapScreen, markerGeometryOut, marksOut, menusOut, nightOut, nightRowsOut, nightRunsOut,
            placePlacementOut, placeShiftNonce, props, ratingsOut, reachOut, rowPickOut, scopeOut,
            selectedLocationName, selectedWindowOut, selectionOut, setSelectedLocationName, setZoom, tideCuesOut,
            upsellOut, warningsOut, windowStateOut, zoom,
          })}
        />
        </MapContainer>
        </MapSurfaceThemeContext.Provider>

        {/* The status region and the Ask doors: `components/map/MapStatusAndDoors.jsx`. */}
        <MapStatusAndDoors
          {...buildMapStatusAndDoorsProps({
            askPanelStateOut, dockPickOn, eventsOut, placePlacementOut, props, ratingsOut, selectionOut, spotsOut,
            topicAnnounce, unscoredStatesOut,
          })}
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
          {...buildMapEmptyPillsProps({ fieldOut, hidesOnlyStatesOut, ratingsOut, unscoredStatesOut })}
        />

        <MapTopLeftChrome
          {...buildMapTopLeftChromeProps({
            askRefsOut, chromeTlRef, closersOut, eventsOut, filtersPopoverProps, findOut, isMobile, lensOut,
            mapHeaderOut, mapListOut, mapPaneRef, mapScreen, marksOut, menusOut, olderDay, props, ratingsOut, reachOut,
            regionsJumpProps, rowPickOut, selectedWindowOut, tideStripModel, tideStripSunriseTime, tideStripSunsetTime,
            topicDataOut, upsellOut, warningsOut, windowControlProps,
          })}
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
          {...buildMapDrilldownProps({
            activeDriveMap, closersOut, dialogsOut, eventsOut, jumpsOut, mapPressesOut, mapTideIndex, nightRowsOut,
            props, scopeOut, selectedWindowOut, selectionOut, windowPanelOpen, windowRowsOut,
          })}
        />

        {/* Phone only: the peek sheet and its two chip-hidden hosts mount from `components/map/MapPhonePeek.jsx`
            (code-quality-plan.md Phase 2f-6; the ⚠️ on why the hosts sit outside the peek body lives there). The
            section state, `handlePeekPress` and the Escape order stay here. */}
        {isMobile && (
          <MapPhonePeek
          {...buildMapPhonePeekProps({
            askPanelStateOut, askRefsOut, askRowOn, bigSeasOut, dialogsOut, doorLensStateOut, eventsOut, fieldOut,
            filtersPopoverProps, hidesOnlyStatesOut, mapListOut, mapPaneRef, mapPressesOut, menusOut, nightOut,
            olderDayLandingOut, props, regionsJumpProps, rowPickOut, selectedWindowOut, selectionOut,
            setSelectedLocationName, spotsOut, tideCuesOut, tideStripModel, tideStripSunriseTime, tideStripSunsetTime,
            unscoredStatesOut,
          })}
        />
        )}

        {/* The phone's topic column (Fell F5j T3): a FRAME-LEVEL sibling of the chrome groups, never inside
            `wf-map-chrome-tl` (on the phone that group is full width, and its warning rows reach the right edge). */}
        {isMobile && <MapTopicChips {...topicChipProps} layout="column" />}

        {/* Bottom-left chrome: `components/map/MapBottomLeftChrome.jsx`. Mounted unconditionally: it owns the
            tide strip's and the topic strip's session state and decides itself whether the corner is occupied. */}
        <MapBottomLeftChrome
          {...buildMapBottomLeftChromeProps({
            bigSeasOut, chromeBlRef, eventsOut, fieldOut, hasHomeCoords, isMobile, legendCountsProps,
            mapMeasurementsOut, mapPaneRef, mapReachMeasured, marksOut, menusOut, nightOut, ratingsOut,
            unscoredStatesOut,
          })}
        />

        {/* The scored-locations toast and its phone fade: `components/map/MapScoredToast.jsx`. */}
        <MapScoredToast
          {...buildMapScoredToastProps({ fieldOut, isMobile, props, ratingsOut, windowStateOut })}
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
