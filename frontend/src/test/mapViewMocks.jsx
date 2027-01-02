/**
 * The shared module mocks for the tests that render the real `MapView` (Leaflet, the layers that need a real Leaflet
 * pane, auth, the viewport hook, and the network modules the tab touches on mount).
 *
 * <p>Import this file FIRST in a test (before `MapView` and anything that imports it): its `vi.mock` calls are
 * registered when it runs, so the later imports see the mocks. The two knobs a test turns are on
 * {@link mapViewState}; reset them in `beforeEach`.
 *
 * <p>The factories are built once inside `vi.hoisted` and handed to `vi.mock` by name, so each mock is defined in one
 * place and this file stays a short list of registrations rather than a copy of the inline mock blocks older map tests
 * carry.
 *
 * <p>The camera here records fits and does not move. A test that needs a map that does (`fitBounds` moving the
 * viewport and telling `useMapEvents` subscribers) hands its own as `mapViewState.liveMap`.
 */
import { vi } from 'vitest';

const kit = vi.hoisted(() => {
  // `labelProps` is the latest props the mocked `MapLabels` was drawn with; `fits` the `fitBounds` calls the camera made;
  // `inView` what the viewport's `contains` answers (the warning lens fits only when no covered place is in view).
  const state = {
    role: 'PRO_USER', isMobile: false, realSheets: false, labelProps: null, fits: [], inView: true,
    // Every Leaflet geometry layer created by hand (`L.polygon` ...) or added to the map, so a test can prove none was.
    geometryCalls: [], addedLayers: [],
    // Leaflet's attribution control, as far as the Met Office credit uses it.
    attribution: { options: { prefix: 'Leaflet' }, prefix: 'Leaflet', setPrefix(p) { this.prefix = p; } },
    // `{ map, useMapEvents }` standing in for both hooks, or null for the still camera below.
    liveMap: null,
  };
  const settled = (value) => vi.fn().mockResolvedValue(value);
  const nothing = () => ({ default: () => null });
  const viewport = { pad: () => ({ contains: () => true }), contains: () => state.inView };
  const noop = () => {};
  const geometryNode = (h) => () => h('div', { 'data-testid': 'leaflet-geometry' });
  return {
    state,
    leaflet: () => {
      const stubs = {
        icon: () => ({}),
        divIcon: (options) => ({ options }),
        point: (x, y) => ({ x, y }),
        latLngBounds: (points) => ({ points }),
      };
      // Any geometry layer made by hand is recorded, so a test can assert the warning lens made none.
      for (const name of ['polygon', 'rectangle', 'geoJSON', 'circle', 'circleMarker', 'polyline']) {
        stubs[name] = (...args) => { state.geometryCalls.push({ name, args }); return { addTo: () => ({}) }; };
      }
      return { default: stubs, ...stubs };
    },
    reactLeaflet: async () => {
      const { createElement: h } = await import('react');
      const geometry = geometryNode(h);
      return {
        // The container's own props are kept (`state.containerProps`), for a test of what MapView hands it.
        MapContainer: ({ children, ...props }) => {
          state.containerProps = props;
          return h('div', null, children);
        },
        TileLayer: () => null,
        Popup: ({ children }) => h('div', null, children),
        // Any geometry layer drawn through react-leaflet shows up as a node, so a test can assert none is.
        Polyline: geometry,
        Polygon: geometry,
        GeoJSON: geometry,
        Rectangle: geometry,
        Circle: geometry,
        CircleMarker: geometry,
        SVGOverlay: geometry,
        useMapEvents: (events) => (state.liveMap ? state.liveMap.useMapEvents(events) : null),
        useMap: () => state.liveMap?.map ?? ({
          attributionControl: state.attribution,
          eachLayer: noop,
          addLayer: (layer) => { state.addedLayers.push(layer); },
          getContainer: () => ({ clientHeight: 500 }),
          getZoom: () => 9,
          ...(state.fire ? { fire: state.fire } : {}),
          getBounds: () => viewport,
          once: noop,
          off: noop,
          flyTo: noop,
          fitBounds: (bounds, options) => { state.fits.push({ bounds, options }); },
        }),
      };
    },
    blankComponent: async () => {
      const { createElement: h } = await import('react');
      return { default: () => h('div') };
    },
    // Draws nothing but remembers what it was handed, so a test can read the lens's `warnCovered` and the chip spots.
    labelsProbe: async () => {
      const { createElement: h } = await import('react');
      return {
        default: (props) => {
          state.labelProps = props;
          return h('div', { 'data-testid': 'mock-map-labels' });
        },
      };
    },
    passThrough: async () => {
      const { createElement: h } = await import('react');
      return { default: ({ children }) => h('div', null, children) };
    },
    nothing,
    auth: () => ({ useAuth: () => ({ role: state.role }) }),
    isMobile: () => ({ useIsMobile: () => state.isMobile }),
    // `state.liteAlert` is the role-free alert a LITE reader's offer reads; null unless a test sets it.
    auroraStatus: () => ({ useAuroraStatus: () => ({ status: null, liteAlert: state.liteAlert ?? null }) }),
    auroraViewline: () => ({ useAuroraViewline: () => ({ viewline: null }) }),
    auroraApi: () => ({
      getAuroraLocations: settled([]),
      getAuroraForecastAvailableDates: settled([]),
      getAuroraForecastResults: settled([]),
    }),
    astroApi: () => ({ getAstroAvailableDates: settled([]), getAstroConditions: settled([]) }),
    drivesApi: () => ({}),
    travelApi: () => ({ fetchTravelDayRanges: settled([]) }),
  };
});

/** The reader's role and the phone flag, read by the mocked `useAuth` and `useIsMobile`. */
export const mapViewState = kit.state;

vi.mock('leaflet', kit.leaflet);
vi.mock('leaflet/dist/leaflet.css', () => ({}));
vi.mock('react-leaflet', kit.reactLeaflet);
vi.mock('../components/MapHeatLayer.jsx', kit.blankComponent);
vi.mock('../components/map/MapLabels.jsx', kit.labelsProbe);
// `realSheets` is read when `BottomSheet` is first imported: a test that wants the real sheet sets it before it
// dynamically imports `MapView` (see `MapViewRealSheets.test.jsx`). Every other test gets the passthrough.
vi.mock('../components/BottomSheet.jsx', async (importOriginal) => (kit.state.realSheets ? importOriginal() : kit.passThrough()));
vi.mock('../components/InfoTip.jsx', kit.nothing);
vi.mock('../components/AuroraViewlineOverlay.jsx', kit.nothing);
vi.mock('../context/AuthContext.jsx', kit.auth);
vi.mock('../hooks/useIsMobile.js', kit.isMobile);
vi.mock('../hooks/useAuroraStatus.js', kit.auroraStatus);
vi.mock('../hooks/useAuroraViewline.js', kit.auroraViewline);
vi.mock('../api/auroraApi.js', kit.auroraApi);
vi.mock('../api/astroApi.js', kit.astroApi);
vi.mock('../api/settingsApi.js', kit.drivesApi);
vi.mock('../api/travelDayApi.js', kit.travelApi);

/**
 * A still camera that also carries events, for a test of what one camera part tells another: it records fits in
 * `mapViewState.fits` like the default, and `on`/`off`/`fire` work. Hand it over as `mapViewState.liveMap`.
 *
 * @returns {{map: object, useMapEvents: function(): object}}
 */
export function listeningMap() {
  const handlers = {};
  const map = {
    eachLayer: () => {},
    addLayer: () => {},
    getContainer: () => ({ clientHeight: 500 }),
    getZoom: () => 9,
    getBounds: () => ({ pad: () => ({ contains: () => true }), contains: () => mapViewState.inView }),
    flyTo: () => {},
    fitBounds: (bounds, options) => { mapViewState.fits.push({ bounds, options }); },
    on: (names, fn) => { names.split(' ').forEach((n) => (handlers[n] ||= new Set()).add(fn)); },
    off: (names, fn) => { names.split(' ').forEach((n) => handlers[n]?.delete(fn)); },
    once: () => {},
    fire: (name) => { [...(handlers[name] ?? [])].forEach((fn) => fn()); },
  };
  return { map, useMapEvents: () => map };
}
