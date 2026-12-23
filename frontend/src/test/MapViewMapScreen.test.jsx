/**
 * `MapView` inside the map view (`docs/engineering/one-screen-plan.md` O1): what it publishes through
 * `MapScreenContext` (the header's served fields, the route, its Escape ladder), the one `WindowControl` portalled up into
 * the header, and the lens note that replaced the door's landing strip.
 *
 * The harness is `MapViewPlanHandoff.test.jsx`'s own: a minimal Leaflet, with the field, labels, callout and filter
 * popover mocked to probes.
 */
import React from 'react';
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import { act, cleanup, render, screen, fireEvent } from '@testing-library/react';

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
  // `latLngBounds` for `FitBoundsController` (the `focusPoints` door fits through it).
  const latLngBounds = (points) => ({ points });
  const L = { icon, divIcon, point, Control, DomEvent, latLngBounds };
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
    flyTo: (...args) => { flyToCalls.push(args); },
    // A flat projection (100 px per degree at every zoom), enough to read where a fly is aimed.
    project: ([lat, lon]) => ({ x: lon * 100, y: lat * 100 }),
    unproject: ([x, y]) => ({ lat: y / 100, lng: x / 100 }),
    fitBounds: (bounds, options) => { fitBoundsCalls.push(bounds); fitBoundsOptions.push(options); },
    getSize: () => ({ x: 1000, y: 600 }),
    addControl: () => {},
    _corner: cornerEl,
  }),
}));

/** Every `map.flyTo` call - the camera a LOCATION door flies, read off the map. */
const flyToCalls = [];

/** Every `map.fitBounds` call - what the `focusPoints` door's camera does, read off the map. */
const fitBoundsCalls = [];

/** The options each `fitBounds` call carried (padding), parallel to `fitBoundsCalls`. */
const fitBoundsOptions = [];

/** The field, recording the points it is handed - the lens is asserted on what the kernel gets. */
const heatLayerCalls = [];
vi.mock('../components/MapHeatLayer.jsx', () => ({
  default: (props) => { heatLayerCalls.push(props); return <div data-testid="map-heat-layer" />; },
}));

/** Captures every props object handed to `MapLabels` — the filtered/visible pool, for the region
 *  scope-flip assertion (`heatArea`/`areaSpots` vs `spots`). */
const mapLabelsCalls = [];
vi.mock('../components/map/MapLabels.jsx', () => ({
  default: (props) => { mapLabelsCalls.push(props); return null; },
}));

/** The selection callout, mocked to a probe — proves a location the carried floor filters OUT of
 *  the visible pool still gets its callout, because the effect is a direct state write. */
vi.mock('../components/map/MapCallout.jsx', () => ({
  default: (props) => (
    <div data-testid="probe-callout">
      <span data-testid="probe-callout-name">{props.location?.name ?? ''}</span>
    </div>
  ),
}));
// MapView mounts the docked place panel on every width but the phone: it takes the card's probe above.
vi.mock('../components/map/MapPlacePanel.jsx', () => import('../components/map/MapCallout.jsx'));

/** Every filter/scope figure the effect writes, read straight off what `MapView` hands the REAL
 *  filter popover — never re-derived, so this file cannot disagree with the production wiring
 *  about which prop carries which state. `DRIVE_TIME_TIERS` is re-exported for the other chrome that
 *  imports it from this same module. */
const filtersPopoverCalls = [];
vi.mock('../components/map/FiltersPopover.jsx', () => ({
  default: (props) => {
    filtersPopoverCalls.push(props);
    return props.doorLens ? (
      <div data-testid="wf-filters-door-lens">
        <span data-testid="wf-filters-door-lens-text">{props.doorLens.text}</span>
        <button type="button" data-testid="wf-filters-door-lens-clear" onClick={props.doorLens.onClear}>Clear</button>
      </div>
    ) : null;
  },
  DRIVE_TIME_TIERS: [[0, 'Any'], [45, '45 min'], [90, '1h 30'], [150, '2h 30']],
}));

vi.mock('../context/AuthContext.jsx', () => ({ useAuth: () => ({ role: 'PRO_USER' }) }));
vi.mock('../hooks/useIsMobile.js', () => ({ useIsMobile: () => false }));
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
import MapScreen from '../components/MapScreen.jsx';
import { MapScreenContext } from '../context/MapScreenContext.jsx';
import { escapeAnswered } from '../utils/mapEscape.js';
import { buildScoreIndex, lightWindows, lookupForWindow } from '../utils/locationSheet.js';
import { setRewind } from '../utils/rewind.js';

const TODAY = '2026-01-15';

const NEAR = {
  id: 1, name: 'Near', lat: 55.61, lon: -1.71, regionName: 'North East', locationType: ['LANDSCAPE'],
  forecastsByDate: new Map([[TODAY, {
    sunset: { rating: 5, solarEventTime: `${TODAY}T16:12:00`, fierySkyPotential: 70, goldenHourPotential: 60 },
    sunrise: { rating: 5, solarEventTime: `${TODAY}T08:12:00`, fierySkyPotential: 70, goldenHourPotential: 60 },
  }]]),
};
const OTHER = {
  id: 2, name: 'Other', lat: 55.62, lon: -1.72, regionName: 'North East', locationType: ['LANDSCAPE'],
  forecastsByDate: new Map([[TODAY, {
    sunset: { rating: 4, solarEventTime: `${TODAY}T16:12:00`, fierySkyPotential: 50, goldenHourPotential: 50 },
  }]]),
};

function spotOf(loc, rating = 5) {
  return {
    id: loc.id, name: loc.name, lat: loc.lat, lng: loc.lon, regionName: loc.regionName,
    rid: loc.regionName, bortleClass: 4, r: [rating],
  };
}

const HEAT = {
  enabled: true,
  hasHome: false,
  spots: [spotOf(NEAR), spotOf(OTHER, 4)],
  areaSpots: [spotOf(NEAR), spotOf(OTHER, 4)],
  pointsByKey: new Map([[`${TODAY}:SUNSET`, []], [`${TODAY}:SUNRISE`, []]]),
  windows: [
    { key: `${TODAY}:SUNSET`, date: TODAY, targetType: 'SUNSET', label: 'Tonight sunset', time: '16:12', bestRating: 5, conf: 1 },
    { key: `${TODAY}:SUNRISE`, date: TODAY, targetType: 'SUNRISE', label: 'Tonight sunrise', time: '08:12', bestRating: 5, conf: 1 },
  ],
  areaBounds: [[54.3, -3.4], [55.7, -1.3]],
  catalogueBounds: [[53.9, -3.4], [55.7, -1.3]],
};

/** The Plan's own card for the sunset window, as the shell's `windowCards` carry it: the header names its served fields. */
const SUNSET_CARD = {
  key: `${TODAY}:SUNSET`, date: TODAY, targetType: 'SUNSET', verdictLabel: 'Worth it', bestRating: 5, confidence: 'high',
  pick: null, allSpots: [], reachMeasured: false,
};

const header = vi.fn();
const route = vi.fn();
const escapeRegistered = vi.fn();
const stepRegistered = vi.fn();
const focusTitle = vi.fn();

/** The view's context, with the header slot a real node so the window control has somewhere to be portalled. */
function ViewContext({ slot, open = true, children }) {
  const value = React.useMemo(() => ({
    windowSlot: slot,
    publishHeader: header,
    publishRoute: route,
    publishEscape: escapeRegistered,
    publishStep: stepRegistered,
    focusTitle,
    open,
  }), [slot, open]);
  return <MapScreenContext.Provider value={value}>{children}</MapScreenContext.Provider>;
}

async function renderTab(props = {}, { slot = null, open = true } = {}) {
  let result;
  await act(async () => {
    result = render(
      <ViewContext slot={slot} open={open}>
        <MapView
          locations={[NEAR, OTHER]}
          date={TODAY}
          autoEventType="SUNSET"
          forecastDates={[TODAY]}
          heat={HEAT}
          windowCardsByKey={new Map([[SUNSET_CARD.key, SUNSET_CARD]])}
          {...props}
        />
      </ViewContext>,
    );
  });
  return result;
}

beforeEach(() => {
  localStorage.clear();
  mapLabelsCalls.length = 0;
  filtersPopoverCalls.length = 0;
  heatLayerCalls.length = 0;
  fitBoundsCalls.length = 0;
  fitBoundsOptions.length = 0;
  flyToCalls.length = 0;
  header.mockClear();
  route.mockClear();
  escapeRegistered.mockClear();
  stepRegistered.mockClear();
  focusTitle.mockClear();
  cornerEl = document.createElement('div');
  cornerEl.className = 'leaflet-bottom leaflet-right';
  document.body.appendChild(cornerEl);
});

afterEach(() => {
  localStorage.clear();
  cornerEl.remove();
  vi.clearAllMocks();
});

const door = (extra) => ({
  source: 'plan', eventType: 'SUNSET', date: TODAY, region: null, minRating: null, limitMinutes: null,
  locationName: null, nonce: 1, ...extra,
});

describe('MapView inside the map view: what it publishes', () => {
  it('names the window on screen and states its served fields, from the Plan card', async () => {
    await renderTab();
    expect(header).toHaveBeenLastCalledWith({
      title: expect.stringMatching(/sunset/i), titleDate: null, verdictLabel: 'Worth it', best: null, confidence: 'high',
    });
  });

  it('publishes the date a day word leaves unsaid, for the title to draw in the quieter weight (F5a)', async () => {
    setRewind(`${TODAY}T09:00:00Z`);
    try {
      await renderTab();
      expect(header).toHaveBeenLastCalledWith(expect.objectContaining({ titleDate: 'Thu 15' }));
    } finally {
      setRewind(null);
    }
  });

  it('states nothing about a window the Plan has no card for', async () => {
    await renderTab({ windowCardsByKey: new Map() });
    expect(header).toHaveBeenLastCalledWith({
      title: expect.stringMatching(/sunset/i), titleDate: null, verdictLabel: null, best: null, confidence: null,
    });
  });

  describe('the light in the pull-down (screen-spec.md D4, Fell F5e): served score rows, never a calculation', () => {
    /** A score row for one place's sunset: the golden and blue hours as the score endpoint serves them. */
    const row = (id, name, golden, blue) => ({
      locationId: id, locationName: name, date: TODAY, targetType: 'SUNSET', rating: 4,
      goldenHourStart: `${TODAY}T${golden[0]}:00`, goldenHourEnd: `${TODAY}T${golden[1]}:00`,
      blueHourStart: `${TODAY}T${blue[0]}:00`, blueHourEnd: `${TODAY}T${blue[1]}:00`,
    });
    const scoreIndex = buildScoreIndex([
      row(1, 'Near', ['15:30', '16:12'], ['16:12', '16:50']),
      row(2, 'Other', ['15:40', '16:22'], ['16:22', '17:00']),
    ]);
    const words = { golden: 'Golden hour', blue: 'Blue hour' };
    /** The two windows' lines as the block prints them, from the same served rows through `lightWindows`. */
    const expectedLines = (id, name) => lightWindows(lookupForWindow(scoreIndex, id, name, TODAY, 'SUNSET'), 'SUNSET')
      .map(({ label, range }) => `${words[label]} ${range}`);
    const withBestReach = (spot) => new Map([[SUNSET_CARD.key, { ...SUNSET_CARD, bestReach: spot }]]);
    /** Opens the window menu (the pull-down block heads it) and reads the block's light lines and place line. */
    const readLight = () => {
      fireEvent.click(screen.getByTestId('wf-win-pill'));
      const block = screen.queryByTestId('wf-pulldown-light');
      if (!block) return null;
      return {
        lines: [...block.querySelectorAll('li')].map((li) => li.textContent),
        place: screen.queryByTestId('wf-pulldown-light-place')?.textContent ?? null,
      };
    };

    it('is the selected place\'s, when one is selected', async () => {
      await renderTab({
        scoreIndex,
        windowCardsByKey: withBestReach({ locationId: 2, locationName: 'Other' }),
        planHandoff: door({ locationName: 'Near' }),
      });
      const light = readLight();
      expect(light.lines).toEqual(expectedLines(1, 'Near'));
      expect(light.lines.map((line) => line.split(' ')[0])).toEqual(['Golden', 'Blue']);
      expect(light.place).toBe('At Near');
    });

    it('is the header card\'s best reachable place when none is selected, and names it (F1: the time is the base\'s)', async () => {
      await renderTab({ scoreIndex, windowCardsByKey: withBestReach({ locationId: 2, locationName: 'Other' }) });
      const light = readLight();
      expect(light.lines).toEqual(expectedLines(2, 'Other'));
      expect(light.place).toBe('At Other');
    });

    it('finds the best reachable place by name when its id is missing', async () => {
      await renderTab({ scoreIndex, windowCardsByKey: withBestReach({ locationName: 'Other' }) });
      const light = readLight();
      expect(light.lines).toEqual(expectedLines(2, 'Other'));
      expect(light.place).toBe('At Other');
    });

    it('leaves the place unnamed when the selected place is the card\'s best', async () => {
      await renderTab({
        scoreIndex,
        windowCardsByKey: withBestReach({ locationId: 1, locationName: 'Near' }),
        planHandoff: door({ locationName: 'Near' }),
      });
      expect(readLight().place).toBeNull();
    });

    it('is omitted when neither a selected place nor a best reachable place exists', async () => {
      await renderTab({ scoreIndex });
      expect(readLight()).toBeNull();
    });

    it('is omitted when the place has no score row', async () => {
      await renderTab({
        scoreIndex: buildScoreIndex([]),
        windowCardsByKey: withBestReach({ locationId: 2, locationName: 'Other' }),
      });
      expect(readLight()).toBeNull();
    });

    it('has no light for a night window', async () => {
      await renderTab({
        scoreIndex,
        autoEventType: 'ASTRO',
        windowCardsByKey: withBestReach({ locationId: 1, locationName: 'Near' }),
        planHandoff: door({ eventType: 'ASTRO', locationName: 'Near' }),
      });
      expect(readLight()).toBeNull();
    });

    it('is omitted with no score index at all', async () => {
      await renderTab({ windowCardsByKey: withBestReach({ locationId: 2, locationName: 'Other' }) });
      expect(readLight()).toBeNull();
    });
  });

  describe('the best fact (map-header-best-plan.md): the Plan card\'s own Best line, never the window-wide bestRating', () => {
    const cardWith = (extra) => new Map([[SUNSET_CARD.key, { ...SUNSET_CARD, bestRating: 5, ...extra }]]);
    const pick = { locationId: 2, locationName: 'Other', rating: 4, regionName: 'North East', driveMinutes: 30 };

    it('names the best place within reach with its own star, not the window\'s 5', async () => {
      await renderTab({ windowCardsByKey: cardWith({ bestReach: pick }) });
      const { best } = header.mock.lastCall[0];
      expect(best).toMatchObject({ rating: 4, text: 'Other', withheld: false, within: null });
      expect(best.spoken).toMatch(/^best Other, 4 stars/);
    });

    it('adds the reach tier only with a measured drive and a finite tier', async () => {
      await renderTab({ windowCardsByKey: cardWith({ bestReach: pick, reachMeasured: true, reachLimitMinutes: 45 }) });
      expect(header.mock.lastCall[0].best).toMatchObject({ within: '45 min' });
      expect(header.mock.lastCall[0].best.spoken).toMatch(/, within 45 min$/);
      cleanup();
      await renderTab({ windowCardsByKey: cardWith({ bestReach: pick, reachMeasured: true, reachLimitMinutes: null }) });
      expect(header.mock.lastCall[0].best.within).toBeNull();
      cleanup();
      await renderTab({ windowCardsByKey: cardWith({ bestReach: pick, reachMeasured: false, reachLimitMinutes: 45 }) });
      expect(header.mock.lastCall[0].best.within).toBeNull();
    });

    it('says no clear pick where the guard withheld a name', async () => {
      await renderTab({ windowCardsByKey: cardWith({ bestReach: null, bestReachWithheld: true }) });
      expect(header.mock.lastCall[0].best).toMatchObject({ rating: null, text: 'no clear pick', withheld: true });
    });

    it('publishes no best for beyond reach, nothing in reach, a Lite reader with no place, or a card with no pick', async () => {
      await renderTab({ windowCardsByKey: cardWith({ bestReach: null, reachMeasured: true, reachLimitMinutes: 45 }) });
      expect(header.mock.lastCall[0].best).toBeNull();
      cleanup();
      await renderTab({ windowCardsByKey: cardWith({ bestReach: null, picksScoped: true, pool: [] }) });
      expect(header.mock.lastCall[0].best).toBeNull();
    });

    it('publishes nothing for a night window or a past one', async () => {
      await renderTab({ autoEventType: 'ASTRO', windowCardsByKey: cardWith({ bestReach: pick }) });
      expect(header.mock.lastCall[0].best).toBeNull();
    });

    it('does not republish on a re-render with the same best', async () => {
      const cards = cardWith({ bestReach: pick });
      const { rerender } = await renderTab({ windowCardsByKey: cards });
      const calls = header.mock.calls.length;
      const element = (
        <ViewContext slot={null} open>
          <MapView
            locations={[NEAR, OTHER]} date={TODAY} autoEventType="SUNSET" forecastDates={[TODAY]} heat={HEAT}
            windowCardsByKey={new Map([[SUNSET_CARD.key, { ...cards.get(SUNSET_CARD.key) }]])}
          />
        </ViewContext>
      );
      await act(async () => { rerender(element); });
      expect(header.mock.calls.length).toBe(calls);
    });
  });

  it('publishes the route: the window, and the selected place by id once one is selected', async () => {
    await renderTab({ planHandoff: door({ locationName: 'Near' }) });
    expect(route).toHaveBeenLastCalledWith({ date: TODAY, eventType: 'SUNSET', locationId: 1 });
  });

  it('publishes an Escape ladder that answers whether it closed a layer: the callout first, then nothing', async () => {
    await renderTab({ planHandoff: door({ locationName: 'Near' }) });
    expect(screen.getByTestId('probe-callout')).toBeInTheDocument();
    const ladder = escapeRegistered.mock.calls.at(-1)[0];
    let closed;
    await act(async () => { closed = ladder(); });
    expect(closed).toBe(true);
    expect(screen.queryByTestId('probe-callout')).toBeNull();
    await act(async () => { closed = ladder(); });
    expect(closed).toBe(false);
  });

  it('a pane-level Escape marks the press answered only when it closed something', async () => {
    await renderTab({ planHandoff: door({ locationName: 'Near' }) });
    const pane = screen.getByTestId('wf-map-pane');
    const first = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    await act(async () => { pane.dispatchEvent(first); });
    expect(escapeAnswered(first)).toBe(true);
    const second = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    await act(async () => { pane.dispatchEvent(second); });
    expect(escapeAnswered(second)).toBe(false);
  });
});

describe('MapView inside the map view: the one window control', () => {
  it('is portalled into the header slot, once, and not drawn in the map chrome', async () => {
    const slot = document.createElement('div');
    document.body.appendChild(slot);
    await renderTab({}, { slot });
    expect(slot.querySelector('[data-testid="wf-win-control"]')).not.toBeNull();
    expect(screen.getAllByTestId('wf-win-control')).toHaveLength(1);
    expect(screen.getByTestId('wf-map-chrome-tl').querySelector('[data-testid="wf-win-control"]')).toBeNull();
    slot.remove();
  });

  it('draws in the map chrome when there is no view around it', async () => {
    await renderTab({}, { slot: null });
    expect(screen.getByTestId('wf-map-chrome-tl').querySelector('[data-testid="wf-win-control"]')).not.toBeNull();
  });
});

describe('MapView: the Filters popover states what a door applied (Fell F5f; the lens note is gone)', () => {
  it('states a named-spot lens a door applied, and Clear lifts it', async () => {
    await renderTab({ planHandoff: door({ focusNames: ['Near'], title: 'Moors', caption: '1 spot' }) });
    expect(screen.getByTestId('wf-filters-door-lens-text')).toHaveTextContent('Showing 1 spot');
    // The fixture's 1★ floor (off the 3★ default) plus the named-spot lens: the badge never hides a narrowing.
    expect(filtersPopoverCalls.at(-1).activeCount).toBe(2);
    await act(async () => { fireEvent.click(screen.getByTestId('wf-filters-door-lens-clear')); });
    expect(screen.queryByTestId('wf-filters-door-lens')).toBeNull();
  });

  it('draws no note for a door that applied no lens, and never the old landing strip', async () => {
    await renderTab({ planHandoff: door({}) });
    expect(screen.queryByTestId('wf-filters-door-lens')).toBeNull();
    expect(screen.queryByTestId('wf-map-breadcrumb')).toBeNull();
  });
});

describe('MapView inside the map view: review round 1', () => {
  it('the window control\'s Escape closes its menu and nothing else: the callout it sits beside stays', async () => {
    const slot = document.createElement('div');
    document.body.appendChild(slot);
    await renderTab({ planHandoff: door({ locationName: 'Near' }) }, { slot });
    expect(screen.getByTestId('probe-callout')).toBeInTheDocument();
    await act(async () => { fireEvent.click(screen.getByTestId('wf-win-pill')); });
    expect(screen.getByTestId('wf-win-pill')).toHaveAttribute('aria-expanded', 'true');

    await act(async () => { fireEvent.keyDown(screen.getByTestId('wf-win-pill'), { key: 'Escape' }); });

    expect(screen.getByTestId('wf-win-pill')).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByTestId('probe-callout')).toBeInTheDocument();
    slot.remove();
  });

  it('a press the pane\'s children already answered (default prevented) closes nothing in the pane', async () => {
    await renderTab({ planHandoff: door({ locationName: 'Near' }) });
    const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    event.preventDefault();
    await act(async () => { screen.getByTestId('wf-map-pane').dispatchEvent(event); });
    expect(screen.getByTestId('probe-callout')).toBeInTheDocument();
    expect(escapeAnswered(event)).toBe(false);
  });

  it('Clear hands focus to the view\'s title when the note unmounts under it', async () => {
    await renderTab({ planHandoff: door({ focusNames: ['Near'] }) });
    await act(async () => { fireEvent.click(screen.getByTestId('wf-filters-door-lens-clear')); });
    expect(screen.queryByTestId('wf-filters-door-lens')).toBeNull();
    expect(focusTitle).toHaveBeenCalledTimes(1);
  });

  it('Clear with no view around the pane focuses the pane itself, never <body>', async () => {
    let result;
    await act(async () => {
      result = render(
        <MapView
          locations={[NEAR, OTHER]}
          date={TODAY}
          autoEventType="SUNSET"
          forecastDates={[TODAY]}
          heat={HEAT}
          planHandoff={door({ focusNames: ['Near'] })}
        />,
      );
    });
    await act(async () => { fireEvent.click(screen.getByTestId('wf-filters-door-lens-clear')); });
    expect(document.activeElement).toBe(screen.getByTestId('wf-map-pane'));
    result.unmount();
  });

  it('republishes its current route each time the view opens, not only when the route changes', async () => {
    const view = await renderTab({}, { open: false });
    expect(route).not.toHaveBeenCalled();
    const element = (open) => (
      <ViewContext slot={null} open={open}>
        <MapView
          locations={[NEAR, OTHER]}
          date={TODAY}
          autoEventType="SUNSET"
          forecastDates={[TODAY]}
          heat={HEAT}
          windowCardsByKey={new Map([[SUNSET_CARD.key, SUNSET_CARD]])}
        />
      </ViewContext>
    );
    await act(async () => { view.rerender(element(true)); });
    expect(route).toHaveBeenCalledTimes(1);
    expect(route).toHaveBeenLastCalledWith({ date: TODAY, eventType: 'SUNSET', locationId: null });
    await act(async () => { view.rerender(element(false)); });
    await act(async () => { view.rerender(element(true)); });
    expect(route).toHaveBeenCalledTimes(2);
  });

  it('hands the arrow keys the window control\'s OWN step, so it moves one window and stops at either end', async () => {
    await renderTab();
    const step = stepRegistered.mock.calls.at(-1)[0];
    expect(header).toHaveBeenLastCalledWith(expect.objectContaining({ title: expect.stringMatching(/sunset/i) }));
    await act(async () => { step(-1); });
    expect(header).toHaveBeenLastCalledWith(expect.objectContaining({ title: expect.stringMatching(/sunrise/i) }));
    await act(async () => { step(-1); });
    expect(header).toHaveBeenLastCalledWith(expect.objectContaining({ title: expect.stringMatching(/sunrise/i) }));
    await act(async () => { step(1); });
    expect(header).toHaveBeenLastCalledWith(expect.objectContaining({ title: expect.stringMatching(/sunset/i) }));
    await act(async () => { step(1); });
    expect(header).toHaveBeenLastCalledWith(expect.objectContaining({ title: expect.stringMatching(/sunset/i) }));
  });

  it('is inert while an older day is loading (the control\'s loading guard)', async () => {
    await renderTab({ olderDayLoading: '2026-01-14' });
    const step = stepRegistered.mock.calls.at(-1)[0];
    header.mockClear();
    await act(async () => { step(-1); });
    await act(async () => { step(1); });
    expect(header).not.toHaveBeenCalledWith(expect.objectContaining({ title: expect.stringMatching(/sunrise/i) }));
  });

  it('at the oldest window ← fetches the next older day instead of stepping (the control\'s own rule)', async () => {
    const onLoadOlderDay = vi.fn();
    await renderTab({
      autoEventType: 'SUNRISE', canLoadOlder: true, olderDayDate: '2026-01-14', onLoadOlderDay,
    });
    const step = stepRegistered.mock.calls.at(-1)[0];
    await act(async () => { step(-1); });
    expect(onLoadOlderDay).toHaveBeenCalledExactlyOnceWith('2026-01-14');
  });

  it('closes the window menu when it steps, as the control\'s own stepper does', async () => {
    await renderTab();
    await act(async () => { fireEvent.click(screen.getByTestId('wf-win-pill')); });
    expect(screen.getByTestId('wf-win-pill')).toHaveAttribute('aria-expanded', 'true');
    const step = stepRegistered.mock.calls.at(-1)[0];
    await act(async () => { step(-1); });
    expect(screen.getByTestId('wf-win-pill')).toHaveAttribute('aria-expanded', 'false');
  });

  it('does nothing once the control is gone (unmounted pane)', async () => {
    const view = await renderTab();
    const step = stepRegistered.mock.calls.at(-1)[0];
    view.unmount();
    expect(() => step(1)).not.toThrow();
  });

  it('end to end: ← and → on the REAL view header step the real control, and are inert while loading', async () => {
    const mount = async (extra = {}) => {
      await act(async () => {
        render(
          <MapScreen open onClose={vi.fn()} onScrimPress={vi.fn()} onRoute={vi.fn()} titleRef={React.createRef()}>
            <MapView
              locations={[NEAR, OTHER]}
              date={TODAY}
              autoEventType="SUNSET"
              forecastDates={[TODAY]}
              heat={HEAT}
              windowCardsByKey={new Map([[SUNSET_CARD.key, SUNSET_CARD]])}
              {...extra}
            />
          </MapScreen>,
        );
      });
    };
    await mount();
    expect(screen.getByTestId('map-screen-title')).toHaveTextContent(/sunset/i);
    await act(async () => { fireEvent.keyDown(screen.getByTestId('map-screen-title'), { key: 'ArrowLeft' }); });
    expect(screen.getByTestId('map-screen-title')).toHaveTextContent(/sunrise/i);
    await act(async () => { fireEvent.keyDown(screen.getByTestId('map-screen-close'), { key: 'ArrowRight' }); });
    expect(screen.getByTestId('map-screen-title')).toHaveTextContent(/sunset/i);
    cleanup();

    await mount({ olderDayLoading: '2026-01-14' });
    await act(async () => { fireEvent.keyDown(screen.getByTestId('map-screen-title'), { key: 'ArrowLeft' }); });
    expect(screen.getByTestId('map-screen-title')).toHaveTextContent(/sunset/i);
  });
});

describe('MapView and the docked place panel (map-place-panel-plan.md K1, section 6 #7 to #11)', () => {
  /** A focusable stand-in for the selected marker's label, as `MapLabels` draws one. */
  function addSelectedChip() {
    const chip = document.createElement('button');
    chip.setAttribute('data-testid', 'map-label-chip');
    chip.setAttribute('data-selected', 'true');
    screen.getByTestId('wf-map-pane').appendChild(chip);
    return chip;
  }

  it('publishes the open panel on the pane while a place is selected, and takes it down when it closes', async () => {
    await renderTab({ planHandoff: door({ locationName: 'Near' }) });
    const pane = screen.getByTestId('wf-map-pane');
    expect(pane).toHaveAttribute('data-place-panel', 'open');
    const ladder = escapeRegistered.mock.calls.at(-1)[0];
    await act(async () => { ladder(); });
    expect(pane).not.toHaveAttribute('data-place-panel');
  });

  it('publishes no open panel with nothing selected', async () => {
    await renderTab();
    expect(screen.getByTestId('wf-map-pane')).not.toHaveAttribute('data-place-panel');
  });

  it('re-keys the label layer when the panel opens', async () => {
    await renderTab({ planHandoff: door({ locationName: 'Near' }) });
    const keyOf = () => mapLabelsCalls.at(-1).chromeKey;
    expect(keyOf()).toMatch(/\.p0$/);
    // (The top-right cluster whose `right` slide re-keyed the layer is gone, Fell F5f: nothing there slides.)
    await act(async () => { escapeRegistered.mock.calls.at(-1)[0](); });
    expect(keyOf()).toMatch(/\.n0$/);
  });

  it('re-keys the label layer when a map menu opens and again when it closes (a menu is a label obstacle)', async () => {
    await renderTab({ planHandoff: door({ locationName: 'Near' }) });
    const keyOf = () => mapLabelsCalls.at(-1).chromeKey;
    const closed = keyOf();
    await act(async () => { filtersPopoverCalls.at(-1).onOpenChange(true); });
    expect(keyOf()).not.toBe(closed);
    expect(keyOf()).toMatch(/^filters\|/);
    await act(async () => { filtersPopoverCalls.at(-1).onOpenChange(false); });
    expect(keyOf()).toBe(closed);
  });

  it('Escape with focus inside the pane closes the card and returns focus to the selected marker', async () => {
    await renderTab({ planHandoff: door({ locationName: 'Near' }) });
    const chip = addSelectedChip();
    const pane = screen.getByTestId('wf-map-pane');
    pane.focus();
    expect(document.activeElement).toBe(pane);
    await act(async () => { fireEvent.keyDown(pane, { key: 'Escape' }); });
    expect(screen.queryByTestId('probe-callout')).toBeNull();
    expect(document.activeElement).toBe(chip);
  });

  it('an Escape routed from the view\'s own header closes the card but keeps the focus it has', async () => {
    await renderTab({ planHandoff: door({ locationName: 'Near' }) });
    const chip = addSelectedChip();
    const headerButton = document.createElement('button');
    document.body.appendChild(headerButton);
    headerButton.focus();
    await act(async () => { escapeRegistered.mock.calls.at(-1)[0](); });
    expect(screen.queryByTestId('probe-callout')).toBeNull();
    expect(document.activeElement).toBe(headerButton);
    expect(document.activeElement).not.toBe(chip);
    headerButton.remove();
  });

  it('pads the camera\'s right edge by the panel while it is open (a region fit frames the clear part)', async () => {
    await renderTab({
      planHandoff: door({ locationName: 'Near', focusPoints: [[55.61, -1.71], [55.62, -1.72]] }),
    });
    // 1000px map: the panel is 384px, and the door's own padding is the controller's default [60, 60].
    const options = fitBoundsOptions.at(-1);
    expect(options.paddingTopLeft).toEqual([60, 60]);
    expect(options.paddingBottomRight).toEqual([444, 60]);
  });

  it('pads the camera symmetrically with no panel open', async () => {
    await renderTab({ planHandoff: door({ focusPoints: [[55.61, -1.71], [55.62, -1.72]] }) });
    const options = fitBoundsOptions.at(-1);
    expect(options.padding).toEqual([60, 60]);
    expect(options.paddingBottomRight).toBeUndefined();
  });
});

describe('MapView and the docked place panel: narrow frames, doors and keyboard focus (review B, C, J)', () => {
  /** A ResizeObserver that reports `width` for whatever is observed, the moment it observes. */
  function stubPaneWidth(width) {
    vi.stubGlobal('ResizeObserver', class {
      constructor(cb) { this.cb = cb; }

      observe() { this.cb([{ contentRect: { width } }]); }

      disconnect() {}
    });
  }
  afterEach(() => { vi.unstubAllGlobals(); });

  it.each([
    [768, 'true'],
    [664, 'true'],
    [931, 'true'],
    [932, undefined],
    [1280, undefined],
  ])('at a %ipx map frame the pane says data-place-narrow=%s while the panel is open', async (width, expected) => {
    stubPaneWidth(width);
    await renderTab({ planHandoff: door({ locationName: 'Near' }) });
    const pane = screen.getByTestId('wf-map-pane');
    expect(pane).toHaveAttribute('data-place-panel', 'open');
    if (expected) expect(pane).toHaveAttribute('data-place-narrow', expected);
    else expect(pane).not.toHaveAttribute('data-place-narrow');
  });

  it('says it only while the panel is open, however narrow the frame', async () => {
    stubPaneWidth(768);
    await renderTab();
    expect(screen.getByTestId('wf-map-pane')).not.toHaveAttribute('data-place-narrow');
  });

  it('a door flies so the place lands in the middle of what the panel leaves clear: half the panel to its right', async () => {
    await renderTab({ planHandoff: door({ locationName: 'Near' }) });
    // The map is 1000 wide in the stub, so the panel is 384 and the aim is 192px (1.92 degrees at 100px per degree)
    // east of the place (lon -1.71), at the fly's zoom of 11.
    expect(flyToCalls.at(-1)[0].lat).toBeCloseTo(55.61, 6);
    expect(flyToCalls.at(-1)[0].lng).toBeCloseTo(-1.71 + 1.92, 6);
    expect(flyToCalls.at(-1)[1]).toBe(11);
  });

  it('Escape pressed on a keyboard-focused marker label closes the card and leaves focus on that label', async () => {
    await renderTab({ planHandoff: door({ locationName: 'Near' }) });
    const pane = screen.getByTestId('wf-map-pane');
    const chip = document.createElement('button');
    chip.setAttribute('data-testid', 'map-label-chip');
    chip.setAttribute('data-selected', 'true');
    pane.appendChild(chip);
    // The keyboard path: the chip was focused and activated, so it already holds focus; Escape bubbles from it.
    chip.focus();
    expect(document.activeElement).toBe(chip);
    await act(async () => { fireEvent.keyDown(chip, { key: 'Escape' }); });
    expect(screen.queryByTestId('probe-callout')).toBeNull();
    expect(document.activeElement).toBe(chip);
  });
});
