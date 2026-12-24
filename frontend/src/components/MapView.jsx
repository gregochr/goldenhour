import React from 'react';

import { MapContainer } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import { MapSurfaceThemeContext } from '../hooks/useMapSurfaceTheme.js';

import MapTopLeftChrome from './map/MapTopLeftChrome.jsx';
import MapPhonePeek from './map/MapPhonePeek.jsx';
import MapCanvasLayers from './map/MapCanvasLayers.jsx';
import MapStatusAndDoors from './map/MapStatusAndDoors.jsx';
import MapLensLine from './map/MapLensLine.jsx';
import MapLegendCounts from './map/MapLegendCounts.jsx';
import MapScoredToast from './map/MapScoredToast.jsx';
import MapBottomLeftChrome from './map/MapBottomLeftChrome.jsx';

import MapTopicChips from './map/MapTopicChips.jsx';
import MapEmptyPills from './map/MapEmptyPills.jsx';

import { placePanelNarrow } from '../utils/mapCallout.js';
import MapDrilldown from './map/MapDrilldown.jsx';
import { toolbarRoomStyle } from '../utils/mapViewHelpers.js';
import { mapViewPropTypes } from './MapView.propTypes.js';
import { withMapDefaults } from '../utils/mapShape/withMapDefaults.js';
import { buildMapCanvasLayersProps } from './map/shape/buildMapCanvasLayersProps.jsx';
import { buildMapStatusAndDoorsProps } from './map/shape/buildMapStatusAndDoorsProps.jsx';
import { buildMapEmptyPillsProps } from './map/shape/buildMapEmptyPillsProps.jsx';
import { buildMapTopLeftChromeProps } from './map/shape/buildMapTopLeftChromeProps.jsx';
import { buildMapDrilldownProps } from './map/shape/buildMapDrilldownProps.jsx';
import { buildMapPhonePeekProps } from './map/shape/buildMapPhonePeekProps.jsx';
import { buildMapBottomLeftChromeProps } from './map/shape/buildMapBottomLeftChromeProps.jsx';
import { buildMapScoredToastProps } from './map/shape/buildMapScoredToastProps.jsx';
import { useMapBase } from '../hooks/mapShapeB/useMapBase.jsx';
import { useMapFrame } from '../hooks/mapShapeB/useMapFrame.jsx';
import { useMapData } from '../hooks/mapShapeB/useMapData.jsx';
import { useMapPanels } from '../hooks/mapShapeB/useMapPanels.jsx';
import { useMapOverlays } from '../hooks/mapShapeB/useMapOverlays.jsx';
import { buildMapBelow } from '../utils/mapShapeB/buildMapBelow.jsx';
import { buildMapBelowBar } from '../utils/mapShapeB/buildMapBelowBar.jsx';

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
    locations, date,
  } = props;

  const baseOut = useMapBase({ props });
  const {
    authOut, chromeBlNonce, chromeBlRef, chromeTlNonce, chromeTlRef, isMobile, mapTideIndex, placeShiftNonce,
    reachOut, scopeOut, selectedLocationName, setSelectedLocationName, setZoom, topicAnnounce, windowStateOut,
    zoom,
  } = baseOut;

  const frameOut = useMapFrame({ baseOut, props });
  const {
    askRefsOut, bounds_Out, dialogsOut, drilldownOpenRef, jumpsOut, mapMeasurementsOut, mapPaneRef, menusOut,
    nightOut, paneWidth, tideCloseGateRef,
  } = frameOut;

  const dataOut = useMapData({ baseOut, frameOut, props });
  const {
    eventsOut, fieldOut, heatOffered, isAuroraMode, mapSurfaceTheme, nightRowsOut, nightRunsOut, openingBounds,
    ratingsOut, warnCovered, warningsOut,
  } = dataOut;

  const panelsOut = useMapPanels({ baseOut, dataOut, frameOut, props });
  const {
    askRowOn, dockPickOn, escapeCloseRef, findOut, lensOut, mapHeaderOut, mapScreen, olderDayLandingOut,
    rowPickOut, selectionOut,
  } = panelsOut;

  const overlaysOut = useMapOverlays({ baseOut, dataOut, frameOut, panelsOut, props });
  const {
    activeDriveMap, askSelection, bigSeasOut, hasHomeCoords, homeGeo, mapReachMeasured, marksOut, spotsOut,
    tideCuesOut, tidePeekShown, topicChipProps, topicColumnShown, topicDataOut, topicMarksDrawn, upsellOut,
  } = overlaysOut;

  if (!date || locations.length === 0) {
    return (
      <p className="text-ink-3 text-sm text-center py-8">
        No forecast data available.
      </p>
    );
  }

  const belowOut = buildMapBelow({ baseOut, dataOut, frameOut, overlaysOut, panelsOut, props });
  const {
    askPanelStateOut, bounds, closersOut, doorLens, doorLensStateOut, hidesOnlyStatesOut, mapListOut,
    mapPressesOut, markerGeometryOut, peekResting, placePanelOpen, placePlacementOut, selectedWindowOut,
    sheetSection, tideStripModel, tideStripSunriseTime, tideStripSunsetTime, unscoredStatesOut, windowPanelOpen,
    windowRowsOut,
  } = belowOut;
  // Read by the orphaned-focus effect above, which is declared before this file's early return.
  drilldownOpenRef.current = windowPanelOpen;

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

  const {
  closeInnerLayer, filtersPopoverProps, handleMapPaneKeyDown, legendCountsProps, olderDay, regionsJumpProps,
  windowControlProps,
} = buildMapBelowBar({ baseOut, belowOut, dataOut, frameOut, overlaysOut, panelsOut, props });
  escapeCloseRef.current = closeInnerLayer;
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
