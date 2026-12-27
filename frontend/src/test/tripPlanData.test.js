import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../api/axiosClient.js', () => ({ default: { get: vi.fn(), put: vi.fn(), delete: vi.fn(), post: vi.fn() } }));

import apiClient from '../api/axiosClient.js';
import {
  fetchTripPlans, fetchTripPlanUpdate, postTripPlanOpened, postTripPlanOutcomeDone, setTripPlanPlace,
} from '../api/tripPlanApi.js';
import { applyPlanPlace, planFor, plansOf } from '../utils/tripPlanList.js';
import { planPlaces } from '../utils/tripPlanPlaces.js';
import { buildScoreIndex, buildSlotIndex } from '../utils/locationSheet.js';

describe('tripPlanApi', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Object.values(apiClient).forEach((method) => method.mockResolvedValue({ data: { plans: [] } }));
  });

  it('calls the plan paths', async () => {
    await fetchTripPlans();
    await setTripPlanPlace('2026-05-10', 'SUNRISE', 7, true);
    await setTripPlanPlace('2026-05-10', 'SUNRISE', 7, false);
    await fetchTripPlanUpdate('2026-05-10', 'SUNSET');
    expect(apiClient.get.mock.calls).toStrictEqual([['/api/user/plans'], ['/api/user/plans/2026-05-10/SUNSET/update']]);
    expect(apiClient.put).toHaveBeenCalledWith('/api/user/plans/2026-05-10/SUNRISE/places/7');
    expect(apiClient.delete).toHaveBeenCalledWith('/api/user/plans/2026-05-10/SUNRISE/places/7');
  });
  it('says a page opened, and that "How was it?" is done with', async () => {
    await postTripPlanOpened('2026-05-10', 'SUNRISE');
    await postTripPlanOutcomeDone('2026-05-10', 'SUNSET');
    expect(apiClient.post.mock.calls).toStrictEqual([
      ['/api/user/plans/2026-05-10/SUNRISE/opened'], ['/api/user/plans/2026-05-10/SUNSET/outcome-done'],
    ]);
  });

});

describe('the plan list', () => {
  const plan = { date: '2026-05-10', type: 'SUNRISE', locationIds: [1], openedAt: null, outcomeDoneAt: null };

  it('adds, makes and removes', () => {
    expect(applyPlanPlace([plan], '2026-05-10', 'SUNRISE', 2, true)[0].locationIds).toStrictEqual([1, 2]);
    expect(applyPlanPlace([], '2026-05-10', 'SUNRISE', 2, true)[0].locationIds).toStrictEqual([2]);
    expect(applyPlanPlace([plan], '2026-05-10', 'SUNRISE', 1, false)).toStrictEqual([]);
    expect(applyPlanPlace([], '2026-05-10', 'SUNRISE', 1, false)).toStrictEqual([]);
    expect(planFor([plan], '2026-05-10', 'SUNSET')).toBeNull();
    expect(plansOf({ plans: [plan] })).toStrictEqual([plan]);
    expect(plansOf(undefined)).toStrictEqual([]);
  });
});

describe('planPlaces', () => {
  const locations = [
    { id: 1, name: 'Sample Tor', lat: 1, lon: 2 },
    { id: 2, name: 'Invented Pool', lat: 3, lon: 4, drivePointName: 'Car Park', drivePointLat: 3, drivePointLon: 4 },
  ];
  const plan = { date: '2026-05-10', type: 'SUNRISE', locationIds: [1, 2, 9] };
  const scoreIndex = buildScoreIndex([{
    locationId: 1, locationName: 'Sample Tor', date: '2026-05-10', targetType: 'SUNRISE', blueHourEnd: '2026-05-10T04:00:00',
  }]);
  const slotIndex = buildSlotIndex([{
    date: '2026-05-10',
    eventSummaries: [{
      targetType: 'SUNRISE',
      regions: [{ regionName: 'R', slots: [{ locationId: 2, locationName: 'Invented Pool', solarEventTime: '2026-05-10T04:10:00' }] }],
    }],
  }]);
  const reachById = new Map([[1, { driveMinutes: 60, driveTo: null, distanceMiles: 20 }]]);

  it('takes the leave-by the card shows, and the slot time for a place with no score', () => {
    const [first, second, gone] = planPlaces(plan, {
      locations, scoreIndex, slotIndex, reachById, away: false,
    });
    expect(first.atLabel).toMatch(/^Leave by \d\d:\d\d$/);
    expect(first.leaveMs).toBeLessThan(first.eventMs);
    expect(second.atLabel).toBe('Sunrise 05:10');
    expect(second.leaveMs).toBeNull();
    expect(second.go.label).toBe('Directions');
    expect(gone).toStrictEqual({
      id: 9, location: null, go: null, eventMs: null, leaveMs: null, atLabel: null,
    });
  });

  it('writes a departure the evening before with its day, as the card does', () => {
    const [first] = planPlaces({ ...plan, locationIds: [1] }, {
      locations, scoreIndex, slotIndex, reachById: new Map([[1, { driveMinutes: 360, driveTo: null }]]), away: false,
    });
    expect(first.atLabel).toMatch(/^Leave by \d\d:\d\d \(Sat\)$/);
    expect(new Date(first.leaveMs).toISOString().slice(0, 10)).toBe('2026-05-09');
  });

  it('gives no departure where the minutes were not measured to the drive point', () => {
    const scored = buildScoreIndex([{
      locationId: 2, locationName: 'Invented Pool', date: '2026-05-10', targetType: 'SUNRISE', blueHourEnd: '2026-05-10T04:00:00',
    }]);
    const leaveMsWith = (entry) => planPlaces({ ...plan, locationIds: [2] }, {
      locations, scoreIndex: scored, slotIndex, reachById: new Map([[2, entry]]), away: false,
    })[0].leaveMs;
    // Measured to the drive point there is a departure, so the null below is the guard's doing.
    expect(leaveMsWith({ driveMinutes: 60, driveTo: 'Car Park' })).toEqual(expect.any(Number));
    expect(leaveMsWith({ driveMinutes: 60 })).toBeNull();
  });

  it('works with no roster at all', () => {
    const [first] = planPlaces({ ...plan, type: 'SUNSET' }, { scoreIndex: null, slotIndex: null, reachById: null, away: true });
    expect(first.go).toBeNull();
  });
});
