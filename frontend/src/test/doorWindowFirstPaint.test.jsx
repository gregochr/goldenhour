/**
 * Opening the map on another window never paints a window that is neither the old one nor the target. `App` moves
 * `date` in the same batch as the handoff, and the event used to follow one effect later, so the first paint was the
 * NEW date with the OLD event. The heat layer records what it is handed in a layout effect, so only COMMITTED renders
 * count.
 */
import './mapViewQuietMocks.jsx';
import { mountCorner, removeCorner } from './mapViewCornerMocks.js';
import './mapViewCameraMocks.jsx';
import React from 'react';
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import { act, render } from '@testing-library/react';

const committed = vi.hoisted(() => []);
vi.mock('../components/MapHeatLayer.jsx', async () => {
  const { useLayoutEffect } = await import('react');
  return {
    default: function CommittedPointsProbe({ points }) {
      useLayoutEffect(() => { committed.push(points.map((p) => p.name).join()); }, [points]);
      return null;
    },
  };
});
vi.mock('../components/map/MapLabels.jsx', () => ({ default: () => null }));
vi.mock('../components/map/MapCallout.jsx', () => ({ default: () => null }));
vi.mock('../components/map/MapPlacePanel.jsx', () => ({ default: () => null }));
vi.mock('../context/AuthContext.jsx', () => ({ useAuth: () => ({ role: 'PRO_USER' }) }));
vi.mock('../hooks/useIsMobile.js', () => ({ useIsMobile: () => false }));
vi.mock('../components/BottomSheet.jsx', () => ({ default: ({ children }) => <div>{children}</div> }));

import MapView from '../components/MapView.jsx';

const DAY_1 = '2026-01-15';
const DAY_2 = '2026-01-16';
const WINDOWS = [[DAY_1, 'SUNSET'], [DAY_2, 'SUNSET'], [DAY_2, 'SUNRISE']];

const solar = (date, hour) => ({ rating: 4, solarEventTime: `${date}T${hour}:00`, fierySkyPotential: 60 });
const NEAR = {
  id: 1, name: 'Near', lat: 55.61, lon: -1.71, regionName: 'North East', locationType: ['LANDSCAPE'],
  forecastsByDate: new Map([
    [DAY_1, { sunrise: solar(DAY_1, '08:12'), sunset: solar(DAY_1, '16:12') }],
    [DAY_2, { sunrise: solar(DAY_2, '08:11'), sunset: solar(DAY_2, '16:13') }],
  ]),
};
const spot = { id: 1, name: 'Near', lat: 55.61, lng: -1.71, regionName: 'North East', rid: 'North East', r: [4] };
/** One point per window, named after it, so what was painted can be read back. */
const pointsByKey = new Map(WINDOWS.map(([date, type]) => [
  `${date}:${type}`, [{ ...spot, name: `${date} ${type}`, sc: 4 }],
]));
const HEAT = {
  enabled: true, hasHome: false, spots: [spot], areaSpots: [spot], pointsByKey,
  windows: WINDOWS.map(([date, targetType]) => ({
    key: `${date}:${targetType}`, date, targetType, label: `${date} ${targetType}`, time: '16:12', bestRating: 4, conf: 1,
  })),
  areaBounds: [[54.3, -3.4], [55.7, -1.3]],
  catalogueBounds: [[53.9, -3.4], [55.7, -1.3]],
};

const view = (props) => (
  <MapView
    locations={[NEAR]}
    date={DAY_1}
    autoEventType="SUNSET"
    forecastDates={[DAY_1, DAY_2]}
    heat={HEAT}
    {...props}
  />
);

beforeEach(() => { localStorage.clear(); committed.length = 0; mountCorner(); });
afterEach(() => { removeCorner(); vi.clearAllMocks(); });

describe('MapView: a door onto another window', () => {
  it('commits the old window and then the target, never the new date with the old event', async () => {
    let result;
    await act(async () => { result = render(view({ planHandoff: null })); });
    expect(committed.at(-1)).toBe(`${DAY_1} SUNSET`);
    committed.length = 0;

    const door = { source: 'plan', date: DAY_2, eventType: 'SUNRISE', nonce: 1, region: null };
    await act(async () => { result.rerender(view({ date: DAY_2, planHandoff: door })); });

    expect(committed.length).toBeGreaterThan(0);
    expect(new Set(committed)).toEqual(new Set([`${DAY_2} SUNRISE`]));
  });
});
