/**
 * The warning lens on the real `MapView` (weather-warnings-plan.md section 16.6, WW3): "Pick out these places" on the
 * Map's own warning row, Further ahead's door (`planHandoff.warnFilter`), the strip, the window rules, how it ends, the
 * camera, and that nothing is ever drawn for the warning. `MapLabels` is a probe (`mapViewMocks.jsx`): the chips' own
 * fade is `MapLabels.test.jsx` and `warningLensCascade.test.jsx`.
 */
import React, { useEffect, useState } from 'react';
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import {
  act, fireEvent, render, screen, within,
} from '@testing-library/react';
import { mapViewState } from './mapViewMocks.jsx';

vi.mock('../api/warningsApi.js', () => ({ getWarnings: vi.fn() }));

import MapView from '../components/MapView.jsx';
import { MapScreenContext } from '../context/MapScreenContext.jsx';
import { getWarnings } from '../api/warningsApi.js';
import { WarningsProvider, useWarnings } from '../context/WarningsContext.jsx';
import { windowKey } from '../utils/windowKeys.js';
import { buildRegionVerdictIndex } from '../utils/mapVerdict.js';
import { levelClasses } from '../utils/warnings.js';
import { ATTRIBUTION, response, warning } from './warningsFixture.js';

const TODAY = '2026-10-22';
const NEXT = '2026-10-23';

const PLACES = [
  { id: 1, name: 'Bamburgh', region: 'North East', lat: 55.61, lon: -1.71 },
  { id: 2, name: 'Dunstanburgh', region: 'North East', lat: 55.49, lon: -1.6 },
  { id: 3, name: 'Tarn Hows', region: 'Lake District', lat: 54.38, lon: -3.01 },
  { id: 4, name: 'Whitby', region: 'Yorkshire', lat: 54.48, lon: -0.61 },
];
const REGIONS = [
  {
    id: 10, name: 'North East', placeCount: 2, totalPlaces: 9,
  },
  {
    id: 11, name: 'Lake District', placeCount: 1, totalPlaces: 31,
  },
];
/** In force on both windows, covering Bamburgh, Dunstanburgh and Tarn Hows. */
const RAIN = warning({
  warningId: 'rain',
  level: 'YELLOW',
  weatherTypes: ['RAIN'],
  locationIds: [1, 2, 3],
  regions: REGIONS,
  validFrom: `${TODAY}T00:00:00Z`,
  validTo: `${NEXT}T23:00:00Z`,
});
/** In force on TODAY only. */
const SNOW = warning({
  warningId: 'snow',
  level: 'AMBER',
  weatherTypes: ['SNOW'],
  locationIds: [1],
  regions: [REGIONS[0]],
  validFrom: `${TODAY}T00:00:00Z`,
  validTo: `${TODAY}T23:00:00Z`,
});
/** In force on NEXT only. */
const WIND = warning({
  warningId: 'wind',
  level: 'AMBER',
  weatherTypes: ['WIND'],
  locationIds: [1, 2],
  regions: [REGIONS[0]],
  validFrom: `${NEXT}T00:00:00Z`,
  validTo: `${NEXT}T23:00:00Z`,
});
/** In force only in the small hours, so it applies to no sunrise or sunset. */
const NIGHT = warning({
  warningId: 'night',
  level: 'YELLOW',
  weatherTypes: ['FOG'],
  locationIds: [1, 2],
  regions: [REGIONS[0]],
  validFrom: `${TODAY}T01:00:00Z`,
  validTo: `${TODAY}T03:00:00Z`,
});

function heatProp() {
  const spots = PLACES.map((p) => ({
    id: p.id, name: p.name, lat: p.lat, lng: p.lon, rid: p.region, regionName: p.region, bortleClass: 4,
  }));
  const windowOf = (date) => ({
    key: windowKey(date, 'SUNSET'), date, targetType: 'SUNSET', label: 'Sunset', time: '18:12', bestRating: 5, conf: 1,
  });
  return {
    enabled: true,
    hasHome: false,
    spots,
    areaSpots: spots,
    pointsByKey: new Map([TODAY, NEXT].map((date) => [
      windowKey(date, 'SUNSET'), spots.map((s) => ({ ...s, r: [5] })),
    ])),
    windows: [windowOf(TODAY), windowOf(NEXT)],
    areaBounds: [[54.3, -3.4], [55.7, -1.3]],
    catalogueBounds: [[54.3, -3.4], [55.7, -1.3]],
    tideByWindow: new Map(),
  };
}

const rowOn = (date, rating) => [date, {
  sunrise: { rating, solarEventTime: `${date}T06:30:00` },
  sunset: { rating, solarEventTime: `${date}T17:12:00` },
}];
/** The roster; {@code ratings} overrides a place's sunset rating (null: not rated). */
const roster = (ratings = {}) => PLACES.map((p) => ({
  id: p.id,
  name: p.name,
  lat: p.lat,
  lon: p.lon,
  regionName: p.region,
  bortleClass: 4,
  locationType: ['LANDSCAPE'],
  tideType: ['HIGH'],
  forecastsByDate: new Map([rowOn(TODAY, ratings[p.id] ?? 5), rowOn(NEXT, ratings[p.id] ?? 5)]),
}));

/** The poll's own refresh, handed out through a ref the test reads (a render must not assign an outer variable). */
const refreshRef = { current: null };
function Probe() {
  const { refresh } = useWarnings();
  useEffect(() => { refreshRef.current = refresh; }, [refresh]);
  return null;
}
const refreshWarnings = () => refreshRef.current();

/** A map whose date follows the pane's own `onSelectDate`, as `App` does, so a window step lands. */
const NO_OP = () => {};
function Pane({
  date: initial = TODAY, locations, planHandoff = null, screenOpen = undefined, heldDate = null,
  slotIndex = null, scoreIndex = null, regionVerdictIndex = null, pastSolarWindows = undefined, heat = heatProp(),
}) {
  const [date, setDate] = useState(initial);
  const map = (
    <MapView
      locations={locations}
      // `heldDate` stands for a parent that has not adopted the pane's own date yet.
      date={heldDate ?? date}
      // As `App` does: a null (the view closed) drops the reader's choice and falls back to the automatic date.
      onSelectDate={(next) => setDate(next ?? initial)}
      forecastDates={[TODAY, NEXT]}
      autoEventType="SUNSET"
      heat={heat}
      planHandoff={planHandoff}
      slotIndex={slotIndex}
      scoreIndex={scoreIndex}
      regionVerdictIndex={regionVerdictIndex}
      pastSolarWindows={pastSolarWindows}
    />
  );
  // Inside the map VIEW (`MapScreen`) the pane learns it was closed through the context's `open`, never by a handoff
  // going away: `App` never withdraws `mapTabHandoff`, so this is the one production path that ends the lens on close.
  const screen = screenOpen === undefined ? map : (
    <MapScreenContext.Provider
      value={{
        windowSlot: null,
        publishHeader: NO_OP,
        publishRoute: NO_OP,
        publishEscape: NO_OP,
        publishStep: NO_OP,
        focusTitle: NO_OP,
        open: screenOpen,
      }}
    >
      {map}
    </MapScreenContext.Provider>
  );
  return (
    <WarningsProvider>
      <Probe />
      {screen}
    </WarningsProvider>
  );
}

async function renderPane(served, props = {}) {
  getWarnings.mockResolvedValue(served);
  const locations = props.locations ?? roster();
  let result;
  await act(async () => { result = render(<Pane {...props} locations={locations} />); });
  return result;
}

const clickAct = async (node) => { await act(async () => { fireEvent.click(node); }); };

/** The warning's row, by its words (the rows stand in the style guide's order: Amber before Yellow). */
const rowOf = (word) => screen.getAllByTestId('map-warning-chip').find((row) => row.textContent.includes(word));

/** Opens a warning's popover from its chip (the Where row is inside it). */
async function openChip(index = 0) {
  const chip = screen.getAllByTestId('map-warning-chip')[index];
  if (chip.getAttribute('aria-expanded') !== 'true') await clickAct(chip);
}

/** The credit bar's text, as the map hands it to Leaflet's attribution control. */
const creditBar = () => mapViewState.attribution.prefix;

/** Opens the warning's popover (the only one, by default) and presses its whole-warning door. */
async function pickOutFromRow(word = null) {
  await clickAct(word ? rowOf(word) : screen.getByTestId('map-warning-chip'));
  await clickAct(screen.getByTestId('window-warning-places-door'));
}

const covered = () => [...mapViewState.labelProps.warnCovered].sort();
const strip = () => screen.getByTestId('map-warn-lens');
const stripText = () => screen.getByTestId('map-warn-lens-text').textContent;

beforeEach(() => {
  localStorage.clear();
  mapViewState.role = 'PRO_USER';
  mapViewState.isMobile = false;
  mapViewState.labelProps = null;
  mapViewState.fits = [];
  mapViewState.inView = true;
  mapViewState.geometryCalls = [];
  mapViewState.addedLayers = [];
  getWarnings.mockReset();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(`${TODAY}T09:40:00Z`));
});
afterEach(() => {
  vi.useRealTimers();
  localStorage.clear();
});

describe('the warning lens from the Map\'s own warning row', () => {
  it('turns on with "Pick out these N places": the strip, the fade flag and the exact covered set', async () => {
    await renderPane(response([RAIN]));
    expect(screen.queryByTestId('map-warn-lens')).toBeNull();
    expect(screen.getByTestId('wf-map-pane')).not.toHaveAttribute('data-warn-lens');
    expect(mapViewState.labelProps.warnCovered).toBeNull();

    await clickAct(screen.getByTestId('map-warning-chip'));
    expect(screen.getByTestId('window-warning-places-door')).toHaveTextContent('Pick out these 3 places');
    await clickAct(screen.getByTestId('window-warning-places-door'));

    expect(screen.getByTestId('wf-map-pane')).toHaveAttribute('data-warn-lens', 'true');
    expect(covered()).toEqual(['Bamburgh', 'Dunstanburgh', 'Tarn Hows']);
    expect(stripText()).toBe('3 places inside');
    expect(within(strip()).getByTestId('warning-chip')).toHaveTextContent('Yellow warning of rain');
    // The covered chips are offered outside the label budget: the spots carry `warnIn`.
    const spots = mapViewState.labelProps.spots;
    expect(spots.filter((s) => s.warnIn).map((s) => s.name).sort()).toEqual(['Bamburgh', 'Dunstanburgh', 'Tarn Hows']);
    expect(spots.find((s) => s.name === 'Whitby').warnIn).toBeUndefined();
  });

  it('closes the open warning row and moves focus to the strip', async () => {
    await renderPane(response([RAIN]));
    await pickOutFromRow();
    expect(screen.queryByTestId('map-warning-region')).toBeNull();
    expect(strip()).toHaveFocus();
  });

  it('announces politely, in the tab\'s one status region', async () => {
    await renderPane(response([RAIN]));
    await pickOutFromRow();
    expect(screen.getByTestId('map-status')).toHaveTextContent('Showing 3 places inside the Yellow warning of rain');
  });

  it('a region row narrows the lens to that region, with the served count', async () => {
    await renderPane(response([RAIN]));
    await clickAct(screen.getByTestId('map-warning-chip'));
    const doors = screen.getAllByTestId('window-warning-region-door');
    expect(doors[0]).toHaveTextContent('North East');
    // In place, so no › mark on a door that acts on this very map.
    expect(doors[0].textContent).not.toContain('›');
    await clickAct(doors[0]);
    expect(covered()).toEqual(['Bamburgh', 'Dunstanburgh']);
    expect(stripText()).toBe('3 places inside · 2 in North East');
    expect(screen.getByTestId('map-status')).toHaveTextContent('Showing 2 places inside the Yellow warning of rain, in North East');
  });

  it('keeps the other warnings\' rows on the Map while the lens is on', async () => {
    await renderPane(response([RAIN, SNOW]));
    await pickOutFromRow('rain');
    expect(screen.getAllByTestId('map-warning-chip')).toHaveLength(2);
    expect(strip()).toBeInTheDocument();
  });

  it('the strip\'s ✕ stops it and the whole map is as it was', async () => {
    await renderPane(response([RAIN]));
    await pickOutFromRow();
    const clear = screen.getByTestId('map-warn-lens-clear');
    expect(clear).toHaveAccessibleName("Dismiss the warning's places");
    await clickAct(clear);
    expect(screen.queryByTestId('map-warn-lens')).toBeNull();
    expect(mapViewState.labelProps.warnCovered).toBeNull();
    expect(screen.getByTestId('wf-map-pane')).not.toHaveAttribute('data-warn-lens');
    expect(mapViewState.labelProps.spots.some((s) => s.warnIn)).toBe(false);
  });

  it('Escape stops it, as the last layer of the pane', async () => {
    await renderPane(response([RAIN]));
    await pickOutFromRow();
    await act(async () => { fireEvent.keyDown(screen.getByTestId('wf-map-pane'), { key: 'Escape' }); });
    expect(screen.queryByTestId('map-warn-lens')).toBeNull();
  });

  it('Escape closes an open warning row before it touches the lens', async () => {
    await renderPane(response([RAIN, SNOW]));
    await pickOutFromRow('rain');
    await clickAct(rowOf('snow'));
    await act(async () => { fireEvent.keyDown(screen.getByTestId('wf-map-pane'), { key: 'Escape' }); });
    expect(screen.queryByTestId('map-warning-region')).toBeNull();
    expect(strip()).toBeInTheDocument();
  });
});

describe('the window rules', () => {
  it('a step to a window it does not apply to clears the lens', async () => {
    await renderPane(response([SNOW]));
    await pickOutFromRow();
    expect(strip()).toBeInTheDocument();
    await clickAct(screen.getByTestId('wf-win-next'));
    expect(screen.queryByTestId('map-warn-lens')).toBeNull();
    expect(mapViewState.labelProps.warnCovered).toBeNull();
  });

  it('a step to a window it applies to keeps the lens', async () => {
    await renderPane(response([RAIN]));
    await pickOutFromRow();
    await clickAct(screen.getByTestId('wf-win-next'));

    expect(strip()).toBeInTheDocument();
    expect(covered()).toEqual(['Bamburgh', 'Dunstanburgh', 'Tarn Hows']);
  });

  it('does not reset the reader\'s star floor or toggles when it steps the window on entry', async () => {
    localStorage.setItem('mapFilterMinStars', '4');
    await renderPane(response([WIND]), {
      planHandoff: {
        source: 'plan', eventType: 'SUNSET', date: TODAY, region: null, minRating: 4, limitMinutes: null,
        locationName: null, warnFilter: { warningId: 'wind', regionId: null }, nonce: 1,
      },
    });
    expect(localStorage.getItem('mapFilterMinStars')).toBe('4');
    expect(strip()).toBeInTheDocument();
  });
});

describe('the door from Further ahead (planHandoff.warnFilter)', () => {
  const door = (warnFilter, overrides = {}) => ({
    source: 'plan',
    eventType: 'SUNSET',
    date: TODAY,
    region: null,
    minRating: null,
    limitMinutes: null,
    locationName: null,
    warnFilter,
    nonce: 7,
    ...overrides,
  });

  it('steps to the first window the warning applies to, then shows the lens', async () => {
    await renderPane(response([WIND]), { planHandoff: door({ warningId: 'wind', regionId: null }) });
    expect(screen.getByTestId('map-warning-chips')).toBeInTheDocument();
    expect(strip()).toBeInTheDocument();
    expect(stripText()).toBe('2 places inside');
    expect(covered()).toEqual(['Bamburgh', 'Dunstanburgh']);
    // The map followed the window to the day the warning is in force.
    expect(screen.getByTestId('wf-win-pill')).toHaveTextContent(/Tomorrow/);
  });

  // The step changes the window row, which clears the status region in the same commit as the entry.
  it('announces the places after stepping the window, once', async () => {
    await renderPane(response([WIND]), { planHandoff: door({ warningId: 'wind', regionId: null }) });
    expect(screen.getByTestId('map-status')).toHaveTextContent('Showing 2 places inside the Amber warning of wind');

    await clickAct(screen.getByTestId('wf-win-prev'));

    expect(screen.getByTestId('map-status')).not.toHaveTextContent('Showing 2 places');
  });

  it('keeps the window when the warning already applies to it', async () => {
    await renderPane(response([RAIN]), { planHandoff: door({ warningId: 'rain', regionId: 11 }) });
    expect(covered()).toEqual(['Tarn Hows']);
    expect(stripText()).toBe('3 places inside · 1 in Lake District');
  });

  it('a warning that is not in the polled list clears silently', async () => {
    await renderPane(response([RAIN]), { planHandoff: door({ warningId: 'gone', regionId: null }) });
    expect(screen.queryByTestId('map-warn-lens')).toBeNull();
    expect(mapViewState.labelProps.warnCovered).toBeNull();
  });

  it('a night-only warning keeps the window and the strip says so, with the attribution', async () => {
    await renderPane(response([NIGHT]), { planHandoff: door({ warningId: 'night', regionId: null }) });
    expect(stripText()).toBe('Not in force at this sunrise or sunset');
    // The strip alone says so: nothing is faded, no chip carries the flag, and the List would not be split.
    expect(mapViewState.labelProps.warnCovered).toBeNull();
    expect(mapViewState.labelProps.spots.some((s) => s.warnIn)).toBe(false);
    expect(screen.getByTestId('wf-map-pane')).not.toHaveAttribute('data-warn-lens');
    // No chip draws for this window, so the credit bar carries the licence line, for the strip alone.
    expect(screen.queryByTestId('map-warning-chips')).toBeNull();
    expect(creditBar()).toContain(ATTRIBUTION);
  });

  it('the lens ends when the map closes (the handoff is withdrawn)', async () => {
    const { rerender } = await renderPane(response([RAIN]), {
      planHandoff: door({ warningId: 'rain', regionId: null }),
    });
    expect(strip()).toBeInTheDocument();
    await act(async () => { rerender(<Pane locations={roster()} planHandoff={null} />); });
    // The same tree stays mounted (the pane is never unmounted), so the handoff going away is what ends the lens.
    expect(screen.queryByTestId('map-warn-lens')).toBeNull();
  });
});

describe('the strip', () => {
  it('a warning chip or a lens strip never shows without the credit in the credit bar', async () => {
    await renderPane(response([RAIN]));
    expect(screen.getByTestId('map-warning-chip')).toBeInTheDocument();
    expect(creditBar()).toContain(ATTRIBUTION);
    await pickOutFromRow();
    expect(creditBar()).toContain(ATTRIBUTION);
    expect(within(strip()).queryByTestId('warning-attribution')).toBeNull();
  });

  it('prints no credit where nothing of a warning is on the map', async () => {
    await renderPane(response([NIGHT]));
    expect(screen.queryByTestId('map-warning-chip')).toBeNull();
    expect(creditBar()).not.toContain('Met Office');
  });

  it('a stale feed with no warning for the window keeps the source line in the chips\' own box alone', async () => {
    await renderPane(response([NIGHT], { stale: true }), {
      planHandoff: {
        source: 'plan', eventType: 'SUNSET', date: TODAY, region: null, minRating: null, limitMinutes: null,
        locationName: null, warnFilter: { warningId: 'night', regionId: null }, nonce: 1,
      },
    });
    expect(screen.getByTestId('wf-map-warnings')).toBeInTheDocument();
    expect(screen.getAllByTestId('warning-stale')).toHaveLength(1);
    expect(within(strip()).queryByTestId('warning-stale')).toBeNull();
  });

  it('takes the stale line over when the window passes under the lens, and the credit stays', async () => {
    const live = heatProp();
    const { rerender } = await renderPane(response([RAIN], { stale: true }), { heat: live });
    await pickOutFromRow();
    expect(within(strip()).queryByTestId('warning-stale')).toBeNull();
    // Half an hour after sunset the served lists move today's window from the forecast to the past ones.
    vi.setSystemTime(new Date(`${TODAY}T18:30:00Z`));
    const later = { ...live, windows: live.windows.filter((w) => w.date !== TODAY) };
    const gone = [{ date: TODAY, targetType: 'SUNSET', earliestEventTime: `${TODAY}T17:12:00` }];
    await act(async () => { rerender(<Pane locations={roster()} heat={later} pastSolarWindows={gone} />); });
    expect(screen.queryByTestId('map-warning-chip')).toBeNull();
    expect(within(strip()).getByTestId('warning-stale')).toBeInTheDocument();
    expect(creditBar()).toContain(ATTRIBUTION);
  });

  it('says how many covered places the reader\'s own filters hide, and never counts the unrated ones', async () => {
    // Bamburgh is 2 stars (under the default floor), Tarn Hows is not rated at all: only the first is "hidden by filters".
    await renderPane(response([RAIN]), { locations: roster({ 1: 2, 3: null }) });
    await pickOutFromRow();
    expect(stripText()).toBe('3 places inside · 1 hidden by filters');
  });

  it('is one place inside, singular', async () => {
    await renderPane(response([SNOW]));
    await pickOutFromRow();
    expect(stripText()).toBe('1 place inside');
  });
});

describe('the live warning', () => {
  it('a warning that leaves the poll clears the lens', async () => {
    await renderPane(response([RAIN]));
    await pickOutFromRow();
    expect(strip()).toBeInTheDocument();
    getWarnings.mockResolvedValue(response([]));
    await act(async () => { await refreshWarnings(); });
    expect(screen.queryByTestId('map-warn-lens')).toBeNull();
  });

  it('recomputes the covered set from every poll, never from the entry', async () => {
    await renderPane(response([RAIN]));
    await pickOutFromRow();
    expect(covered()).toEqual(['Bamburgh', 'Dunstanburgh', 'Tarn Hows']);
    getWarnings.mockResolvedValue(response([{ ...RAIN, locationIds: [1, 2, 3, 4] }]));
    await act(async () => { await refreshWarnings(); });
    expect(covered()).toEqual(['Bamburgh', 'Dunstanburgh', 'Tarn Hows', 'Whitby']);
    expect(stripText()).toBe('4 places inside');
  });
});

describe('the camera', () => {
  it('fits the covered places once on entry when none is in view, with the door variant\'s zoom cap', async () => {
    mapViewState.inView = false;
    await renderPane(response([RAIN]));
    await pickOutFromRow();
    expect(mapViewState.fits).toHaveLength(1);
    const { bounds, options } = mapViewState.fits[0];
    expect(bounds.points).toHaveLength(3);
    expect(options.maxZoom).toBe(11);
    expect(options.paddingTopLeft).toHaveLength(2);
  });

  it('does not move the camera when a covered place is already in view', async () => {
    mapViewState.inView = true;
    await renderPane(response([RAIN]));
    await pickOutFromRow();
    expect(mapViewState.fits).toHaveLength(0);
  });

  it('does not move the camera when the open place is itself covered', async () => {
    mapViewState.inView = false;
    await renderPane(response([RAIN]), {
      planHandoff: {
        source: 'plan', eventType: 'SUNSET', date: TODAY, region: null, minRating: null, limitMinutes: null,
        locationName: 'Bamburgh', warnFilter: { warningId: 'rain', regionId: null }, nonce: 3,
      },
    });
    expect(mapViewState.fits).toHaveLength(0);
  });

  it('a phone keeps the peek sheet clear of the fit', async () => {
    mapViewState.isMobile = true;
    mapViewState.inView = false;
    await renderPane(response([RAIN]));
    await pickOutFromRow();
    expect(mapViewState.fits).toHaveLength(1);
    expect(mapViewState.fits[0].options.paddingBottomRight[1]).toBeGreaterThanOrEqual(74);
  });
});

describe('what the lens never draws', () => {
  it('adds no geometry layer, and no ring or halo, for the warning', async () => {
    await renderPane(response([RAIN]));
    const pane = screen.getByTestId('wf-map-pane');
    const geometryNodes = () => screen.queryAllByTestId('leaflet-geometry').length;
    const geometryBefore = geometryNodes();
    const layersBefore = mapViewState.addedLayers.length;
    // Icons (the chevrons, the ✕) draw SVG shapes of their own: the lens may add the strip's ✕ and nothing else.
    const shapes = () => [...pane.querySelectorAll('svg path, svg polygon, svg circle, svg polyline')]
      .filter((node) => node.closest('[data-testid="map-warn-lens"]') == null).length;
    const before = shapes();
    await pickOutFromRow();
    // No Leaflet geometry node (Polygon, Polyline, Rectangle, Circle, CircleMarker, SVGOverlay, GeoJSON) appears, no
    // layer is made by hand (`L.polygon`, `L.rectangle`, `L.geoJSON` ...) and none is added to the map.
    expect(geometryNodes()).toBe(geometryBefore);
    expect(mapViewState.geometryCalls).toEqual([]);
    expect(mapViewState.addedLayers).toHaveLength(layersBefore);
    // The open row's chevron went with the row, so the count can only fall or stay.
    expect(shapes()).toBeLessThanOrEqual(before);
    const classes = [...pane.querySelectorAll('[class]')].map((el) => String(el.className)).join(' ');
    expect(classes).not.toMatch(/\b(ring|halo)\b/);
  });

  it('puts the level colour on the warning chips only, in the whole map pane', async () => {
    await renderPane(response([RAIN, SNOW]));
    await pickOutFromRow('snow');
    await openChip(0);
    const pane = screen.getByTestId('wf-map-pane');
    const colours = ['YELLOW', 'AMBER', 'RED'].flatMap((level) => levelClasses(level).split(' '));
    // The allowed set (plan 17.4 item 9): the row chip, the strip chip and the region-label chips (the labels are a probe
    // in this file; their own chips are pinned in MapLabelsRegionWarnings.test.jsx, where the label body is asserted neutral too).
    const chipSelector = '[data-testid="warning-chip"], [data-testid="map-label-region-chip"]';
    const offenders = [...pane.querySelectorAll('*')].filter((el) => (
      colours.some((c) => el.classList.contains(c)) && el.closest(chipSelector) == null
    ));
    expect(offenders).toHaveLength(0);
    // Row chips and the strip's chip do carry it.
    expect(pane.querySelectorAll('[data-testid="warning-chip"]').length).toBeGreaterThan(1);
    // And the Where toggle and the Where row (pressed, so tinted) carry none of it: the tint is neutral.
    const toggles = screen.getAllByTestId('map-warning-where-toggle');
    const rows = screen.getAllByTestId('map-warning-where');
    [...toggles, ...rows].forEach((el) => {
      colours.forEach((c) => expect(el.classList.contains(c)).toBe(false));
      expect(el.className).not.toMatch(/ca0a37|ff9900|ffe923/i);
    });
    expect(rows.some((row) => row.dataset.pressed === 'true')).toBe(true);
  });
});

describe('the Where row toggle (WG2): one press, the same press clears', () => {
  const toggleOf = () => screen.getAllByTestId('map-warning-where-toggle')[0];

  it('one press turns the lens on, the same press clears it, and the toggle says so with aria-pressed', async () => {
    await renderPane(response([RAIN]));
    await openChip();
    expect(toggleOf()).toHaveAttribute('aria-pressed', 'false');
    await clickAct(toggleOf());
    expect(toggleOf()).toHaveAttribute('aria-pressed', 'true');
    expect(strip()).toBeInTheDocument();
    expect(covered()).toEqual(['Bamburgh', 'Dunstanburgh', 'Tarn Hows']);
    expect(stripText()).toBe('3 places inside');
    await clickAct(toggleOf());
    expect(screen.queryByTestId('map-warn-lens')).toBeNull();
    expect(toggleOf()).toHaveAttribute('aria-pressed', 'false');
    expect(mapViewState.labelProps.warnCovered).toBeNull();
    expect(screen.getByTestId('map-status')).toHaveTextContent("Stopped picking out the warning's places.");
  });

  it("the strip's X clears it and the toggle reads unpressed again", async () => {
    await renderPane(response([RAIN]));
    await openChip();
    await clickAct(toggleOf());
    await clickAct(screen.getByTestId('map-warn-lens-clear'));
    expect(screen.queryByTestId('map-warn-lens')).toBeNull();
    // The strip's ✕ is a tap elsewhere, so the popover closed with it.
    expect(screen.queryByTestId('map-warning-region')).toBeNull();
    await openChip();
    expect(toggleOf()).toHaveAttribute('aria-pressed', 'false');
  });

  it('leaves an open row open and keeps focus on the toggle (the toggle path moves nothing)', async () => {
    await renderPane(response([RAIN]));
    await clickAct(screen.getByTestId('map-warning-chip'));
    expect(screen.getByTestId('map-warning-region')).toBeInTheDocument();
    toggleOf().focus();
    await clickAct(toggleOf());
    expect(screen.getByTestId('map-warning-region')).toBeInTheDocument();
    expect(screen.getByTestId('map-warning-chip')).toHaveAttribute('aria-expanded', 'true');
    expect(toggleOf()).toHaveFocus();
    expect(strip()).not.toHaveFocus();
    await clickAct(toggleOf());
    expect(toggleOf()).toHaveFocus();
  });

  it('the older "Pick out these N places" door still collapses the row and focuses the strip', async () => {
    await renderPane(response([RAIN]));
    await pickOutFromRow();
    expect(screen.queryByTestId('map-warning-region')).toBeNull();
    expect(strip()).toHaveFocus();
    await openChip();
    expect(toggleOf()).toHaveAttribute('aria-pressed', 'true');
  });

  it('a region-narrowed lens counts as pressed, and the toggle press then clears it', async () => {
    await renderPane(response([RAIN]));
    await clickAct(screen.getByTestId('map-warning-chip'));
    await clickAct(screen.getAllByTestId('window-warning-region-door')[0]);
    expect(covered()).toEqual(['Bamburgh', 'Dunstanburgh']);
    await openChip();
    expect(toggleOf()).toHaveAttribute('aria-pressed', 'true');
    await clickAct(toggleOf());
    expect(screen.queryByTestId('map-warn-lens')).toBeNull();
  });

  it("pressing another warning's toggle replaces the lens, and only that toggle reads pressed", async () => {
    await renderPane(response([RAIN, SNOW]));
    // Chips stand most severe first: SNOW (Amber), then RAIN (Yellow).
    await openChip(1);
    await clickAct(toggleOf());
    expect(covered()).toEqual(['Bamburgh', 'Dunstanburgh', 'Tarn Hows']);
    expect(toggleOf()).toHaveAttribute('aria-pressed', 'true');
    await openChip(0);
    expect(toggleOf()).toHaveAttribute('aria-pressed', 'false');
    await clickAct(toggleOf());
    expect(covered()).toEqual(['Bamburgh']);
    expect(toggleOf()).toHaveAttribute('aria-pressed', 'true');
    expect(within(strip()).getByTestId('warning-chip')).toHaveTextContent('Amber warning of snow');
  });

  it('prints the same hidden count as the strip', async () => {
    await renderPane(response([RAIN]), { locations: roster({ 1: 2, 3: null }) });
    await openChip();
    expect(screen.getByTestId('map-warning-where-count')).toHaveTextContent('3 places · 1 hidden');
    await clickAct(toggleOf());
    expect(stripText()).toBe('3 places inside · 1 hidden by filters');
    expect(screen.getByTestId('map-warning-where-count')).toHaveTextContent('3 places · 1 hidden');
  });

  it("prints no hidden wording when the reader's filters hide none", async () => {
    await renderPane(response([RAIN]));
    await openChip();
    expect(screen.getByTestId('map-warning-where-count')).toHaveTextContent(/^3 places$/);
  });

  it('closing the view (Back) clears the lens and the toggle with it', async () => {
    const { rerender } = await renderPane(response([RAIN]), { screenOpen: true });
    await openChip();
    await clickAct(toggleOf());
    expect(strip()).toBeInTheDocument();
    await act(async () => { rerender(<Pane locations={roster()} screenOpen={false} />); });
    expect(screen.queryByTestId('map-warn-lens')).toBeNull();
    await act(async () => { rerender(<Pane locations={roster()} screenOpen />); });
    await openChip();
    expect(toggleOf()).toHaveAttribute('aria-pressed', 'false');
  });

  it('a stepped-to window the warning does not apply to removes the row, the lens and the pressed state', async () => {
    await renderPane(response([SNOW]));
    await openChip();
    await clickAct(toggleOf());
    await clickAct(screen.getByTestId('wf-win-next'));
    expect(screen.queryByTestId('map-warn-lens')).toBeNull();
    expect(screen.queryByTestId('map-warning-where-toggle')).toBeNull();
  });
});

describe("the region labels' warning lines (WG1), as the pane hands them to the label layer", () => {
  const linesOf = () => mapViewState.labelProps.warnRegions;

  it('hands each covered region its line while a warning applies, and nothing for an uncovered region', async () => {
    await renderPane(response([RAIN]));
    const lines = linesOf();
    expect([...lines.keys()].sort()).toEqual(['Lake District', 'North East']);
    expect(lines.get('North East')).toEqual([expect.objectContaining({
      warningId: 'rain', text: 'Warning: rain', covered: 2, total: 9,
    })]);
    expect(lines.has('Yorkshire')).toBe(false);
  });

  it('goes with the window: a window the warning does not apply to hands none', async () => {
    await renderPane(response([SNOW]));
    expect(linesOf()).not.toBeNull();
    await clickAct(screen.getByTestId('wf-win-next'));
    expect(linesOf()).toBeNull();
  });

  it('the Where row still names a covered region that has no label to draw (the row is the guaranteed carrier)', async () => {
    const ghost = {
      id: 12, name: 'Offshore Isles', placeCount: 2, totalPlaces: 5,
    };
    await renderPane(response([{ ...RAIN, regions: [...REGIONS, ghost] }]));
    // The label layer is handed a line for it, but the roster has no spot in that region, so no label exists to carry it.
    expect(linesOf().has('Offshore Isles')).toBe(true);
    expect(mapViewState.labelProps.spots.some((s) => s.rid === 'Offshore Isles')).toBe(false);
    await openChip();
    const where = screen.getByTestId('map-warning-where');
    expect(where).toHaveTextContent('Yellow warning of rain covers 2 of its 5 places in Offshore Isles.');
    expect(screen.getByTestId('map-warning-regions')).toHaveTextContent('North East, Lake District +1');
  });

  it('hands none when no warning applies at all', async () => {
    await renderPane(response([]));
    expect(linesOf()).toBeNull();
  });

  it('two warnings on one region give two lines, most severe first', async () => {
    await renderPane(response([RAIN, SNOW]));
    expect(linesOf().get('North East').map((l) => l.warningId)).toEqual(['snow', 'rain']);
  });
});

describe('closing the map view ends the lens (the only production path: App never withdraws the handoff)', () => {
  it('a view that closes clears the lens, and reopening does not bring it back', async () => {
    const { rerender } = await renderPane(response([RAIN]), { screenOpen: true });
    await pickOutFromRow();
    expect(strip()).toBeInTheDocument();
    await act(async () => { rerender(<Pane locations={roster()} screenOpen={false} />); });
    expect(screen.queryByTestId('map-warn-lens')).toBeNull();
    expect(mapViewState.labelProps.warnCovered).toBeNull();
    await act(async () => { rerender(<Pane locations={roster()} screenOpen />); });
    expect(screen.queryByTestId('map-warn-lens')).toBeNull();
    expect(mapViewState.labelProps.warnCovered).toBeNull();
  });
});

describe('a lens that is still pending', () => {
  const door = (warningId) => ({
    source: 'plan',
    eventType: 'SUNSET',
    date: TODAY,
    region: null,
    minRating: null,
    limitMinutes: null,
    locationName: null,
    warnFilter: { warningId, regionId: null },
    nonce: 9,
  });

  it('clears when the server answers enabled:false after a door, so it never lingers', async () => {
    await renderPane(response([RAIN]), { planHandoff: door('rain') });
    expect(strip()).toBeInTheDocument();
    getWarnings.mockResolvedValue(response([], { enabled: false }));
    await act(async () => { await refreshWarnings(); });
    expect(screen.queryByTestId('map-warn-lens')).toBeNull();
    expect(mapViewState.labelProps.warnCovered).toBeNull();
  });

  it('clears when the reader steps the window away before the door has landed', async () => {
    // The warnings reply is held back, so the door's lens stays pending while the reader steps to another window.
    let release;
    getWarnings.mockReturnValue(new Promise((resolve) => { release = resolve; }));
    await act(async () => { render(<Pane locations={roster()} planHandoff={door('snow')} />); });
    await clickAct(screen.getByTestId('wf-win-next'));
    await act(async () => { release(response([SNOW])); });
    // SNOW is in force on TODAY only; the reader is on tomorrow's sunrise, which is not the entry's own step.
    expect(screen.queryByTestId('map-warn-lens')).toBeNull();
    expect(mapViewState.labelProps.warnCovered).toBeNull();
  });
});

// The reader's press frames the places and takes the view, so the open place is not panned back to; a door's entry
// announces its fit as before. The first frame of a map mounted on a warning door jumps.
describe('who the warning fit answers to', () => {
  const taken = () => mapViewState.fire.mock.calls.filter(([name]) => name === 'wf:viewtaken').length;
  const warnDoor = {
    source: 'plan', eventType: 'SUNSET', date: TODAY, region: null, minRating: null, limitMinutes: null,
    locationName: null, warnFilter: { warningId: 'rain', regionId: null }, nonce: 1,
  };

  beforeEach(() => {
    mapViewState.fire = vi.fn();
    mapViewState.inView = false;
  });
  afterEach(() => { delete mapViewState.fire; });

  it('a press on "Pick out these places" takes the view', async () => {
    await renderPane(response([RAIN]));
    await pickOutFromRow();
    expect(mapViewState.fits).toHaveLength(1);
    expect(taken()).toBe(1);
    expect(mapViewState.fits[0].options.animate).not.toBe(false);
  });

  it('a press on the Where row\'s toggle takes it too', async () => {
    await renderPane(response([RAIN]));
    await openChip();
    await clickAct(screen.getAllByTestId('map-warning-where-toggle')[0]);
    expect(mapViewState.fits).toHaveLength(1);
    expect(taken()).toBe(1);
  });

  it('a warning door does not, and jumps when it was waiting as the map mounted', async () => {
    await renderPane(response([RAIN]), { planHandoff: warnDoor });
    expect(mapViewState.fits).toHaveLength(1);
    expect(taken()).toBe(0);
    expect(mapViewState.fits[0].options.animate).toBe(false);
  });
});

// Written before the move (mapview-split-plan.md M19).
/** A door from Further ahead that asks for one warning's places. */
const lensDoor = (warningId, extra = {}) => ({
  source: 'plan', eventType: 'SUNSET', date: TODAY, region: null, minRating: null, limitMinutes: null,
  locationName: null, warnFilter: { warningId, regionId: null }, nonce: 5, ...extra,
});
const mapPane = () => screen.getByTestId('wf-map-pane');
const status = () => screen.getByTestId('map-status').textContent;
/** Presses one of the Filters panel's subject toggles (every place here is a landscape, so Seascape hides them all). */
async function pressSeascape() {
  await clickAct(screen.getByTestId('wf-filters-chip'));
  await clickAct(screen.getByRole('button', { name: /seascape/i }));
}
const hold = () => {
  let release;
  getWarnings.mockReturnValue(new Promise((resolve) => { release = resolve; }));
  return (served) => act(async () => { release(served); });
};

describe('the lens follows what is under it', () => {
  it('narrows to the second region pressed, while already on for the first', async () => {
    await renderPane(response([RAIN]));
    const region = async (name) => {
      await clickAct(screen.getByTestId('map-warning-chip'));
      await clickAct(screen.getAllByTestId('window-warning-region-door').find((d) => d.textContent.includes(name)));
    };
    await region('North East');
    await region('Lake District');
    expect(covered()).toEqual(['Tarn Hows']);
  });

  it('drops a place the roster no longer holds', async () => {
    const view = await renderPane(response([RAIN]));
    await pickOutFromRow();
    await act(async () => {
      view.rerender(<Pane locations={roster().filter((p) => p.name !== 'Tarn Hows')} />);
    });
    expect(covered()).toEqual(['Bamburgh', 'Dunstanburgh']);
  });

  it('counts a filter pressed after it came on, in the strip and on the Where row, never an unrated place', async () => {
    // Tarn Hows carries no forecast row at all: a place with no rating, which no filter can be said to hide.
    const locations = roster().map((p) => (p.name === 'Tarn Hows' ? { ...p, forecastsByDate: new Map() } : p));
    await renderPane(response([RAIN]), { locations });
    await pickOutFromRow();
    await clickAct(screen.getByTestId('map-warning-chip'));
    expect(screen.getByTestId('map-warning-where-count')).not.toHaveTextContent('hidden');
    await pressSeascape();
    expect(stripText()).toBe('3 places inside · 2 hidden by filters');
    if (screen.queryByTestId('map-warning-where-count') == null) {
      await clickAct(screen.getByTestId('map-warning-chip'));
    }
    expect(screen.getByTestId('map-warning-where-count')).toHaveTextContent('3 places · 2 hidden');
  });
});

describe('the lens stays gone, or waits, as the poll says', () => {
  it('does not come back when a withdrawn warning is served again', async () => {
    await renderPane(response([RAIN]));
    await pickOutFromRow();
    getWarnings.mockResolvedValue(response([]));
    await act(async () => { await refreshWarnings(); });
    getWarnings.mockResolvedValue(response([RAIN]));
    await act(async () => { await refreshWarnings(); });
    expect(screen.queryByTestId('map-warn-lens')).toBeNull();
  });

  it('gives a door\'s warning up when the first reply does not hold it', async () => {
    const release = hold();
    await act(async () => { render(<Pane locations={roster()} planHandoff={lensDoor('rain')} />); });
    await release(response([]));
    getWarnings.mockResolvedValue(response([RAIN]));
    await act(async () => { await refreshWarnings(); });
    expect(screen.queryByTestId('map-warn-lens')).toBeNull();
  });

  it('frames nothing until the door\'s own window has landed', async () => {
    mapViewState.inView = false;
    const locations = roster();
    getWarnings.mockResolvedValue(response([RAIN]));
    let view;
    const door = lensDoor('rain', { date: NEXT });
    const pane = (heldDate) => <Pane locations={locations} planHandoff={door} heldDate={heldDate} />;
    await act(async () => { view = render(pane(TODAY)); });
    expect(mapViewState.fits).toHaveLength(0);
    await act(async () => { view.rerender(pane(NEXT)); });
    expect(mapViewState.fits).toHaveLength(1);
  });
});

describe('the entry times a place by the briefing when it has no forecast row', () => {
  /** In force tomorrow evening alone, so the door's own window (tonight's) is not one it applies to. */
  const EVENING = warning({ ...RAIN, validFrom: `${NEXT}T17:00:00Z`, validTo: `${NEXT}T18:00:00Z` });
  const unrowed = () => roster().map((p) => ({ ...p, forecastsByDate: new Map() }));
  const indexOf = (value) => ({
    byId: new Map(PLACES.map((p) => [`${p.id}|${NEXT}|SUNSET`, value])),
    byName: new Map(),
  });

  it.each([
    ['its briefing slot', { slotIndex: indexOf({ eventTime: `${NEXT}T17:12:00` }) }],
    ['its score', { scoreIndex: indexOf({ goldenHourEnd: `${NEXT}T17:12:00` }) }],
  ])('steps to the window the warning covers, timed by %s', async (_name, index) => {
    await renderPane(response([EVENING]), { locations: unrowed(), planHandoff: lensDoor('rain'), ...index });
    expect(covered()).toEqual(['Bamburgh', 'Dunstanburgh', 'Tarn Hows']);
  });
});

describe('a camera the reader is holding', () => {
  beforeEach(() => { mapViewState.inView = false; });

  it('is left on the region the reader jumped to', async () => {
    await renderPane(response([RAIN]));
    await clickAct(screen.getByTestId('wf-jump-chip'));
    await clickAct(screen.getAllByTestId('wf-jump-row').find((r) => r.textContent.includes('Yorkshire')));
    const before = mapViewState.fits.length;
    await pickOutFromRow();
    expect(strip()).toBeInTheDocument();
    expect(mapViewState.fits).toHaveLength(before);
  });

  it('is left alone after the reader opened a region in the window panel', async () => {
    const regions = ['Northumberland', 'The Lakes', 'Yorkshire'].map((regionName) => ({
      regionName, meanRating: 3, displayVerdict: 'MAYBE', slots: [{ canopy: false }],
    }));
    const days = [{ date: TODAY, eventSummaries: [{ targetType: 'SUNSET', regions }] }];
    await renderPane(response([RAIN]), { regionVerdictIndex: buildRegionVerdictIndex(days) });
    await clickAct(screen.getByTestId('wf-win-pill'));
    await clickAct(screen.getByTestId('wf-win-more'));
    await clickAct(screen.getAllByTestId('wf-win-panel-row')[0]);
    const before = mapViewState.fits.length;
    await pickOutFromRow();
    expect(strip()).toBeInTheDocument();
    expect(mapViewState.fits).toHaveLength(before);
  });
});

describe('the camera, on each entry and clear of the chrome', () => {
  beforeEach(() => { mapViewState.inView = false; });
  afterEach(() => { vi.restoreAllMocks(); });
  /** jsdom lays nothing out, so the chrome, the peek bar and the map are given the sizes a browser would. */
  const sized = (heights) => vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get')
    .mockImplementation(function height() { return heights[this.dataset.testid] ?? 0; });
  const paddings = () => mapViewState.fits.map((f) => [f.options.paddingTopLeft[1], f.options.paddingBottomRight[1]]);

  it('frames again when the lens is picked out again after being cleared', async () => {
    await renderPane(response([RAIN]));
    await pickOutFromRow();
    await clickAct(screen.getByTestId('map-warn-lens-clear'));
    await pickOutFromRow();
    expect(mapViewState.fits).toHaveLength(2);
  });

  it('keeps the top chrome clear', async () => {
    sized({ 'wf-map-chrome-tl': 100 });
    await renderPane(response([RAIN]));
    await pickOutFromRow();
    expect(paddings()).toEqual([[116, 60]]);
  });

  it('keeps a phone\'s peek bar clear, at its measured height', async () => {
    mapViewState.isMobile = true;
    sized({ 'wf-map-peek': 120 });
    await renderPane(response([RAIN]));
    await pickOutFromRow();
    expect(paddings()[0][1]).toBe(136);
  });

  it('keeps a finite clearance on a phone with an unrelated place open', async () => {
    mapViewState.isMobile = true;
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function height() {
      return this.dataset.testid === 'wf-map-peek' ? 120 : 0;
    });
    await renderPane(response([RAIN]));
    await act(async () => { mapViewState.labelProps.onSelect('Whitby'); });
    await pickOutFromRow();
    // The sheet measures nothing here, so the clearance is the peek bar's alone.
    expect(paddings()).toEqual([[16, 136]]);
  });

  it('never pads a small map past what leaves room for the places', async () => {
    mapViewState.isMobile = true;
    sized({ 'wf-map-chrome-tl': 300, 'wf-map-peek': 300 });
    await renderPane(response([RAIN]));
    const box = mapPane().appendChild(document.createElement('div'));
    box.className = 'leaflet-container';
    Object.defineProperty(box, 'clientWidth', { value: 360 });
    Object.defineProperty(box, 'clientHeight', { value: 400 });
    await pickOutFromRow();
    const [[top, bottom]] = paddings();
    expect(top + bottom).toBeLessThan(400);
  });
});

describe('what dismissing the lens does with focus and words', () => {
  it('hands focus to the map when it was in the pane, and says it stopped', async () => {
    await renderPane(response([RAIN]));
    await pickOutFromRow();
    screen.getByTestId('map-warn-lens-clear').focus();
    await clickAct(screen.getByTestId('map-warn-lens-clear'));
    expect(mapPane()).toHaveFocus();
    expect(status()).toContain('Stopped picking out the warning\'s places.');
  });

  it('leaves focus alone when it was outside the pane', async () => {
    await renderPane(response([RAIN]));
    await pickOutFromRow();
    document.activeElement.blur();
    await clickAct(screen.getByTestId('map-warn-lens-clear'));
    expect(document.body).toHaveFocus();
  });

  it('takes focus to the strip once: a later render does not pull it back', async () => {
    await renderPane(response([RAIN]));
    await pickOutFromRow();
    expect(strip()).toHaveFocus();
    const next = screen.getByTestId('wf-win-next');
    next.focus();
    await clickAct(next);
    expect(strip()).not.toHaveFocus();
  });
});

describe('a warning withdrawn while its popover holds focus', () => {
  it('moves focus to the map, not the page body', async () => {
    const view = await renderPane(response([RAIN]));
    await openChip();
    const inside = within(screen.getByTestId('map-warning-region')).getByTestId('map-warning-source-link');
    act(() => inside.focus());
    expect(inside).toHaveFocus();
    getWarnings.mockResolvedValue(response([]));
    await act(async () => { await refreshWarnings(); });
    expect(screen.queryByTestId('map-warning-region')).toBeNull();
    expect(view.container.querySelector('.wf-map-tab')).toHaveFocus();
  });
});
