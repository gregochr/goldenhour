/**
 * The callout's straight-line miles are measured from home, so `MapView` hands none once the reader plans from a base
 * town (`planOrigin`'s rule), even though the home reach map still holds a figure for the place.
 */
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { act, render } from '@testing-library/react';
import { mapViewState } from './mapViewMocks.jsx';

const panel = vi.hoisted(() => ({ last: null }));
vi.mock('../components/map/MapPlacePanel.jsx', () => ({
  default: (props) => { panel.last = props; return null; },
}));

import MapView from '../components/MapView.jsx';

const TODAY = '2026-01-15';
const LOCATIONS = [{
  id: 1,
  name: 'Near',
  lat: 55.6,
  lon: -1.7,
  regionName: 'North East',
  locationType: ['LANDSCAPE'],
  forecastsByDate: new Map([[TODAY, { sunset: { rating: 5, solarEventTime: `${TODAY}T16:12:00` } }]]),
}];
const HOME = new Map([[1, { driveMinutes: 90, distanceMiles: 55 }]]);
const BASE = new Map([[1, { driveMinutes: 40, distanceMiles: null }]]);
const ORIGIN = { id: 7, name: 'North East', baseName: 'Alnwick' };
const HEAT = {
  enabled: true,
  hasHome: true,
  spots: [],
  areaSpots: [],
  pointsByKey: new Map(),
  windows: [{
    key: `${TODAY}:SUNSET`, date: TODAY, targetType: 'SUNSET', label: 'Tonight sunset', time: '16:12', bestRating: 5, conf: 1,
  }],
  areaBounds: [[54.3, -3.4], [55.7, -1.3]],
  catalogueBounds: [[54.3, -3.4], [55.7, -1.3]],
};

/** Mounts the map with the place already chosen, as a map door does. */
async function showPlace(heat, origin = null) {
  mapViewState.role = 'PRO_USER';
  panel.last = null;
  await act(async () => {
    render(
      <MapView
        locations={LOCATIONS}
        date={TODAY}
        autoEventType="SUNSET"
        forecastDates={[TODAY]}
        heat={heat}
        origin={origin}
        reachById={HOME}
        planHandoff={{
          source: 'map', eventType: 'SUNSET', date: TODAY, locationName: 'Near', nonce: 1,
        }}
      />,
    );
  });
}

describe('MapView — the callout\'s miles', () => {
  it('are the home map\'s at home', async () => {
    await showPlace(HEAT);

    expect(panel.last.distanceMiles).toBe(55);
  });

  it('are none away from home, although the home map measured them', async () => {
    await showPlace({ ...HEAT, driveOverrideById: BASE }, ORIGIN);

    expect(panel.last.driveMinutes).toBe(40);
    expect(panel.last.distanceMiles).toBeNull();
  });
});
