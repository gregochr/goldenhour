/**
 * A ruled-out place on the Map (stood-down-is-poor-plan.md §3 C2): filtered and listed as Poor, never rated, and its
 * region keeps its name. `MapLabels` is a probe recording what `MapView` hands it (as in `MapViewStandDown`).
 */
import React from 'react';
import {
  shaped, labelProps, TODAY, KEY, pointOf, openPanel, rowOf,
} from './mapViewShapedMocks.jsx';
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import {
  act, render, screen, fireEvent,
} from '@testing-library/react';

vi.mock('../api/astroApi.js', () => ({
  getAstroAvailableDates: vi.fn().mockResolvedValue([]),
  getAstroConditions: vi.fn().mockResolvedValue([]),
}));

import MapView from '../components/MapView.jsx';
import { getAstroAvailableDates, getAstroConditions } from '../api/astroApi.js';
import { buildScoreIndex } from '../utils/locationSheet.js';
import { buildRegionVerdictIndex } from '../utils/mapVerdict.js';

const SPOTS = [
  { id: 1, name: 'Sample Tor', lat: 55.6, lng: -1.7, rid: 'North East', bortleClass: 3 },
  { id: 2, name: 'Invented Pool', lat: 54.44, lng: -3.3, rid: 'The Lakes', bortleClass: 2 },
  { id: 3, name: 'Made Up Ridge', lat: 54.5, lng: -3.2, rid: 'The Lakes', bortleClass: 6 },
].map((s) => ({ ...s, regionName: s.rid, skySubject: true }));

const rated = { 1: 4 };
const RULED = [2, 3];

const locations = SPOTS.map((s) => ({
  id: s.id,
  name: s.name,
  lat: s.lat,
  lon: s.lng,
  regionName: s.rid,
  bortleClass: s.bortleClass,
  locationType: ['LANDSCAPE'],
  forecastsByDate: new Map([[TODAY, {
    sunset: { rating: rated[s.id] ?? null, solarEventTime: `${TODAY}T16:12:00` },
    sunrise: { rating: 4, solarEventTime: `${TODAY}T08:24:00` },
  }]]),
}));

const scoreIndex = buildScoreIndex(SPOTS.map((s) => ({
  locationId: s.id,
  locationName: s.name,
  date: TODAY,
  targetType: 'SUNSET',
  rating: rated[s.id] ?? null,
  displayVerdict: RULED.includes(s.id) ? 'STAND_DOWN' : 'WORTH_IT',
  triageReason: RULED.includes(s.id) ? 'HIGH_CLOUD' : null,
})));

const heat = {
  enabled: true,
  hasHome: true,
  spots: SPOTS,
  areaSpots: SPOTS,
  pointsByKey: new Map([[KEY, [pointOf(SPOTS[0], 4)]]]),
  windows: [{
    key: KEY, date: TODAY, targetType: 'SUNSET', label: 'Tonight sunset', time: '16:12', bestRating: 4, conf: 1,
  }],
  windowStates: new Map([[KEY, {
    unrated: [],
    states: new Map([['#1', 'rated'], ['#2', 'stood'], ['#3', 'stood']]),
    stood: SPOTS.slice(1).map((s) => ({
      id: s.id, name: s.name, lat: s.lat, lng: s.lng, rid: s.rid, reason: 'HIGH_CLOUD', key: `#${s.id}`,
    })),
  }]]),
  areaBounds: [[54.3, -3.4], [55.7, -1.3]],
  catalogueBounds: [[54.3, -3.4], [56.4, -1.3]],
};

const drawn = () => labelProps.last.spots.map((s) => [s.name, s.rating, s.ruledOut]).sort();
const named = () => labelProps.last.ruledOutSpots.map((s) => s.name).sort();

async function renderMap(props = {}) {
  await act(async () => {
    render(
      <MapView locations={locations} date={TODAY} autoEventType="SUNSET" heat={heat} scoreIndex={scoreIndex} {...props} />,
    );
  });
}

const openFilters = () => fireEvent.click(screen.getByTestId('wf-filters-chip'));
const floor = (n) => {
  openFilters();
  fireEvent.click(screen.getByTestId(`star-filter-${n}`));
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(`${TODAY}T12:00:00Z`));
  localStorage.clear();
  labelProps.last = null;
  shaped.role = 'PRO_USER';
  shaped.isMobile = false;
  shaped.auroraStatus = null;
});
afterEach(() => {
  vi.useRealTimers();
  localStorage.clear();
});

describe('a ruled-out place on the Map', () => {
  it('is a Poor label with no rating under Any', async () => {
    localStorage.setItem('mapFilterMinStars', '1');
    await renderMap();
    expect(drawn()).toEqual([
      ['Invented Pool', null, true], ['Made Up Ridge', null, true], ['Sample Tor', 4, false],
    ]);
  });

  it.each([['3', 'Maybe and up'], ['4', 'Worth it']])(
    'is hidden at floor %s (%s), and its wholly ruled-out region keeps its name', async (saved) => {
      localStorage.setItem('mapFilterMinStars', saved);
      await renderMap();
      expect(drawn()).toEqual([['Sample Tor', 4, false]]);
      expect(named()).toEqual(['Invented Pool', 'Made Up Ridge']);
      expect(screen.getByTestId('wf-map-counts-hidden-poor')).toHaveTextContent('2 Poor hidden by filter');
    },
  );

  it('gives the region labels the dark-sky pool only', async () => {
    await renderMap();
    openFilters();
    fireEvent.click(screen.getByTestId('dark-sky-filter-toggle'));
    expect(named()).toEqual(['Invented Pool']);
  });

  it('stays labelled, as Poor, while it is selected under Worth it', async () => {
    await renderMap();
    floor(4);
    await act(async () => { labelProps.last.onSelect('Invented Pool'); });
    expect(drawn()).toEqual([['Invented Pool', null, true], ['Sample Tor', 4, false]]);
  });

  it('is nothing of the kind on an astro night: the sunset\'s stand-down is ignored', async () => {
    getAstroAvailableDates.mockResolvedValue([TODAY]);
    getAstroConditions.mockResolvedValue([{ locationName: 'Invented Pool', stars: 4 }]);
    await renderMap({ autoEventType: 'ASTRO' });
    await screen.findByTestId('wf-map-counts-footer');

    const pool = labelProps.last.spots.find((s) => s.name === 'Invented Pool');
    expect([pool?.rating, pool?.ruledOut]).toEqual([4, false]);
    expect(labelProps.last.ruledOutSpots).toEqual([]);
    expect(screen.queryByTestId('wf-map-counts-hidden-poor')).toBeNull();
  });

  it('counts no hidden "Poor" places on a past window, which speaks stars', async () => {
    vi.setSystemTime(new Date(`${TODAY}T20:00:00Z`));
    localStorage.setItem('mapFilterMinStars', '3');
    // No served window for tonight's sunset any more: the pane reads it as past.
    await renderMap({
      heat: { ...heat, windows: [{ ...heat.windows[0], past: true }] },
      forecastDates: [TODAY],
      pastSolarWindows: [{ date: TODAY, targetType: 'SUNSET', earliestEventTime: `${TODAY}T16:12:00` }],
    });
    expect(screen.getByTestId('wf-win-past')).toBeInTheDocument();
    expect(drawn()).toEqual([['Sample Tor', 4, false]]);
    expect(screen.queryByTestId('wf-map-counts-hidden-poor')).toBeNull();
  });

  it('lists every ruled-out place of a region in its panel, dark sky or not', async () => {
    const days = [{
      date: TODAY,
      eventSummaries: [{
        targetType: 'SUNSET',
        regions: [{ regionName: 'The Lakes', displayVerdict: 'STAND_DOWN', scoredLocationCount: 0, slots: [] }],
      }],
    }];
    await renderMap({ regionVerdictIndex: buildRegionVerdictIndex(days) });
    openFilters();
    fireEvent.click(screen.getByTestId('dark-sky-filter-toggle'));
    openPanel();
    fireEvent.click(rowOf('The Lakes'));
    const panel = screen.getByTestId('wf-reg-panel');
    expect(panel).toHaveTextContent('Invented Pool');
    expect(panel).toHaveTextContent('Made Up Ridge');
  });
});
