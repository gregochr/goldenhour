/**
 * The Map pane is mounted once and only hidden between visits, so Leaflet caches a 0x0 size. A door's
 * camera move made before it re-measures zooms to the cap (NaN -> Infinity -> `maxZoom`). The three
 * door controllers (`FitBoundsController`, `FlyToController`, `HeatBoundsController`) therefore hold
 * their move while `panelShown` is false and re-measure (`invalidateSize`) right before moving.
 *
 * The harness is a trimmed copy of `MapViewPlanHandoff.test.jsx`'s: a stable recording map, so the
 * order of `invalidateSize` / `fitBounds` / `flyTo` can be asserted.
 */
import React from 'react';
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import { act, render } from '@testing-library/react';

let cornerEl;
vi.mock('leaflet', () => {
  const icon = () => ({});
  const divIcon = (options) => ({ options });
  const point = (x, y) => ({ x, y });

  class Control {
    constructor(options = {}) { this.options = options; }

    addTo(map) {
      this._container = this.onAdd(map);
      this._container.classList.add('leaflet-control');
      map._corner.appendChild(this._container);
      return this;
    }

    remove() {
      this._container?.remove();
      return this;
    }
  }

  const DomEvent = {
    disableClickPropagation: () => {},
    disableScrollPropagation: () => {},
  };
  const latLngBounds = (points) => ({ points });
  const L = { icon, divIcon, point, Control, DomEvent, latLngBounds };
  return { default: L, ...L };
});
vi.mock('leaflet/dist/leaflet.css', () => ({}));

/** Camera calls in the order they happened: 'invalidateSize', 'fitBounds', 'flyTo'. */
const cameraLog = [];
/** The recorded args of each fit, aligned to the 'fitBounds' entries of `cameraLog`. */
const fitArgs = [];
/** The box Leaflet's container reports; `{clientWidth: 0, clientHeight: 0}` is a pane mounted behind `hidden`. */
let containerBox = { clientHeight: 500 };
/** The `resize` listeners the controllers registered with `map.once`, fired by `fireResize`. */
const resizeListeners = [];
const fireResize = () => resizeListeners.splice(0).forEach((fn) => fn());
const mockMap = {
  eachLayer: () => {},
  getContainer: () => containerBox,
  getZoom: () => 9,
  once: (event, fn) => { if (event === 'resize') resizeListeners.push(fn); },
  off: (event, fn) => {
    const at = resizeListeners.indexOf(fn);
    if (event === 'resize' && at >= 0) resizeListeners.splice(at, 1);
  },
  addControl: () => {},
  invalidateSize: () => { cameraLog.push('invalidateSize'); },
  flyTo: () => { cameraLog.push('flyTo'); },
  fitBounds: (bounds, options) => { cameraLog.push('fitBounds'); fitArgs.push([bounds, options]); },
};

vi.mock('react-leaflet', () => ({
  MapContainer: ({ children }) => <div data-testid="map-container">{children}</div>,
  TileLayer: () => null,
  Popup: ({ children }) => <div>{children}</div>,
  Polyline: () => null,
  useMapEvents: () => null,
  useMap: () => {
    mockMap._corner = cornerEl;
    return mockMap;
  },
}));

vi.mock('../components/MapHeatLayer.jsx', () => ({
  default: () => <div data-testid="map-heat-layer" />,
}));
vi.mock('../components/map/MapLabels.jsx', () => ({ default: () => null }));
vi.mock('../components/map/MapCallout.jsx', () => ({ default: () => null }));
// MapView mounts the docked place panel on every width but the phone: it takes the card's probe above.
vi.mock('../components/map/MapPlacePanel.jsx', () => import('../components/map/MapCallout.jsx'));
vi.mock('../components/map/FiltersPopover.jsx', () => ({
  default: () => null,
  DRIVE_TIME_TIERS: [[0, 'Any'], [45, '45 min'], [90, '1h 30'], [150, '2h 30']],
}));
vi.mock('../context/AuthContext.jsx', () => ({ useAuth: () => ({ role: 'PRO_USER' }) }));
// A door already waiting when the map mounts fits without animation (the map's first frame), so these expect
// `animate: false` for it.
/** The phone layout, switched per test. */
let phone = false;
vi.mock('../hooks/useIsMobile.js', () => ({ useIsMobile: () => phone }));
vi.mock('../hooks/useAuroraStatus.js', () => ({ useAuroraStatus: () => ({ status: null }) }));
vi.mock('../hooks/useAuroraViewline.js', () => ({ useAuroraViewline: () => ({ viewline: null }) }));
vi.mock('../api/auroraApi.js', () => ({
  getAuroraNights: vi.fn().mockResolvedValue({ nights: [], currentNightEndsAt: null }),
  getAuroraLocations: vi.fn().mockResolvedValue([]),
  getAuroraForecastResults: vi.fn().mockResolvedValue([]),
  getAuroraForecastAvailableDates: vi.fn().mockResolvedValue([]),
}));
vi.mock('../api/settingsApi.js', () => ({}));
vi.mock('../api/astroApi.js', () => ({
  getAstroConditions: vi.fn().mockResolvedValue([]),
  getAstroAvailableDates: vi.fn().mockResolvedValue([]),
}));
vi.mock('../api/travelDayApi.js', () => ({ fetchTravelDayRanges: vi.fn().mockResolvedValue([]) }));
vi.mock('../components/BottomSheet.jsx', () => ({ default: ({ children }) => <div>{children}</div> }));
vi.mock('../components/InfoTip.jsx', () => ({ default: () => null }));
vi.mock('../components/AuroraViewlineOverlay.jsx', () => ({ default: () => null }));

import MapView from '../components/MapView.jsx';

const TODAY = '2026-01-15';

const slot = (rating) => ({
  rating, solarEventTime: `${TODAY}T16:12:00`, fierySkyPotential: 70, goldenHourPotential: 60,
});
const NEAR = {
  id: 1, name: 'Near', lat: 55.61, lon: -1.71, regionName: 'North East', locationType: ['LANDSCAPE'],
  forecastsByDate: new Map([[TODAY, { sunset: slot(5) }]]),
};
const FAR = {
  id: 3, name: 'Far', lat: 54.45, lon: -3.0, regionName: 'Lake District', locationType: ['LANDSCAPE'],
  forecastsByDate: new Map([[TODAY, { sunset: slot(5) }]]),
};
const LOCATIONS = [NEAR, FAR];

const spotOf = (loc) => ({
  id: loc.id, name: loc.name, lat: loc.lat, lng: loc.lon, regionName: loc.regionName,
  rid: loc.regionName, bortleClass: 4, r: [5],
});

const HEAT = {
  enabled: true,
  hasHome: false,
  spots: LOCATIONS.map(spotOf),
  areaSpots: [spotOf(NEAR)],
  pointsByKey: new Map([[`${TODAY}:SUNSET`, []]]),
  windows: [
    {
      key: `${TODAY}:SUNSET`, date: TODAY, targetType: 'SUNSET', label: 'Tonight sunset', time: '16:12', bestRating: 5, conf: 1,
    },
  ],
  areaBounds: [[54.3, -3.4], [55.7, -1.3]],
  catalogueBounds: [[53.9, -3.4], [55.7, -1.3]],
};

const DOOR_BASE = {
  source: 'plan', eventType: 'SUNSET', date: TODAY, region: null,
  minRating: null, limitMinutes: null, locationName: null,
};
const PINS = [[55.61, -1.71], [54.45, -3.0]];

function tree(props) {
  return (
    <MapView
      locations={LOCATIONS}
      date={TODAY}
      autoEventType="SUNSET"
      forecastDates={[TODAY]}
      heat={HEAT}
      {...props}
    />
  );
}

async function renderTab(props) {
  let result;
  await act(async () => { result = render(tree(props)); });
  return result;
}

async function update(rerender, props) {
  await act(async () => { rerender(tree(props)); });
}

const fits = () => cameraLog.filter((c) => c === 'fitBounds').length;
const flies = () => cameraLog.filter((c) => c === 'flyTo').length;

beforeEach(() => {
  phone = false;
  localStorage.clear();
  cameraLog.length = 0;
  fitArgs.length = 0;
  containerBox = { clientHeight: 500 };
  resizeListeners.length = 0;
  cornerEl = document.createElement('div');
  cornerEl.className = 'leaflet-bottom leaflet-right';
  document.body.appendChild(cornerEl);
});

afterEach(() => {
  localStorage.clear();
  cornerEl.remove();
  vi.clearAllMocks();
});

describe('MapView door camera - held while the Map pane is hidden', () => {
  it('a focusPoints fit waits for panelShown, re-measures first, then fits once with the door options', async () => {
    const door = { ...DOOR_BASE, focusPoints: PINS, nonce: 1 };
    const { rerender } = await renderTab({ planHandoff: door, panelShown: false });
    expect(fits()).toBe(0);

    cameraLog.length = 0;
    await update(rerender, { planHandoff: door, panelShown: true });
    expect(fits()).toBe(1);
    expect(fitArgs[0][0].points).toEqual(PINS);
    expect(fitArgs[0][1]).toEqual({ padding: [60, 60], maxZoom: 12, animate: false });
    expect(cameraLog.indexOf('invalidateSize')).toBeGreaterThanOrEqual(0);
    expect(cameraLog.indexOf('invalidateSize')).toBeLessThan(cameraLog.indexOf('fitBounds'));
  });

  it('a pane visible throughout fits once; a plain rerender or hide/show with the same nonce does not refit', async () => {
    const door = { ...DOOR_BASE, focusPoints: PINS, nonce: 1 };
    const { rerender } = await renderTab({ planHandoff: door, panelShown: true });
    expect(fits()).toBe(1);

    await update(rerender, { planHandoff: door, panelShown: true });
    await update(rerender, { planHandoff: door, panelShown: false });
    await update(rerender, { planHandoff: door, panelShown: true });
    expect(fits()).toBe(1);
  });

  it('a door arriving while hidden fits on return, and a repeat door (new nonce) fits again', async () => {
    const { rerender } = await renderTab({ planHandoff: null, panelShown: false });
    await update(rerender, { planHandoff: { ...DOOR_BASE, focusPoints: PINS, nonce: 1 }, panelShown: false });
    expect(fits()).toBe(0);
    await update(rerender, { planHandoff: { ...DOOR_BASE, focusPoints: PINS, nonce: 1 }, panelShown: true });
    expect(fits()).toBe(1);
    await update(rerender, { planHandoff: { ...DOOR_BASE, focusPoints: PINS, nonce: 2 }, panelShown: true });
    expect(fits()).toBe(2);
  });

  it('the hold follows panelShown, not paneVisible: window blur alone does not hold a fit', async () => {
    await renderTab({
      planHandoff: { ...DOOR_BASE, focusPoints: PINS, nonce: 1 },
      panelShown: true,
      paneVisible: false,
    });
    expect(fits()).toBe(1);
  });

  it('a locationName door flies only once the pane is shown, after a re-measure', async () => {
    const door = { ...DOOR_BASE, locationName: 'Near', nonce: 1 };
    const { rerender } = await renderTab({ planHandoff: door, panelShown: false });
    expect(flies()).toBe(0);

    cameraLog.length = 0;
    await update(rerender, { planHandoff: door, panelShown: true });
    expect(flies()).toBe(1);
    expect(cameraLog.indexOf('invalidateSize')).toBeLessThan(cameraLog.indexOf('flyTo'));
  });

  it('a region jump (HeatBoundsController) made while hidden fits only on becoming shown, once', async () => {
    const { rerender } = await renderTab({ planHandoff: null, panelShown: false });
    expect(fits()).toBe(0);

    const door = { ...DOOR_BASE, region: 'Lake District', nonce: 1 };
    await update(rerender, { planHandoff: door, panelShown: false });
    expect(fits()).toBe(0);

    cameraLog.length = 0;
    await update(rerender, { planHandoff: door, panelShown: true });
    expect(fits()).toBe(1);
    expect(cameraLog.indexOf('invalidateSize')).toBeLessThan(cameraLog.indexOf('fitBounds'));
    expect(fitArgs.at(-1)[1].animate).toBe(false);

    await update(rerender, { planHandoff: door, panelShown: false });
    await update(rerender, { planHandoff: door, panelShown: true });
    expect(fits()).toBe(1);
  });

  it('a pane mounted behind `hidden` is panelShown (true) but 0x0: a focusPoints fit holds, then fits once on resize', async () => {
    containerBox = { clientWidth: 0, clientHeight: 0 };
    const door = { ...DOOR_BASE, focusPoints: PINS, nonce: 1 };
    await renderTab({ planHandoff: door, panelShown: true });
    expect(fits()).toBe(0);
    expect(resizeListeners.length).toBeGreaterThan(0);

    containerBox = { clientWidth: 1200, clientHeight: 600 };
    cameraLog.length = 0;
    await act(async () => { fireResize(); });
    expect(fits()).toBe(1);
    expect(fitArgs[0][0].points).toEqual(PINS);
    expect(fitArgs[0][1]).toEqual({ padding: [60, 60], maxZoom: 12, animate: false });
    expect(cameraLog.indexOf('invalidateSize')).toBeLessThan(cameraLog.indexOf('fitBounds'));

    await act(async () => { fireResize(); });
    expect(fits()).toBe(1);
  });

  it('a pane mounted behind `hidden` but panelShown: a locationName fly holds, then flies once on resize', async () => {
    containerBox = { clientWidth: 0, clientHeight: 0 };
    const door = { ...DOOR_BASE, locationName: 'Near', nonce: 1 };
    await renderTab({ planHandoff: door, panelShown: true });
    expect(flies()).toBe(0);

    containerBox = { clientWidth: 1200, clientHeight: 600 };
    await act(async () => { fireResize(); });
    expect(flies()).toBe(1);
    await act(async () => { fireResize(); });
    expect(flies()).toBe(1);
  });

  describe('a window door frames home and its best place (frame: home-and-place)', () => {
    const HOME = { lat: 55.0, lon: -1.6 };
    /** The fits made by the door's `FitBoundsController` (a `{points}` bounds), not the heat field's. */
    const doorFits = () => fitArgs.filter(([bounds]) => bounds?.points);
    const framed = { ...DOOR_BASE, locationName: 'Far', frame: 'home-and-place' };

    it('fits [home, place] with maxZoom 11 and the door insets, and does not fly', async () => {
      await renderTab({ planHandoff: { ...framed, nonce: 1 }, homeCoords: HOME });
      expect(doorFits()).toHaveLength(1);
      expect(flies()).toBe(0);
      expect(doorFits()[0][0].points).toEqual([[55.0, -1.6], [FAR.lat, FAR.lon]]);
      expect(doorFits()[0][1]).toEqual({
        paddingTopLeft: [80, 90], paddingBottomRight: [80, 90], maxZoom: 11, animate: false,
      });
    });

    it('uses the phone insets (clear of the 74px peek sheet) on a phone', async () => {
      phone = true;
      await renderTab({ planHandoff: { ...framed, nonce: 1 }, homeCoords: HOME });
      expect(doorFits()).toHaveLength(1);
      expect(doorFits()[0][1]).toEqual({
        paddingTopLeft: [48, 90], paddingBottomRight: [48, 150], maxZoom: 11, animate: false,
      });
    });

    it('holds at 0x0 and fits once on resize', async () => {
      containerBox = { clientWidth: 0, clientHeight: 0 };
      await renderTab({ planHandoff: { ...framed, nonce: 1 }, homeCoords: HOME });
      expect(doorFits()).toHaveLength(0);
      containerBox = { clientWidth: 1200, clientHeight: 600 };
      await act(async () => { fireResize(); });
      expect(doorFits()).toHaveLength(1);
      expect(doorFits()[0][1].maxZoom).toBe(11);
    });

    it('flies to the place when there is no home coordinate', async () => {
      await renderTab({ planHandoff: { ...framed, nonce: 1 }, homeCoords: null });
      expect(doorFits()).toHaveLength(0);
      expect(flies()).toBe(1);
    });

    it('flies to the place under an away origin, which draws no home', async () => {
      await renderTab({
        planHandoff: { ...framed, nonce: 1 },
        homeCoords: HOME,
        origin: { id: 7, name: 'Lake District', baseName: 'Keswick' },
      });
      expect(doorFits()).toHaveLength(0);
      expect(flies()).toBe(1);
    });

    it('a place door without the frame still flies, even with a home', async () => {
      await renderTab({ planHandoff: { ...DOOR_BASE, locationName: 'Near', nonce: 1 }, homeCoords: HOME });
      expect(doorFits()).toHaveLength(0);
      expect(flies()).toBe(1);
    });
  });
});

// The map's first frame is not animated: a CSS zoom left pending there would finish after the Ask camera's flight.
describe('MapView — the door waiting when the map first mounted jumps, a later one animates', () => {
  const NEXT = [[55.0, -2.0], [54.0, -2.5]];
  const animateOf = (points) => fitArgs.find(([b]) => JSON.stringify(b.points) === JSON.stringify(points))[1].animate;
  const door = (focusPoints, nonce) => ({ ...DOOR_BASE, focusPoints, nonce });

  it('jumps for the mount door and animates the door after it', async () => {
    const { rerender } = await renderTab({ planHandoff: door(PINS, 1) });
    expect(animateOf(PINS)).toBe(false);

    await update(rerender, { planHandoff: door(NEXT, 2) });

    expect(animateOf(NEXT)).toBe(true);
  });

  it('animates the first door on a map that mounted without one', async () => {
    const { rerender } = await renderTab({});

    await update(rerender, { planHandoff: door(PINS, 1) });

    expect(animateOf(PINS)).toBe(true);
  });
});
