/**
 * The walk from the drive point, from the two raw answers to every surface that prints a leave-by
 * (parking-spots-plan "S2"). It starts from what `GET /api/locations` and `GET /api/user/settings/reach`
 * send, not from hand-built entries, because a step on the way that names its fields one by one drops the
 * walk until it carries it. Home reads the reach answer; an away origin reads the region matrix and
 * takes the walk from the roster. Places are invented.
 *
 * The figures: sunset at 20:10Z (21:10 BST), 70 minutes' drive, a 45-minute walk. The allowance is 55,
 * so leave at 19:05 and arrive at 20:15. With no walk recorded it would be 19:40.
 *
 * <p>A new surface cannot skip the walk: the last block lists every module that calls a leave-by helper, and the
 * helpers throw under test on a journey with no {@code walkMinutes}.
 */
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import React from 'react';
import {
  describe, it, expect, vi, beforeEach,
} from 'vitest';
import {
  render, renderHook, screen, waitFor, cleanup,
} from '@testing-library/react';

vi.mock('../api/forecastApi.js', () => ({
  fetchForecasts: vi.fn(), fetchForecastsForDate: vi.fn(), fetchLocations: vi.fn(),
}));
vi.mock('../api/settingsApi.js', () => ({ getReach: vi.fn() }));
vi.mock('../context/AuthContext.jsx', () => ({ useAuth: () => ({ role: 'PRO_USER' }) }));
vi.mock('../api/locationNotesApi.js', () => ({
  fetchLocationNote: vi.fn(() => Promise.resolve({ note: null })), saveLocationNote: vi.fn(), removeLocationNote: vi.fn(),
}));
let currentMap = null;
vi.mock('react-leaflet', () => ({ useMap: () => currentMap }));

import { fetchForecasts, fetchLocations } from '../api/forecastApi.js';
import { getReach } from '../api/settingsApi.js';
import { useForecasts } from '../hooks/useForecasts.js';
import useHomeReach from '../hooks/useHomeReach.js';
import { useMapReach } from '../hooks/useMapReach.js';
import { originReachMap, toOrigin } from '../utils/planOrigin.js';
import { buildWindowSpots } from '../utils/windowFirstSpots.js';
import { bestReachLine } from '../utils/bestReachLine.js';
import { buildRegionLocationRows } from '../utils/mapDrilldown.js';
import { buildPickCards } from '../utils/askModel.js';
import { planFigures } from '../utils/askPlan.js';
import { buildWindowCards } from '../utils/windowFirstCards.js';
import { makeMap, stubResizeObserver } from './parkingCardKit.js';
import MapPlacePanel from '../components/map/MapPlacePanel.jsx';
import MapCallout from '../components/map/MapCallout.jsx';
import { planPlaces } from '../utils/tripPlanPlaces.js';
import { buildScoreIndex, buildSlotIndex, departureWithDay } from '../utils/locationSheet.js';
import { arrivalTime, leaveByParts } from '../utils/leaveBy.js';
import { calloutFacts, calloutLeaveBy } from '../utils/mapCallout.js';
import { placeGo } from '../utils/mapPlaceGo.js';
import WindowSpotCard from '../components/WindowSpotCard.jsx';

const DAY = '2026-06-15';
const SUNSET_AT = `${DAY}T20:10:00`;
const REGION = {
  id: 3, name: 'Example Vale', baseName: 'Example Town', baseLat: 54.6, baseLon: -3.1,
};

/** One `LocationDto` as `/api/locations` serves it, with a drive point and, given one, the walk from it. */
const dto = (walk) => ({
  id: 7,
  name: 'Example Farm shore',
  lat: 54.57,
  lon: -3.17,
  enabled: true,
  locationType: ['LANDSCAPE'],
  region: REGION,
  drivePointName: 'Example Farm',
  drivePointLat: 54.55,
  drivePointLon: -3.15,
  drivePointWalkMinutes: walk,
  parkingSpots: [],
});

/** The same place's `/reach` row: the walk is sent only beside minutes measured to the drive point. */
const reachRow = (walk) => ({
  locationId: 7,
  driveMinutes: 70,
  distanceMiles: 31,
  driveStatus: 'MEASURED',
  driveTo: 'Example Farm',
  ...(walk == null ? {} : { walkMinutes: walk }),
});

const EVENT_SUMMARY = {
  targetType: 'SUNSET',
  regions: [{
    regionName: REGION.name,
    slots: [{
      locationId: 7, locationName: 'Example Farm shore', solarEventTime: SUNSET_AT, claudeRating: 4,
    }],
  }],
};
const BRIEFING_DAYS = [{ date: DAY, eventSummaries: [EVENT_SUMMARY] }];
const SCORE_ROWS = [{
  locationId: 7, locationName: 'Example Farm shore', date: DAY, targetType: 'SUNSET', rating: 4, goldenHourEnd: `${SUNSET_AT}Z`,
}];

/** The roster and the reach map the app builds from the two raw answers, at home or planning from the region. */
async function load(walk, origin) {
  fetchForecasts.mockResolvedValue([]);
  fetchLocations.mockResolvedValue([dto(walk)]);
  getReach.mockResolvedValue([reachRow(walk)]);
  const forecasts = renderHook(() => useForecasts());
  await waitFor(() => expect(forecasts.result.current.locations).toHaveLength(1));
  const home = renderHook(() => useHomeReach(false, 0, 0));
  await waitFor(() => expect(home.result.current[1]).toBe(true));
  const { locations } = forecasts.result.current;
  const reachMap = origin === 'away'
    ? originReachMap(toOrigin(REGION), { 3: { 7: 70 } }, { locations })
    : home.result.current[0];
  return { locations, reachMap, homeReach: home.result.current[0] };
}

/** Every leave-by the app can print for the one place, by surface. */
function surfaces({ locations, reachMap, homeReach }, origin) {
  const [location] = locations;
  const scoreIndex = buildScoreIndex(SCORE_ROWS);
  const [spot] = buildWindowSpots(EVENT_SUMMARY, reachMap);

  cleanup();
  render(<WindowSpotCard spot={spot} onOpen={() => {}} />);
  const weekCard = screen.getByTestId('window-spot-leave').textContent.match(/\d\d:\d\d/)[0];
  cleanup();

  // Through the real card builder, so the walk has to survive every step from the reach map to the line.
  const [card] = buildWindowCards(
    [{ date: DAY, targetType: 'SUNSET' }], BRIEFING_DAYS, DAY, '2026-06-16', new Set(), reachMap,
  );
  const bestReach = bestReachLine(card, []).title.match(/leave (\d\d:\d\d)/)[1];
  const [row] = buildRegionLocationRows({
    regionName: REGION.name,
    points: [{ id: 7, name: location.name, rid: REGION.name, r: [4] }],
    driveMap: reachMap,
    scoreIndex,
    tideIndex: null,
    date: DAY,
    targetType: 'SUNSET',
  });

  const map = renderHook(() => useMapReach({
    heat: origin === 'away' ? { driveOverrideById: reachMap } : null, reachById: homeReach, reachMeasured: true,
  }));
  // Both place cards, rendered from the map's own answers, so each step to the button has to carry the walk.
  const cardProps = {
    location,
    event: {
      id: `solar:${DAY}:SUNSET`, kind: 'solar', eventType: 'SUNSET', date: DAY, label: 'Tonight sunset', time: '21:10',
      badges: [],
    },
    scoreIndex,
    driveMinutes: map.result.current.driveMinutesFor(7),
    driveTo: map.result.current.driveToFor(7),
    walkMinutes: map.result.current.walkMinutesFor(7),
    rating: 4,
    ratingKnown: true,
    scoresKnown: true,
  };
  const [panel, phone] = [MapPlacePanel, MapCallout].map((Card) => {
    cleanup();
    render(<Card {...cardProps} />);
    const go = screen.getByTestId('map-callout-go');
    const [labelLine, subLine] = [...go.querySelectorAll('[data-testid^="map-callout-go-"]')];
    return { label: labelLine.textContent, sub: subLine.textContent, name: go.getAttribute('aria-label') };
  });
  cleanup();

  const [planned] = planPlaces({ date: DAY, type: 'SUNSET', locationIds: [7] }, {
    locations, scoreIndex, slotIndex: buildSlotIndex(BRIEFING_DAYS), reachById: reachMap, away: origin === 'away',
  });

  return {
    weekCard,
    bestReach,
    drilldown: row.leaveTime,
    mapCard: panel.label.replace('Leave by ', ''),
    phoneCard: phone.label.replace('Leave by ', ''),
    planPage: planned.atLabel.replace('Leave by ', ''),
    planInstant: new Date(planned.leaveMs).toISOString().slice(11, 16),
    mapSub: panel.sub,
    phoneSub: phone.sub,
    mapName: panel.name,
    phoneName: phone.name,
  };
}

/** Ask's two cards, which are always from home: the sunset pick and the night pick (night starting 23:00 BST). */
function askLeaves({ homeReach }) {
  const nightStart = `${DAY}T22:00:00`;
  const nights = {
    todayStr: DAY,
    astro: new Map([[DAY, [{
      locationId: 7, locationName: 'Example Farm shore', stars: 4, nightStart, nightEnd: '2026-06-16T02:00:00',
    }]]]),
    aurora: new Map(),
  };
  const cards = buildPickCards([
    { rank: 1, locationId: 7, date: DAY, targetType: 'SUNSET' },
    { rank: 2, locationId: 7, date: DAY, targetType: 'ASTRO' },
  ], BRIEFING_DAYS, homeReach, nights);
  return cards.map((card) => planFigures(card, buildScoreIndex(SCORE_ROWS)).leave.time);
}

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  currentMap = makeMap();
  stubResizeObserver();
});

describe.each(['home', 'away'])('a 45-minute walk, planning from %s', (origin) => {
  it('gives the same leave-by on every surface, 55 minutes before the drive ends at the light', async () => {
    const data = await load(45, origin);
    const said = 'Leave by 19:05, Arrive 20:15 for a 45 min walk, 1h 10min drive to Example Farm, '
      + 'arriving 55 minutes before sunset. Opens maps in a new tab.';
    expect(surfaces(data, origin)).toMatchObject({
      weekCard: '19:05',
      bestReach: '19:05',
      drilldown: '19:05',
      mapCard: '19:05',
      phoneCard: '19:05',
      planPage: '19:05',
      planInstant: '18:05',
      mapSub: 'Arrive 20:15 for a 45 min walk, 1h 10min drive to Example Farm',
      phoneSub: 'Arrive 20:15 for a 45 min walk, 1h 10min drive to Example Farm',
      mapName: said,
      phoneName: said,
    });
  });

  it.each([
    ['no walk recorded', null, '19:40', 'Arrive 20:50, 1h 10min drive to Example Farm'],
    ['a walk of 10 minutes', 10, '19:40', 'Arrive 20:50, 1h 10min drive to Example Farm'],
    ['a walk of 11 minutes', 11, '19:39', 'Arrive 20:49 for an 11 min walk, 1h 10min drive to Example Farm'],
  ])('%s', async (label, walk, leave, sub) => {
    const data = await load(walk, origin);
    expect(surfaces(data, origin)).toMatchObject({
      weekCard: leave, bestReach: leave, drilldown: leave, mapCard: leave, phoneCard: leave, planPage: leave,
      mapSub: sub, phoneSub: sub,
    });
  });
});

describe('Ask\'s cards', () => {
  it('leave home with the walk allowed for, by day and by night', async () => {
    expect(askLeaves(await load(45, 'home'))).toEqual(['19:05', '20:55']);
  });

  it('and as before with no walk', async () => {
    expect(askLeaves(await load(null, 'home'))).toEqual(['19:40', '21:30']);
  });
});

describe('a departure on the evening before', () => {
  // Sunrise 04:30 BST on Monday 15 June, 90 minutes' drive, a 180-minute walk: an allowance of 190, so leave at 23:50.
  const spot = {
    locationId: 7,
    locationName: 'Example Farm shore',
    regionName: REGION.name,
    rating: 4,
    driveMinutes: 90,
    walkMinutes: 180,
    solarEventTime: `${DAY}T03:30:00`,
  };

  it('names the day on This week\'s card', () => {
    render(<WindowSpotCard spot={spot} onOpen={() => {}} />);
    expect(screen.getByTestId('window-spot-leave')).toHaveTextContent('leave 23:50 (Sun)');
  });

  it('names the day on the best-reach line, drawn and spoken', () => {
    const line = bestReachLine({ bestReach: spot }, []);
    expect(line.title).toContain('leave 23:50 (Sun)');
    expect(line.spoken).toContain('leave 23:50 (Sun)');
  });

  it('and names none when the departure is on the day of the light', () => {
    const near = { ...spot, walkMinutes: null };
    render(<WindowSpotCard spot={near} onOpen={() => {}} />);
    expect(screen.getByTestId('window-spot-leave')).toHaveTextContent(/leave 02:40$/);
    expect(bestReachLine({ bestReach: near }, []).title).toMatch(/leave 02:40$/);
  });
});

/**
 * Every module outside the tests that calls a leave-by helper, with the surface above that proves its walk. A new caller
 * fails here: give it a line in {@code surfaces()} (or {@code askLeaves}) first, then add it.
 */
const CALLERS = {
  'components/WindowSpotCard.jsx': 'weekCard',
  'components/map/MapPlaceActions.jsx': 'mapCard, phoneCard',
  'utils/askPlan.js': 'askLeaves',
  'utils/bestReachLine.js': 'bestReach',
  'utils/locationSheet.js': 'departureWithDay itself',
  'utils/mapCallout.js': 'calloutLeaveBy and calloutFacts themselves',
  'utils/mapDrilldown.js': 'drilldown',
  'utils/mapPlaceGo.js': 'placeGo itself',
  'utils/tripPlanPlaces.js': 'planPage, planInstant',
};

const HELPERS = [
  'leaveByParts', 'arrivalTime', 'setupMinutesFor', 'departureWithDay', 'calloutLeaveBy', 'calloutFacts', 'placeGo',
];

describe('no surface can skip the walk', () => {
  const SRC = path.resolve(import.meta.dirname, '..');
  const call = new RegExp(`(?<!function )\\b(${HELPERS.join('|')})\\(`);
  const code = (file) => readFileSync(path.join(SRC, file), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1');

  it('knows every module that calls a leave-by helper', () => {
    const callers = readdirSync(SRC, { recursive: true })
      .map((file) => file.split(path.sep).join('/'))
      .filter((file) => /\.jsx?$/.test(file) && !file.startsWith('test/') && file !== 'utils/leaveBy.js')
      .filter((file) => call.test(code(file)));

    expect(callers.sort()).toEqual(Object.keys(CALLERS).sort());
  });

  const noWalk = { driveMinutes: 70 };
  const place = { id: 7, name: 'Example Farm shore', lat: 54.57, lon: -3.17 };
  it.each([
    ['leaveByParts', () => leaveByParts(SUNSET_AT, noWalk)],
    ['arrivalTime', () => arrivalTime(SUNSET_AT, noWalk)],
    ['departureWithDay', () => departureWithDay(SUNSET_AT, noWalk)],
    ['calloutLeaveBy', () => calloutLeaveBy(SUNSET_AT, noWalk)],
    ['calloutFacts', () => calloutFacts({ journey: noWalk, eventTimeIso: SUNSET_AT })],
    ['placeGo', () => placeGo({ location: place, journey: noWalk, driveTo: null })],
  ])('%s refuses a journey with no walkMinutes', (name, forget) => {
    expect(forget).toThrow(/walkMinutes is required/);
  });
});
