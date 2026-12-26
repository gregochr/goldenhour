/**
 * `MapView`'s side of Ask PhotoCast's map linkage (F3, `docs/engineering/ask-photocast-plan.md` §2.7):
 * the context it publishes, the window-follow channel, the picks it appends and marks, the heat dim
 * and the camera's wiring.
 *
 * <p>The harness is `MapViewPlanHandoff.test.jsx`'s own — a minimal `L.Control`, `react-leaflet`
 * reduced to a container, and every child that adds nothing here mocked to a probe that captures its
 * props — so what is asserted is what `MapView` HANDS each child, never a re-derivation. The clock's
 * `Date` is fixed: `isForwardableRow` asks whether a window is over by the real calendar, and the
 * fixture's dates must not rot.
 */
import { quiet } from './mapViewQuietMocks.jsx';
import React from 'react';
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import { act, render, screen, fireEvent, } from '@testing-library/react';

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
  const L = {
    icon, divIcon, point, Control, DomEvent,
  };
  return { default: L, ...L };
});
vi.mock('leaflet/dist/leaflet.css', () => ({}));

vi.mock('react-leaflet', () => ({
  MapContainer: ({ children }) => <div data-testid="map-container">{children}</div>,
  TileLayer: () => null,
  Popup: ({ children }) => <div>{children}</div>,
  Polyline: () => null,
  useMapEvents: () => null,
  useMap: () => ({
    eachLayer: () => {},
    getContainer: () => ({ clientHeight: 500 }),
    getZoom: () => 9,
    once: () => {},
    off: () => {},
    flyTo: () => {},
    fitBounds: () => {},
    addControl: () => {},
    _corner: cornerEl,
  }),
}));

/** The field, as a probe that records the `dim` it is handed. */
const heatLayerCalls = [];
vi.mock('../components/MapHeatLayer.jsx', () => ({
  default: (props) => { heatLayerCalls.push(props); return <div data-testid="map-heat-layer" />; },
}));

const mapLabelsCalls = [];
/** Opt-in: the label mock then draws one chip, marked while a place is selected, as the real layer marks it. */
const selectedChip = { drawn: false };
vi.mock('../components/map/MapLabels.jsx', () => ({
  default: (props) => {
    mapLabelsCalls.push(props);
    return selectedChip.drawn
      ? <button type="button" data-testid="map-label-chip" data-selected={props.selectedName ? 'true' : undefined}>chip</button>
      : null;
  },
}));
/** The drilldown's props, so a region panel row can be pressed. */
const drilldownCalls = [];
vi.mock('../components/map/MapDrilldown.jsx', () => ({
  default: (props) => { drilldownCalls.push(props); return null; },
}));
/** The camera, as a probe: what `MapView` hands it is the whole of its contract with the map. */
const cameraCalls = [];
vi.mock('../components/map/AskCameraController.jsx', () => ({
  default: (props) => { cameraCalls.push(props); return null; },
}));

/** The place card's props, as the probe below was last handed them (the panel's K5 wiring is what is asserted). */
const calloutCalls = [];
vi.mock('../components/map/MapCallout.jsx', () => ({
  default: (props) => {
    calloutCalls.push(props);
    return (
      <div data-testid="probe-callout">
        <span data-testid="probe-callout-name">{props.location?.name ?? ''}</span>
      </div>
    );
  },
}));
// MapView mounts the docked place panel on every width but the phone: it takes the card's probe above.
vi.mock('../components/map/MapPlacePanel.jsx', () => import('../components/map/MapCallout.jsx'));

const filtersPopoverCalls = [];
vi.mock('../components/map/FiltersPopover.jsx', () => ({
  default: (props) => { filtersPopoverCalls.push(props); return null; },
  DRIVE_TIME_TIERS: [[0, 'Any'], [45, '45 min'], [90, '1h 30'], [150, '2h 30']],
}));

vi.mock('../context/AuthContext.jsx', () => ({ useAuth: () => ({ role: 'PRO_USER' }) }));
vi.mock('../hooks/useIsMobile.js', () => ({ useIsMobile: () => false }));
/** The aurora status the hook serves — a test sets it to say which night is in progress. */
const auroraStatusBox = vi.hoisted(() => ({ status: null }));
quiet.auroraStatus = () => ({ status: auroraStatusBox.status });
vi.mock('../components/BottomSheet.jsx', () => ({ default: ({ children }) => <div>{children}</div> }));

import AskOrderHost from './askOrderHost.jsx';
import MapView from '../components/MapView.jsx';
import { MapScreenContext } from '../context/MapScreenContext.jsx';
import { buildSlotIndex } from '../utils/locationSheet.js';
import { AskPlaceSlotContext, createCoverStore } from '../context/AskPlaceSlotContext.jsx';
import { getAstroAvailableDates } from '../api/astroApi.js';
import { getAuroraForecastAvailableDates } from '../api/auroraApi.js';
import { deferred } from './askFixtures.js';
import { reachLensStub } from './reachLensStub.js';

const TODAY = '2026-01-15';
const TOMORROW = '2026-01-16';

const forecast = (rating) => ({
  sunset: {
    rating, solarEventTime: `${TODAY}T16:12:00`, fierySkyPotential: 70, goldenHourPotential: 60,
  },
  sunrise: {
    rating, solarEventTime: `${TODAY}T08:12:00`, fierySkyPotential: 70, goldenHourPotential: 60,
  },
});
const loc = (id, name, lat, lon, regionName, rating) => ({
  id, name, lat, lon, regionName, locationType: ['LANDSCAPE'], forecastsByDate: new Map([[TODAY, forecast(rating)]]),
});

const NEAR = loc(1, 'Near', 55.61, -1.71, 'North East', 5);
const WEAK = loc(2, 'Weak', 55.62, -1.72, 'North East', 1);
const FAR = loc(3, 'Far', 54.45, -3.0, 'Lake District', 5);
const LOCATIONS = [NEAR, WEAK, FAR];

const spotOf = (l) => ({
  id: l.id, name: l.name, lat: l.lat, lng: l.lon, regionName: l.regionName, rid: l.regionName, bortleClass: 4, r: [5],
});
const AREA_SPOTS = [spotOf(NEAR), spotOf(WEAK)];
const ALL_SPOTS = [...AREA_SPOTS, spotOf(FAR)];

const HEAT = {
  enabled: true,
  hasHome: false,
  spots: ALL_SPOTS,
  areaSpots: AREA_SPOTS,
  pointsByKey: new Map([[`${TODAY}:SUNSET`, []], [`${TODAY}:SUNRISE`, []]]),
  windows: [
    {
      key: `${TODAY}:SUNSET`, date: TODAY, targetType: 'SUNSET', label: 'Tonight sunset', time: '16:12', bestRating: 5, conf: 1,
    },
    {
      key: `${TODAY}:SUNRISE`, date: TODAY, targetType: 'SUNRISE', label: 'Tonight sunrise', time: '08:12', bestRating: 5, conf: 1,
    },
  ],
  areaBounds: [[54.3, -3.4], [55.7, -1.3]],
  catalogueBounds: [[53.9, -3.4], [55.7, -1.3]],
};
const HEAT_WITH_HOME = { ...HEAT, hasHome: true };

const DOOR = {
  source: 'plan', eventType: 'SUNSET', date: TODAY, region: null, minRating: null, limitMinutes: null, locationName: null,
};

/** One pick: the card's own facts for ITS window — a 4★ where the active window's rating is 5★. */
const pick = (over = {}) => ({
  rank: 1,
  locationId: NEAR.id,
  name: 'Near',
  date: TODAY,
  eventType: 'SUNRISE',
  shortWindow: 'Thu AM',
  rating: 4,
  verdict: 'WORTH_IT',
  label: 'Pick 1, Near, Thursday sunrise, 4 stars',
  ...over,
});

const baseProps = (over = {}) => ({
  locations: LOCATIONS,
  date: TODAY,
  autoEventType: 'SUNSET',
  forecastDates: [TODAY],
  heat: HEAT,
  ...over,
});

let view;
async function renderTab(over = {}) {
  await act(async () => { view = render(<MapView {...baseProps(over)} />); });
  return view;
}
async function rerenderTab(over = {}) {
  await act(async () => { view.rerender(<MapView {...baseProps(over)} />); });
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(`${TODAY}T10:00:00Z`));
  localStorage.clear();
  mapLabelsCalls.length = 0;
  heatLayerCalls.length = 0;
  cameraCalls.length = 0;
  calloutCalls.length = 0;
  filtersPopoverCalls.length = 0;
  drilldownCalls.length = 0;
  selectedChip.drawn = false;
  cornerEl = document.createElement('div');
  cornerEl.className = 'leaflet-bottom leaflet-right';
  document.body.appendChild(cornerEl);
});

afterEach(() => {
  vi.useRealTimers();
  localStorage.clear();
  cornerEl.remove();
  vi.clearAllMocks();
});

const lastLabels = () => mapLabelsCalls.at(-1);
const askSpots = () => lastLabels().spots.filter((s) => s.askPick);

describe('MapView publishes what a question asked from here carries', () => {
  it('Everywhere, with the window on the pill, when no home narrows anything', async () => {
    const onAskContext = vi.fn();

    await renderTab({ onAskContext });

    expect(onAskContext).toHaveBeenLastCalledWith({
      focusRegion: null,
      scoped: false,
      // The scope pool is the area's whether or not it narrows anything; `scoped` is what says so.
      areaNames: ['North East'],
      areaLabel: null,
      window: { date: TODAY, eventType: 'SUNSET', label: 'Tonight sunset' },
    });
  });

  it('"My area" is scoped, and names the regions the scope pool holds', async () => {
    const onAskContext = vi.fn();

    await renderTab({ onAskContext, heat: HEAT_WITH_HOME });

    const facts = onAskContext.mock.lastCall[0];
    expect(facts.scoped).toBe(true);
    expect(facts.areaNames).toEqual(['North East']);
    expect(facts.focusRegion).toBeNull();
  });

  it('an away origin names its own area', async () => {
    const onAskContext = vi.fn();

    await renderTab({ onAskContext, heat: { ...HEAT_WITH_HOME, areaLabel: 'Around Keswick' } });

    expect(onAskContext.mock.lastCall[0].areaLabel).toBe('Around Keswick');
  });

  it('a standing Regions jump is the focused region, whatever the scope segment says', async () => {
    const onAskContext = vi.fn();

    await renderTab({
      onAskContext, heat: HEAT_WITH_HOME, planHandoff: { ...DOOR, region: 'Lake District', nonce: 1 },
    });

    expect(onAskContext.mock.lastCall[0].focusRegion).toBe('Lake District');
  });

  it('a window the briefing did not serve is no window: the chip would name one the server cannot use', async () => {
    const onAskContext = vi.fn();

    // TOMORROW is in the forecast's dates but not in the served windows: a D-13 filler row.
    await renderTab({ onAskContext, date: TOMORROW, forecastDates: [TODAY, TOMORROW] });

    expect(onAskContext.mock.lastCall[0].window).toBeNull();
  });

  it('publishes again only when something it carries changed', async () => {
    const onAskContext = vi.fn();
    await renderTab({ onAskContext });
    const calls = onAskContext.mock.calls.length;

    await rerenderTab({ onAskContext });
    await rerenderTab({ onAskContext, locations: [...LOCATIONS] });

    expect(onAskContext).toHaveBeenCalledTimes(calls);
  });

  it('is no longer scoped once the reader widens the map to Everywhere', async () => {
    const onAskContext = vi.fn();
    await renderTab({ onAskContext, heat: HEAT_WITH_HOME });
    expect(onAskContext.mock.lastCall[0].scoped).toBe(true);

    await act(async () => { filtersPopoverCalls.at(-1).onSelectScope(false); });

    expect(onAskContext.mock.lastCall[0].scoped).toBe(false);
  });

  it('publishes again when only the regions in scope change', async () => {
    const onAskContext = vi.fn();
    await renderTab({ onAskContext, heat: HEAT_WITH_HOME });

    await rerenderTab({ onAskContext, heat: { ...HEAT_WITH_HOME, areaSpots: ALL_SPOTS } });

    expect(onAskContext.mock.lastCall[0].areaNames).toContain('Lake District');
  });

  it('publishes again when only the area\'s label changes', async () => {
    const onAskContext = vi.fn();
    await renderTab({ onAskContext, heat: HEAT_WITH_HOME });

    await rerenderTab({ onAskContext, heat: { ...HEAT_WITH_HOME, areaLabel: 'Around Keswick' } });

    expect(onAskContext.mock.lastCall[0].areaLabel).toBe('Around Keswick');
  });
});

describe('the context published from a map with no places in scope', () => {
  it('names no areas, not one blank one', async () => {
    const onAskContext = vi.fn();
    await renderTab({ locations: [], heat: { ...HEAT, spots: [], areaSpots: [] }, onAskContext });

    expect(onAskContext.mock.lastCall[0].areaNames).toEqual([]);
  });
});

describe('askWindow follows a chosen pick\'s window — on its own channel', () => {
  it('moves the window and reports the date up, once per nonce', async () => {
    const onSelectDate = vi.fn();
    await renderTab({ onSelectDate });
    expect(screen.getByTestId('wf-win-pill')).toHaveTextContent(/sunset/i);
    onSelectDate.mockClear();

    await rerenderTab({ onSelectDate, askWindow: { date: TODAY, eventType: 'SUNRISE', nonce: 1 } });

    expect(screen.getByTestId('wf-win-pill')).toHaveTextContent(/sunrise/i);
    expect(onSelectDate).toHaveBeenCalledTimes(1);
    expect(onSelectDate).toHaveBeenCalledWith(TODAY, { isNight: false });

    // The same nonce again changes nothing...
    await rerenderTab({ onSelectDate, askWindow: { date: TODAY, eventType: 'SUNRISE', nonce: 1 } });
    expect(onSelectDate).toHaveBeenCalledTimes(1);
  });

  it('applies again for a NEW nonce — the same pick chosen twice is two choices', async () => {
    const onSelectDate = vi.fn();
    await renderTab({ onSelectDate, askWindow: { date: TODAY, eventType: 'SUNRISE', nonce: 1 } });
    expect(screen.getByTestId('wf-win-pill')).toHaveTextContent(/sunrise/i);
    // The reader moves the window away with the control...
    await act(async () => { screen.getByTestId('wf-win-next').click(); });
    expect(screen.getByTestId('wf-win-pill')).not.toHaveTextContent(/sunrise/i);
    onSelectDate.mockClear();

    // ...and choosing the SAME pick again (a new nonce, the same window) brings it back.
    await rerenderTab({ onSelectDate, askWindow: { date: TODAY, eventType: 'SUNRISE', nonce: 2 } });

    expect(screen.getByTestId('wf-win-pill')).toHaveTextContent(/sunrise/i);
    expect(onSelectDate).toHaveBeenCalledWith(TODAY, { isNight: false });
  });

  it('⚠️ touches no lens, no scope and no floor — and a live Plan-door handoff survives it', async () => {
    const door = {
      ...DOOR, minRating: 4, limitMinutes: 150, region: 'Lake District', nonce: 7,
    };
    await renderTab({ planHandoff: door, reachLens: reachLensStub(150), reachMeasured: true });
    expect(filtersPopoverCalls.at(-1).minStars).toBe(4);
    expect(filtersPopoverCalls.at(-1).driveTimeFilter).toBe(150);
    expect(filtersPopoverCalls.at(-1).heatArea).toBe(false);

    await rerenderTab({
      planHandoff: door,
      reachLens: reachLensStub(150),
      reachMeasured: true,
      askWindow: { date: TODAY, eventType: 'SUNRISE', nonce: 1 },
    });

    // The window moved...
    expect(screen.getByTestId('wf-win-pill')).toHaveTextContent(/sunrise/i);
    // ...and everything the door carried is exactly as the door left it.
    expect(filtersPopoverCalls.at(-1).minStars).toBe(4);
    expect(filtersPopoverCalls.at(-1).driveTimeFilter).toBe(150);
    expect(filtersPopoverCalls.at(-1).heatArea).toBe(false);
  });

  it('leaves the reader\'s own rating floor alone when the pick\'s window is another KIND of event', async () => {
    await renderTab();
    await act(async () => { filtersPopoverCalls.at(-1).onSelectMinStars(4); });

    // selectEvRow would reset the floor to the default on a SUNSET → SUNRISE press; a pick must not.
    await rerenderTab({ askWindow: { date: TODAY, eventType: 'SUNRISE', nonce: 1 } });

    expect(filtersPopoverCalls.at(-1).minStars).toBe(4);
  });

  it('⚠️ applies a choice ONCE: the answer going and coming back with the same nonce (a refused question) is not a second choice', async () => {
    const onSelectDate = vi.fn();
    const choice = { date: TODAY, eventType: 'SUNRISE', nonce: 4 };
    await renderTab({ onSelectDate, askWindow: choice });
    // The reader moves the window away...
    await act(async () => { screen.getByTestId('wf-win-next').click(); });
    expect(screen.getByTestId('wf-win-pill')).not.toHaveTextContent(/sunrise/i);
    onSelectDate.mockClear();

    // ...a typed question goes out (no answer, so no chosen pick) and is refused (the answer is back).
    await rerenderTab({ onSelectDate, askWindow: null });
    await rerenderTab({ onSelectDate, askWindow: choice });

    expect(screen.getByTestId('wf-win-pill')).not.toHaveTextContent(/sunrise/i);
    expect(onSelectDate).not.toHaveBeenCalled();
  });

  it('⚠️ holds while the pane is not on screen, and applies once it is: a card chosen behind the reader moves nothing yet', async () => {
    const onSelectDate = vi.fn();
    await renderTab({ onSelectDate, paneVisible: false });
    onSelectDate.mockClear();

    await rerenderTab({
      onSelectDate, paneVisible: false, askWindow: { date: TODAY, eventType: 'SUNRISE', nonce: 1 },
    });
    expect(onSelectDate).not.toHaveBeenCalled();
    expect(screen.getByTestId('wf-win-pill')).toHaveTextContent(/sunset/i);

    await rerenderTab({
      onSelectDate, paneVisible: true, askWindow: { date: TODAY, eventType: 'SUNRISE', nonce: 1 },
    });

    expect(onSelectDate).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('wf-win-pill')).toHaveTextContent(/sunrise/i);
  });

  it('clears the selected location — no stale callout for another window — and opens none', async () => {
    await renderTab({ planHandoff: { ...DOOR, locationName: 'Near', nonce: 1 } });
    expect(screen.getByTestId('probe-callout-name')).toHaveTextContent('Near');

    await rerenderTab({
      planHandoff: { ...DOOR, locationName: 'Near', nonce: 1 },
      askWindow: { date: TODAY, eventType: 'SUNRISE', nonce: 1 },
    });

    expect(screen.queryByTestId('probe-callout')).toBeNull();
  });

  it('a window `App` would refuse is not followed — but the selection is still cleared', async () => {
    const onSelectDate = vi.fn();
    await renderTab({ onSelectDate, planHandoff: { ...DOOR, locationName: 'Near', nonce: 1 } });
    onSelectDate.mockClear();

    await rerenderTab({
      onSelectDate,
      planHandoff: { ...DOOR, locationName: 'Near', nonce: 1 },
      // A window the map has no row for at all.
      askWindow: { date: '2026-02-01', eventType: 'SUNRISE', nonce: 1 },
    });

    expect(onSelectDate).not.toHaveBeenCalled();
    expect(screen.getByTestId('wf-win-pill')).toHaveTextContent(/sunset/i);
    expect(screen.queryByTestId('probe-callout')).toBeNull();
  });

  it('a window that has already passed is not followed either', async () => {
    const onSelectDate = vi.fn();
    vi.setSystemTime(new Date('2026-01-20T10:00:00Z'));
    await renderTab({ onSelectDate, date: TODAY });
    onSelectDate.mockClear();

    await rerenderTab({ onSelectDate, date: TODAY, askWindow: { date: TODAY, eventType: 'SUNRISE', nonce: 1 } });

    expect(onSelectDate).not.toHaveBeenCalled();
  });
});

describe('picks on the map', () => {
  it('puts each pick on a spot carrying the PICK\'S OWN window\'s facts, not the active window\'s', async () => {
    await renderTab({ askPicks: [pick()], askAnswerId: 1 });

    const [near] = askSpots();
    expect(near.name).toBe('Near');
    expect(near.askPick).toEqual({
      rank: 1,
      shortWindow: 'Thu AM',
      rating: 4,
      verdict: 'WORTH_IT',
      label: 'Pick 1, Near, Thursday sunrise, 4 stars',
      selected: false,
    });
    // The spot's own rating stays the ACTIVE window's (5★ tonight): everything else reads it.
    expect(near.rating).toBe(5);
  });

  it('⚠️ a pick the reader\'s rating floor would remove is still on the map', async () => {
    // WEAK is 1★ tonight and below the default 3★ floor: with no pick it is not in the pool.
    await renderTab();
    expect(lastLabels().spots.some((s) => s.name === 'Weak')).toBe(false);

    await rerenderTab({
      askPicks: [pick({
        rank: 1, locationId: WEAK.id, name: 'Weak', rating: 4, label: 'Pick 1, Weak, Thursday sunrise, 4 stars',
      })],
      askAnswerId: 1,
    });

    expect(askSpots().map((s) => s.name)).toEqual(['Weak']);
  });

  it('a pick whose location is outside the scope pool is still on the map', async () => {
    await renderTab({ heat: HEAT_WITH_HOME });
    expect(lastLabels().spots.some((s) => s.name === 'Far')).toBe(false);

    await rerenderTab({
      heat: HEAT_WITH_HOME,
      askPicks: [pick({
        rank: 2, locationId: FAR.id, name: 'Far', label: 'Pick 2, Far, Thursday sunrise, 4 stars',
      })],
      askAnswerId: 1,
    });

    expect(askSpots().map((s) => s.name)).toEqual(['Far']);
  });

  it('joins a pick to its location by id first and name second', async () => {
    await renderTab({
      askPicks: [pick({ locationId: 999, name: 'Far', label: 'Pick 1, Far, Thursday sunrise, 4 stars' })],
      askAnswerId: 1,
    });

    expect(askSpots().map((s) => s.name)).toEqual(['Far']);
  });

  it('⚠️ joins by id FIRST: a pick whose id and name name different places lands on the id\'s', async () => {
    await renderTab({
      askPicks: [pick({ locationId: NEAR.id, name: 'Far', label: 'Pick 1, Far, Thursday sunrise, 4 stars' })],
      askAnswerId: 1,
    });

    expect(askSpots().map((s) => s.name)).toEqual(['Near']);
  });

  it('a pick the catalogue does not hold is skipped, with no spot, no camera point and no dimming', async () => {
    await renderTab({
      askPicks: [pick({ locationId: 404, name: 'Nowhere' })],
      askAnswerId: 1,
    });

    expect(askSpots()).toEqual([]);
    expect(cameraCalls.at(-1).points).toEqual([]);
    expect(heatLayerCalls.at(-1).dim).toBe(1);
  });

  describe('two picks at one place, in different windows (a ranking follow-up)', () => {
    const SUNRISE = pick({ rank: 1, shortWindow: 'Thu AM', rating: 4, label: 'Pick 1, Near, Thursday sunrise, 4 stars' });
    const SUNSET = pick({
      rank: 2, shortWindow: 'Thu PM', rating: 3, verdict: 'MAYBE', label: 'Pick 2, Near, Thursday sunset, 3 stars',
    });

    it('is ONE chip that carries every rank the place won, named for both, at the lowest rank', async () => {
      await renderTab({ askPicks: [SUNSET, SUNRISE], askAnswerId: 1 });

      expect(askSpots()).toHaveLength(1);
      expect(askSpots()[0].askPick).toEqual({
        rank: 1,
        ranks: [1, 2],
        selectedRank: null,
        shortWindow: 'Thu AM',
        rating: 4,
        verdict: 'WORTH_IT',
        label: 'Ask picks 1, 2, Near, Thu AM, 4 stars: Pick 1, Near, Thursday sunrise, 4 stars; Pick 2, Near, Thursday sunset, 3 stars',
        selected: false,
      });
    });

    it.each([1, 2])('is selected when pick %i is chosen, and then shows THAT pick\'s window and rating', async (rank) => {
      await renderTab({ askPicks: [SUNRISE, SUNSET], askSelectedRank: rank, askAnswerId: 1 });

      const [chip] = askSpots();
      expect(chip.askPick.selected).toBe(true);
      expect(chip.askPick.selectedRank).toBe(rank);
      expect(chip.askPick.shortWindow).toBe(rank === 1 ? 'Thu AM' : 'Thu PM');
      expect(chip.askPick.rating).toBe(rank === 1 ? 4 : 3);
    });

    it('flies to that one chip whichever pick is chosen — the camera is told the place, with the choice\'s own nonce', async () => {
      await renderTab({
        askPicks: [SUNRISE, SUNSET], askSelectedRank: 2, askAnswerId: 1,
        askWindow: { date: TODAY, eventType: 'SUNSET', nonce: 4 },
      });

      const [chip] = askSpots();
      expect(cameraCalls.at(-1).selection).toEqual({
        lat: chip.lat, lng: chip.lng, nonce: 4, still: false,
      });
    });

    it('does not disturb another place\'s single pick, which keeps its plain shape', async () => {
      await renderTab({
        askPicks: [SUNRISE, SUNSET, pick({
          rank: 3, locationId: FAR.id, name: 'Far', label: 'Pick 3, Far, Thursday sunrise, 4 stars',
        })],
        askAnswerId: 1,
      });

      const far = askSpots().find((s) => s.name === 'Far');
      expect(far.askPick).toEqual({
        rank: 3, shortWindow: 'Thu AM', rating: 4, verdict: 'WORTH_IT',
        label: 'Pick 3, Far, Thursday sunrise, 4 stars', selected: false,
      });
    });
  });

  it('marks the chosen pick as selected', async () => {
    await renderTab({
      askPicks: [pick(), pick({
        rank: 2, locationId: FAR.id, name: 'Far', label: 'Pick 2, Far, Thursday sunrise, 4 stars',
      })],
      askSelectedRank: 2,
      askAnswerId: 1,
    });

    expect(askSpots().map((s) => [s.name, s.askPick.selected])).toEqual([['Near', false], ['Far', true]]);
  });

  it('hands the chip\'s way of choosing a pick to the label layer', async () => {
    const onSelectAskPick = vi.fn();

    await renderTab({ askPicks: [pick()], askAnswerId: 1, onSelectAskPick });

    // Not the same function since F4 (`MapView` wraps it; on the phone the wrap asks for the pick's
    // callout, `onSelectAskPick(rank, { callout: true })`, docs/engineering/phone-pick-callout-plan.md),
    // but the same CHOICE: off the phone, as here, pressing a chip reaches the caller with the bare rank.
    act(() => { lastLabels().onSelectAskPick(2); });
    expect(onSelectAskPick).toHaveBeenCalledExactlyOnceWith(2);
  });

  it('⚠️ with no answer, nothing carries a pick and nothing is dimmed', async () => {
    await renderTab();

    expect(askSpots()).toEqual([]);
    expect(heatLayerCalls.at(-1).dim).toBe(1);
  });
});

describe('the heat field steps back while picks are on the map', () => {
  it('passes dim 0.36 to the field, and 1 once the answer is cleared', async () => {
    await renderTab({ askPicks: [pick()], askAnswerId: 1 });
    expect(heatLayerCalls.at(-1).dim).toBe(0.36);

    await rerenderTab({ askPicks: [], askAnswerId: null });

    expect(heatLayerCalls.at(-1).dim).toBe(1);
  });
});

describe('the camera is handed the picks and the choice', () => {
  const TWO = [pick(), pick({
    rank: 2, locationId: FAR.id, name: 'Far', label: 'Pick 2, Far, Thursday sunrise, 4 stars',
  })];

  it('frames the points of the picks that reached the map, for the answer on screen', async () => {
    await renderTab({ askPicks: TWO, askAnswerId: 5 });

    const camera = cameraCalls.at(-1);
    expect(camera.answerId).toBe(5);
    expect(camera.points.map((p) => [p.lat, p.lng])).toEqual([[55.61, -1.71], [54.45, -3.0]]);
    expect(camera.selection).toBeNull();
    expect(camera.active).toBe(true);
  });

  it('flies to a pick only for a CHOICE — its nonce is the window channel\'s', async () => {
    await renderTab({
      askPicks: TWO, askAnswerId: 5, askSelectedRank: 2, askWindow: { date: TODAY, eventType: 'SUNRISE', nonce: 9 },
    });

    expect(cameraCalls.at(-1).selection).toEqual({
      lat: 54.45, lng: -3.0, nonce: 9, still: false,
    });
  });

  it('has no selection when a pick is selected but no choice was made (a rank with no nonce)', async () => {
    await renderTab({ askPicks: TWO, askAnswerId: 5, askSelectedRank: 2, askWindow: null });

    expect(cameraCalls.at(-1).selection).toBeNull();
  });

  it('holds while the pane is not on screen with nothing modal over it (`paneVisible`)', async () => {
    await renderTab({ askPicks: TWO, askAnswerId: 5, paneVisible: false });

    expect(cameraCalls.at(-1).active).toBe(false);
  });
});

describe('a NIGHT pick\'s window (docs/engineering/ask-night-plan.md §2.1, N3)', () => {
  const YESTERDAY = '2026-01-14';
  const NIGHT = { date: TODAY, eventType: 'ASTRO', nonce: 1 };

  afterEach(() => {
    auroraStatusBox.status = null;
    getAstroAvailableDates.mockReset();
    getAstroAvailableDates.mockResolvedValue([]);
    getAuroraForecastAvailableDates.mockReset();
    getAuroraForecastAvailableDates.mockResolvedValue([]);
  });

  it('⚠️ waits for a night row that has not loaded yet, and applies the choice the moment it does', async () => {
    const gate = deferred();
    getAstroAvailableDates.mockReturnValue(gate.promise);
    const onSelectDate = vi.fn();

    // A freshly mounted Map: the handoff fires with NO astro row in the list yet.
    await renderTab({ onSelectDate, askWindow: NIGHT });
    expect(screen.getByTestId('wf-win-pill')).toHaveTextContent(/sunset/i);
    expect(onSelectDate).not.toHaveBeenCalled();

    // The availability list lands: the row exists, and the SAME choice is applied to it.
    await act(async () => { gate.resolve([TODAY]); await gate.promise; });

    expect(screen.getByTestId('wf-win-pill')).toHaveTextContent(/astro/i);
    expect(onSelectDate).toHaveBeenCalledTimes(1);
    expect(onSelectDate).toHaveBeenCalledWith(TODAY, { isNight: true });
  });

  it('applies the late-arriving choice ONCE: a later re-render of the same nonce changes nothing', async () => {
    const gate = deferred();
    getAstroAvailableDates.mockReturnValue(gate.promise);
    const onSelectDate = vi.fn();
    await renderTab({ onSelectDate, askWindow: NIGHT });
    await act(async () => { gate.resolve([TODAY]); await gate.promise; });
    // The reader moves off the night with the control...
    await act(async () => { screen.getByTestId('wf-win-prev').click(); });
    onSelectDate.mockClear();

    await rerenderTab({ onSelectDate, askWindow: NIGHT });

    expect(onSelectDate).not.toHaveBeenCalled();
  });

  /** A night choice made by a card (no callout of its own), waiting for tonight's astro row. */
  async function waitingCardChoice(over = {}) {
    const gate = deferred();
    getAstroAvailableDates.mockReturnValue(gate.promise);
    await renderTab(over);
    await rerenderTab({ ...over, askWindow: { ...NIGHT, callout: false } });
    return { land: () => act(async () => { gate.resolve([TODAY]); await gate.promise; }) };
  }
  const tapPlace = (name) => act(async () => { lastLabels().onSelect(name); });

  it('⚠️ a place tapped while a card choice waits stays open, and the window still follows', async () => {
    const astro = await waitingCardChoice();
    await tapPlace('Weak');

    await astro.land();

    expect(screen.getByTestId('wf-win-pill')).toHaveTextContent(/astro/i);
    expect(screen.getByTestId('probe-callout-name')).toHaveTextContent('Weak');
  });

  it('a place tapped while a follow-up has taken the choice away is kept when the refusal brings it back', async () => {
    const astro = await waitingCardChoice();
    await rerenderTab({ askWindow: null });
    await tapPlace('Weak');
    await rerenderTab({ askWindow: { ...NIGHT, callout: false } });

    await astro.land();

    expect(screen.getByTestId('wf-win-pill')).toHaveTextContent(/astro/i);
    expect(screen.getByTestId('probe-callout-name')).toHaveTextContent('Weak');
  });

  it('a place already open before the card choice is cleared when the row lands', async () => {
    const gate = deferred();
    getAstroAvailableDates.mockReturnValue(gate.promise);
    await renderTab();
    await tapPlace('Weak');
    await rerenderTab({ askWindow: { ...NIGHT, callout: false } });
    expect(screen.getByTestId('probe-callout-name')).toHaveTextContent('Weak');

    await act(async () => { gate.resolve([TODAY]); await gate.promise; });

    expect(screen.getByTestId('wf-win-pill')).toHaveTextContent(/astro/i);
    expect(screen.queryByTestId('probe-callout')).toBeNull();
  });

  it('a place tapped during one choice is cleared by a newer card choice', async () => {
    const astro = await waitingCardChoice();
    await tapPlace('Weak');
    await rerenderTab({ askWindow: { ...NIGHT, nonce: 2, callout: false } });

    await astro.land();

    expect(screen.getByTestId('wf-win-pill')).toHaveTextContent(/astro/i);
    expect(screen.queryByTestId('probe-callout')).toBeNull();
  });

  it('a place tapped and then closed while a card choice waits is not reopened', async () => {
    const astro = await waitingCardChoice();
    await tapPlace('Weak');
    await act(async () => { calloutCalls.at(-1).onClose(); });
    expect(screen.queryByTestId('probe-callout')).toBeNull();

    await astro.land();

    expect(screen.getByTestId('wf-win-pill')).toHaveTextContent(/astro/i);
    expect(screen.queryByTestId('probe-callout')).toBeNull();
  });

  it('counts a region panel row as the reader\'s own tap: the place stays when the night lands', async () => {
    const astro = await waitingCardChoice();
    await act(async () => { drilldownCalls.at(-1).region.onSelectLocation({ id: WEAK.id, name: 'Weak' }); });

    await astro.land();

    expect(screen.getByTestId('probe-callout-name')).toHaveTextContent('Weak');
  });

  it('counts a List row as the reader\'s own tap: the place stays when the night lands', async () => {
    const onOpenList = vi.fn(() => true);
    const card = {
      key: `${TODAY}:SUNSET`, date: TODAY, targetType: 'SUNSET', pick: null, allSpots: AREA_SPOTS,
    };
    const astro = await waitingCardChoice({ onOpenList, windowCardsByKey: new Map([[card.key, card]]) });
    await act(async () => { fireEvent.click(screen.getByTestId('map-list-button')); });
    await act(async () => { onOpenList.mock.lastCall[0].onPick({ locationId: WEAK.id, locationName: 'Weak' }); });

    await astro.land();

    expect(screen.getByTestId('probe-callout-name')).toHaveTextContent('Weak');
  });

  it('follows a night row that is already there at once, with the row\'s own provenance', async () => {
    getAstroAvailableDates.mockResolvedValue([TODAY]);
    const onSelectDate = vi.fn();
    await renderTab({ onSelectDate });
    onSelectDate.mockClear();

    await rerenderTab({ onSelectDate, askWindow: NIGHT });

    expect(screen.getByTestId('wf-win-pill')).toHaveTextContent(/astro/i);
    expect(onSelectDate).toHaveBeenCalledWith(TODAY, { isNight: true });
  });

  it('⚠️ an `_astro` pick for YESTERDAY\'s running night, before dawn, is handed up AS A NIGHT', async () => {
    // 00:30 UK on the 15th: the civil date is the 15th and the night in progress is the 14th's.
    vi.setSystemTime(new Date('2026-01-15T00:30:00Z'));
    auroraStatusBox.status = {
      currentNightDate: YESTERDAY, currentNightEndsAt: '2026-01-15T07:00:00Z',
    };
    getAstroAvailableDates.mockResolvedValue([YESTERDAY]);
    const onSelectDate = vi.fn();
    await renderTab({ onSelectDate, forecastDates: [YESTERDAY, TODAY] });
    onSelectDate.mockClear();

    await rerenderTab({
      onSelectDate,
      forecastDates: [YESTERDAY, TODAY],
      askWindow: { date: YESTERDAY, eventType: 'ASTRO', nonce: 1 },
    });

    // `isNight: false` here is the stale-solar-date reading `App.resolveMapDate` refuses.
    expect(onSelectDate).toHaveBeenCalledWith(YESTERDAY, { isNight: true });
    // The parent takes the date (this harness is no parent), and the pill is on the running night's row.
    await rerenderTab({
      onSelectDate,
      date: YESTERDAY,
      forecastDates: [YESTERDAY, TODAY],
      askWindow: { date: YESTERDAY, eventType: 'ASTRO', nonce: 1 },
    });
    expect(screen.getByTestId('wf-win-pill')).toHaveTextContent(/astro/i);
  });

  it('keeps a night `App` would refuse local, as the window control does: no forward, the pill still moves', async () => {
    const LATER = '2026-01-20';
    getAstroAvailableDates.mockResolvedValue([LATER]);
    const onSelectDate = vi.fn();
    // `LATER` is beyond the forecast's own dates, so `App` would not take it.
    await renderTab({ onSelectDate, forecastDates: [TODAY] });
    onSelectDate.mockClear();

    await rerenderTab({
      onSelectDate, forecastDates: [TODAY], askWindow: { date: LATER, eventType: 'ASTRO', nonce: 1 },
    });

    expect(onSelectDate).not.toHaveBeenCalled();
    expect(screen.getByTestId('wf-win-pill')).toHaveTextContent(/astro/i);
  });

  it('a solar choice is unchanged: spent at once, and handed up as a solar window', async () => {
    const onSelectDate = vi.fn();
    await renderTab({ onSelectDate });
    onSelectDate.mockClear();

    await rerenderTab({ onSelectDate, askWindow: { date: TODAY, eventType: 'SUNRISE', nonce: 1 } });

    expect(onSelectDate).toHaveBeenCalledWith(TODAY, { isNight: false });
  });

  it('publishes the night the pill shows as the window a question asked here is about', async () => {
    getAstroAvailableDates.mockResolvedValue([TODAY]);
    const onAskContext = vi.fn();
    await renderTab({ onAskContext });

    await rerenderTab({ onAskContext, askWindow: NIGHT });

    expect(onAskContext.mock.lastCall[0].window).toEqual({
      date: TODAY, eventType: 'ASTRO', label: 'Tonight · astro',
    });
  });

  it('clears the selected location for a night window too — no stale callout for another window', async () => {
    getAstroAvailableDates.mockResolvedValue([TODAY]);
    await renderTab({ planHandoff: { ...DOOR, locationName: 'Near', nonce: 1 } });
    expect(screen.getByTestId('probe-callout-name')).toHaveTextContent('Near');

    await rerenderTab({ planHandoff: { ...DOOR, locationName: 'Near', nonce: 1 }, askWindow: NIGHT });

    expect(screen.queryByTestId('probe-callout')).toBeNull();
  });

  it('a pick on an ASTRO window rides the map as a numbered chip carrying its own night facts', async () => {
    getAstroAvailableDates.mockResolvedValue([TODAY]);
    await renderTab({
      askPicks: [pick({
        eventType: 'ASTRO', shortWindow: 'Thu night', verdict: null, rating: 4,
        label: 'Pick 1, Near, Tonight astro, 4 stars',
      })],
      askAnswerId: 1,
      askWindow: NIGHT,
    });

    const [near] = askSpots();
    expect(near.askPick).toMatchObject({ rank: 1, shortWindow: 'Thu night', rating: 4, verdict: null });
    expect(cameraCalls.at(-1).active).toBe(true);
  });
});

describe('the place panel shares Ask\'s column (K5)', () => {
  const TWO = [pick(), pick({
    rank: 2, locationId: FAR.id, name: 'Far', label: 'Pick 2, Far, Thursday sunrise, 4 stars',
  })];
  const NEAR_DOOR = { ...DOOR, locationName: 'Near', nonce: 1 };
  const FAR_DOOR = { ...DOOR, locationName: 'Far', nonce: 2 };
  let slotNode;
  let offer;
  let viewportWidth;

  function makeOffer(over = {}) {
    return {
      node: slotNode,
      dockShown: true,
      band: 'wide',
      publishNode: vi.fn(),
      cover: createCoverStore(),
      backRef: { current: null },
      pickRef: { current: null },
      placeOpenRef: { current: false },
      ...over,
    };
  }

  const inShell = (props) => (
    <AskPlaceSlotContext.Provider value={offer}>
      <MapView {...baseProps(props)} />
    </AskPlaceSlotContext.Provider>
  );

  /** Renders the map inside the shell's offer; `over` are MapView props, `offerOver` the offer's. */
  async function renderBesideDock(over = {}, offerOver = {}) {
    offer = makeOffer(offerOver);
    await act(async () => { view = render(inShell(over)); });
  }

  const paneAttribute = () => document.querySelector('.wf-map-tab').getAttribute('data-place-panel');
  const lastCallout = () => calloutCalls.at(-1);

  beforeEach(() => {
    slotNode = document.createElement('div');
    slotNode.setAttribute('data-place-slot', '');
    const stage = document.createElement('div');
    stage.appendChild(slotNode);
    document.body.appendChild(stage);
    viewportWidth = 1280;
    vi.spyOn(document.documentElement, 'clientWidth', 'get').mockImplementation(() => viewportWidth);
  });
  afterEach(() => {
    slotNode.parentElement.remove();
    vi.restoreAllMocks();
  });

  it('stacks over Ask in the dock\'s slot, and leaves the map\'s controls where they are', async () => {
    await renderBesideDock({ planHandoff: NEAR_DOOR });

    expect(lastCallout().stackNode).toBe(slotNode);
    // Stacked, the panel is not over the map: the right-hand controls do not shift for it.
    expect(paneAttribute()).toBeNull();
  });

  it('docks at the map\'s own edge, as in P1, when there is no dock to stack in', async () => {
    await renderBesideDock({ planHandoff: NEAR_DOOR }, { node: null });

    expect(lastCallout().stackNode).toBeNull();
    expect(paneAttribute()).toBe('open');
  });

  it('docks at the map\'s edge, Ask beside it, once the map keeps 900px with both columns', async () => {
    // 1800 - 380 (the dock) - 384 (the panel) = 1036px of map.
    viewportWidth = 1800;
    await renderBesideDock({ planHandoff: NEAR_DOOR });

    expect(lastCallout().stackNode).toBeNull();
    expect(paneAttribute()).toBe('open');
  });

  it('switches at the threshold with hysteresis, on the window\'s resize', async () => {
    // 1700 - 380 - 384 = 936px: beside. The panel only stacks again 24px under the threshold, so no flicker at the line.
    viewportWidth = 1700;
    await renderBesideDock({ planHandoff: NEAR_DOOR });
    expect(lastCallout().stackNode).toBeNull();

    // 896px of map: under 900 but inside the 24px band, so it stays beside.
    viewportWidth = 1660;
    await act(async () => { window.dispatchEvent(new Event('resize')); });
    expect(lastCallout().stackNode).toBeNull();

    // 856px: past the band, it stacks.
    viewportWidth = 1620;
    await act(async () => { window.dispatchEvent(new Event('resize')); });
    expect(lastCallout().stackNode).toBe(slotNode);

    // And once stacked it needs the full 900px to go beside again: 896px does not.
    viewportWidth = 1660;
    await act(async () => { window.dispatchEvent(new Event('resize')); });
    expect(lastCallout().stackNode).toBe(slotNode);
  });

  it('never stacks over a map that is not on screen (Plan, Coming up): the panel stays at the map\'s edge', async () => {
    await renderBesideDock({ planHandoff: NEAR_DOOR, panelShown: false });

    expect(lastCallout().stackNode).toBeNull();
  });

  it('a pick card, the numbered marker and the panel\'s arrows ask for the place\'s panel beside the dock', async () => {
    const onSelectAskPick = vi.fn();
    await renderBesideDock({ askPicks: TWO, askAnswerId: 5, onSelectAskPick });

    lastLabels().onSelectAskPick(2);
    expect(onSelectAskPick).toHaveBeenCalledWith(2, { callout: true });
  });

  it('with no dock (tablet, or Ask closed) a marker only chooses the pick, as it always did', async () => {
    const onSelectAskPick = vi.fn();
    await renderBesideDock({ askPicks: TWO, askAnswerId: 5, onSelectAskPick }, { dockShown: false, node: null });

    lastLabels().onSelectAskPick(2);
    expect(onSelectAskPick).toHaveBeenCalledWith(2);
  });

  it('registers the pick door while the map is beside the dock, and takes it down when the dock goes', async () => {
    const onSelectAskPick = vi.fn();
    await renderBesideDock({ askPicks: TWO, askAnswerId: 5, onSelectAskPick });
    expect(typeof offer.pickRef.current).toBe('function');

    const opener = document.createElement('button');
    offer.pickRef.current(2, { opener });
    expect(onSelectAskPick).toHaveBeenCalledWith(2, { callout: true });

    // The dock closing is the shell's offer changing under the same map: provide it again, as the shell does.
    offer = makeOffer({
      dockShown: false, node: null, pickRef: offer.pickRef, backRef: offer.backRef, placeOpenRef: offer.placeOpenRef,
    });
    await act(async () => { view.rerender(inShell({ askPicks: TWO, askAnswerId: 5, onSelectAskPick })); });
    expect(offer.pickRef.current).toBeNull();
  });

  it('a pick chosen beside the dock opens its place (the window follows, then the place is selected) and the camera stays', async () => {
    await renderBesideDock({
      askPicks: TWO,
      askAnswerId: 5,
      askSelectedRank: 1,
      askWindow: {
        date: TODAY, eventType: 'SUNRISE', nonce: 9, callout: true, locationId: NEAR.id,
      },
    });

    expect(screen.getByTestId('probe-callout-name')).toHaveTextContent('Near');
    // Opening the panel is the move: the panel pans only if it must, so the camera does not also fly.
    expect(cameraCalls.at(-1).selection).toMatchObject({ nonce: 9, still: true });
  });

  // A map mounted again on a choice it has not applied, before the places are there: nothing may be read too early.
  it('takes a choice that asked for its panel while the location list is empty, and opens it when the list arrives', async () => {
    const chosen = {
      askPicks: TWO,
      askAnswerId: 5,
      askSelectedRank: 1,
      askWindow: {
        date: TODAY, eventType: 'SUNRISE', nonce: 9, callout: true, locationId: NEAR.id,
      },
    };
    await renderBesideDock({ ...chosen, locations: [] });
    expect(screen.queryByTestId('probe-callout')).toBeNull();

    await act(async () => { view.rerender(inShell(chosen)); });

    expect(screen.getByTestId('probe-callout-name')).toHaveTextContent('Near');
  });

  it('the same choice with no dock beside the map opens nothing and the camera flies', async () => {
    await renderBesideDock({
      askPicks: TWO,
      askAnswerId: 5,
      askSelectedRank: 1,
      askWindow: {
        date: TODAY, eventType: 'SUNRISE', nonce: 9, callout: true, locationId: NEAR.id,
      },
    }, { dockShown: false, node: null });

    expect(screen.queryByTestId('probe-callout')).toBeNull();
    expect(cameraCalls.at(-1).selection).toMatchObject({ nonce: 9, still: false });
  });

  describe('Pick n of N', () => {
    it('is offered when the place is one of the answer\'s picks, in rank order, stopping at the ends', async () => {
      const onSelectAskPick = vi.fn();
      await renderBesideDock({
        planHandoff: NEAR_DOOR, askPicks: [...TWO].reverse(), askAnswerId: 5, askSelectedRank: 1, onSelectAskPick,
      });

      const nav = lastCallout().pickNav;
      expect(nav).toMatchObject({
        n: 1, total: 2, canPrev: false, canNext: true,
      });
      nav.onStep(1);
      expect(onSelectAskPick).toHaveBeenCalledWith(2, { callout: true });
    });

    it('reads the second pick as 2 of 2 with nothing after it', async () => {
      await renderBesideDock({
        planHandoff: FAR_DOOR, askPicks: TWO, askAnswerId: 5, askSelectedRank: 2,
      });

      expect(lastCallout().pickNav).toMatchObject({
        n: 2, total: 2, canPrev: true, canNext: false,
      });
    });

    it('is absent for a place that is not a pick', async () => {
      await renderBesideDock({
        planHandoff: { ...DOOR, locationName: 'Weak', nonce: 3 }, askPicks: TWO, askAnswerId: 5,
      });
      expect(lastCallout().pickNav).toBeNull();
    });

    /** A step as the dock sees it: the panel's arrow is pressed, then Ask's selection moves to the next pick. */
    async function step(rerenderProps, delta = 1) {
      await act(async () => { lastCallout().pickNav.onStep(delta); });
      await act(async () => { view.rerender(inShell(rerenderProps)); });
    }

    /** Steps to a night pick whose row is still being fetched, then taps another place. Resolve the gate to land it. */
    async function tapWhileTheStepsNightWaits() {
      const gate = deferred();
      getAstroAvailableDates.mockReturnValueOnce(gate.promise);
      const picks = [pick({ eventType: 'SUNSET' }), pick({
        rank: 2, locationId: FAR.id, name: 'Far', eventType: 'ASTRO', label: 'Pick 2, Far, Tonight astro, 4 stars',
      })];
      const base = {
        askPicks: picks, askAnswerId: 5, onSelectAskPick: vi.fn(), planHandoff: NEAR_DOOR,
      };
      await renderBesideDock({ ...base, askSelectedRank: 1 });
      await step({
        ...base,
        askSelectedRank: 2,
        askWindow: {
          date: TODAY, eventType: 'ASTRO', nonce: 2, callout: true, locationId: FAR.id,
        },
      });
      await act(async () => { lastLabels().onSelect('Weak'); });
      return gate;
    }

    it('a place tapped after a step, while the step\'s night waits, is kept when the row lands', async () => {
      const gate = await tapWhileTheStepsNightWaits();

      await act(async () => { gate.resolve([TODAY]); await gate.promise; });

      expect(screen.getByTestId('wf-win-pill')).toHaveTextContent(/astro/i);
      expect(screen.getByTestId('probe-callout-name')).toHaveTextContent('Weak');
    });

    describe('a place tapped and closed again while the step\'s night waits', () => {
      it('leaves the pick\'s place to open when the row lands', async () => {
        const gate = await tapWhileTheStepsNightWaits();
        await act(async () => { lastCallout().onClose(); });

        await act(async () => { gate.resolve([TODAY]); await gate.promise; });

        expect(screen.getByTestId('probe-callout-name')).toHaveTextContent('Far');
      });
    });

    it('stepping to a pick at another place in the SAME window shows that place, on the same mounted panel', async () => {
      const sunsetPicks = [pick({ eventType: 'SUNSET' }), pick({
        rank: 2, locationId: FAR.id, name: 'Far', eventType: 'SUNSET', label: 'Pick 2, Far, Thursday sunset, 4 stars',
      })];
      const base = {
        askPicks: sunsetPicks, askAnswerId: 5, onSelectAskPick: vi.fn(),
      };
      await renderBesideDock({
        ...base, planHandoff: NEAR_DOOR, askSelectedRank: 1,
      });
      const mounted = screen.getByTestId('probe-callout');
      expect(screen.getByTestId('probe-callout-name')).toHaveTextContent('Near');

      await step({
        ...base,
        planHandoff: NEAR_DOOR,
        askSelectedRank: 2,
        askWindow: {
          date: TODAY, eventType: 'SUNSET', nonce: 2, callout: true, locationId: FAR.id,
        },
      });

      expect(screen.getByTestId('probe-callout-name')).toHaveTextContent('Far');
      // Never closed and reopened: the same element, so focus on the arrow survives.
      expect(screen.getByTestId('probe-callout')).toBe(mounted);
      expect(lastCallout().pickNav).toMatchObject({ n: 2, total: 2, canNext: false });
    });

    it('stepping to a pick in ANOTHER window moves the window and shows that pick\'s place', async () => {
      const base = { askPicks: TWO, askAnswerId: 5, onSelectAskPick: vi.fn() };
      await renderBesideDock({ ...base, planHandoff: NEAR_DOOR, askSelectedRank: 1 });
      expect(screen.getByTestId('wf-win-pill')).toHaveTextContent(/sunset/i);

      await step({
        ...base,
        planHandoff: NEAR_DOOR,
        askSelectedRank: 2,
        askWindow: {
          date: TODAY, eventType: 'SUNRISE', nonce: 2, callout: true, locationId: FAR.id,
        },
      });

      expect(screen.getByTestId('wf-win-pill')).toHaveTextContent(/sunrise/i);
      expect(screen.getByTestId('probe-callout-name')).toHaveTextContent('Far');
      expect(lastCallout().pickNav.n).toBe(2);
    });

    it('stepping back to the first pick works the same way', async () => {
      const base = { askPicks: TWO, askAnswerId: 5, onSelectAskPick: vi.fn() };
      await renderBesideDock({ ...base, planHandoff: FAR_DOOR, askSelectedRank: 2 });

      await step({
        ...base,
        planHandoff: FAR_DOOR,
        askSelectedRank: 1,
        askWindow: {
          date: TODAY, eventType: 'SUNRISE', nonce: 2, callout: true, locationId: NEAR.id,
        },
      }, -1);

      expect(screen.getByTestId('probe-callout-name')).toHaveTextContent('Near');
      expect(lastCallout().pickNav).toMatchObject({ n: 1, canPrev: false });
    });

    it('a marker for another place clears the standing place first, as a phone chip does', async () => {
      await renderBesideDock({
        planHandoff: NEAR_DOOR, askPicks: TWO, askAnswerId: 5, askSelectedRank: 1, onSelectAskPick: vi.fn(),
      });
      await act(async () => { lastLabels().onSelectAskPick(2); });

      expect(screen.queryByTestId('probe-callout')).toBeNull();
    });
  });

  describe('Pick n of N, over three picks and a shared place', () => {
    /** Near holds picks 1 and 3 (two windows, one chip); Far holds pick 2. Served out of rank order. */
    const THREE = [
      pick({ rank: 3, eventType: 'SUNSET', label: 'Pick 3, Near, Tonight sunset, 4 stars' }),
      pick(),
      pick({
        rank: 2, locationId: FAR.id, name: 'Far', eventType: 'SUNSET', label: 'Pick 2, Far, Tonight sunset, 4 stars',
      }),
    ];
    const show = (door, askSelectedRank, onSelectAskPick = vi.fn(), askPicks = THREE) => renderBesideDock({
      planHandoff: door, askPicks, askAnswerId: 5, askSelectedRank, onSelectAskPick,
    }).then(() => onSelectAskPick);
    const stepped = async (delta) => { await act(async () => { lastCallout().pickNav.onStep(delta); }); };

    it.each([
      ['the one the answer has chosen', 3, 3],
      ['its first when the answer has chosen another place', 2, 1],
      ['its first when the answer has chosen none', null, 1],
    ])('reads a place two picks share as %s', async (_name, chosen, n) => {
      await show(NEAR_DOOR, chosen);
      expect(lastCallout().pickNav).toMatchObject({ n, total: 3, canPrev: n > 1, canNext: n < 3 });
    });

    it('offers both arrows on a middle pick, each to its neighbour by rank', async () => {
      const onSelect = await show(FAR_DOOR, 2);
      expect(lastCallout().pickNav).toMatchObject({ n: 2, canPrev: true, canNext: true });

      await stepped(-1);
      expect(onSelect).toHaveBeenLastCalledWith(1, { callout: true });
      await stepped(1);
      expect(onSelect).toHaveBeenLastCalledWith(3, { callout: true });
    });

    it.each([
      ['before the first', 1, -1],
      ['after the last', 3, 1],
    ])('steps nowhere %s', async (_name, chosen, delta) => {
      const onSelect = await show(NEAR_DOOR, chosen);
      await stepped(delta);
      expect(onSelect).not.toHaveBeenCalled();
    });

    it('matches a pick to the place by its id, whatever name the answer used', async () => {
      await show(NEAR_DOOR, 1, vi.fn(), [pick({ name: 'Near, the old name' })]);
      expect(lastCallout().pickNav).toMatchObject({ n: 1, total: 1 });
    });

    it('is not offered with no dock beside the map, though the place is a pick', async () => {
      await renderBesideDock({
        planHandoff: NEAR_DOOR, askPicks: THREE, askAnswerId: 5, askSelectedRank: 1,
      }, { dockShown: false, node: null });
      expect(screen.getByTestId('probe-callout-name')).toHaveTextContent('Near');
      expect(lastCallout().pickNav).toBeNull();
    });

    it('matches a pick with no id by its name', async () => {
      await show(NEAR_DOOR, 1, vi.fn(), [pick({ locationId: null })]);
      expect(lastCallout().pickNav).toMatchObject({ n: 1, total: 1 });
    });
  });

  describe('a choice arriving in the same commit as what it reads', () => {
    const choice = (over = {}) => ({
      askPicks: [pick({ name: 'Near, the old name' })],
      askAnswerId: 5,
      askSelectedRank: 1,
      askWindow: {
        date: TODAY, eventType: 'SUNRISE', nonce: 9, callout: true, locationId: NEAR.id,
      },
      ...over,
    });

    it('names the pick\'s place from the location list of that commit', async () => {
      await renderBesideDock({ locations: [WEAK, FAR] });

      await act(async () => { view.rerender(inShell(choice())); });

      expect(screen.getByTestId('probe-callout-name')).toHaveTextContent('Near');
    });

    it('follows the pick\'s window from the window list of that commit', async () => {
      await renderBesideDock({});

      // Tomorrow arrives with the choice that names it.
      await act(async () => {
        view.rerender(inShell(choice({
          forecastDates: [TODAY, TOMORROW],
          heat: {
            ...HEAT,
            windows: [...HEAT.windows, {
              key: `${TOMORROW}:SUNRISE`, date: TOMORROW, targetType: 'SUNRISE', label: 'Friday sunrise', time: '08:11', bestRating: 5, conf: 1,
            }],
          },
          askWindow: {
            date: TOMORROW, eventType: 'SUNRISE', nonce: 9, callout: true, locationId: NEAR.id,
          },
        })));
      });

      expect(screen.getByTestId('wf-win-pill')).toHaveTextContent(/sunrise/i);
      expect(screen.getByTestId('probe-callout-name')).toHaveTextContent('Near');
    });
  });

  describe('what a pick\'s press leaves alone', () => {
    it('keeps a map menu open that is not a section of the phone\'s sheet', async () => {
      await renderBesideDock({ askPicks: TWO, askAnswerId: 5, onSelectAskPick: vi.fn() });
      await act(async () => { filtersPopoverCalls.at(-1).onOpenChange(true); });

      await act(async () => { lastLabels().onSelectAskPick(2); });

      expect(filtersPopoverCalls.at(-1).open).toBe(true);
    });

    it('a step is spent by its own choice: a later choice for that place keeps the one tapped since', async () => {
      const base = { askPicks: TWO, askAnswerId: 5, onSelectAskPick: vi.fn() };
      const toFar = (nonce) => ({
        ...base,
        planHandoff: NEAR_DOOR,
        askSelectedRank: 2,
        askWindow: {
          date: TODAY, eventType: 'SUNRISE', nonce, callout: true, locationId: FAR.id,
        },
      });
      await renderBesideDock({ ...base, planHandoff: NEAR_DOOR, askSelectedRank: 1 });
      await act(async () => { lastCallout().pickNav.onStep(1); });
      await act(async () => { view.rerender(inShell(toFar(2))); });
      await act(async () => { lastLabels().onSelect('Weak'); });

      await act(async () => { view.rerender(inShell(toFar(3))); });

      expect(screen.getByTestId('probe-callout-name')).toHaveTextContent('Weak');
    });
  });

  describe('Back to Ask', () => {
    it('registers only while a panel is stacked, so `/` never reaches into a screen with none', async () => {
      await renderBesideDock({});
      expect(offer.backRef.current).toBeNull();

      await renderBesideDock({ planHandoff: NEAR_DOOR });
      expect(typeof offer.backRef.current).toBe('function');
    });

    it('clears the selection (the map does not move) and returns focus to the pick card that opened it', async () => {
      await renderBesideDock({
        planHandoff: NEAR_DOOR, askPicks: TWO, askAnswerId: 5, onSelectAskPick: vi.fn(),
      });
      const card = document.createElement('button');
      slotNode.parentElement.appendChild(card);
      offer.pickRef.current(1, { opener: card });
      expect(screen.getByTestId('probe-callout-name')).toHaveTextContent('Near');

      await act(async () => { lastCallout().onBackToAsk(); });

      expect(screen.queryByTestId('probe-callout')).toBeNull();
      expect(document.activeElement).toBe(card);
    });

    it('falls back to Ask\'s scroller when nothing opened it', async () => {
      await renderBesideDock({ planHandoff: NEAR_DOOR });
      const scroller = document.createElement('div');
      scroller.setAttribute('data-testid', 'ask-dock-scroller');
      scroller.tabIndex = -1;
      slotNode.parentElement.appendChild(scroller);

      await act(async () => { lastCallout().onBackToAsk(); });

      expect(screen.queryByTestId('probe-callout')).toBeNull();
      expect(document.activeElement).toBe(scroller);
    });

    it('does not focus an element that is inert (Ask still covered)', async () => {
      await renderBesideDock({
        planHandoff: NEAR_DOOR, askPicks: TWO, askAnswerId: 5, onSelectAskPick: vi.fn(),
      });
      const inertBody = document.createElement('div');
      inertBody.setAttribute('inert', '');
      const card = document.createElement('button');
      inertBody.appendChild(card);
      slotNode.parentElement.appendChild(inertBody);
      offer.pickRef.current(1, { opener: card });

      await act(async () => { lastCallout().onBackToAsk(); });

      expect(document.activeElement).not.toBe(card);
    });

    /** A focusable element beside Ask's slot, as a pick card or Ask's scroller is. */
    function beside(testId) {
      const node = document.createElement('button');
      if (testId) node.setAttribute('data-testid', testId);
      slotNode.parentElement.appendChild(node);
      return node;
    }

    /** The selected place's marker, as the label layer (mocked here) would draw it in the pane. */
    function selectedMarker() {
      const marker = screen.getByTestId('wf-map-pane').appendChild(document.createElement('button'));
      Object.assign(marker.dataset, { testid: 'map-label-chip', selected: 'true' });
      return marker;
    }

    const PICKS = { askPicks: TWO, askAnswerId: 5, onSelectAskPick: vi.fn() };

    it('returns focus to the selected marker when no pick card opened the panel, without scrolling', async () => {
      await renderBesideDock({ planHandoff: NEAR_DOOR });
      const scroller = beside('ask-dock-scroller');
      const marker = selectedMarker();
      const focus = vi.spyOn(marker, 'focus');

      await act(async () => { lastCallout().onBackToAsk(); });

      expect(document.activeElement).toBe(marker);
      expect(document.activeElement).not.toBe(scroller);
      expect(focus).toHaveBeenCalledWith({ preventScroll: true });
      marker.remove();
    });

    it('prefers the pick card that opened the panel over the place\'s marker', async () => {
      await renderBesideDock({ ...PICKS, planHandoff: NEAR_DOOR });
      const card = beside();
      offer.pickRef.current(1, { opener: card });
      const marker = selectedMarker();

      await act(async () => { lastCallout().onBackToAsk(); });

      expect(document.activeElement).toBe(card);
      marker.remove();
    });

    it('passes over a pick card that has left the page', async () => {
      await renderBesideDock({ ...PICKS, planHandoff: NEAR_DOOR });
      const scroller = beside('ask-dock-scroller');
      const card = beside();
      offer.pickRef.current(1, { opener: card });
      card.remove();

      await act(async () => { lastCallout().onBackToAsk(); });

      expect(document.activeElement).toBe(scroller);
    });

    it('takes the panel down before it moves focus, so Ask is no longer covered by then', async () => {
      await renderBesideDock({ ...PICKS, planHandoff: NEAR_DOOR });
      const card = beside();
      offer.pickRef.current(1, { opener: card });
      let panelUpAtFocus = null;
      vi.spyOn(card, 'focus').mockImplementation(() => {
        panelUpAtFocus = screen.queryByTestId('probe-callout') != null;
      });

      await act(async () => { lastCallout().onBackToAsk(); });

      expect(panelUpAtFocus).toBe(false);
    });

    it('returns to the marker that is marked now, read before the clear takes the mark off', async () => {
      selectedChip.drawn = true;
      await renderBesideDock({ planHandoff: NEAR_DOOR });
      beside('ask-dock-scroller');

      await act(async () => { lastCallout().onBackToAsk(); });

      expect(document.activeElement).toBe(screen.getByTestId('map-label-chip'));
    });

    it('forgets the pick card once Escape has closed the place it opened', async () => {
      await renderBesideDock({ ...PICKS, planHandoff: NEAR_DOOR });
      const scroller = beside('ask-dock-scroller');
      const card = beside();
      offer.pickRef.current(1, { opener: card });
      await act(async () => { fireEvent.keyDown(screen.getByTestId('wf-map-pane'), { key: 'Escape' }); });
      await act(async () => { lastLabels().onSelect('Near'); });

      await act(async () => { lastCallout().onBackToAsk(); });

      expect(document.activeElement).toBe(scroller);
    });

    it('is what the dock\'s own way back does too: the panel down at once, and focus on the pick card', async () => {
      await renderBesideDock({ ...PICKS, planHandoff: NEAR_DOOR });
      const card = beside();
      offer.pickRef.current(1, { opener: card });

      // `/` focuses Ask's field straight after this call, so the clear cannot wait for the next render.
      act(() => {
        offer.backRef.current();
        expect(screen.queryByTestId('probe-callout')).toBeNull();
      });

      expect(document.activeElement).toBe(card);
    });

    it('forgets the pick card once it has returned there: the same place reopened from its marker does not', async () => {
      await renderBesideDock({ ...PICKS, planHandoff: NEAR_DOOR });
      const scroller = beside('ask-dock-scroller');
      const card = beside();
      offer.pickRef.current(1, { opener: card });
      await act(async () => { lastCallout().onBackToAsk(); });
      await act(async () => { lastLabels().onSelect('Near'); });

      await act(async () => { lastCallout().onBackToAsk(); });

      expect(document.activeElement).toBe(scroller);
    });
  });

  it('tells a dock that opens over a place that one is up, so it mounts without taking focus', async () => {
    await renderBesideDock({ planHandoff: NEAR_DOOR });
    expect(offer.placeOpenRef.current).toBe(true);

    await renderBesideDock({});
    expect(offer.placeOpenRef.current).toBe(false);
  });

  it('does not claim a place is up over Ask once the map is closed, though the selection survives it', async () => {
    await renderBesideDock({ planHandoff: NEAR_DOOR });
    expect(offer.placeOpenRef.current).toBe(true);

    await act(async () => { view.rerender(inShell({ planHandoff: NEAR_DOOR, panelShown: false })); });
    expect(offer.placeOpenRef.current).toBe(false);
  });

  it('Back to Ask ignores an opener that opened another place (a marker reopened this one)', async () => {
    const base = { askPicks: TWO, askAnswerId: 5, onSelectAskPick: vi.fn() };
    await renderBesideDock({ ...base, planHandoff: NEAR_DOOR });
    const card = document.createElement('button');
    slotNode.parentElement.appendChild(card);
    offer.pickRef.current(2, { opener: card });
    // The pick card opened Far; the reader then chose Near from an ordinary marker.
    await act(async () => { view.rerender(inShell({ ...base, planHandoff: { ...NEAR_DOOR, nonce: 9 } })); });
    const scroller = document.createElement('div');
    scroller.setAttribute('data-testid', 'ask-dock-scroller');
    scroller.tabIndex = -1;
    slotNode.parentElement.appendChild(scroller);

    await act(async () => { lastCallout().onBackToAsk(); });

    expect(document.activeElement).toBe(scroller);
  });

  it('Back to Ask forgets the opener once the panel was closed with its own close', async () => {
    await renderBesideDock({ planHandoff: NEAR_DOOR, askPicks: TWO, askAnswerId: 5, onSelectAskPick: vi.fn() });
    const card = document.createElement('button');
    slotNode.parentElement.appendChild(card);
    offer.pickRef.current(1, { opener: card });
    await act(async () => { lastCallout().onClose(); });
    await act(async () => { view.rerender(inShell({ planHandoff: { ...NEAR_DOOR, nonce: 5 }, askPicks: TWO, askAnswerId: 5, onSelectAskPick: vi.fn() })); });
    const scroller = document.createElement('div');
    scroller.setAttribute('data-testid', 'ask-dock-scroller');
    scroller.tabIndex = -1;
    slotNode.parentElement.appendChild(scroller);

    await act(async () => { lastCallout().onBackToAsk(); });

    expect(document.activeElement).toBe(scroller);
  });

  it('measures the 900px on the map pane\'s real, settled width, not the viewport estimate', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    // The estimate says beside (1800 - 380 - 384 = 1036px) ...
    viewportWidth = 1800;
    const observers = [];
    vi.stubGlobal('ResizeObserver', class {
      constructor(cb) { this.cb = cb; observers.push(this); }
      observe() {}
      disconnect() {}
    });
    await renderBesideDock({ planHandoff: NEAR_DOOR });
    expect(lastCallout().stackNode).toBeNull();

    // ... but the pane itself, with the shell's gutters, is 1250px wide: 866px of clear map, past the 24px hysteresis band as well.
    await act(async () => { observers.forEach((o) => o.cb([{ contentRect: { width: 1250 } }])); });
    // Not trusted until it has held still (the dock animates in).
    expect(lastCallout().stackNode).toBeNull();
    await act(async () => { vi.advanceTimersByTime(400); });
    expect(lastCallout().stackNode).toBe(slotNode);

    // A pane wide enough for both goes beside again (stacked, it needs the full 900px: 1284).
    await act(async () => { observers.forEach((o) => o.cb([{ contentRect: { width: 1320 } }])); });
    await act(async () => { vi.advanceTimersByTime(400); });
    expect(lastCallout().stackNode).toBeNull();
    vi.unstubAllGlobals();
  });
});

describe('a door and a waiting Ask choice: whichever the reader pressed later wins', () => {
  // The door names SUNRISE and the choice SUNSET, the map's own default: an applied choice shows as sunset.
  const SUNRISE_DOOR = { ...DOOR, eventType: 'SUNRISE', nonce: 1 };
  const CHOICE = { date: TODAY, eventType: 'SUNSET', nonce: 1 };
  const NIGHT = { date: TODAY, eventType: 'ASTRO', nonce: 1 };
  const pill = () => screen.getByTestId('wf-win-pill');

  /** The map under {@link AskOrderHost}: `latest` is the newest Ask choice nonce issued by then. */
  const ordered = ({ latest = 0, ...over }) => (
    <AskOrderHost planHandoff={over.planHandoff ?? null} latest={latest}>
      <MapView {...baseProps(over)} />
    </AskOrderHost>
  );
  const renderOrdered = async (over) => {
    await act(async () => { view = render(ordered(over)); });
  };
  const rerenderOrdered = async (over) => {
    await act(async () => { view.rerender(ordered(over)); });
  };

  afterEach(() => {
    getAstroAvailableDates.mockReset();
    getAstroAvailableDates.mockResolvedValue([]);
    getAuroraForecastAvailableDates.mockReset();
    getAuroraForecastAvailableDates.mockResolvedValue([]);
  });

  /** A night list still in flight; `land()` delivers tonight's row. */
  function heldNight(api) {
    const gate = deferred();
    api.mockReturnValue(gate.promise);
    return { land: () => act(async () => { gate.resolve([TODAY]); await gate.promise; }) };
  }

  it('first mount with both: the door’s window', async () => {
    await renderOrdered({ planHandoff: SUNRISE_DOOR, askWindow: CHOICE, latest: 1 });

    expect(pill()).toHaveTextContent(/sunrise/i);
  });

  it('a choice waiting on a hidden map, then a door, then shown: the door’s window', async () => {
    await renderOrdered({ paneVisible: false });
    await rerenderOrdered({ paneVisible: false, askWindow: CHOICE, latest: 1 });
    await rerenderOrdered({
      paneVisible: false, askWindow: CHOICE, latest: 1, planHandoff: SUNRISE_DOOR,
    });

    await rerenderOrdered({ askWindow: CHOICE, latest: 1, planHandoff: SUNRISE_DOOR });

    expect(pill()).toHaveTextContent(/sunrise/i);
  });

  it('a door with nonce 0 beats a choice already waiting', async () => {
    const door = { ...SUNRISE_DOOR, nonce: 0 };
    const hidden = { paneVisible: false, askWindow: CHOICE, latest: 1 };
    await renderOrdered(hidden);
    await rerenderOrdered({ ...hidden, planHandoff: door });

    await rerenderOrdered({ askWindow: CHOICE, latest: 1, planHandoff: door });

    expect(pill()).toHaveTextContent(/sunrise/i);
  });

  it('no camera flight to a pick the reader’s own window overtook while a follow-up was in flight', async () => {
    const picks = { askPicks: [pick()], askSelectedRank: 1, askAnswerId: 5 };
    await renderOrdered({ ...picks, paneVisible: false, askWindow: CHOICE, latest: 1 });
    await rerenderOrdered({ latest: 1 });
    await act(async () => { screen.getByTestId('wf-win-prev').click(); });

    await rerenderOrdered({ ...picks, askWindow: CHOICE, latest: 1 });

    expect(cameraCalls.at(-1).selection).toBeNull();
    expect(pill()).toHaveTextContent(/sunrise/i);
  });

  it('a night choice waiting for its row is not applied over a later door', async () => {
    const astro = heldNight(getAstroAvailableDates);
    const waiting = { askWindow: NIGHT, latest: 1 };
    await renderOrdered(waiting);
    await rerenderOrdered({ ...waiting, planHandoff: SUNRISE_DOOR });

    await astro.land();

    expect(pill()).toHaveTextContent(/sunrise/i);
    expect(pill()).not.toHaveTextContent(/astro/i);
  });

  it('a window the reader picks on the map spends a choice still waiting for its row', async () => {
    const astro = heldNight(getAstroAvailableDates);
    await renderOrdered({ askWindow: NIGHT, latest: 1 });
    await act(async () => { screen.getByTestId('wf-win-prev').click(); });
    const chosen = pill().textContent;
    expect(chosen).toMatch(/sunrise/i);

    await astro.land();

    expect(pill().textContent).toBe(chosen);
  });

  it('a window the reader picks while a follow-up is in flight spends the choice the refusal puts back', async () => {
    const hidden = { paneVisible: false, askWindow: CHOICE, latest: 1 };
    await renderOrdered(hidden);
    await rerenderOrdered({ latest: 1 });
    await act(async () => { screen.getByTestId('wf-win-prev').click(); });

    await rerenderOrdered({ askWindow: CHOICE, latest: 1 });

    expect(pill()).toHaveTextContent(/sunrise/i);
  });

  it.each([
    ['already mounted', true],
    ['first mounted by the door', false],
  ])('a follow-up in flight, a door, then the refusal’s restored choice: the door’s window (%s)', async (_l, mounted) => {
    const inFlight = { askWindow: null, latest: 1 };
    if (mounted) await renderOrdered({ paneVisible: false, ...inFlight });
    const show = mounted ? rerenderOrdered : renderOrdered;
    await show({ ...inFlight, planHandoff: SUNRISE_DOOR });

    await rerenderOrdered({ askWindow: CHOICE, latest: 1, planHandoff: SUNRISE_DOOR });

    expect(pill()).toHaveTextContent(/sunrise/i);
  });

  it('a choice made after the door applies, the door’s nonce 0 included', async () => {
    const door = { ...SUNRISE_DOOR, nonce: 0 };
    await renderOrdered({ planHandoff: door, latest: 1 });

    await rerenderOrdered({ planHandoff: door, askWindow: { ...CHOICE, nonce: 2 }, latest: 2 });

    expect(pill()).toHaveTextContent(/sunset/i);
  });

  it.each([
    ['the astro row first', 'astro'],
    ['the aurora row first', 'aurora'],
  ])('an ASTRO choice newer than a waiting aurora door wins (%s)', async (_l, first) => {
    const rows = { astro: heldNight(getAstroAvailableDates), aurora: heldNight(getAuroraForecastAvailableDates) };
    const door = {
      ...DOOR, eventType: 'AURORA', night: { kind: 'aurora', date: TODAY }, nonce: 1,
    };
    await renderOrdered({ planHandoff: door });
    await rerenderOrdered({ planHandoff: door, askWindow: NIGHT, latest: 1 });

    await rows[first].land();
    await rows[first === 'astro' ? 'aurora' : 'astro'].land();

    expect(pill()).toHaveTextContent(/astro/i);
  });

  it('the camera is not sent to a pick the door beat', async () => {
    await renderOrdered({
      askPicks: [pick()], askSelectedRank: 1, askAnswerId: 5, askWindow: CHOICE, latest: 1,
      planHandoff: SUNRISE_DOOR,
    });

    expect(cameraCalls.at(-1).selection).toBeNull();
  });

  it.each([
    ['no door at all', null],
    // An admin's rewind seeds the map's handoff with nonce -1 before anything is pressed.
    ['only the rewind’s seed', { ...SUNRISE_DOOR, source: 'map', nonce: -1 }],
  ])('“Show on map” with %s opens on the pick', async (_l, planHandoff) => {
    await renderOrdered({ planHandoff, askWindow: CHOICE, latest: 1 });

    expect(pill()).toHaveTextContent(/sunset/i);
  });
});

describe('the place a question button may name (ask-question-buttons-plan.md B4)', () => {
  /** A briefing whose slots are what `entries` says: each `[targetType, location]`. */
  const slots = (...entries) => buildSlotIndex([{
    date: TODAY,
    eventSummaries: ['SUNRISE', 'SUNSET'].map((targetType) => ({
      targetType,
      regions: [{
        slots: entries.filter(([type]) => type === targetType).map(([, l]) => ({
          locationId: l.id, locationName: l.name, solarEventTime: `${TODAY}T12:00:00`,
        })),
      }],
    })),
  }]);
  const SLOTS = slots(['SUNSET', NEAR], ['SUNRISE', NEAR], ['SUNSET', FAR], ['SUNRISE', WEAK]);
  const open = (name) => act(async () => { lastLabels().onSelect(name); });
  const placeOf = (spy) => spy.mock.lastCall[0].place;

  let onAskContext;
  beforeEach(() => { onAskContext = vi.fn(); });

  const mount = (over = {}) => renderTab({ onAskContext, slotIndex: SLOTS, ...over });

  it('is none until a place is opened, then names it with its slots', async () => {
    await mount();
    expect(placeOf(onAskContext)).toBeUndefined();

    await open('Near');

    expect(placeOf(onAskContext)).toEqual({ name: 'Near', inWindow: true, inAny: true });
  });

  it('is kept when the panel is closed with its ✕', async () => {
    await mount();
    await open('Near');

    await act(async () => { calloutCalls.at(-1).onClose(); });

    expect(screen.queryByTestId('probe-callout')).not.toBeInTheDocument();
    expect(placeOf(onAskContext)).toEqual({ name: 'Near', inWindow: true, inAny: true });
  });

  it('is kept when Escape closes the panel', async () => {
    selectedChip.drawn = true;
    await mount();
    await open('Near');

    await act(async () => { fireEvent.keyDown(screen.getByTestId('map-label-chip'), { key: 'Escape' }); });

    expect(screen.queryByTestId('probe-callout')).not.toBeInTheDocument();
    expect(placeOf(onAskContext).name).toBe('Near');
  });

  it('is kept when a chosen pick clears the selection', async () => {
    await mount();
    await open('Near');

    await rerenderTab({
      onAskContext, slotIndex: SLOTS, askWindow: { date: TODAY, eventType: 'SUNRISE', nonce: 1 },
    });

    expect(screen.queryByTestId('probe-callout')).not.toBeInTheDocument();
    expect(placeOf(onAskContext).name).toBe('Near');
  });

  it('is replaced when another place opens', async () => {
    await mount();
    await open('Near');

    await open('Far');

    expect(placeOf(onAskContext)).toEqual({ name: 'Far', inWindow: true, inAny: true });
  });

  it('says when the place has no slot in the pill\'s window but has one in another', async () => {
    await mount();

    await open('Weak');

    expect(placeOf(onAskContext)).toEqual({ name: 'Weak', inWindow: false, inAny: true });
  });

  it('is none for a place the briefing serves no slot at all, and for one the list disables or does not hold', async () => {
    await mount({ slotIndex: slots(['SUNSET', NEAR]) });
    await open('Far');
    expect(placeOf(onAskContext)).toBeUndefined();

    await open('Near');
    expect(placeOf(onAskContext).name).toBe('Near');

    await rerenderTab({
      onAskContext, slotIndex: SLOTS, locations: [{ ...NEAR, enabled: false }, WEAK, FAR],
    });
    expect(placeOf(onAskContext)).toBeUndefined();

    await rerenderTab({ onAskContext, slotIndex: SLOTS, locations: [WEAK, FAR] });
    expect(placeOf(onAskContext)).toBeUndefined();
  });

  it('is dropped when the map view closes, and does not come back on reopening with nothing open', async () => {
    const screenOffer = (viewOpen) => ({
      open: viewOpen,
      windowSlot: null,
      publishHeader: vi.fn(),
      publishRoute: vi.fn(),
      publishEscape: vi.fn(),
      publishStep: vi.fn(),
      focusTitle: vi.fn(),
      overtakeAsk: vi.fn(),
    });
    const tree = (offer) => (
      <MapScreenContext.Provider value={offer}>
        <MapView {...baseProps({ onAskContext, slotIndex: SLOTS })} />
      </MapScreenContext.Provider>
    );
    const [opened, closed] = [screenOffer(true), screenOffer(false)];
    await act(async () => { view = render(tree(opened)); });
    await open('Near');
    await act(async () => { calloutCalls.at(-1).onClose(); });
    expect(placeOf(onAskContext).name).toBe('Near');

    await act(async () => { view.rerender(tree(closed)); });
    expect(placeOf(onAskContext)).toBeUndefined();

    await act(async () => { view.rerender(tree(opened)); });
    expect(placeOf(onAskContext)).toBeUndefined();
  });
});
