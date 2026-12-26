/**
 * The Map's drive-time filter under `driveLocked` (docs/engineering/pro-features-gate-plan.md §9 D1):
 * a LITE reader sees the segment greyed with a real `disabled` and a Pro pill, and the filter is
 * forced to "Any" where it is APPLIED, so a Plan handoff's limit (or any stale value) can never hide
 * a spot for them. The badge reads the effective value. Unlocked is unchanged.
 */
import React from 'react';
import {
  drive, mountCorner, removeCorner, mapLabelsCalls, drawnSpotCount, driveTabOf, makeLocations, heatProp, TODAY, NEAR_ID, FAR_HOME_ONLY_ID,
} from './mapViewDriveMocks.jsx';
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import {
  fireEvent, screen,
} from '@testing-library/react';

vi.mock('../components/map/MapLabels.jsx', async () => ({
  default: (await import('./mapViewDriveMocks.jsx')).SelectingLabels,
}));

import MapView from '../components/MapView.jsx';
import { reachLensStub } from './reachLensStub.js';

drive.role = 'LITE_USER';
const renderTab = driveTabOf(MapView);

const SPOTS = makeLocations().map((l) => ({
  id: l.id, name: l.name, lat: l.lat, lng: l.lon, regionName: l.regionName, rid: l.regionName,
}));
const REACH = new Map([
  [NEAR_ID, { driveMinutes: 20, distanceMiles: 5 }],
  [FAR_HOME_ONLY_ID, { driveMinutes: 100, distanceMiles: 40 }],
]);
const DOOR = {
  source: 'plan', eventType: 'SUNSET', date: TODAY, region: null,
  minRating: 3, limitMinutes: 45, locationName: null, nonce: 1,
};
const heat = () => ({ ...heatProp(undefined, SPOTS), areaSpots: SPOTS });

beforeEach(() => {
  localStorage.clear();
  mapLabelsCalls.length = 0;
  mountCorner();
});

afterEach(() => {
  localStorage.clear();
  removeCorner();
  vi.clearAllMocks();
});

describe('MapView — the drive-time filter for a locked reader', () => {
  it('draws the segment greyed, really disabled, with the Pro pill outside the grey', async () => {
    await renderTab({ driveLocked: true, reachById: REACH, heat: heat() });
    fireEvent.click(screen.getByTestId('wf-filters-chip'));

    const group = screen.getByTestId('drive-time-filter-group');
    expect(group).toHaveClass('wf-lens-locked');
    for (const value of [0, 45, 90, 150]) {
      expect(screen.getByTestId(`drive-time-filter-${value}`)).toBeDisabled();
    }
    const pill = screen.getByTestId('drive-time-filter-upsell');
    expect(pill).toHaveTextContent('Pro');
    expect(group.contains(pill)).toBe(false);
    // Effectively Any.
    expect(screen.getByTestId('drive-time-filter-0')).toHaveAttribute('aria-pressed', 'true');
  });

  it('a shared 45-minute tier does not hide spots, and the badge reads Any', async () => {
    await renderTab({
      driveLocked: true, reachById: REACH, heat: heat(), planHandoff: DOOR, reachLens: reachLensStub(45),
    });
    // 100 minutes is beyond the shared 45-minute tier, yet nothing is hidden.
    expect(drawnSpotCount()).toBe(2);
    expect(screen.getByTestId('wf-filters-chip')).toHaveTextContent(/^Filters(?! \()/);
  });

  it('an away origin with region-base minutes and a shared tier still hides nothing', async () => {
    const driveOverrideById = new Map([
      [NEAR_ID, { driveMinutes: 20, distanceMiles: null }],
      [FAR_HOME_ONLY_ID, { driveMinutes: 100, distanceMiles: null }],
    ]);
    const away = { id: 'lakes', name: 'Lake District', baseName: 'Keswick' };
    await renderTab({
      driveLocked: true, origin: away, planHandoff: DOOR, reachLens: reachLensStub(45),
      heat: { ...heatProp(driveOverrideById, SPOTS), areaSpots: SPOTS },
    });
    expect(drawnSpotCount()).toBe(2);
  });

  it('PRO (unlocked): the shared 45-minute tier narrows the map and counts as a filter', async () => {
    await renderTab({
      driveLocked: false, reachById: REACH, heat: heat(), planHandoff: DOOR, reachLens: reachLensStub(45),
    });
    expect(drawnSpotCount()).toBe(1);
    expect(screen.getByTestId('wf-filters-chip')).toHaveTextContent('Filters 1');
    fireEvent.click(screen.getByTestId('wf-filters-chip'));
    expect(screen.getByTestId('drive-time-filter-45')).not.toBeDisabled();
    expect(screen.queryByTestId('drive-time-filter-upsell')).toBeNull();
  });
});
