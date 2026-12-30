import { describe, it, expect, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { usePlanDoor } from '../hooks/usePlanDoor.js';

/** A plan's "See on the map": the card left open by an earlier pick closes, or it would cover the places asked for. */
const open = async (handoff, isMobile = false) => {
  const setSelectedLocationName = vi.fn();
  const setMinStarsPersisted = vi.fn();
  const setMinStarsInMemory = vi.fn();
  const applyDoorFilterLens = vi.fn();
  const setFitBoundsTarget = vi.fn();
  renderHook(() => usePlanDoor({
    planHandoff: {
      nonce: 1, source: 'plan', date: '2026-05-10', eventType: 'SUNRISE', focusNames: ['Sample Tor'], ...handoff,
    },
    locations: [{ name: 'Sample Tor', lat: 1, lon: 2, enabled: true }],
    heat: null,
    filters: { setMinStarsPersisted, setMinStarsInMemory },
    selectedLocationName: 'Sample Tor',
    setSelectedLocationName,
    droppedSelectionRef: { current: null },
    mapPaneRef: { current: null },
    applyDoorFilterLens,
    setEventType: () => {},
    setLocalNightDate: () => {},
    setUserHasOverriddenEvent: () => {},
    resetToMyArea: () => {},
    dropRegionJumpInPlace: () => {},
    forgetReaderFit: () => {},
    setWarnFilter: () => {},
    setFitBoundsTarget,
    isMobile,
  }));
  await waitFor(() => expect(applyDoorFilterLens).toHaveBeenCalled());
  return { setSelectedLocationName, setMinStarsPersisted, setMinStarsInMemory, setFitBoundsTarget };
};

describe('usePlanDoor, a show-all door', () => {
  it('closes the open card and writes no saved floor', async () => {
    const calls = await open({ showAll: true, focusPoints: [[1, 2]] });
    expect(calls.setSelectedLocationName).toHaveBeenCalledWith(null);
    expect(calls.setMinStarsInMemory).toHaveBeenCalledWith(1);
    expect(calls.setMinStarsPersisted).not.toHaveBeenCalled();
  });

  it.each([['a phone', true], ['a desktop', false]])('clears the chrome on %s only if it is one', async (_, isMobile) => {
    const calls = await open({ showAll: true, focusPoints: [[1, 2]] }, isMobile);
    expect(calls.setFitBoundsTarget.mock.calls.at(-1)[0].clearChrome).toBe(isMobile);
  });

  it('leaves the card to another names door', async () => {
    const calls = await open({});
    expect(calls.setSelectedLocationName).not.toHaveBeenCalledWith(null);
  });
});
