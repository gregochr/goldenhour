import { describe, it, expect, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { usePlanDoor } from '../hooks/usePlanDoor.js';
import { homeAndPlacePadding } from '../components/map/camera/cameraGeometry.js';
import { sheetCover } from '../utils/placeSheet.js';
import { sheetShape } from '../utils/sheetShape.js';

/** A plan's "See on the map": the card left open by an earlier pick closes, or it would cover the places asked for. */
const open = async (handoff, isMobile = false, extra = {}) => {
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
    setSelectedLocationName,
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
    ...extra,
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

describe('usePlanDoor, a place beside home on a phone', () => {
  it('keeps clear of the sheet standing on the credit: the published --psh, not the resting constant', async () => {
    const pane = document.createElement('div');
    pane.className = 'wf-map-tab';
    pane.style.setProperty('--psh', '102px');
    const frame = document.createElement('div');
    frame.dataset.testid = 'map-container';
    Object.defineProperty(frame, 'offsetHeight', { value: 600 });
    pane.appendChild(frame);
    document.body.appendChild(pane);
    const calls = await open(
      { locationName: 'Sample Tor', frame: 'home-and-place' },
      true,
      { mapPaneRef: { current: pane }, homeCoords: { lat: 3, lon: 4 } },
    );
    const split = sheetShape(window.innerWidth, window.innerHeight) === 'split' ? window.innerHeight : 0;
    const fit = calls.setFitBoundsTarget.mock.calls.find(([target]) => target.points.length === 2)[0];
    expect(fit).toMatchObject(homeAndPlacePadding(true, sheetCover(600, 102, undefined, split), 600));
    expect(sheetCover(600, 102, undefined, split)).not.toBe(sheetCover(600, 74, undefined, split));
    pane.remove();
  });
});
