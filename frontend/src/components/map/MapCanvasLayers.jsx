import { Suspense, lazy, useContext, useMemo } from 'react';
import PropTypes from 'prop-types';
import { TileLayer, Polyline } from 'react-leaflet';
import AuroraViewlineOverlay from '../AuroraViewlineOverlay.jsx';
import MapCallout from './MapCallout.jsx';
import MapPlacePanel from './MapPlacePanel.jsx';
import HeatBoundsController from './camera/HeatBoundsController.jsx';
import { ChromeControllers, DismissControllers, CameraControllers } from './MapCanvasControllers.jsx';
import { sunLinePoints } from './camera/cameraGeometry.js';
import { AURORA_RAMP, AURORA_BLOOM } from '../../utils/auroraRamp.js';
import { MAP_SUNRISE_LINE, MAP_SUNSET_LINE } from '../../utils/palette.js';
import { rampFor } from '../../utils/scoreRamp.js';
import { MapLayerFailureContext } from '../../context/MapLayerFailureContext.jsx';
import { useMapSurfaceTheme } from '../../hooks/useMapSurfaceTheme.js';
import { confidenceScalar } from '../../utils/confidenceUtils.js';
import { isTravelDate } from '../../utils/conversions.js';
import { isHighWaterRow } from '../../utils/mapEvents.js';
import { isOutsidePicks } from '../../utils/pickScope.js';
import { bigSeasCopy } from '../../utils/bigSeas.js';
import { ASK_HEAT_DIM } from '../../utils/askCamera.js';
import asChunkLoad from '../../utils/chunkLoad.js';
import ChunkErrorBoundary from '../shared/ChunkErrorBoundary.jsx';

/**
 * The heat field, behind a `lazy()` boundary — and the boundary is load-bearing, not tidiness.
 *
 * <p>`MapHeatLayer` statically imports the kernel, which statically imports `d3-geo`. `heat` is an
 * opt-in prop (null by default), so a static import here would put the `geo` chunk on the network
 * for a caller that never renders the layer. Nothing is fetched until something renders the layer,
 * and only the opted-in caller can.
 */
const MapHeatLayer = lazy(() => asChunkLoad(import('../MapHeatLayer.jsx')));

/**
 * The label layer (map-tab-v2-plan.md §3 P8), behind the SAME kind of `lazy()` boundary as
 * {@code MapHeatLayer} above, for the identical reason: {@code utils/mapLabels.js} imports
 * {@code centroid} from {@code utils/heatField.js}, which statically imports {@code d3-geo}. A
 * static import here would put that chunk on the network for a mount that never renders this layer
 * (`heat` is an opt-in prop).
 */
const MapLabels = lazy(() => asChunkLoad(import('./MapLabels.jsx')));

const SUNRISE_LINE_COLOUR = MAP_SUNRISE_LINE;
const SUNSET_LINE_COLOUR = MAP_SUNSET_LINE;

/**
 * Zoom at which the Esri reference (place-name) layer joins the base tile — map-tab-v2-plan.md §3
 * P3, values from `docs/design/map-tab-v2/README.md`'s "The basemap" section.
 *
 * <p>Below this the layer is UNMOUNTED, not merely hidden: dropping town labels below the glance
 * scale is "the biggest single legibility win" (our own location chips carry a rating theirs
 * cannot, so the two were competing for the same pixels), and past it the chips have thinned out
 * enough that the village you are driving through becomes useful context again — a layer toggled
 * back on under our control, not baked into the tile at every scale.
 */
const REFERENCE_LAYER_MIN_ZOOM = 11.8;

/**
 * The heat field's confidence scalar. ASTRO has no `heat.windows` entry to read a scalar off (adversarial
 * review, real #3) — `astroConfidence` is this mode's own capped-inference figure. AURORA likewise
 * (aurora-heat-plan.md D2): its own capped-inference scalar.
 */
function heatConfidence({
  isAstroMode, astroConfidence, isAuroraMode, auroraConfidence, heatWindow, activeWindowTier,
}) {
  if (isAstroMode) return astroConfidence;
  if (isAuroraMode) return auroraConfidence;
  if (heatWindow?.conf == null) return null;
  // "Too few rated" (stood-down-field plan D3): capped at the low tier's haze, the Map's
  // own word (`mapVerdict`, scope and drive tier included), never `card.verdict`.
  return activeWindowTier === 'UNRATED'
    ? Math.min(heatWindow.conf, confidenceScalar('low')) : heatWindow.conf;
}

/**
 * A layer whose chunk did not arrive: the map stays as it is (tiles, lens, drilldown, list) and the layer reports its
 * name, so {@code MapView} can say which parts are missing in one note ({@code MapLayerFailureContext}).
 */
function LayerBoundary({ label, children }) {
  const report = useContext(MapLayerFailureContext);
  return (
    <ChunkErrorBoundary variant="silent" label={label} onFailed={report} onlyChunkErrors>
      {children}
    </ChunkErrorBoundary>
  );
}

LayerBoundary.propTypes = {
  label: PropTypes.string.isRequired,
  children: PropTypes.node.isRequired,
};

/**
 * The heat field, with no fallback: the field is a picture, and a spinner where a picture is loading says
 * less than the map already does.
 *
 * <p>`MapHeatLayer` is also the coastline stroke's own host. Its OWN `Suspense` boundary,
 * separate from `MapLabels`: a shared boundary would re-suspend this ALREADY
 * PAINTED layer — and blank the coastline stroke it hosts — for however long the OTHER
 * lazy layer's chunk takes to resolve, which is exactly the flash-of-nothing this
 * component's own `fallback={null}` choice exists to avoid.
 */
function HeatFieldLayer({ heatLayer, isAuroraMode, homeGeo, ringsEnabled, askActive }) {
  const { outsideGround, activeWindowTier } = heatLayer;
  return (
    <LayerBoundary label="the forecast colours">
      <Suspense fallback={null}>
        <MapHeatLayer
          points={heatLayer.points}
          unrated={heatLayer.unrated}
          // The stand-down hatch (big-seas plan F3); its mask's rated places are `points` itself.
          stood={heatLayer.stood}
          // Outside the reader's sub-regions (S5a): the veil and the dashed outline, only for a
          // shaped body. Null (not an empty array) for everyone else, so nothing is passed down.
          outside={outsideGround ? outsideGround.outside : null}
          allowed={outsideGround ? outsideGround.allowed : null}
          conf={heatConfidence({ ...heatLayer, isAuroraMode })}
          bloomAllowed={activeWindowTier !== 'UNRATED'}
          // An aurora night is an event-type override of the colour preference, never a
          // persisted mode (plan §4 #1): the ramp and bloom ride down as props.
          ramp={isAuroraMode ? AURORA_RAMP.rgb : null}
          bloom={isAuroraMode ? AURORA_BLOOM : null}
          homeCoords={homeGeo}
          rings={ringsEnabled}
          // Ask's picks are on the map: the FILL steps back (a factor inside the draw — never
          // a pane opacity, which would take the coastline and the reach rings with it).
          dim={askActive ? ASK_HEAT_DIM : 1}
        />
      </Suspense>
    </LayerBoundary>
  );
}

HeatFieldLayer.propTypes = {
  heatLayer: PropTypes.shape({
    points: PropTypes.any,
    unrated: PropTypes.any,
    stood: PropTypes.any,
    outsideGround: PropTypes.shape({ outside: PropTypes.any, allowed: PropTypes.any }),
    isAstroMode: PropTypes.bool,
    astroConfidence: PropTypes.number,
    auroraConfidence: PropTypes.number,
    heatWindow: PropTypes.shape({ conf: PropTypes.number }),
    activeWindowTier: PropTypes.string,
  }).isRequired,
  isAuroraMode: PropTypes.bool,
  homeGeo: PropTypes.shape({ lat: PropTypes.number, lon: PropTypes.number }),
  ringsEnabled: PropTypes.bool,
  askActive: PropTypes.bool,
};

/**
 * The label layer (ring labels, region names, location chips): the SAME kind of `lazy()`
 * split as `MapHeatLayer` for the identical `d3-geo` reason (map-tab-v2-plan.md
 * §3 P8), but its OWN boundary: see the comment on `HeatFieldLayer` for
 * why the two must not share one.
 */
function LabelsLayer({
  labels, isAuroraMode, homeGeo, ringsEnabled, isMobile, askActive, placePanelOpen,
}) {
  // The chips' colours follow the map surface's theme (F4b); `hex` has a stable identity per theme, so the labels re-memo on a change.
  const themeRamp = rampFor(useMapSurfaceTheme());
  return (
    <LayerBoundary label="the place labels">
      <Suspense fallback={null}>
        <MapLabels
          spots={labels.spots}
          ruledOutSpots={labels.ruledOutSpots}
          markOnlySpots={labels.markOnlySpots}
          homeCoords={homeGeo}
          rings={ringsEnabled}
          reachMeasured={labels.reachMeasured}
          selectedName={labels.selectedName}
          onSelect={labels.onSelect}
          onSelectAskPick={labels.onSelectAskPick}
          eventLabel={labels.eventLabel}
          words={labels.words}
          eventType={labels.eventType}
          rampHex={isAuroraMode ? AURORA_RAMP.hex : themeRamp.hex}
          omitUnrated={isAuroraMode}
          bigSeasChips={labels.bigSeasChips}
          // The open map menu is a key too: a menu is a label obstacle, and nothing moves the map when it closes.
          chromeKey={`${labels.openMapMenu ? `${labels.openMapMenu}|` : ''}${labels.chromeTlNonce}.${labels.chromeBlNonce}.${labels.topicChipsKey}.${placePanelOpen ? 'p' : 'n'}${labels.openWarningId ? `.w${labels.openWarningId}` : ''}${labels.creditHeight ? `.c${labels.creditHeight}` : ''}`}
          // A shaped body only (S5a-2): the region labels' third line, from the served picks.
          regionPicks={labels.regionPicks}
          // The warning lens: the names inside the picked-out warning (null when it is off).
          warnCovered={labels.warnCovered}
          plannedNames={labels.plannedNames}
          // The warnings' region-label lines (WG1): null while no warning applies to the window.
          warnRegions={labels.warnRegions}
          // The phone's peek sheet is an obstacle while an answer's picks are on the map (F4),
          // from its TARGET height; with no answer it is not one, as it never was.
          bottomInset={isMobile && askActive ? labels.peekTarget : 0}
        />
      </Suspense>
    </LayerBoundary>
  );
}

LabelsLayer.propTypes = {
  labels: PropTypes.shape({
    spots: PropTypes.any,
    ruledOutSpots: PropTypes.any,
    markOnlySpots: PropTypes.any,
    reachMeasured: PropTypes.any,
    selectedName: PropTypes.string,
    onSelect: PropTypes.func,
    onSelectAskPick: PropTypes.func,
    eventLabel: PropTypes.any,
    words: PropTypes.bool,
    eventType: PropTypes.string,
    bigSeasChips: PropTypes.any,
    chromeTlNonce: PropTypes.any,
    chromeBlNonce: PropTypes.any,
    topicChipsKey: PropTypes.any,
    openMapMenu: PropTypes.string,
    openWarningId: PropTypes.string,
    creditHeight: PropTypes.number,
    regionPicks: PropTypes.any,
    warnCovered: PropTypes.any,
    plannedNames: PropTypes.instanceOf(Set),
    warnRegions: PropTypes.any,
    peekTarget: PropTypes.number,
  }).isRequired,
  isAuroraMode: PropTypes.bool,
  homeGeo: PropTypes.shape({ lat: PropTypes.number, lon: PropTypes.number }),
  ringsEnabled: PropTypes.bool,
  isMobile: PropTypes.bool,
  askActive: PropTypes.bool,
  placePanelOpen: PropTypes.bool,
};

/** Esri's keyless Canvas basemap pairs, by theme (Fell F4b): the same host, the same attribution, the same two layers. */
const ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas';
const BASEMAPS = {
  dark: {
    base: `${ESRI}/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}`,
    reference: `${ESRI}/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}`,
  },
  light: {
    base: `${ESRI}/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}`,
    reference: `${ESRI}/World_Light_Gray_Reference/MapServer/tile/{z}/{y}/{x}`,
  },
};
/** The reference (place-name) layer's opacity per theme: dark labels are pale on dark, light labels dark on pale. */
const REFERENCE_OPACITY = { dark: 0.6, light: 0.75 };
/** Explicit stacking inside Leaflet's tile pane, so the labels sit over the base whatever mounted first. */
const BASE_Z = 1;
const REFERENCE_Z = 2;

/**
 * The two stacked Esri basemap layers, under the MAP SURFACE's theme (`useMapSurfaceTheme`): the Light Gray pair on a
 * light page, the Dark Gray pair on a dark one, and the Dark Gray pair under an aurora window on either (the night
 * island, `fell-restyle-plan.md` "aurora lit addendum" A). CARTO's basemaps.cartocdn.com dark_all tiles now require a
 * registered API key (https://carto.com/basemaps/apikey): anonymous requests render an "API KEY REQUIRED" watermark
 * instead of the tile. Esri's Canvas basemaps stay free and keyless, so each theme is two stacked Esri layers: an
 * unlabelled base plus a reference overlay for place labels.
 *
 * <p>A theme change REMOUNTS the two layers: each `<TileLayer>` is keyed by its URL. Mutating the URL in place makes
 * react-leaflet 5 call `setUrl`, which calls Leaflet 1.9's `GridLayer.redraw()`, and `redraw()` does not round the
 * fractional zoom (`_setView` does). Under this map's `zoomSnap: 0` that requested fractional-z tiles
 * (`.../tile/7.72/66/103`) that Esri truncates to another part of the world, drawn under the correctly placed overlay.
 * A fresh layer's `onAdd` goes through `_resetView` -> `_setView`, which rounds. `setUrl` already removed every tile
 * via `redraw()`, so the remount costs no extra flash. `className` stays constant and the per-theme filter is
 * `var(--basemap-filter)` (index.css). maxZoom is capped at 16 — Esri only renders these tiles natively that deep, and nothing in this app
 * ever zooms further (lat/lon is edited via numeric fields, not by placing a pin on the map), so there is no feature
 * to trade against the blur an upscaled zoom 17-19 would otherwise show (map-tab-v2-plan.md §4.4, decision D-6 — the
 * bundle's maxNativeZoom:16/maxZoom:19 upscale is declined for now).
 *
 * <p>`.wf-basemap-warm`/`.wf-basemap-ref` (map.css) are the two CSS filters from
 * docs/design/map-tab-v2/README.md's "The basemap" section, verbatim in dark — Leaflet's
 * GridLayer adds `options.className` straight onto each tile <img>, so these are per-
 * tile filters, not app theme tokens (map-tab-v2-plan.md §3 P3).
 *
 * <p>The reference layer is unmounted below REFERENCE_LAYER_MIN_ZOOM rather than merely hidden — see that
 * constant's comment for why the labels come back late instead of never loading. `zoom`
 * is ZoomTracker's own state, already read by both mounts, so this needs no new
 * wiring: crossing the threshold mid-session re-renders from the next `zoomend`, exactly
 * like every other zoom-gated surface.
 */
function BasemapLayers({ zoom }) {
  const theme = useMapSurfaceTheme();
  const set = BASEMAPS[theme] ?? BASEMAPS.dark;
  return (
    <>
      <TileLayer
        key={set.base}
        url={set.base}
        attribution="Tiles &copy; Esri &mdash; Esri, HERE, Garmin, &copy; OpenStreetMap contributors, GIS User Community"
        maxZoom={16}
        zIndex={BASE_Z}
        className="wf-basemap-warm"
      />
      {zoom >= REFERENCE_LAYER_MIN_ZOOM && (
        <TileLayer
          key={set.reference}
          url={set.reference}
          maxZoom={16}
          zIndex={REFERENCE_Z}
          className="wf-basemap-ref"
          opacity={REFERENCE_OPACITY[theme] ?? REFERENCE_OPACITY.dark}
        />
      )}
    </>
  );
}

BasemapLayers.propTypes = {
  zoom: PropTypes.number,
};

/**
 * The selected location's azimuth line for the active event: a sunrise or a sunset ray, dashed, running off the map.
 * Non-interactive: nothing listens to it, so it must not take the pointer or show a clickable cursor along its length.
 */
function AzimuthLine({ loc, azimuth, colour }) {
  // Memoised so a re-render hands Leaflet the same positions, not a new array to redraw.
  const positions = useMemo(() => sunLinePoints(loc.lat, loc.lon, azimuth), [loc.lat, loc.lon, azimuth]);
  return (
    <Polyline
      positions={positions}
      interactive={false}
      color={colour}
      weight={3}
      opacity={1}
      dashArray="10 6"
    />
  );
}

AzimuthLine.propTypes = {
  loc: PropTypes.shape({ lat: PropTypes.number, lon: PropTypes.number }).isRequired,
  azimuth: PropTypes.number.isRequired,
  colour: PropTypes.string.isRequired,
};

/** The wildlife hide's hourly comfort rows for the window, SOLAR windows only; `null` otherwise. */
function hourlyRowsFor(loc, activeMapEvent) {
  return activeMapEvent?.kind === 'solar'
    ? (loc.forecastsByDate.get(activeMapEvent.date)?.hourly ?? null)
    : null;
}

/** The aurora result row's served alert level for the place on screen (live or stored); null off an aurora window. */
function auroraAlertLevelFor(loc, { isAuroraMode, liveAuroraOnScreen, auroraScores, storedAuroraResults }) {
  if (!isAuroraMode) return null;
  const rows = liveAuroraOnScreen ? auroraScores : storedAuroraResults;
  return rows[loc.name]?.alertLevel ?? null;
}

/** The daylight High-water row's lead copy (hot-topics-by-day M3); null on every other row. */
function highWaterLeadFor(activeMapEvent, bigSeasSelection) {
  return isHighWaterRow(activeMapEvent) ? (bigSeasCopy(bigSeasSelection)?.lead ?? null) : null;
}

/**
 * The place card's panel-only props, every width but the phone: the Ask stack (the slot, "Pick n of N", and the way
 * back) and the Lite viewline offer, which sits above the panel's actions here and in the corner on the phone.
 */
function stackProps(isMobile, card) {
  return isMobile ? {} : {
    stackNode: card.stackNode,
    pickNav: card.panelPickNav,
    onBackToAsk: card.backToAsk,
    viewlineUpsell: card.viewlineUpsell,
  };
}

/*
 * The selection callout (map-tab-v2-plan.md §3 P9) — a plain static import, unlike the layers
 * above, and unlike them for a narrower reason than this comment used to claim.
 *
 * <p>⚠️ **This comment was false, and it is worth recording exactly how.** It used to say
 * `MapCallout` "imports no `d3-geo`-carrying module", naming `utils/mapCallout.js`,
 * `utils/locationSheet.js`, `utils/scoreRamp.js`, `utils/locationTypes.js` as its leaf-module
 * imports. But `MapCallout.jsx` also imported {@code verdictWord} from `utils/mapLabels.js` —
 * NOT a leaf module: it statically imports {@code centroid} from `utils/heatField.js`, which
 * statically imports `d3-geo` and `topojson-client`. "MapCallout only uses `verdictWord`, and
 * `verdictWord` never touches `centroid`" is true and beside the point — a source-level `import`
 * names a MODULE, not the one export a caller happens to read, and Rollup's chunk-splitting did
 * not cleanly separate the two. Measured on the pre-fix build: {@code regionLabelItems}/
 * {@code hottestRegion} — dead code on this reachable path, `MapCallout` calls neither — were
 * duplicated straight into the eager `MapView` chunk alongside {@code verdictWord}, and that
 * chunk carried a static `import` of a shared chunk (Rollup named it after one of the small
 * modules folded into it, not a stable identifier) holding {@code centroid}, the heat-field
 * canvas kernel and topojson's feature decoder — which itself statically imported the
 * `d3-geo`/`d3-array` bundle. Net effect: the Map tab (which mounts
 * `MapView` before a reader has opened the callout at all) was
 * eagerly loading the full closure of `MapView` at 18 chunks / 842,323 bytes raw — including the
 * `geo` chunk and that merged chunk, ~32.3 KB raw / ~12.75 KB gzip between them — exactly the
 * weight the `lazy()` boundaries above exist to keep off that network path.
 *
 * <p>Fixed by extracting {@code verdictWord} — the whole small pure function, with its two
 * threshold constants — out of `mapLabels.js` into its own leaf, `utils/verdictWord.js`, with
 * nothing else in it for a future addition to accidentally import `heatField.js` next to.
 * `MapCallout.jsx` now imports directly from there; `mapLabels.js` re-exports the same three
 * bindings (pinned by a test) so `MapLabels.jsx` needs no change. Verified two ways
 * rather than reasoned: `MapCallout.jsx`'s full SOURCE-level transitive import closure (21 files)
 * no longer reaches `mapLabels.js`, `heatField.js`, `d3-geo` or `topojson-client` at all — this is
 * a structural absence of the edge, not Rollup tree-shaking one away, so there is nothing left for
 * a bundler change to un-shake — and the BUILT `MapView` chunk's own transitive closure dropped to
 * 17 chunks / 809,126 bytes raw, with neither the `geo` chunk nor any heat-field/topojson code
 * present in it.
 *
 * <p>`MapCallout`'s real leaf-module imports today: `utils/mapCallout.js`,
 * `utils/verdictWord.js`, `utils/scoreRamp.js`, `utils/locationSheet.js`,
 * `utils/locationTypes.js`, `utils/windowFirstSpots.js` (plus the sibling `TideWave.jsx` and the
 * `useIsMobile` hook) — none of which reach `heatField.js`, `d3-geo` or `topojson-client`, so
 * there genuinely is no weight to keep off the network, and a `lazy()` boundary
 * here would only add a Suspense flash the instant a reader selects a location.
 */

/**
 * The selection callout (map-tab-v2-plan.md §3 P9, README §7) — the phone's docked sheet or the docked
 * panel on every other width. Rendered regardless of `heatOffered`: a chip click sets `selectedLocationName`
 * whether or not the heat kernel is currently painting anything, and the callout is the
 * tab's ONLY selection surface now (no Leaflet popup left to fall back to).
 */
function SelectionCard({ selection, card, isMobile }) {
  const PlaceCard = isMobile ? MapCallout : MapPlacePanel;
  const { loc, activeMapEvent, hideDayCard } = selection;
  return (
    <PlaceCard
      chipAlertNight={card.auroraAlertNight}
      chipAlertLevel={card.auroraAlertLevel}
      topicMarks={card.topicMarks}
      // The window's served topics: the card lists only the badges whose topic applies at this place.
      topicIndex={card.topicIndex}
      location={loc}
      rating={card.getRatingForLocation(loc)}
      event={activeMapEvent}
      dayMode={hideDayCard}
      driveMinutes={card.driveMinutesFor(loc.id)}
      distanceMiles={card.distanceMilesFor(loc.id)}
      driveTo={card.driveToFor(loc.id)}
      walkMinutes={card.walkMinutesFor(loc.id)}
      // The window card's served pick: "Why it's the best bet" opens the place it names (null for a Lite reader).
      pick={card.bestPick}
      tideOnLight={card.getTideOnLightForLocation(loc)}
      eclipseSight={card.getEclipseForLocation(loc)}
      scoreIndex={card.scoreIndex}
      slotIndex={card.slotIndex}
      scoresKnown={card.scoresKnown}
      ratingKnown={card.ratingKnown}
      ratingRetrying={card.ratingRetrying}
      // Outside the reader's sub-regions (S5a-3): the verdict slot names that, never "Not rated".
      outsidePicks={card.shaped && isOutsidePicks(card.allowedIds, loc.id)}
      regionGlossIndex={card.regionGlossIndex}
      evRows={card.mapEvents}
      astroConditionsByDate={card.astroConditionsByDate}
      auroraResultsByDate={card.auroraNightRows}
      pendingNightRowIds={card.pendingNightRowIds}
      // A wildlife hide's hourly comfort rows for the ACTIVE WINDOW's date — SOLAR windows
      // only: the rows are a daylight forecast, and on an astro or aurora night (whose
      // `date` can be a night kept local, or yesterday's until dawn) they would be another
      // day's, so a night window hands over `null`. The callout reads them for a pure-
      // wildlife place only (`isWildlifeOnly`). Straight off the per-date entry, so the
      // array is stable between ordinary renders (a poll rebuilds it); `null`, not a fresh
      // `[]`, when the date holds none.
      hourlyRows={hourlyRowsFor(loc, activeMapEvent)}
      // The reader's own outcome ratings (outcome-rating-plan.md §2 #5) — null while a rewind is in
      // force. The block's mount condition
      // lives in `MapCallout`: a past window, this place's own passed event time, a sky place.
      userRole={card.role}
      ratings={card.outcomeRatings}
      // Overlay convergence C2: the aurora result row's served alert level for the place on
      // screen — the SAME live-or-stored row the popup's aurora block read — and the travel-day
      // flag the popup's notice read. The callout draws each on its own window kind only.
      auroraAlertLevel={auroraAlertLevelFor(loc, card)}
      travelDay={isTravelDate(activeMapEvent?.date ?? card.date, card.travelRanges)}
      highWaterLead={highWaterLeadFor(activeMapEvent, card.bigSeasSelection)}
      onSelectEv={card.selectEvRow}
      travelRanges={card.travelRanges}
      ratingFor={card.ratingFor}
      onClose={card.closeCallout}
      // Stacked over Ask (K5), laptop only: the slot, "Pick n of N", and the way back.
      {...stackProps(isMobile, card)}
      // The place surface moves the camera on open when it must; the phone sheet tells its first view's height.
      onSheetHeight={card.onSheetHeight}
      onProgrammaticMove={card.stampOwnCameraMove}
      flyInFlightRef={card.flyInFlightRef}
      viewTakenRef={card.viewTakenRef}
    />
  );
}

SelectionCard.propTypes = {
  selection: PropTypes.shape({
    loc: PropTypes.shape({ id: PropTypes.any, name: PropTypes.string }).isRequired,
    activeMapEvent: PropTypes.shape({ kind: PropTypes.string, date: PropTypes.string }),
    hideDayCard: PropTypes.bool,
  }).isRequired,
  card: PropTypes.shape({
    auroraAlertNight: PropTypes.any,
    auroraAlertLevel: PropTypes.any,
    topicMarks: PropTypes.arrayOf(PropTypes.shape({ type: PropTypes.string.isRequired })),
    topicIndex: PropTypes.instanceOf(Map),
    getRatingForLocation: PropTypes.func.isRequired,
    driveMinutesFor: PropTypes.func.isRequired,
    distanceMilesFor: PropTypes.func.isRequired,
    driveToFor: PropTypes.func.isRequired,
    walkMinutesFor: PropTypes.func.isRequired,
    bestPick: PropTypes.object,
    viewlineUpsell: PropTypes.object,
    getTideOnLightForLocation: PropTypes.func.isRequired,
    getEclipseForLocation: PropTypes.func.isRequired,
    scoreIndex: PropTypes.any,
    slotIndex: PropTypes.any,
    scoresKnown: PropTypes.bool,
    ratingKnown: PropTypes.bool,
    ratingRetrying: PropTypes.bool,
    shaped: PropTypes.bool,
    allowedIds: PropTypes.any,
    regionGlossIndex: PropTypes.any,
    mapEvents: PropTypes.any,
    astroConditionsByDate: PropTypes.any,
    auroraNightRows: PropTypes.any,
    pendingNightRowIds: PropTypes.any,
    onSheetHeight: PropTypes.func,
    role: PropTypes.string,
    outcomeRatings: PropTypes.any,
    isAuroraMode: PropTypes.bool,
    liveAuroraOnScreen: PropTypes.bool,
    auroraScores: PropTypes.object,
    storedAuroraResults: PropTypes.object,
    travelRanges: PropTypes.any,
    date: PropTypes.string,
    bigSeasSelection: PropTypes.any,
    selectEvRow: PropTypes.func,
    ratingFor: PropTypes.func,
    stackNode: PropTypes.any,
    panelPickNav: PropTypes.any,
    backToAsk: PropTypes.func,
    closeCallout: PropTypes.func,
    stampOwnCameraMove: PropTypes.func,
    flyInFlightRef: PropTypes.shape({ current: PropTypes.any }),
    viewTakenRef: PropTypes.shape({ current: PropTypes.any }),
  }).isRequired,
  isMobile: PropTypes.bool,
};

/**
 * Everything `MapView` draws INSIDE its `<MapContainer>`, as the container's single child (code-quality-plan.md
 * Phase 2f-7a). The container, its construction-time props and its `map-container` box stay in `MapView`.
 *
 * <p>⚠️ Child order is mount order: React-Leaflet layers attach in render order, and the panes and z-order
 * depend on it. Do not reorder.
 *
 * @param {object} props
 * @param {object} props.heatLayer the heat field's inputs (see {@code HeatFieldLayer})
 * @param {object} props.labels the label layer's inputs (see {@code LabelsLayer})
 * @param {object} props.heatBounds {@code {bounds, nonce, padding, jumpStanding, keepViewMark, fallbackBounds}}: the heat bounds
 *        controller
 * @param {object} props.camera the fly-to, fit and Ask camera inputs
 * @param {object} props.chrome the zoom, home, settings and tide-bounds callbacks
 * @param {object} props.dismiss the map-touch, background-click and tide-upsell dismissal inputs
 * @param {object} props.viewline {@code {eligible, viewline}}: the aurora viewline overlay
 * @param {object} props.selection the selected place, its active event and the azimuth rays
 * @param {object} props.card the place card's inputs
 */
export default function MapCanvasLayers({
  heatOffered, isAuroraMode, isMobile, askActive, panelShown, placePanelOpen, homeGeo, ringsEnabled, zoom,
  heatBounds, heatLayer, labels, camera, chrome, dismiss, viewline, selection, card,
}) {
  const {
    loc, activeMapEvent, hideDayCard, sunriseAzimuth, sunsetAzimuth, eventType,
  } = selection;
  return (
    <>
      {heatOffered && (
        <HeatFieldLayer
          heatLayer={heatLayer}
          isAuroraMode={isAuroraMode}
          homeGeo={homeGeo}
          ringsEnabled={ringsEnabled}
          askActive={askActive}
        />
      )}
      {heatOffered && (
        <LabelsLayer
          labels={labels}
          isAuroraMode={isAuroraMode}
          homeGeo={homeGeo}
          ringsEnabled={ringsEnabled}
          isMobile={isMobile}
          askActive={askActive}
          placePanelOpen={placePanelOpen}
        />
      )}
      {/* ⚠️ The heat bounds controller below is NOT gated on `heatOffered` (PR #740 review — a confirmed Codex
          finding). `heatOffered` WAS `Boolean(heat?.enabled) && !isAuroraMode` — false for the
          whole time an aurora window was active, until aurora heat A2 — but `RegionsJump`/`⌂` are mounted regardless
          of aurora mode and write ONLY `jumpFitOverride`/`heatArea`/`heatFitNonce`, which this
          controller is the SOLE reader of. Gating the controller itself on `heatOffered` meant
          a jump or a `⌂` press during an aurora window silently moved nothing (the state changed,
          nothing was mounted to act on it) — and switching back to a solar window did not
          recover it either: `HeatBoundsController`'s own `applied` ref starts `null` on every
          fresh mount, and its effect's FIRST run always records the current key as the baseline
          WITHOUT firing (by design, for the "MapContainer already opened here" race) — so a
          pending fit from while it was unmounted is adopted as "already applied" and silently
          dropped, not replayed. Every input here is already aurora-safe: `heat.spots`/
          `heat.areaSpots`/`heat.areaBounds`/`heat.catalogueBounds` come from the briefing-wide
          `heat` prop, which does not vary with the active event type, so a region jump made
          during an aurora window still resolves and fits that region's own location bounds
          exactly as it does for a solar one. */}
      <HeatBoundsController
        bounds={heatBounds.bounds}
        nonce={heatBounds.nonce}
        padding={heatBounds.padding}
        onProgrammaticMove={camera.stampOwnCameraMove}
        onTakeView={heatBounds.readerPick ? camera.stampViewTaken : null}
        active={panelShown}
        fallbackBounds={heatBounds.fallbackBounds}
        placePanelOpen={placePanelOpen}
        ownMoveUntil={heatBounds.ownMoveUntil}
        readerMark={heatBounds.readerMark}
        doorNonce={heatBounds.doorNonce}
        tappedMark={heatBounds.tappedMark}
        jumpStanding={heatBounds.jumpStanding}
        keepViewMark={heatBounds.keepViewMark}
      />
      <BasemapLayers zoom={zoom} />
      <ChromeControllers chrome={chrome} isMobile={isMobile} />
      <DismissControllers dismiss={dismiss} isMobile={isMobile} />
      <CameraControllers camera={camera} panelShown={panelShown} placePanelOpen={placePanelOpen} />
      {/* Gated to the CURRENT NIGHT, not to today. The viewline is a nowcast of where the
          aurora is visible right now, so it belongs on the night in progress — which between
          midnight and dawn is yesterday's date. Comparing against the calendar date hid it on
          exactly the night the reader had come to look at.

          `nightDate`, not `date` — map-tab-v2-plan.md §3 P6's own wording: the gate is "the
          selected EV row is that night's aurora row", not a raw date compare. The two agree
          whenever the selected aurora row's date is in `forecastDates` (the ordinary case,
          which forwards through `onSelectDate` and moves `date` itself); they can only diverge
          when the EV-ownership rule kept the row local (`localNightDate`), and in exactly that
          case a raw `date` compare would have hidden the viewline on the night the reader had
          just picked. */}
      {viewline.eligible && (
        <AuroraViewlineOverlay viewline={viewline.viewline} />
      )}

      {/* Azimuth lines for the selected location. */}
      {loc && sunriseAzimuth != null && eventType === 'SUNRISE' && (
        <AzimuthLine loc={loc} azimuth={sunriseAzimuth} colour={SUNRISE_LINE_COLOUR} />
      )}
      {loc && sunsetAzimuth != null && eventType === 'SUNSET' && (
        <AzimuthLine loc={loc} azimuth={sunsetAzimuth} colour={SUNSET_LINE_COLOUR} />
      )}

      {loc && (activeMapEvent || hideDayCard) && (
        <SelectionCard selection={selection} card={card} isMobile={isMobile} />
      )}
    </>
  );
}

MapCanvasLayers.propTypes = {
  heatOffered: PropTypes.bool,
  isAuroraMode: PropTypes.bool,
  isMobile: PropTypes.bool,
  askActive: PropTypes.bool,
  panelShown: PropTypes.bool,
  placePanelOpen: PropTypes.bool,
  homeGeo: PropTypes.shape({ lat: PropTypes.number, lon: PropTypes.number }),
  ringsEnabled: PropTypes.bool,
  zoom: PropTypes.number,
  heatBounds: PropTypes.shape({
    bounds: PropTypes.any,
    nonce: PropTypes.any,
    padding: PropTypes.any,
    jumpStanding: PropTypes.bool,
    keepViewMark: PropTypes.number,
    fallbackBounds: PropTypes.any,
    readerPick: PropTypes.bool,
    ownMoveUntil: PropTypes.arrayOf(PropTypes.shape({ current: PropTypes.number })),
    readerMark: PropTypes.string,
    doorNonce: PropTypes.number,
    tappedMark: PropTypes.number,
  }).isRequired,
  heatLayer: HeatFieldLayer.propTypes.heatLayer,
  labels: LabelsLayer.propTypes.labels,
  camera: CameraControllers.propTypes.camera,
  chrome: ChromeControllers.propTypes.chrome,
  dismiss: DismissControllers.propTypes.dismiss,
  viewline: PropTypes.shape({ eligible: PropTypes.bool, viewline: PropTypes.any }).isRequired,
  selection: PropTypes.shape({
    loc: PropTypes.object,
    activeMapEvent: PropTypes.object,
    hideDayCard: PropTypes.bool,
    sunriseAzimuth: PropTypes.number,
    sunsetAzimuth: PropTypes.number,
    eventType: PropTypes.string,
  }).isRequired,
  card: SelectionCard.propTypes.card,
};
