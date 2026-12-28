/**
 * `MapView`'s side of Find (find-and-favourites-plan.md F1): a place or region picked in Find on the Map tab.
 *
 * <p>The harness is `MapViewAsk.test.jsx`'s own — a minimal `L.Control`, `react-leaflet` reduced to a container,
 * and every child that adds nothing here mocked to a probe that captures its props — so what is asserted is what
 * `MapView` HANDS each child and what the Leaflet map was asked to do, never a re-derivation. The clock's `Date`
 * is fixed: `isForwardableRow` asks whether a window is over by the real calendar.
 */
import React from 'react';
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import {
  act, fireEvent, render, screen,
} from '@testing-library/react';

const h = vi.hoisted(() => ({
  flyTo: vi.fn(),
  fire: vi.fn(),
  corner: null,
  labels: [],
  filters: [],
  inert: () => ({ default: () => null }),
  // A data endpoint that answers "nothing yet", one per name.
  empty: (...names) => Object.fromEntries(names.map((name) => [name, vi.fn().mockResolvedValue([])])),
}));

// Only what MapView reads of Leaflet: a Control that mounts its own element, and the three constructors.
vi.mock('leaflet', () => {
  function Control() {}
  Control.prototype.addTo = function addTo(map) {
    this._container = this.onAdd(map);
    map._corner.appendChild(this._container);
    return this;
  };
  Control.prototype.remove = function remove() {
    this._container?.remove();
    return this;
  };
  const L = {
    icon: () => ({}),
    divIcon: (options) => ({ options }),
    point: (x, y) => ({ x, y }),
    latLngBounds: (points) => points,
    Control,
    DomEvent: { disableClickPropagation() {}, disableScrollPropagation() {} },
  };
  return { default: L, ...L };
});
vi.mock('leaflet/dist/leaflet.css', () => ({}));
vi.mock('react-leaflet', () => {
  const noop = () => {};
  const none = () => null;
  const wrap = ({ children }) => <div>{children}</div>;
  return {
    MapContainer: wrap,
    Popup: wrap,
    TileLayer: none,
    Polyline: none,
    useMapEvents: none,
    useMap: () => ({
      eachLayer: noop,
      once: noop,
      off: noop,
      fitBounds: noop,
      addControl: noop,
      getZoom: () => 9,
      getContainer: () => ({ clientHeight: 500 }),
      flyTo: h.flyTo,
      fire: h.fire,
      _corner: h.corner,
    }),
  };
});

// Children that add nothing here: inert, or a probe that records what MapView handed it.
vi.mock('../components/MapHeatLayer.jsx', h.inert);
vi.mock('../components/map/AskCameraController.jsx', h.inert);
vi.mock('../components/InfoTip.jsx', h.inert);
vi.mock('../components/AuroraViewlineOverlay.jsx', h.inert);
vi.mock('../components/BottomSheet.jsx', () => ({ default: ({ children }) => <>{children}</> }));
vi.mock('../components/map/MapLabels.jsx', () => ({ default: (props) => { h.labels.push(props); return null; } }));
vi.mock('../components/map/MapCallout.jsx', () => ({
  default: ({ location }) => <b data-testid="probe-callout-name">{location?.name}</b>,
}));
// MapView mounts the docked place panel on every width but the phone: it takes the card's probe above.
vi.mock('../components/map/MapPlacePanel.jsx', () => import('../components/map/MapCallout.jsx'));
vi.mock('../components/map/FiltersPopover.jsx', () => ({
  default: (props) => { h.filters.push(props); return null; },
  DRIVE_TIME_TIERS: [[0, 'Any'], [45, '45 min']],
}));
vi.mock('../context/AuthContext.jsx', () => ({ useAuth: () => ({ role: 'PRO_USER' }) }));
vi.mock('../hooks/useIsMobile.js', () => ({ useIsMobile: () => false }));
vi.mock('../hooks/useAuroraStatus.js', () => ({ useAuroraStatus: () => ({ status: null }) }));
vi.mock('../hooks/useAuroraViewline.js', () => ({ useAuroraViewline: () => ({ viewline: null }) }));
vi.mock('../api/auroraApi.js', () => ({
  ...h.empty('getAuroraLocations', 'getAuroraForecastResults', 'getAuroraForecastAvailableDates'),
  getAuroraNights: vi.fn().mockResolvedValue({ nights: [], currentNightEndsAt: null }),
}));
vi.mock('../api/astroApi.js', () => h.empty('getAstroConditions', 'getAstroAvailableDates'));
vi.mock('../api/travelDayApi.js', () => h.empty('fetchTravelDayRanges'));
vi.mock('../api/settingsApi.js', () => ({}));

import MapView from '../components/MapView.jsx';
import PlanSearch from '../components/PlanSearch.jsx';
import { reachLensStub } from './reachLensStub.js';
import { ANY_TIER_ID } from '../utils/reachLens.js';
import { favouritesValue } from './favouritesKit.jsx';
import { FavouritesContext } from '../context/FavouritesContext.jsx';

const TODAY = '2026-01-15';

/** Three places, one per case: shown by the floor, hidden by it, and outside the planning area. */
const PLACES = [
  ['Near', 55.61, -1.71, 'North East', 5],
  ['Weak', 55.62, -1.72, 'North East', 1],
  ['Far', 54.45, -3.0, 'Lake District', 5],
];
const [NEAR, WEAK, FAR] = PLACES.map(([name, lat, lon, regionName, rating], i) => {
  const day = (time) => ({
    rating, solarEventTime: `${TODAY}T${time}:00`, fierySkyPotential: 70, goldenHourPotential: 60,
  });
  return {
    id: i + 1,
    name,
    lat,
    lon,
    regionName,
    locationType: ['LANDSCAPE'],
    forecastsByDate: new Map([[TODAY, { sunset: day('16:12'), sunrise: day('08:12') }]]),
  };
});
const LOCATIONS = [NEAR, WEAK, FAR];

const heatFor = (hasHome) => {
  const spot = (l) => ({
    id: l.id, name: l.name, lat: l.lat, lng: l.lon, regionName: l.regionName, rid: l.regionName, bortleClass: 4, r: [5],
  });
  const windows = ['SUNSET', 'SUNRISE'].map((targetType) => ({
    key: `${TODAY}:${targetType}`,
    date: TODAY,
    targetType,
    label: `Tonight ${targetType.toLowerCase()}`,
    time: targetType === 'SUNSET' ? '16:12' : '08:12',
    bestRating: 5,
    conf: 1,
  }));
  return {
    enabled: true,
    hasHome,
    spots: LOCATIONS.map(spot),
    areaSpots: [NEAR, WEAK].map(spot),
    pointsByKey: new Map(windows.map((w) => [w.key, []])),
    windows,
    areaBounds: [[54.3, -3.4], [55.7, -1.3]],
    catalogueBounds: [[53.9, -3.4], [55.7, -1.3]],
  };
};
const HEAT = heatFor(false);
const HEAT_WITH_HOME = heatFor(true);

let view;
/** A favourites value for the Regions list's Your places entries; null leaves the map with no provider. */
let favourites = null;
/** MapView with the fixture's props, mounted the first time and updated after: `over` is what a test changes. */
const show = async (over = {}, sibling = null) => {
  // A fragment from the start, so a sibling arriving later (Find, in the shell's tree) never remounts the map.
  const ui = (
    <>
      <MapView
        locations={LOCATIONS}
        date={TODAY}
        autoEventType="SUNSET"
        forecastDates={[TODAY]}
        heat={HEAT}
        {...over}
      />
      {sibling}
    </>
  );
  const tree = favourites ? <FavouritesContext.Provider value={favourites}>{ui}</FavouritesContext.Provider> : ui;
  await act(async () => { if (view) view.rerender(tree); else view = render(tree); });
};
const renderTab = show;
const rerenderTab = show;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(`${TODAY}T10:00:00Z`));
  localStorage.clear();
  h.labels.length = 0;
  h.filters.length = 0;
  h.corner = document.body.appendChild(document.createElement('div'));
  h.corner.className = 'leaflet-bottom leaflet-right';
  view = null;
  favourites = null;
});

afterEach(() => {
  view?.unmount();
  vi.useRealTimers();
  localStorage.clear();
  h.corner.remove();
  vi.clearAllMocks();
});

const pickOf = (over = {}) => ({
  kind: 'location', id: WEAK.id, name: 'Weak', nonce: 1, ...over,
});
const nearPick = (over = {}) => pickOf({ id: NEAR.id, name: 'Near', ...over });
/** The place names the label layer was last handed, the selected place included. */
const lastLabelNames = () => (h.labels.at(-1)?.spots ?? []).map((s) => s.name);
const calloutName = () => screen.queryByTestId('probe-callout-name')?.textContent ?? null;
const note = () => screen.queryByTestId('map-find-note');

describe('a place picked in Find', () => {
  it('flies to it and opens its callout, once per nonce, leaving the reader\'s window alone', async () => {
    await renderTab();
    expect(screen.getByTestId('wf-win-pill')).toHaveTextContent(/sunset/i);

    await rerenderTab({ findPick: nearPick() });

    expect(calloutName()).toBe('Near');
    expect(h.flyTo).toHaveBeenCalledTimes(1);
    expect(h.flyTo.mock.calls[0][0]).toEqual([NEAR.lat, NEAR.lon]);
    expect(screen.getByTestId('wf-win-pill')).toHaveTextContent(/sunset/i);
    // Nothing needed relaxing, so nothing is said.
    expect(note()).toBeNull();

    // The same nonce again changes nothing.
    await rerenderTab({ findPick: nearPick() });
    expect(h.flyTo).toHaveBeenCalledTimes(1);
  });

  it('resolves a place by name when the pick carries no id', async () => {
    await renderTab();
    await rerenderTab({ findPick: nearPick({ id: null }) });
    expect(calloutName()).toBe('Near');
  });

  it('does nothing for a place the roster does not hold, and for one with no coordinates', async () => {
    await renderTab();
    await rerenderTab({ findPick: pickOf({ id: 999, name: 'Nowhere' }) });
    expect(calloutName()).toBeNull();
    await rerenderTab({
      findPick: pickOf({ id: 5, name: 'Lost', nonce: 2 }),
      locations: [...LOCATIONS, { ...NEAR, id: 5, name: 'Lost', lat: null, lon: null }],
    });
    expect(calloutName()).toBeNull();
    expect(h.flyTo).not.toHaveBeenCalled();
  });

  it('⚠️ relaxes the star floor for a place it hides, in memory only, and says so', async () => {
    localStorage.setItem('mapFilterMinStars', '3');
    await renderTab();
    expect(h.filters.at(-1).minStars).toBe(3);

    await rerenderTab({ findPick: pickOf() });

    expect(h.filters.at(-1).minStars).toBe(1);
    expect(calloutName()).toBe('Weak');
    expect(note()).toHaveTextContent('Showing Weak: the Maybe and up filter relaxed for it.');
    // The saved floor is the reader's own and is never written by a pick: a reload brings it back.
    expect(localStorage.getItem('mapFilterMinStars')).toBe('3');
    expect(screen.getByTestId('map-status')).toHaveTextContent('the Maybe and up filter relaxed');
  });

  it('relaxes nothing for a place the floor already shows', async () => {
    await renderTab();
    await rerenderTab({ findPick: nearPick() });
    expect(h.filters.at(-1).minStars).toBe(3);
    expect(note()).toBeNull();
  });

  it('⚠️ relaxes the drive-time filter for a place beyond it on the Map ALONE: the shared lens and storage are untouched', async () => {
    const lens = reachLensStub(45);
    const reachById = new Map([[NEAR.id, { driveMinutes: 20 }], [FAR.id, { driveMinutes: 200 }]]);
    const props = { reachLens: lens, reachMeasured: true, reachById };
    await renderTab(props);
    const before = JSON.stringify({ ...localStorage });
    const names = () => lastLabelNames();
    expect(names()).not.toContain('Far');

    await rerenderTab({ ...props, findPick: pickOf({ id: FAR.id, name: 'Far' }) });

    expect(lens.selectTier).not.toHaveBeenCalled();
    expect(JSON.stringify({ ...localStorage })).toBe(before);
    expect(h.filters.at(-1).driveTimeFilter).toBe(45);
    expect(note()).toHaveTextContent('the drive-time filter');
    expect(names()).toContain('Far');

    // The override lapses with the selection: the reader's own tier is back for everything else.
    await rerenderTab({ ...props, findPick: nearPick({ nonce: 2 }) });
    expect(names()).not.toContain('Far');
  });

  it('leaves the drive-time filter alone for a place inside it', async () => {
    const lens = reachLensStub(45);
    const reachById = new Map([[NEAR.id, { driveMinutes: 20 }]]);
    await renderTab({ reachLens: lens, reachMeasured: true, reachById });

    await rerenderTab({
      reachLens: lens, reachMeasured: true, reachById, findPick: nearPick(),
    });

    expect(lens.selectTier).not.toHaveBeenCalled();
  });

  it('relaxes the place-type filter by adding the place\'s own type, and dark sky by switching it off', async () => {
    await renderTab();
    await act(async () => { h.filters.at(-1).onToggleType('SEASCAPE'); });
    await act(async () => { h.filters.at(-1).onToggleDarkSky(); });
    expect(h.filters.at(-1).darkSkyFilter).toBe(true);
    expect(h.filters.at(-1).activeTypeFilters.has('SEASCAPE')).toBe(true);

    await rerenderTab({ findPick: nearPick() });

    expect(h.filters.at(-1).darkSkyFilter).toBe(false);
    const types = h.filters.at(-1).activeTypeFilters;
    expect(types.has('LANDSCAPE')).toBe(true);
    expect(types.has('SEASCAPE')).toBe(true);
    expect(note()).toHaveTextContent('the place-type filter, dark sky');
  });

  it('keeps dark sky on for a place that is dark enough', async () => {
    const dark = { ...NEAR, bortleClass: 2 };
    await renderTab({ locations: [dark, WEAK, FAR] });
    await act(async () => { h.filters.at(-1).onToggleDarkSky(); });

    await rerenderTab({ locations: [dark, WEAK, FAR], findPick: nearPick() });

    expect(h.filters.at(-1).darkSkyFilter).toBe(true);
  });

  it('⚠️ frames the region of a place outside My area (widening the scope) instead of flying to it', async () => {
    await renderTab({ heat: HEAT_WITH_HOME });
    expect(h.filters.at(-1).heatArea).toBe(true);

    await rerenderTab({ heat: HEAT_WITH_HOME, findPick: pickOf({ id: FAR.id, name: 'Far' }) });

    expect(calloutName()).toBe('Far');
    expect(h.filters.at(-1).heatArea).toBe(false);
    expect(note()).toHaveTextContent('the My area scope');
    expect(h.flyTo).not.toHaveBeenCalled();
  });

  it('flies to a place inside My area without touching the scope', async () => {
    await renderTab({ heat: HEAT_WITH_HOME });
    await rerenderTab({ heat: HEAT_WITH_HOME, findPick: nearPick() });
    expect(h.filters.at(-1).heatArea).toBe(true);
    expect(h.flyTo).toHaveBeenCalledTimes(1);
  });

  it('the note can be dismissed, and goes with the selection', async () => {
    await renderTab();
    await rerenderTab({ findPick: pickOf() });
    expect(note()).not.toBeNull();

    screen.getByTestId('map-find-note-dismiss').focus();
    await act(async () => { screen.getByTestId('map-find-note-dismiss').click(); });
    expect(note()).toBeNull();
    // The ✕ went with the note: focus is on the pane's own node (where its Escape rule hears), never <body>.
    expect(document.activeElement).toBe(document.querySelector('.wf-map-tab'));

    // Picking the same place again has nothing left to relax (the floor is already down), so nothing is said;
    // and picking another place takes any note away with the selection.
    await rerenderTab({ findPick: pickOf({ nonce: 2 }) });
    expect(note()).toBeNull();
    await rerenderTab({ findPick: nearPick({ nonce: 3 }) });
    expect(calloutName()).toBe('Near');
    expect(note()).toBeNull();
  });

  it('waits for the pane to be on screen, and applies the moment it is', async () => {
    await renderTab();
    await rerenderTab({ paneVisible: false, findPick: nearPick() });
    expect(calloutName()).toBeNull();
    expect(h.flyTo).not.toHaveBeenCalled();

    await rerenderTab({ paneVisible: true, findPick: nearPick() });

    expect(calloutName()).toBe('Near');
  });

  it('⚠️ a pick already in flight when the map mounts is spent: it is not replayed on the first visit', async () => {
    await renderTab({ findPick: nearPick() });
    expect(calloutName()).toBeNull();
    expect(h.flyTo).not.toHaveBeenCalled();
  });
});

describe('a region picked in Find', () => {
  it('is the Regions picker\'s own jump: a frame outside My area widens the scope, and nothing moves the origin', async () => {
    await renderTab({ heat: HEAT_WITH_HOME });
    expect(h.filters.at(-1).heatArea).toBe(true);

    await rerenderTab({ heat: HEAT_WITH_HOME, findPick: { kind: 'region', name: 'Lake District', nonce: 1 } });

    expect(h.filters.at(-1).heatArea).toBe(false);
  });

  it('does nothing for a region the map holds no spots for', async () => {
    await renderTab({ heat: HEAT_WITH_HOME });
    await rerenderTab({ heat: HEAT_WITH_HOME, findPick: { kind: 'region', name: 'Cornwall', nonce: 1 } });
    expect(h.filters.at(-1).heatArea).toBe(true);
  });
});

describe('Find opening closes the map\'s menus', () => {
  it('takes the Filters popover down, and does not reopen it when Find closes', async () => {
    await renderTab();
    await act(async () => { h.filters.at(-1).onOpenChange(true); });
    expect(h.filters.at(-1).open).toBe(true);

    await rerenderTab({ findOpen: true });
    expect(h.filters.at(-1).open).toBe(false);

    await rerenderTab({ findOpen: false });
    expect(h.filters.at(-1).open).toBe(false);
  });
});

describe('⚠️ one Escape closes only Find over a selected callout', () => {
  it('the Map\'s own Escape rules stand down under Find\'s modal, and the callout survives', async () => {
    const onClose = vi.fn();
    const search = (
      <PlanSearch windows={[]} regions={[]} locations={[]} onClose={onClose} onPickWindow={vi.fn()} />
    );
    await show();
    await show({ findPick: nearPick() });
    expect(calloutName()).toBe('Near');

    // Find opens over the selection, as a sibling of the pane in the shell's tree.
    await show({ findPick: nearPick() }, search);
    const field = await screen.findByTestId('plan-search-input');
    await act(async () => { fireEvent.keyDown(field, { key: 'Escape' }); });

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(calloutName()).toBe('Near');
  });
});

describe('an area picked in Find (F2)', () => {
  const areaPick = (over = {}) => ({
    kind: 'area', id: 9, name: 'Lake District', ids: [FAR.id], nonce: 1, ...over,
  });

  it('applies the named-spot lens and says so with a chip, drawing no cluster or area marker', async () => {
    await renderTab();
    expect(lastLabelNames()).toEqual(['Near']);

    await rerenderTab({ findPick: areaPick() });

    expect(screen.getByTestId('map-find-area')).toHaveTextContent('Showing Lake District');
    // The lens is by member name: only the area's spot is on the map now, and the scope widened to reach it.
    expect(lastLabelNames()).toEqual(['Far']);
    // A pick is never a selection: no callout, and never a marker standing for the area.
    expect(calloutName()).toBeNull();
    expect(screen.queryByTestId('map-find-note')).toBeNull();
  });

  it('clear lifts the lens whole and takes the chip down', async () => {
    await renderTab();
    await rerenderTab({ findPick: areaPick() });

    await act(async () => { fireEvent.click(screen.getByTestId('map-find-area-clear')); });

    expect(screen.queryByTestId('map-find-area')).toBeNull();
    expect(lastLabelNames()).toEqual(expect.arrayContaining(['Near', 'Far']));
  });

  it('is applied once per nonce: a clear is not undone by a re-render, and a new nonce applies again', async () => {
    await renderTab();
    await rerenderTab({ findPick: areaPick() });
    await act(async () => { fireEvent.click(screen.getByTestId('map-find-area-clear')); });

    await rerenderTab({ findPick: areaPick() });
    expect(screen.queryByTestId('map-find-area')).toBeNull();

    await rerenderTab({ findPick: areaPick({ nonce: 2 }) });
    expect(screen.getByTestId('map-find-area')).toBeInTheDocument();
  });

  it('does nothing for an area whose members this map does not hold', async () => {
    await renderTab();

    await rerenderTab({ findPick: areaPick({ ids: [999] }) });

    expect(screen.queryByTestId('map-find-area')).toBeNull();
    expect(lastLabelNames()).toEqual(['Near']);
  });

  it('frames the members, widening the scope to Everywhere when they lie outside the area in force', async () => {
    await renderTab({ heat: HEAT_WITH_HOME });
    expect(h.filters.at(-1).heatArea).toBe(true);

    await rerenderTab({ heat: HEAT_WITH_HOME, findPick: areaPick() });

    expect(h.filters.at(-1).heatArea).toBe(false);
    expect(screen.getByTestId('map-find-area')).toBeInTheDocument();
  });

  it('a place picked afterwards leaves the chip honest: it names a lens that is still in force', async () => {
    await renderTab();
    await rerenderTab({ findPick: areaPick() });

    await rerenderTab({ findPick: pickOf({ id: NEAR.id, name: 'Near', nonce: 2 }) });

    expect(calloutName()).toBe('Near');
    expect(screen.getByTestId('map-find-area')).toBeInTheDocument();
  });

  describe('over a standing plan-door lens', () => {
    const door = {
      source: 'plan', eventType: 'SUNSET', date: TODAY, region: null, minRating: null, limitMinutes: null,
      locationName: null, focusNames: ['Near'], title: 'Coast door', nonce: 1,
    };
    // The door's words live in the Filters popover (Fell F5f): read what MapView hands it.
    const breadcrumb = () => h.filters.at(-1)?.doorLens?.text ?? '';

    it('⚠️ the area replaces the door\'s named set, the lens row never describes it, and clear leaves no door state', async () => {
      await renderTab({ planHandoff: door });
      expect(lastLabelNames()).toEqual(['Near']);
      expect(breadcrumb()).toContain('Showing 1 spot');

      await rerenderTab({ planHandoff: door, findPick: areaPick() });

      expect(lastLabelNames()).toEqual(['Far']);
      expect(screen.getByTestId('map-find-area')).toBeInTheDocument();
      expect(breadcrumb()).not.toContain('Showing');

      await act(async () => { fireEvent.click(screen.getByTestId('map-find-area-clear')); });

      // Neither the area's set nor the door's own set is left standing.
      expect(lastLabelNames()).toEqual(expect.arrayContaining(['Near', 'Far']));
      expect(breadcrumb()).not.toContain('Showing');
    });
  });

  it('flies to a member the heat catalogue does not hold, and skips one with no coordinates', async () => {
    const heatWithoutFar = { ...HEAT, spots: HEAT.spots.filter((sp) => sp.name !== 'Far') };
    await renderTab({ heat: heatWithoutFar });
    h.flyTo.mockClear();

    await rerenderTab({ heat: heatWithoutFar, findPick: areaPick() });
    expect(h.flyTo).toHaveBeenCalledTimes(1);
    expect(h.flyTo.mock.calls[0][0]).toEqual([FAR.lat, FAR.lon]);
    expect(screen.getByTestId('map-find-area')).toBeInTheDocument();

    h.flyTo.mockClear();
    const noCoords = [NEAR, WEAK, { ...FAR, lat: undefined, lon: undefined }];
    await rerenderTab({ heat: heatWithoutFar, locations: noCoords, findPick: areaPick({ nonce: 2 }) });
    expect(h.flyTo).not.toHaveBeenCalled();
    expect(screen.getByTestId('map-find-area')).toBeInTheDocument();
  });
});

describe('what an area lens keeps, drops and says', () => {
  const area = (ids, nonce = 1) => ({
    kind: 'area', id: 9, name: 'Coast', ids, nonce,
  });
  const chipGone = () => screen.queryByTestId('map-find-area') === null;
  const status = () => screen.getByTestId('map-status');

  it('keeps a selected place inside the set and clears one outside it', async () => {
    await renderTab({ findPick: null });
    await rerenderTab({ findPick: nearPick() });

    await rerenderTab({ findPick: area([NEAR.id, FAR.id], 2) });
    expect(calloutName()).toBe('Near');

    await rerenderTab({ findPick: area([FAR.id], 3) });
    expect(calloutName()).toBeNull();
  });

  it('leaves a switched-off member out, and does nothing when every member is switched off', async () => {
    const off = [NEAR, WEAK, { ...FAR, enabled: false }];
    await renderTab({ locations: off });

    await rerenderTab({ locations: off, findPick: area([FAR.id]) });
    expect(chipGone()).toBe(true);

    await rerenderTab({ locations: off, findPick: area([NEAR.id, FAR.id], 2) });
    expect(status()).toHaveTextContent('Showing Coast: 1 spot.');
  });

  it('counts the spots in the sentence', async () => {
    await renderTab();
    await rerenderTab({ findPick: area([NEAR.id, FAR.id]) });
    expect(status()).toHaveTextContent('Showing Coast: 2 spots.');
  });

  it('takes down the note of an earlier pick, though the place stays selected', async () => {
    localStorage.setItem('mapFilterMinStars', '3');
    await renderTab();
    await rerenderTab({ findPick: pickOf() });
    expect(note()).not.toBeNull();

    await rerenderTab({ findPick: area([WEAK.id], 2) });

    expect(calloutName()).toBe('Weak');
    expect(note()).toBeNull();
  });

  it('widens the scope when only some members lie outside the area in force', async () => {
    await renderTab({ heat: HEAT_WITH_HOME });
    await rerenderTab({ heat: HEAT_WITH_HOME, findPick: area([NEAR.id, FAR.id]) });
    expect(h.filters.at(-1).heatArea).toBe(false);
  });

  it('gives the reader their own subjects and dark sky back when it ends a door\'s filter lens', async () => {
    const door = {
      source: 'plan', eventType: 'SUNSET', date: TODAY, region: null, minRating: null, limitMinutes: null,
      locationName: null, filterAction: 'SEASCAPE', darkSky: true, title: 'Coast door', nonce: 1,
    };
    await renderTab({ planHandoff: door });
    expect([...h.filters.at(-1).activeTypeFilters]).toEqual(['SEASCAPE']);
    expect(h.filters.at(-1).darkSkyFilter).toBe(true);

    await rerenderTab({ planHandoff: door, findPick: area([NEAR.id]) });

    expect([...h.filters.at(-1).activeTypeFilters]).toEqual([]);
    expect(h.filters.at(-1).darkSkyFilter).toBe(false);
  });
});

describe('what a pick leaves behind', () => {
  const select = async (name) => { await act(async () => { h.labels.at(-1).onSelect(name); }); };

  it('is not replayed when the pane is hidden and shown again', async () => {
    await renderTab();
    await rerenderTab({ findPick: { kind: 'area', id: 9, name: 'Lake District', ids: [FAR.id], nonce: 1 } });
    await act(async () => { fireEvent.click(screen.getByTestId('map-find-area-clear')); });

    const again = { kind: 'area', id: 9, name: 'Lake District', ids: [FAR.id], nonce: 1 };
    await rerenderTab({ findPick: again, paneVisible: false });
    await rerenderTab({ findPick: again, paneVisible: true });

    expect(screen.queryByTestId('map-find-area')).toBeNull();
  });

  it('drops an old note when a later pick of the same place relaxes nothing', async () => {
    localStorage.setItem('mapFilterMinStars', '3');
    await renderTab();
    await rerenderTab({ findPick: pickOf() });
    expect(note()).not.toBeNull();

    await rerenderTab({ findPick: pickOf({ nonce: 2 }) });

    expect(note()).toBeNull();
  });

  it('shows the note only while its place is the selection', async () => {
    localStorage.setItem('mapFilterMinStars', '3');
    await renderTab();
    await rerenderTab({ findPick: pickOf() });
    expect(note()).not.toBeNull();

    await select('Near');
    expect(note()).toBeNull();
    await select('Weak');
    expect(note()).not.toBeNull();
  });

  it('takes the area chip down when a door puts another lens on the map', async () => {
    await renderTab();
    const areaPick = { kind: 'area', id: 9, name: 'Lake District', ids: [FAR.id], nonce: 1 };
    await rerenderTab({ findPick: areaPick });
    const door = {
      source: 'plan', eventType: 'SUNSET', date: TODAY, region: null, minRating: null, limitMinutes: null,
      locationName: null, focusNames: ['Near'], title: 'Coast door', nonce: 1,
    };

    await rerenderTab({ findPick: areaPick, planHandoff: door });

    expect(screen.queryByTestId('map-find-area')).toBeNull();
  });
});

describe('a pick arriving with other changes reads that moment', () => {
  it('takes the roster, the floor and dark sky as they are in the commit the pick arrives in', async () => {
    const extra = { ...WEAK, id: 7, name: 'Extra' };
    await renderTab();

    await act(async () => {
      h.filters.at(-1).onSelectMinStars(4);
      h.filters.at(-1).onToggleDarkSky();
      await rerenderTab({ locations: [...LOCATIONS, extra], findPick: pickOf({ id: 7, name: 'Extra' }) });
    });

    expect(calloutName()).toBe('Extra');
    expect(note()).toHaveTextContent('Showing Extra: the Worth it filter, dark sky relaxed for it.');
  });
});

describe('Your places in the Regions list (find-and-favourites-plan.md F4)', () => {
  const openRegions = async () => { await act(async () => { fireEvent.click(screen.getByTestId('wf-jump-chip')); }); };

  it('My places frames the served merged ids as the named-spot lens, with the chip and a clear', async () => {
    favourites = favouritesValue({ places: [FAR.id], locationIds: [FAR.id] });
    await renderTab();
    expect(lastLabelNames()).toEqual(['Near']);

    await openRegions();
    await act(async () => { fireEvent.click(screen.getAllByTestId('wf-jump-favourite')[0]); });

    expect(screen.getByTestId('map-find-area')).toHaveTextContent('Showing My places');
    expect(lastLabelNames()).toEqual(['Far']);
    // The menu closes on a pick, and the list marks the frame in force when reopened.
    expect(screen.queryByTestId('wf-jump-menu')).toBeNull();
    await openRegions();
    expect(screen.getAllByTestId('wf-jump-favourite')[0]).toHaveAttribute('aria-current', 'true');
    await act(async () => { fireEvent.click(screen.getByTestId('map-find-area-clear')); });
    expect(screen.queryByTestId('map-find-area')).toBeNull();
  });

  it('a bookmarked area is its own entry, framing only that area\'s members', async () => {
    favourites = favouritesValue({
      places: [], areas: [9], locationIds: [NEAR.id, FAR.id],
      bookmarkedAreas: [{ id: 9, name: 'Lake District', locationIds: [FAR.id] }],
    });
    await renderTab();
    await openRegions();
    await act(async () => { fireEvent.click(screen.getAllByTestId('wf-jump-favourite')[1]); });
    expect(screen.getByTestId('map-find-area')).toHaveTextContent('Showing Lake District');
    expect(lastLabelNames()).toEqual(['Far']);
  });

  it('a Lite reader\'s My places is the Pro door and frames nothing', async () => {
    favourites = favouritesValue({ status: 'locked' });
    await renderTab();
    await openRegions();
    await act(async () => { fireEvent.click(screen.getByTestId('wf-jump-favourite-locked')); });
    expect(screen.getByTestId('wf-jump-favourite-upsell-panel')).toBeInTheDocument();
    expect(screen.queryByTestId('map-find-area')).toBeNull();
  });
});

// A region or area the reader picks takes the view from the selected place: `wf:viewtaken` is what keeps the place
// panel from panning back to it. A door's jump, and a jump made for a newly selected place, must not say it.
describe('which framings take the view from the selected place', () => {
  const taken = () => h.fire.mock.calls.filter(([name]) => name === 'wf:viewtaken').length;
  const show2 = (over = {}) => show({ heat: HEAT_WITH_HOME, ...over });

  it('a region picked in Find does', async () => {
    await show2();
    await show2({ findPick: { kind: 'region', name: 'Lake District', nonce: 1 } });
    expect(taken()).toBe(1);
  });

  it('an area picked in Find does', async () => {
    await show2();
    await show2({ findPick: { kind: 'area', id: 9, name: 'Lake District', ids: [FAR.id], nonce: 1 } });
    expect(taken()).toBe(1);
  });

  it('a place outside My area, framed by its region, does not: it is the new selection', async () => {
    await show2();
    await show2({ findPick: pickOf({ id: FAR.id, name: 'Far' }) });
    expect(calloutName()).toBe('Far');
    expect(taken()).toBe(0);
  });

  it('a map door that names a region does not', async () => {
    await show2();
    await show2({ planHandoff: { source: 'plan', nonce: 1, date: TODAY, eventType: 'SUNSET', region: 'Lake District', locationName: 'Far' } });
    expect(taken()).toBe(0);
  });
});

// Every press of the reader's own on the map takes the view; a door never does.
describe('the scope segment and the home button take the view, a plain door does not', () => {
  const taken = () => h.fire.mock.calls.filter(([name]) => name === 'wf:viewtaken').length;
  const press = async (fn) => { await act(async () => { fn(); }); };

  it('Everywhere, then My area', async () => {
    await show({ heat: HEAT_WITH_HOME });
    await press(() => h.filters.at(-1).onSelectScope(false));
    expect(taken()).toBe(1);
    await press(() => h.filters.at(-1).onSelectScope(true));
    expect(taken()).toBe(2);
  });

  it('a door with no region resets the scope without taking the view, even after a reader\'s press', async () => {
    await show({ heat: HEAT_WITH_HOME });
    await press(() => h.filters.at(-1).onSelectScope(false));
    await show({ heat: HEAT_WITH_HOME, planHandoff: { source: 'plan', nonce: 1, date: TODAY, eventType: 'SUNSET' } });
    expect(h.filters.at(-1).heatArea).toBe(true);
    expect(taken()).toBe(1);
  });

  it('a door that fits its own points ends the reader\'s press: a later refit of the area does not take the view', async () => {
    await show({ heat: HEAT_WITH_HOME });
    await press(() => h.filters.at(-1).onSelectScope(false));
    const door = { source: 'plan', nonce: 2, date: TODAY, eventType: 'SUNSET', focusPoints: [[55.6, -1.7], [54.4, -3.0]] };
    await show({ heat: HEAT_WITH_HOME, planHandoff: door });
    const before = taken();

    // A data refresh moves the box the map is framed on.
    const moved = { ...HEAT_WITH_HOME, areaBounds: [[54.2, -3.4], [55.7, -1.3]], catalogueBounds: [[53.8, -3.4], [55.7, -1.3]] };
    await show({ heat: moved, planHandoff: door });

    expect(taken()).toBe(before);
  });
});

// The reset row is the reader's own press too: without this the panel pans back to a place the reset left out of frame.
describe('the jump\'s reset row takes the view', () => {
  const taken = () => h.fire.mock.calls.filter(([name]) => name === 'wf:viewtaken').length;
  const press = async (testId) => { await act(async () => { fireEvent.click(screen.getByTestId(testId)); }); };

  it('once for the region pick and once for the way back', async () => {
    await renderTab({ heat: HEAT_WITH_HOME });
    await press('wf-jump-chip');
    await act(async () => { fireEvent.click(screen.getAllByTestId('wf-jump-row')[0]); });
    const afterPick = taken();
    await press('wf-jump-chip');

    await press('wf-jump-reset');

    expect(taken()).toBe(afterPick + 1);
  });
});

describe('the picks segment and the door lens\'s Clear take the view', () => {
  const taken = () => h.fire.mock.calls.filter(([name]) => name === 'wf:viewtaken').length;
  const press = async (fn) => { await act(async () => { fn(); }); };

  it('a press on the picks segment', async () => {
    await show({ heat: { ...HEAT_WITH_HOME, shaped: true, allowedBounds: [[54.3, -3.4], [55.0, -1.3]] } });
    await press(() => h.filters.at(-1).picksScope.onSelect('picks'));
    expect(taken()).toBe(1);
  });

  it('a press on the Clear of what a door narrowed', async () => {
    await show({
      heat: HEAT_WITH_HOME,
      planHandoff: { source: 'plan', nonce: 1, date: TODAY, eventType: 'SUNSET', focusNames: ['Near'] },
    });
    const before = taken();
    await press(() => h.filters.at(-1).doorLens.onClear());
    expect(taken()).toBe(before + 1);
  });
});

describe('the Filters count as the reach and type filters move it', () => {
  const reachById = new Map([[NEAR.id, { driveMinutes: 20 }], [FAR.id, { driveMinutes: 200 }]]);
  const activeCount = () => h.filters.at(-1).activeCount;

  it('drops the drive filter while a place picked beyond it is selected', async () => {
    const props = { reachLens: reachLensStub(45), reachMeasured: true, reachById };
    await show(props);
    expect(activeCount()).toBe(1);

    await show({ ...props, findPick: pickOf({ id: FAR.id, name: 'Far' }) });

    expect(activeCount()).toBe(0);
  });

  it('counts a place type the reader switched on', async () => {
    await show();
    expect(activeCount()).toBe(0);

    await act(async () => { h.filters.at(-1).onToggleType('SEASCAPE'); });

    expect(activeCount()).toBe(1);
  });

  it('counts each place type the reader switched on', async () => {
    await show();
    await act(async () => { h.filters.at(-1).onToggleType('SEASCAPE'); });

    await act(async () => { h.filters.at(-1).onToggleType('LANDSCAPE'); });

    expect(activeCount()).toBe(2);
  });

  it('puts the shared drive tier back to Any on Clear all', async () => {
    const lens = reachLensStub(45);
    await show({ reachLens: lens, reachMeasured: true, reachById });

    await act(async () => { h.filters.at(-1).onClearAll(); });

    expect(lens.selectTier).toHaveBeenCalledExactlyOnceWith(ANY_TIER_ID);
  });
});

describe('a pick after the reader has chosen Everywhere', () => {
  it('relaxes no scope: it flies to the place and says nothing', async () => {
    await renderTab({ heat: HEAT_WITH_HOME });
    await act(async () => { h.filters.at(-1).onSelectScope(false); });
    h.flyTo.mockClear();

    await rerenderTab({ heat: HEAT_WITH_HOME, findPick: pickOf({ id: FAR.id, name: 'Far' }) });

    expect(note()).toBeNull();
    expect(h.flyTo).toHaveBeenCalledTimes(1);
  });
});

describe('Find opening, within the same render', () => {
  it('never draws an open menu under an open Find', async () => {
    await renderTab();
    await act(async () => { h.filters.at(-1).onOpenChange(true); });
    const drawnBefore = h.filters.length;

    await rerenderTab({ findOpen: true });

    const drawn = h.filters.slice(drawnBefore).map((p) => p.open);
    expect(drawn.length).toBeGreaterThan(0);
    expect(drawn).not.toContain(true);
  });
});

describe('Find closing', () => {
  it('closes no menu: only opening does', async () => {
    await renderTab({ findOpen: true });
    await act(async () => { h.filters.at(-1).onOpenChange(true); });

    await rerenderTab({ findOpen: false });

    expect(h.filters.at(-1).open).toBe(true);
  });
});

describe('an area whose name is also a region\'s', () => {
  it('marks no region in the Regions list as the one framed', async () => {
    await renderTab();
    await rerenderTab({
      findPick: {
        kind: 'area', id: 9, name: 'Lake District', ids: [FAR.id], nonce: 1,
      },
    });
    await act(async () => { fireEvent.click(screen.getByTestId('wf-jump-chip')); });

    const rows = screen.getAllByTestId('wf-jump-row');
    expect(rows.length).toBeGreaterThan(0);
    rows.forEach((row) => expect(row).not.toHaveAttribute('aria-current'));
  });
});
