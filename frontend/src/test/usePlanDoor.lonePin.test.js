/**
 * A door whose only pin is one place (a sunrise or sunset with a single rated place) selects nothing, so it must not slam
 * the camera onto that pin. What breaks if these fail: the map opens zoomed hard on one spot with no word why, or on a
 * frame that does not hold it.
 */
import { describe, it, expect, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { usePlanDoor } from '../hooks/usePlanDoor.js';
import { HOME_AND_PLACE_MAX_ZOOM } from '../components/map/camera/cameraGeometry.js';

const NEAR = { name: 'Near', lat: 55, lng: -1.6 };
const FAR = { name: 'Far', lat: 57, lng: -5 };
const HEAT = {
  areaBounds: [[54, -2], [56, -1]], areaSpots: [NEAR], spots: [NEAR, FAR],
};
const HOME = { lat: 54.9, lon: -1.7 };

const open = async (handoff, { heat = HEAT, homeCoords = HOME, origin = null } = {}) => {
  const calls = {
    resetToMyArea: vi.fn(), fitToSpots: vi.fn(), setFitBoundsTarget: vi.fn(), applyDoorFilterLens: vi.fn(),
  };
  renderHook(() => usePlanDoor({
    planHandoff: {
      nonce: 1, source: 'plan', date: '2026-05-10', eventType: 'SUNSET', locationName: null, ...handoff,
    },
    locations: [],
    heat,
    origin,
    homeCoords,
    filters: { setMinStarsPersisted: () => {}, setMinStarsInMemory: () => {} },
    setSelectedLocationName: () => {},
    mapPaneRef: { current: null },
    setEventType: () => {},
    setLocalNightDate: () => {},
    setUserHasOverriddenEvent: () => {},
    dropRegionJumpInPlace: () => {},
    forgetReaderFit: () => {},
    setWarnFilter: () => {},
    isMobile: false,
    ...calls,
  }));
  await waitFor(() => expect(calls.applyDoorFilterLens).toHaveBeenCalled());
  return calls;
};

describe('usePlanDoor, a door with one pin and no place', () => {
  it('opens on the area\'s own frame where the pin is in the area', async () => {
    const calls = await open({ focusPoints: [[NEAR.lat, NEAR.lng]] });
    expect(calls.resetToMyArea).toHaveBeenCalledWith(false);
    expect(calls.setFitBoundsTarget).not.toHaveBeenCalled();
    expect(calls.fitToSpots).not.toHaveBeenCalled();
  });

  it('frames home and the pin, widening the scope, where the pin is outside the area', async () => {
    const calls = await open({ focusPoints: [[FAR.lat, FAR.lng]] });
    expect(calls.fitToSpots).toHaveBeenCalledWith(
      [{ lat: HOME.lat, lng: HOME.lon }, { lat: FAR.lat, lng: FAR.lng }], null, false, false,
    );
    expect(calls.setFitBoundsTarget).not.toHaveBeenCalled();
  });

  it.each([
    ['no home', { homeCoords: null }],
    ['an away origin', { origin: { baseName: 'Base' } }],
  ])('frames the whole catalogue for an outside pin with %s', async (_why, ctx) => {
    const calls = await open({ focusPoints: [[FAR.lat, FAR.lng]] }, ctx);
    expect(calls.fitToSpots).toHaveBeenCalledWith(HEAT.spots, null, false, false);
  });

  it('caps the zoom at a regional level where there is no area frame', async () => {
    const calls = await open({ focusPoints: [[NEAR.lat, NEAR.lng]] }, { heat: null });
    expect(calls.setFitBoundsTarget.mock.calls.at(-1)[0].maxZoom).toBe(HOME_AND_PLACE_MAX_ZOOM);
  });

  it('still fits two pins', async () => {
    const calls = await open({ focusPoints: [[NEAR.lat, NEAR.lng], [FAR.lat, FAR.lng]] });
    expect(calls.setFitBoundsTarget.mock.calls.at(-1)[0]).not.toHaveProperty('maxZoom');
    expect(calls.resetToMyArea).not.toHaveBeenCalled();
  });

  it('still fits a single pin a named lens asked for', async () => {
    const calls = await open({ focusPoints: [[NEAR.lat, NEAR.lng]], focusNames: [NEAR.name] });
    expect(calls.setFitBoundsTarget).toHaveBeenCalled();
    expect(calls.resetToMyArea).not.toHaveBeenCalled();
  });
});
