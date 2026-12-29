/**
 * The Map tab's stand-down ground (big-seas-plan.md F3): the point set the hatch is drawn around,
 * the unscored line's wording, the keys on desktop and on the phone, the footer
 * carrying no hatch key or count (stood-down-is-poor-plan.md), and focus when a callout closes. Ruled-out places as
 * labels and list rows are `MapViewRuledOut.test.jsx`'s.
 *
 * The two layers (`MapHeatLayer`, `MapLabels`) are probes that record what
 * `MapView` hands them, as in `MapViewHeat.test.jsx`: their own pixels are `heatFieldStandDown`'s
 * and `MapLabels.test.jsx`'s business.
 */
import React from 'react';
import {
  shaped, mapEventHandlers, heatLayerProps, labelProps, TODAY, KEY, pointOf,
} from './mapViewShapedMocks.jsx';
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import {
  act, render, screen, fireEvent, within,
} from '@testing-library/react';

// The callout is a probe: only its close button is read (the focus-return test below).
vi.mock('../components/map/MapCallout.jsx', () => ({
  default: (props) => (
    <button type="button" data-testid="map-callout-close" onClick={props.onClose}>close</button>
  ),
}));
// MapView mounts the docked place panel on every width but the phone: it takes the card's probe above.
vi.mock('../components/map/MapPlacePanel.jsx', () => import('../components/map/MapCallout.jsx'));

import MapView from '../components/MapView.jsx';
import { buildPastSolarWindows } from '../utils/mapEvents.js';
import { getAuroraLocations } from '../api/auroraApi.js';

const YESTERDAY = '2026-01-14';

/** Six spots in three regions; Kelso is outside the planning area, Coquet has no measured Bortle. */
const SPOTS = [
  { id: 1, name: 'Bamburgh', lat: 55.61, lng: -1.71, rid: 'North East', regionName: 'North East', bortleClass: 4 },
  { id: 2, name: 'Tynemouth', lat: 55.02, lng: -1.42, rid: 'North East', regionName: 'North East', bortleClass: 6 },
  { id: 3, name: 'Wastwater', lat: 54.44, lng: -3.3, rid: 'The Lakes', regionName: 'The Lakes', bortleClass: 2 },
  { id: 4, name: 'Kelso', lat: 56.2, lng: -2.43, rid: 'The Borders', regionName: 'The Borders', bortleClass: 5 },
  { id: 5, name: 'Alnmouth', lat: 55.39, lng: -1.61, rid: 'North East', regionName: 'North East', bortleClass: 5 },
  { id: 6, name: 'Coquet', lat: 55.33, lng: -1.53, rid: 'North East', regionName: 'North East', bortleClass: null },
].map((s) => ({ ...s, skySubject: true }));
const AREA_SPOTS = [SPOTS[0], SPOTS[1], SPOTS[2], SPOTS[4], SPOTS[5]];

/**
 * Tonight's window entry: the named ids rated (4 stars), the {id: reason} map stood down, every
 * other sky place unrated. Returns the entry and the rated points it implies.
 */
function entryFor({ rated = [], stood = {} }) {
  const states = new Map(SPOTS.map((s) => [
    `#${s.id}`,
    rated.includes(s.id) ? 'rated' : (s.id in stood ? 'stood' : 'unrated'),
  ]));
  return {
    entry: {
      unrated: [],
      stood: SPOTS.filter((s) => s.id in stood).map((s) => ({
        id: s.id, name: s.name, lat: s.lat, lng: s.lng, reason: stood[s.id], rid: s.rid, key: `#${s.id}`,
      })),
      states,
    },
    points: SPOTS.filter((s) => rated.includes(s.id)).map((s) => pointOf(s, 4)),
  };
}

const windows = (bestRating) => [
  { key: `${TODAY}:SUNRISE`, date: TODAY, targetType: 'SUNRISE', label: 'This morning sunrise', time: '08:24', bestRating: 3, conf: 1 },
  { key: KEY, date: TODAY, targetType: 'SUNSET', label: 'Tonight sunset', time: '16:12', bestRating, conf: 1 },
];

function heatFor({ rated = [], stood = {}, bestRating = null }, overrides = {}) {
  const { entry, points } = entryFor({ rated, stood });
  return {
    enabled: true,
    hasHome: true,
    spots: SPOTS,
    areaSpots: AREA_SPOTS,
    pointsByKey: new Map([[KEY, points], [`${TODAY}:SUNRISE`, []]]),
    windows: windows(bestRating),
    windowStates: new Map([[KEY, entry]]),
    areaBounds: [[54.3, -3.4], [55.7, -1.3]],
    catalogueBounds: [[54.3, -3.4], [56.4, -1.3]],
    ...overrides,
  };
}

let nonce = 0;
const makeLocations = (triaged = {}) => SPOTS.map((s) => ({
  id: s.id,
  name: `${s.name}-${nonce}`,
  lat: s.lat,
  lon: s.lng,
  regionName: s.rid,
  bortleClass: s.bortleClass,
  locationType: ['LANDSCAPE'],
  forecastsByDate: new Map([[TODAY, {
    // A place in `triaged` is a forecast-row stand-down (no rating, a triage reason), as the callout reads it.
    sunset: s.id in triaged
      ? { rating: null, triageReason: triaged[s.id], solarEventTime: `${TODAY}T16:12:00` }
      : { rating: 4, solarEventTime: `${TODAY}T16:12:00` },
    sunrise: { rating: 4, solarEventTime: `${TODAY}T08:24:00` },
  }]]),
}));

async function renderMap({ triaged = {}, ...props } = {}) {
  let result;
  const locations = makeLocations(triaged);
  await act(async () => {
    result = render(<MapView locations={locations} date={TODAY} autoEventType={null} {...props} />);
  });
  return { ...result, locations };
}

const openLegend = () => fireEvent.click(screen.getByTestId('wf-legend-chip'));
const openFilters = () => fireEvent.click(screen.getByTestId('wf-filters-chip'));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(`${TODAY}T12:00:00Z`));
  localStorage.clear();
  heatLayerProps.last = null;
  labelProps.last = null;
  labelProps.extra = null;
  mapEventHandlers.length = 0;
  shaped.role = 'PRO_USER';
  shaped.isMobile = false;
  shaped.auroraStatus = null;
  nonce += 1;
});
afterEach(() => {
  vi.useRealTimers();
  localStorage.clear();
});

describe('MapView stand-down — the point set the hatch is drawn around', () => {
  it('a WHOLE-MAP stand-down still hatches: no rated place, no bestRating, every place stood', async () => {
    const stood = Object.fromEntries(SPOTS.map((s) => [s.id, 'HIGH_CLOUD']));
    await renderMap({ heat: heatFor({ stood }) });
    await screen.findByTestId('map-heat-layer');
    expect(heatLayerProps.last.stood.map((p) => p.key).sort()).toEqual(SPOTS.map((s) => `#${s.id}`).sort());
    expect(heatLayerProps.last.points).toEqual([]);
  });

  it('keeps the unrated hatch out of stood ground and the stood hatch out of unrated ground', async () => {
    await renderMap({ heat: heatFor({ rated: [1], stood: { 3: 'PRECIPITATION' }, bestRating: 4 }) });
    await screen.findByTestId('map-heat-layer');
    expect(heatLayerProps.last.stood.map((p) => p.key)).toEqual(['#3']);
  });

  it('excludes TIDE_MISALIGNED: that is not "ruled out by the weather"', async () => {
    await renderMap({
      heat: heatFor({ rated: [1], stood: { 3: 'TIDE_MISALIGNED', 4: 'HIGH_CLOUD' }, bestRating: 4 }),
    });
    await screen.findByTestId('map-heat-layer');
    expect(heatLayerProps.last.stood.map((p) => p.key)).toEqual(['#4']);
  });

  it('hands none on an astro night', async () => {
    await renderMap({
      heat: heatFor({ rated: [1], stood: { 3: 'HIGH_CLOUD' }, bestRating: 4 }), autoEventType: 'ASTRO',
    });
    await screen.findByTestId('map-heat-layer');
    expect(heatLayerProps.last.stood).toEqual([]);
  });

  it('hands none while the scores have not loaded: the pane then offers the window no states at all', async () => {
    await renderMap({ heat: heatFor({ stood: { 3: 'HIGH_CLOUD' } }, { windowStates: new Map() }) });
    await screen.findByTestId('map-heat-layer');
    expect(heatLayerProps.last.stood).toEqual([]);
  });

  it('hands none when the window holds no evidence: only unrated places', async () => {
    const heat = heatFor({});
    // A stood list with nothing rated or stood in the states is not evidence of anything.
    heat.windowStates.get(KEY).stood = [{
      lat: 54.44, lng: -3.3, reason: 'HIGH_CLOUD', rid: 'The Lakes', key: '#3',
    }];
    await renderMap({ heat });
    await screen.findByTestId('map-heat-layer');
    expect(heatLayerProps.last.stood).toEqual([]);
  });

  it('is narrowed by the dark-sky filter as the colour is (Bortle <= 4 keeps Bamburgh and Wastwater)', async () => {
    await renderMap({
      heat: heatFor({ rated: [1], stood: { 2: 'HIGH_CLOUD', 3: 'HIGH_CLOUD' }, bestRating: 4 }),
    });
    expect(heatLayerProps.last.stood.map((p) => p.key).sort()).toEqual(['#2', '#3']);
    openFilters();
    fireEvent.click(screen.getByTestId('dark-sky-filter-toggle'));
    await screen.findByTestId('map-heat-layer');
    expect(heatLayerProps.last.stood.map((p) => p.key)).toEqual(['#3']);
  });

  it('is NOT narrowed by the rating floor or the planning area: Kelso lies outside the area', async () => {
    await renderMap({ heat: heatFor({ rated: [1], stood: { 4: 'HIGH_CLOUD' }, bestRating: 4 }) });
    await screen.findByTestId('map-heat-layer');
    expect(heatLayerProps.last.stood.map((p) => p.key)).toEqual(['#4']);
  });

  it('a PAST window is hatched from the pane\'s window states, like a served one', async () => {
    const pastKey = `${YESTERDAY}:SUNSET`;
    const locations = SPOTS.map((s) => ({
      id: s.id,
      name: `${s.name}-${nonce}`,
      lat: s.lat,
      lon: s.lng,
      regionName: s.rid,
      bortleClass: s.bortleClass,
      locationType: ['LANDSCAPE'],
      forecastsByDate: new Map([[YESTERDAY, { sunset: { rating: 4, solarEventTime: `${YESTERDAY}T16:10:00` } }]]),
    }));
    const { entry } = entryFor({ rated: [1], stood: { 3: 'PRECIPITATION' } });
    const heat = heatFor({ rated: [1], bestRating: 4 }, {
      windows: [...windows(4), {
        key: pastKey, date: YESTERDAY, targetType: 'SUNSET', past: true, bestRating: 4, conf: 0.82,
      }],
      pointsByKey: new Map([[KEY, []], [pastKey, [pointOf(SPOTS[0], 4)]]]),
      windowStates: new Map([[KEY, { unrated: [], stood: [], states: new Map() }], [pastKey, entry]]),
    });
    await act(async () => {
      render(
        <MapView
          locations={locations}
          date={YESTERDAY}
          autoEventType="SUNSET"
          forecastDates={[YESTERDAY, TODAY]}
          pastSolarWindows={buildPastSolarWindows(locations, TODAY)}
          heat={heat}
        />,
      );
    });
    await screen.findByTestId('map-heat-layer');
    expect(heatLayerProps.last.stood.map((p) => p.key)).toEqual(['#3']);
  });
});

describe('MapView stand-down — the unscored line', () => {
  it('reads "Ruled out by the weather" when places stood and none is rated', async () => {
    await renderMap({ heat: heatFor({ stood: { 3: 'HIGH_CLOUD' } }) });
    expect(screen.getByTestId('wf-map-heat-unscored'))
      .toHaveTextContent('Ruled out by the weather — no place rated for this event');
  });

  it('keeps the old wording when nothing stood down', async () => {
    await renderMap({ heat: heatFor({}) });
    expect(screen.getByTestId('wf-map-heat-unscored')).toHaveTextContent('This event is not scored yet');
  });
});

describe('MapView stand-down — no hatch, so no key and no count', () => {
  it('draws no stand-down key and no footer count, only the ground key on a rated window', async () => {
    await renderMap({ heat: heatFor({ rated: [1], stood: { 3: 'HIGH_CLOUD' }, bestRating: 4 }) });
    openLegend();
    expect(screen.queryByTestId('wf-legend-standdown')).toBeNull();
    expect(screen.getByTestId('wf-legend-ground')).toBeInTheDocument();
    expect(screen.getByTestId('wf-map-counts-footer')).not.toHaveTextContent(/ruled out|stood/i);
  });

  it('shows the colour ramp beside the line in the bar when every place was ruled out', async () => {
    await renderMap({ heat: heatFor({ stood: { 3: 'HIGH_CLOUD' } }) });
    const bar = screen.getByTestId('wf-legend-chip');
    expect(within(bar).getByTestId('wf-map-heat-legend-ramp')).toBeInTheDocument();
    expect(bar).toHaveTextContent('Ruled out by the weather');
  });

  it('the phone Layers keys the colour, not a hatch, when every place was ruled out', async () => {
    shaped.isMobile = true;
    await renderMap({ heat: heatFor({ stood: { 3: 'HIGH_CLOUD' } }) });
    fireEvent.click(screen.getByTestId('wf-map-peek-btn-lay'));
    expect(screen.getByTestId('wf-map-peek-legend')).toBeInTheDocument();
    expect(screen.queryByTestId('wf-map-peek-ground')).toBeNull();
  });
});

describe('MapView stand-down — review corrections', () => {
  const darkSky = () => {
    openFilters();
    fireEvent.click(screen.getByTestId('dark-sky-filter-toggle'));
  };

  it('the unscored line says "Some places" while unrated places remain in the window', async () => {
    const heat = heatFor({ stood: { 3: 'HIGH_CLOUD' } });
    heat.windowStates.get(KEY).unrated = [pointOf(SPOTS[0], 0)];
    await renderMap({ heat });
    expect(screen.getByTestId('wf-map-heat-unscored'))
      .toHaveTextContent('Some places ruled out by the weather — none rated yet');
  });

  it('dark sky cannot turn the stood wording back into "not scored yet"', async () => {
    // Tynemouth (Bortle 6) is the only stood place; dark sky narrows it out of the hatch.
    await renderMap({ heat: heatFor({ stood: { 2: 'HIGH_CLOUD' } }) });
    expect(screen.getByTestId('wf-map-heat-unscored')).toHaveTextContent('Ruled out by the weather');
    darkSky();
    expect(heatLayerProps.last.stood).toEqual([]);
    expect(screen.getByTestId('wf-map-heat-unscored')).toHaveTextContent('Ruled out by the weather');
  });

  it('a tide-only window still reads "not scored yet", with no ramp in the bar', async () => {
    await renderMap({ heat: heatFor({ stood: { 3: 'TIDE_MISALIGNED' } }) });
    expect(screen.getByTestId('wf-map-heat-unscored')).toHaveTextContent('This event is not scored yet');
    expect(within(screen.getByTestId('wf-legend-chip')).queryByTestId('wf-map-heat-legend-ramp')).toBeNull();
    openLegend();
    expect(screen.queryByTestId('wf-legend-ground')).toBeNull();
  });

  it('an aurora night has no ruled-out colour', async () => {
    shaped.auroraStatus = { active: true, level: 'MODERATE', currentNightDate: TODAY };
    getAuroraLocations.mockResolvedValue([{ location: { name: SPOTS[0].name }, stars: 4 }]);
    await renderMap({
      heat: heatFor({ rated: [1], stood: { 3: 'HIGH_CLOUD' }, bestRating: 4 }), autoEventType: 'AURORA',
    });
    await screen.findByTestId('map-heat-layer');
    expect(heatLayerProps.last.stood).toEqual([]);
  });
});

describe('MapView stand-down — focus when a callout closes', () => {
  /**
   * Presses, and books the test's two frames in the same synchronous turn. The app books its look for a dropped chip
   * two frames from the press, so anything done in a later turn can fall behind one or both on a busy machine.
   */
  const pressThenWaitTwoFrames = (press) => act(() => new Promise((done) => {
    press();
    requestAnimationFrame(() => requestAnimationFrame(done));
  }));

  // A chip drawn only for being selected leaves a label paint after the selection does, focus and all.
  it.each([
    ['✕', (close) => fireEvent.click(close)],
    ['Escape', (close) => fireEvent.keyDown(close, { key: 'Escape' })],
  ])('keeps focus in the pane when the focused chip is dropped after %s', async (_, press) => {
    await renderMap({ heat: heatFor({ rated: [1], bestRating: 4 }), autoEventType: 'SUNSET' });
    await act(async () => { labelProps.last.onSelect(`Wastwater-${nonce}`); });
    const close = await screen.findByTestId('map-callout-close');
    const chip = screen.getByTestId('wf-map-pane').appendChild(document.createElement('button'));
    Object.assign(chip.dataset, { testid: 'map-label-chip', selected: 'true' });
    close.focus();

    await pressThenWaitTwoFrames(() => {
      press(close);
      expect(document.activeElement).toBe(chip);
      chip.remove();
    });
    expect(document.activeElement).toBe(screen.getByTestId('wf-map-pane'));
  });

  // The pane takes focus back only when it fell to the body: a reader who has moved on keeps their place.
  it('leaves focus where the reader has moved it before the dropped chip is looked for', async () => {
    await renderMap({ heat: heatFor({ rated: [1], bestRating: 4 }), autoEventType: 'SUNSET' });
    await act(async () => { labelProps.last.onSelect(`Wastwater-${nonce}`); });
    const close = await screen.findByTestId('map-callout-close');
    const elsewhere = document.body.appendChild(document.createElement('button'));

    await pressThenWaitTwoFrames(() => {
      fireEvent.click(close);
      elsewhere.focus();
    });

    expect(document.activeElement).toBe(elsewhere);
    elsewhere.remove();
  });

  /** Draws the selected place's marker, of one kind, in the map pane. */
  function selectedMarker(testId) {
    const marker = screen.getByTestId('wf-map-pane').appendChild(document.createElement('button'));
    Object.assign(marker.dataset, { testid: testId, selected: 'true' });
    return marker;
  }

  /** Selects a place and hands back its callout's ✕. */
  async function openCallout() {
    await renderMap({ heat: heatFor({ rated: [1], bestRating: 4 }), autoEventType: 'SUNSET' });
    await act(async () => { labelProps.last.onSelect(`Wastwater-${nonce}`); });
    return screen.findByTestId('map-callout-close');
  }

  it('looks for the dropped chip a second label paint later, not only the next', async () => {
    const close = await openCallout();
    const chip = selectedMarker('map-label-chip');
    // The chip leaves in the frame after the press, as the label layer's repaint drops it. That frame is booked in the
    // press's own turn: booked any later, a busy machine can run one of the app's two frames first.
    await act(() => new Promise((done) => {
      fireEvent.click(close);
      requestAnimationFrame(() => { chip.remove(); requestAnimationFrame(() => requestAnimationFrame(done)); });
    }));

    expect(document.activeElement).toBe(screen.getByTestId('wf-map-pane'));
  });

  it('returns focus to a topic-only mark, and scrolls nothing', async () => {
    const close = await openCallout();
    const mark = selectedMarker('map-topic-alone');
    const focus = vi.spyOn(mark, 'focus');

    await act(async () => { fireEvent.click(close); });

    expect(document.activeElement).toBe(mark);
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
    mark.remove();
  });

  it('passes over a marker the placer holds off screen as invisible', async () => {
    const close = await openCallout();
    const measuring = selectedMarker('map-label-chip');
    measuring.style.visibility = 'hidden';
    const shown = selectedMarker('map-label-chip');

    await act(async () => { fireEvent.click(close); });

    expect(document.activeElement).toBe(shown);
    measuring.remove();
    shown.remove();
  });

  it('takes the dropped chip\'s focus back to the pane without scrolling it', async () => {
    const close = await openCallout();
    const chip = selectedMarker('map-label-chip');
    let focus;
    await pressThenWaitTwoFrames(() => {
      fireEvent.click(close);
      focus = vi.spyOn(screen.getByTestId('wf-map-pane'), 'focus');
      chip.remove();
    });

    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
  });

});
