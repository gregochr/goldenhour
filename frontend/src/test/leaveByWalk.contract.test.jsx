/**
 * The walk from the drive point, from the two raw answers to every surface that prints a leave-by
 * (parking-spots-plan "S2"). It starts from what `GET /api/locations` and `GET /api/user/settings/reach`
 * send, not from hand-built entries, because every step on the way names its fields one by one and drops
 * the walk until it carries it. Home reads the reach answer; an away origin reads the region matrix and
 * takes the walk from the roster. Places are invented.
 *
 * The figures: sunset at 20:10Z (21:10 BST), 70 minutes' drive, a 45-minute walk. The allowance is 55,
 * so leave at 19:05 and arrive at 20:15. With no walk recorded it would be 19:40.
 */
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
import { placeGo } from '../utils/mapPlaceGo.js';
import { planPlaces } from '../utils/tripPlanPlaces.js';
import { buildScoreIndex, buildSlotIndex } from '../utils/locationSheet.js';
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

  const bestReach = bestReachLine({ bestReach: spot }, []).title.match(/leave (\d\d:\d\d)/)[1];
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
  const mapGo = placeGo({
    location,
    event: { kind: 'solar', date: DAY, eventType: 'SUNSET' },
    scoreIndex,
    driveMinutes: map.result.current.driveMinutesFor(7),
    driveTo: map.result.current.driveToFor(7),
    walkMinutes: map.result.current.walkMinutesFor(7),
  });

  const [planned] = planPlaces({ date: DAY, type: 'SUNSET', locationIds: [7] }, {
    locations, scoreIndex, slotIndex: buildSlotIndex(BRIEFING_DAYS), reachById: reachMap, away: origin === 'away',
  });

  return {
    weekCard,
    bestReach,
    drilldown: row.leaveTime,
    mapCard: mapGo.label.replace('Leave by ', ''),
    planPage: planned.atLabel.replace('Leave by ', ''),
    planInstant: new Date(planned.leaveMs).toISOString().slice(11, 16),
    mapSub: mapGo.sub,
    mapName: mapGo.name,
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
});

describe.each(['home', 'away'])('a 45-minute walk, planning from %s', (origin) => {
  it('gives the same leave-by on every surface, 55 minutes before the drive ends at the light', async () => {
    const data = await load(45, origin);
    expect(surfaces(data, origin)).toMatchObject({
      weekCard: '19:05',
      bestReach: '19:05',
      drilldown: '19:05',
      mapCard: '19:05',
      planPage: '19:05',
      planInstant: '18:05',
      mapSub: 'Arrive 20:15 for a 45 min walk, 1h 10min drive to Example Farm',
      mapName: 'Leave by 19:05, Arrive 20:15 for a 45 min walk, 1h 10min drive to Example Farm, '
        + 'arriving 55 minutes before sunset. Opens maps in a new tab.',
    });
  });

  it.each([
    ['no walk recorded', null, '19:40', 'Arrive 20:50, 1h 10min drive to Example Farm'],
    ['a walk of 10 minutes', 10, '19:40', 'Arrive 20:50, 1h 10min drive to Example Farm'],
    ['a walk of 11 minutes', 11, '19:39', 'Arrive 20:49 for an 11 min walk, 1h 10min drive to Example Farm'],
  ])('%s', async (label, walk, leave, sub) => {
    const data = await load(walk, origin);
    expect(surfaces(data, origin)).toMatchObject({
      weekCard: leave, bestReach: leave, drilldown: leave, mapCard: leave, planPage: leave, mapSub: sub,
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
