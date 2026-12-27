/*
 * The label-obstacle measurement page (docs/engineering/map-landing-plan.md §4b.1) — NOT SHIPPED,
 * not referenced by the app, not built by `npm run build`.
 *
 * It mounts the REAL map-frame surfaces inside the REAL ancestor chain
 * (`.wf-shell` > `.wf-body.wf-body--map` > `.wf-map-tab` > the relative frame) so a headless
 * browser can read their true rects, and renders every label kind off-flow so `measure.mjs` can
 * read a true `offsetWidth`/`offsetHeight` for each — the same properties `MapLabels`' own measure
 * pass reads.
 *
 * `measure.mjs` injects `window.__R5_ROSTER__` and `window.__R5_SURFACE__` before this module runs.
 */
import React, { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
// ⚠️ BOTH, and `fonts.js` is not optional. `index.css` declares the font FAMILIES but carries no
// `@font-face` at all — the self-hosted faces are registered by `fonts.js`, which the app's real
// entry point imports (`frontend/src/main.jsx`). Without it Chromium measures fallback system
// fonts, `document.fonts.ready` cannot correct it because the real faces were never requested, and
// every box in this measurement is a metric of the wrong typeface.
import '../../../../frontend/src/fonts.js';
// ⚠️ BOTH, and in this order — `MapView.jsx` imports Leaflet's stylesheet, and `index.css`'s own
// comment records that it must load second. The Leaflet corner below is positioned by it.
import 'leaflet/dist/leaflet.css';
import '../../../../frontend/src/index.css';
import MapWindowPanel from '../../../../frontend/src/components/map/MapWindowPanel.jsx';
import MapRegionPanel from '../../../../frontend/src/components/map/MapRegionPanel.jsx';
import WindowControl from '../../../../frontend/src/components/map/WindowControl.jsx';
import BigSeasLine from '../../../../frontend/src/components/map/BigSeasLine.jsx';
import MapTopicChips from '../../../../frontend/src/components/map/MapTopicChips.jsx';
import MapToolbar from '../../../../frontend/src/components/map/MapToolbar.jsx';
import { useChromeBlHeight } from '../../../../frontend/src/hooks/useChromeBlHeight.js';
import { setRewind } from '../../../../frontend/src/utils/rewind.js';
import { MapContainer, TileLayer, useMap } from 'react-leaflet';
import L from 'leaflet';
import TideWave from '../../../../frontend/src/components/map/TideWave.jsx';
import MapLegendPanel from '../../../../frontend/src/components/map/MapLegendPanel.jsx';
// `MAP_FILTER_CHIPS` is derived inside `MapView.jsx` and not exported; rebuilt here from the same
// two constants it uses, so the Filters chip's own width is the app's rather than a stand-in.
import { LOCATION_TYPE_META, DISPLAY_TYPES } from '../../../../frontend/src/utils/locationTypes.js';
import { rampFor } from '../../../../frontend/src/utils/scoreRamp.js';

const MAP_FILTER_CHIPS = DISPLAY_TYPES.map((type) => [type, LOCATION_TYPE_META[type]]);

/**
 * The map tab's bottom-right corner, built the way `MapView` builds it.
 *
 * ⚠️ **THREE controls live there, not one**, and the order is the order they are added:
 * Leaflet's own attribution (created by the `attributionControl` construction option), then
 * `CentreOnHomeControl`'s `⌂`, then the ZOOM control — which `MapView` MOVES from Leaflet's
 * default `topleft` with `map.zoomControl.setPosition('bottomright')`
 * (`ZoomControlPositioner`, mounted under `!overlayMode`). Leaving zoom at its default cost this
 * corner 86px of height (151 → 65) and read as a plausible measurement, which is the SIXTH time
 * hand-modelled map chrome has undersized this obstacle in exactly one direction. The button's
 * inner `<span aria-hidden>` is copied too: `.map-home-control button` sizes from its content.
 */
function BottomRightCorner() {
  const map = useMap();
  React.useEffect(() => {
    if (!map) return undefined;
    const el = document.createElement('div');
    el.className = 'leaflet-bar map-home-control';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.title = 'Reset to My area';
    btn.setAttribute('aria-label', 'Reset to My area');
    const glyph = document.createElement('span');
    glyph.setAttribute('aria-hidden', 'true');
    glyph.textContent = '\u2302';
    btn.appendChild(glyph);
    el.appendChild(btn);
    const control = new L.Control({ position: 'bottomright' });
    control.onAdd = () => el;
    control.addTo(map);
    // AFTER the home control, matching the JSX child order the app mounts them in.
    map.zoomControl?.setPosition?.('bottomright');
    return () => control.remove();
  }, [map]);
  return null;
}

// Before any render: the line reads `appNow()`, and the fixture's day is in the past by the wall clock.
setRewind('2026-09-06T04:00:00Z');

const roster = window.__R5_ROSTER__ || [];
const spots = window.__R5_SPOTS__ || [];

/** The roster's own bounds, so the real map opens where the measurement's cameras look. */
const mapBounds = spots.length > 0
  ? [[Math.min(...spots.map((s) => s.lat)), Math.min(...spots.map((s) => s.lng))],
    [Math.max(...spots.map((s) => s.lat)), Math.max(...spots.map((s) => s.lng))]]
  : [[54, -3], [56, -1]];

const EV_ROWS = [
  {
    id: 'ev-1', kind: 'solar', eventType: 'SUNSET', label: 'Tonight’s sunset',
    time: '20:14', confidence: 'MEDIUM', pickKind: 'best', pickRegion: 'Northumberland & Tyneside',
    served: true, bestRating: 4, dayWord: 'Today', date: '2026-09-06', dayLabel: 'Tonight', scored: true, badges: [],
  },
  {
    id: 'ev-2', kind: 'solar', eventType: 'SUNRISE', label: 'Tomorrow’s sunrise',
    time: '06:22', confidence: 'MEDIUM', pickKind: 'also', served: true, bestRating: 3,
    dayWord: 'Tomorrow', date: '2026-09-07', dayLabel: 'Tomorrow', scored: true, badges: [],
  },
  {
    id: 'ev-3', kind: 'solar', eventType: 'SUNSET', label: 'Tomorrow’s sunset',
    time: '20:11', confidence: 'LOW', served: true, bestRating: 3, dayWord: 'Tomorrow',
    date: '2026-09-07', dayLabel: 'Tomorrow', scored: true, badges: [],
  },
];

const REGION_NAMES = [...new Set(roster.map((r) => r.region))];

/**
 * ⚠️ `MapWindowPanel` renders ONE ROW PER IN-SCOPE REGION, uncapped, so its height is a function of
 * the roster — and the dev seed has only four regions. Measuring at four measures a shorter
 * obstacle than a nine-region roster draws; whether a real roster costs more OVERALL is a different
 * question this harness does not answer (its chip density pulls the other way). `__R5_REGIONS__` lets `measure.mjs` measure the panel at a
 * production-shaped count as well; the extra rows are synthetic names of a representative length.
 */
const PANEL_REGION_COUNT = window.__R5_REGIONS__ || REGION_NAMES.length;
const PANEL_REGION_NAMES = Array.from({ length: PANEL_REGION_COUNT }, (_, i) => (
  REGION_NAMES[i] ?? `Region ${i + 1} of the North`
));

const PANEL_ROWS = PANEL_REGION_NAMES.map((name, i) => ({
  name,
  tier: ['GO', 'MARGINAL', 'STANDDOWN'][i % 3],
  verdictLabel: ['Worth it', 'Maybe', 'Not tonight'][i % 3],
  meanRating: 3.4 - (i * 0.1),
  bestRating: 5 - (i % 4),
  driveMinutes: 25 + i * 14,
  driveLabel: `${25 + i * 14}m`,
  placeCount: Math.max(3, roster.filter((r) => r.region === name).length),
  atFourPlus: Math.max(1, Math.round((roster.filter((r) => r.region === name).length || 9) / 3)),
}));

const LOCATIONS = roster.slice(0, 4).map((r, i) => ({
  id: i + 1,
  name: r.name,
  rating: 5 - i,
  driveLabel: `${30 + i * 12}m`,
  leaveTime: `1${7 + i}:4${i}`,
  leaveDayWord: i > 2 ? 'tomorrow' : null,
  tideOnLight: i === 0,
}));

const LANDING_MODEL = {
  header: 'Tonight and tomorrow morning',
  allPoor: false,
  lead: null,
  nextUp: null,
  rows: [
    {
      row: EV_ROWS[0],
      verdict: { tier: 'GO', regionName: 'Northumberland & Tyneside', sharingCount: 2 },
    },
    {
      row: EV_ROWS[1],
      verdict: { tier: 'MARGINAL', regionName: 'Yorkshire Dales', sharingCount: 0 },
    },
  ],
  picks: [{ row: EV_ROWS[2], kind: 'also' }],
};

const noop = () => {};
const LEGEND_KEY = {
  label: 'Rating', aurora: false, low: 'Poor', high: 'Worth it', gradient: rampFor('dark').gradientCss,
};

/** The phone breakpoint `useIsMobile` uses: (max-width: 639px). */
const IS_PHONE = window.innerWidth <= 639;

/**
 * The topic chips' measurement fixture (hot-topics-by-day-plan §3 M1): THREE chips, the longest names
 * and `where` texts the palette produces for a Northumberland day (a coastal tide, a region-scoped
 * dust, a whole-sky aurora), nothing selected. The REAL component renders them inside the REAL
 * chrome-tl, so the row's wrap, gap and height are the app's.
 */
const TOPIC_CHIPS = [
  {
    type: 'KING_TIDE', name: 'King tide', glyph: '\uD83C\uDF0A', colour: '#6FA8B0', where: '66 coastal',
    label: 'King tide, 66 coastal places', wholeSky: false, bigSeas: false,
  },
  {
    type: 'DUST', name: 'Dust', glyph: '\uD83C\uDFDC\uFE0F', colour: '#f97316', where: '12 places',
    label: 'Dust, 12 places', wholeSky: false, bigSeas: false,
  },
  {
    type: 'AURORA', name: 'Aurora', glyph: '\uD83C\uDF0C', colour: '#8E86D6', where: 'sky-wide',
    label: 'Aurora, sky-wide', wholeSky: true, bigSeas: false,
  },
];

/**
 * The big-seas line's measurement fixture (big-seas plan F1): a day on `EV_ROWS[0]`'s own date, with
 * its high water on the SUNRISE so the sunset row on screen reads the FULL form WITH its action and
 * the longest line 2 (six structures). `BigSeasLine` reads `appNow()`, so the clock is rewound to
 * that morning rather than left on the wall clock, which would put the fixture in the past.
 */
const SEAS_DAY = {
  date: '2026-09-06',
  windowStart: '2026-09-06T05:30:00',
  windowEnd: '2026-09-06T08:15:00',
  hwTime: '2026-09-06T06:58:00',
  alignedEvent: 'SUNRISE',
  gapMinutes: 49,
  gapSide: 'BEFORE',
  waveHeightM: 4.1,
  waveDirectionDeg: 15,
  wavePeriodS: 11,
  structures: Array.from({ length: 6 }, (_, i) => ({
    locationId: i + 1, label: `Pier ${i + 1}`, structure: 'PIER', waveHeightM: 4, waveDirectionDeg: 15,
    wavePeriodS: 11, facesDeg: 45, hwTime: '2026-09-06T06:58:00', aligned: true,
  })),
  otherWindows: 0,
};
// The sunrise row the line jumps to, so the action ("On the sunrise ›") is drawn as it ships.
const SEAS_EVENTS = [
  { ...EV_ROWS[0] },
  {
    id: 'ev-0', kind: 'solar', eventType: 'SUNRISE', label: 'Today’s sunrise', time: '06:20',
    date: '2026-09-06', dayLabel: 'Today', served: true, bestRating: 3, scored: true, badges: [],
  },
];

const TIDE_FACT = {
  locationName: 'Bamburgh Castle', state: 'MID', direction: 'RISING', range: '4.3 m',
  rangeAnomaly: 'about average', curve: [0, 0.3, 0.7, 1, 0.6, 0.2, 0], windowPosition: 0.32,
  windowLevel: 0.2, sunrisePosition: 0.32, sunsetPosition: 0.7,
  extremes: [{ kind: 'LW', position: 0.3, time: '07:30' }], heightAtWindow: '0.9 m',
};
const TIDE_MODEL = {
  visible: true, fitKnown: true, unserved: false, representative: 'Bamburgh Castle',
  namedCoastal: Array.from({ length: 16 }, (_, i) => ({ name: `Coast ${i}` })),
  dimmed: [{ name: 'Coast 1' }, { name: 'Coast 2' }, { name: 'Coast 3' }], matched: [],
  dominantWant: 'HIGH', dominantWantCount: 3, nextFitRow: EV_ROWS[1], nextFitAny: EV_ROWS[1],
};

/**
 * The bottom-left stack as `MapView` builds it since Fell F5f: the legend BAR (colour ramp, Poor to Worth it, and a caret;
 * about 260px wide, closed). The tide strip left this corner for the toolbar's Tide menu, so the `tide*` surfaces now
 * measure the same corner as `none`.
 */
function BottomLeftStack() {
  const [blRef] = useChromeBlHeight();
  const wide = window.innerWidth >= 640;
  return (
    <div ref={blRef} className="wf-map-chrome-bl" data-testid="wf-map-chrome-bl">
      {wide && <MapLegendPanel
        open={false}
        onOpenChange={noop}
        handoverFraction={0.5}
        ringsEnabled={false}
        onToggleRings={noop}
        hasHome
        reachMeasured
        colourKey={LEGEND_KEY}
        countsProps={{
          activeMapEvent: null,
          bigSeasCount: 0,
          filterActiveCount: 0,
          counts: {
            noPicks: false, scopedOwnCount: spots.length, scopeOwnCount: spots.length, scopedRatedCount: spots.length,
            standFooterCount: 0,
          },
          secondLine: null,
        }}
      />}
    </div>
  );
}

function Chips() {
  return (
    <div id="r5-chips">
      {/* ⚠️ **This markup must stay byte-identical to `MapLabels.jsx`'s own chip.** It shipped
          missing two children — the `TideWave` glyph and the `N★` badge — and every measured box
          came out 26-45px (17-28%) too narrow. That is not cosmetic: the whole question is whether
          a box still fits beside a widened obstacle, and under-measuring every box biases every
          answer toward "it fits". It also mis-sizes `mapDxOffsets`, which is derived from the box's
          own width. Two independent review lenses caught it, and correcting it changed the
          headline result. If you touch the real chip, touch this. */}
      {spots.map((s) => {
        const hasRating = Number.isFinite(s.rating);
        return (
          <button
            key={s.name}
            type="button"
            className="wf-maplab-chip"
            data-r5-chip={s.name}
            data-tide={s.onTheLight ? 'true' : undefined}
            data-topic-mark={s.topicMarks ? 'true' : undefined}
          >
            <i
              className="wf-maplab-chip-m"
              style={{ background: hasRating ? rampFor('dark').hex(s.rating) : 'var(--color-plex-border-light)' }}
            />
            <b className="wf-maplab-chip-n">{s.name}</b>
            {s.onTheLight && <TideWave className="wf-maplab-chip-tw" />}
            {hasRating && <em className="wf-maplab-chip-r">{s.rating}★</em>}
          </button>
        );
      })}
      {REGION_NAMES.map((rid) => (
        <span key={rid} className="wf-maplab-region" data-r5-region={rid}>{rid}</span>
      ))}
      {REGION_NAMES.map((rid) => (
        <span key={`t-${rid}`} className="wf-maplab-region" data-tiny="true" data-r5-region-tiny={rid}>{rid}</span>
      ))}
      <span className="wf-hm" data-r5-home="1"><i className="wf-hm-mk" /><span className="wf-hm-lb">HOME</span></span>
      {['25 mi', '50 mi', '1h 30m', '45m'].map((t) => (
        <span key={t} className="wf-ringlb" data-r5-ring={t}>{t}</span>
      ))}
    </div>
  );
}

/**
 * The desktop/tablet toolbar as `MapView` mounts it (Fell F5f): the REAL `MapToolbar` (Regions, List, Tide, Filters), the
 * first row of `.wf-map-chrome-tl`. Not drawn on a phone, where the peek sheet replaces it.
 */
function Toolbar() {
  const jumpRows = REGION_NAMES.map((name, i) => ({
    name, driveMinutes: 25 + i * 14, beyondArea: i > 2, bestRating: 5 - (i % 4),
  }));
  if (IS_PHONE) return null;
  return (
    <MapToolbar
      regionsJumpProps={{
        open: false, onOpenChange: noop, rows: jumpRows, onSelectRegion: noop, activeRegion: null, resetLabel: null,
        onReset: noop,
      }}
      filtersPopoverProps={{
        open: false, onOpenChange: noop, minStars: 0, onSelectMinStars: noop, activeTypeFilters: new Set(),
        onToggleType: noop, subjectChips: MAP_FILTER_CHIPS, seasonalFeatures: [], role: 'PRO_USER', driveTimeFilter: 0,
        onSelectDriveTime: noop, darkSkyFilter: false, onToggleDarkSky: noop, darkSkyThreshold: 4, hasHome: true,
        heatArea: true, onSelectScope: noop, areaLabel: 'My area', activeCount: 1, filteredCount: spots.length,
        scopeCount: spots.length, onClearAll: noop,
      }}
      list={{ offered: true, reason: null, onPress: noop }}
      tide={{
        model: TIDE_MODEL,
        tide: TIDE_FACT,
        locked: false,
        open: false,
        onToggle: noop,
        onClose: noop,
        activeRow: EV_ROWS[0],
        sunriseTime: '06:22',
        sunsetTime: '20:14',
        onSelectEv: noop,
        mapPaneRef: { current: null },
        onHeightChange: noop,
        upsell: {
          open: false, id: 'u', rootRef: { current: null }, openerRef: { current: null }, onOpen: noop,
          onTeaserGone: noop, onClose: noop, onFocusAway: noop,
        },
      }}
    />
  );
}

/**
 * The chrome that is on screen in every ordinary map state — mounted from the REAL components, not
 * approximated as rectangles.
 *
 * ⚠️ The first cut of this measurement modelled the old top-right cluster as a single invented box, and a review
 * lens showed the panels' collateral count flipping at a plausible taller value, i.e. the guess was load-bearing.
 * Mounting the real thing is the only way to stop that being a free parameter (since Fell F5f the cluster is the
 * toolbar inside `.wf-map-chrome-tl`, and the counts footer is the legend popover's).
 */
function AlwaysOnChrome({ which }) {
  return (
    <>
      {/* ⚠️ `!isMobile` in `MapView.jsx` — the Legend panel is withheld on a phone, where the
          bottom bar occupies that corner. Without this gate the harness drew a 98x36 chip at 390px
          that the app never renders. */}
      <BottomLeftStack />

      <div
        data-testid="photocast-scored-legend"
        className="absolute bottom-2 right-[54px] z-[1100] bg-plex-surface/80 backdrop-blur-sm
          text-plex-text-secondary rounded-full px-3 py-1 border border-plex-border/30 wf-map-scored-legend"
        style={{ fontSize: '11px' }}
      >
        ★ PhotoCast-scored locations shown
      </div>

      {/* ⚠️ A REAL Leaflet map, not a reproduction of one.
          `MapLabels` seeds Leaflet's bottom-right corner from a second root, and three successive
          attempts to hand-build that corner were each wrong in the same direction — too small, so
          biased toward "it fits": the attribution stopped at "© OpenStreetMap"; then it was not
          nested under `.leaflet-container`, which supplies the production font and zeroes the
          control's margin; then it omitted the inline Ukrainian-flag SVG Leaflet's own prefix
          carries whenever `Browser.inlineSvg` is true, as it is in this Chromium.

          Mounting the real thing ends that class of error rather than patching its instances.
          `MapContainer` builds the container, the zoom control and the attribution control itself,
          with Leaflet's own prefix; the `TileLayer` contributes the app's Esri attribution string
          verbatim; and the home control is added through the same `L.Control` API `MapView` uses,
          with the same class names, rather than as markup. No tiles are needed — the controls
          render regardless, and it is only their rects this measures. */}
      <MapContainer
        bounds={mapBounds}
        boundsOptions={{ padding: [28, 28] }}
        zoomControl
        zoomSnap={0}
        attributionControl
        style={{ position: 'absolute', inset: 0, background: 'transparent' }}
      >
        <TileLayer
          url="https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}"
          attribution="Tiles &copy; Esri &mdash; Esri, HERE, Garmin, &copy; OpenStreetMap contributors, GIS User Community"
        />
        <BottomRightCorner />
      </MapContainer>

    </>
  );
}

function Harness() {
  const which = window.__R5_SURFACE__;
  const paneRef = React.useRef(null);
  return (
    // ⚠️ The map frame is NOT the viewport. `App.jsx` pads `<main>` by `sm:px-4` (32px total, at
    // >=640px only) and `WindowFirstShell` wraps the pane in a block capped at `WRAP_MAX_WIDTH`
    // (1080px). So a 1280px window yields a 1080px frame, and 1024/820 yield 992/788 — different
    // projections and different chrome coordinates from the ones a viewport-wide frame produces.
    <main className="wf-r5-main">
      <div className="wf-r5-wrap">
        <div className="wf-shell">
          <div className="wf-body wf-body--map">
            <div
              ref={paneRef}
              className="flex flex-col flex-1 min-h-0 wf-map-tab"
            >
          <div
            id="r5-frame"
            style={{ position: 'relative', flex: 1, minHeight: 0, overflow: 'hidden' }}
          >
            <div className="wf-map-chrome-tl" data-testid="wf-map-chrome-tl">
              <Toolbar />
              <WindowControl
                events={EV_ROWS}
                activeIndex={0}
                onSelect={noop}
                onOpenChange={noop}
                open={false}
                verdicts={new Map([['ev-1', { tier: 'GO' }], ['ev-2', { tier: 'MARGINAL' }], ['ev-3', { tier: 'MARGINAL' }]])}
                scopeIsArea
                landingLabel="Tonight · sunset"
                onReopenLanding={noop}
                onOpenWindowPanel={noop}
              />
              {(which === 'seas' || which === 'seasTopics') && (
                <BigSeasLine
                  bigSeas={[SEAS_DAY]}
                  evRow={EV_ROWS[0]}
                  events={SEAS_EVENTS}
                  onSelectEv={noop}
                />
              )}
              {/* The phone rules as shipped (`MapView`): `isMobile` below 640px (the empty state is not
                  drawn), and the row is SUPPRESSED while the big-seas line shows (owner, 2026-10-23). */}
              {(which === 'topics' || which === 'seasTopics') && (
                <MapTopicChips
                  chips={TOPIC_CHIPS}
                  selectedType={null}
                  onToggle={noop}
                  isMobile={IS_PHONE}
                  suppressed={IS_PHONE && which === 'seasTopics'}
                />
              )}
              {which === 'topicsEmpty' && (
                <MapTopicChips chips={[]} selectedType={null} onToggle={noop} isMobile={IS_PHONE} />
              )}
            </div>
            {which === 'win' && (
              <MapWindowPanel
                row={EV_ROWS[0]}
                verdict={{ tier: 'GO' }}
                note="Nine regions in your area have a sunset answer for this window."
                rows={PANEL_ROWS}
                scopeIsArea
                onClose={noop}
                onSelectRegion={noop}
              />
            )}
            {which === 'reg' && (
              <MapRegionPanel
                row={EV_ROWS[0]}
                region={PANEL_ROWS[0]}
                locations={LOCATIONS}
                gloss={{
                  headline: 'A clean western horizon',
                  detail: 'Low cloud clears through the afternoon, leaving mid-level canvas for the last hour.',
                }}
                onBack={noop}
                onClose={noop}
                onZoomToRegion={noop}
                onOpenLocationSheet={noop}
              />
            )}
            <AlwaysOnChrome which={which} />
            <Chips />
              </div>
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}

createRoot(document.getElementById('root')).render(<StrictMode><Harness /></StrictMode>);
