import {
  describe, it, expect, vi,
} from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useMapHandoffs } from '../hooks/useMapHandoffs.js';
import { planMapHandoff } from '../utils/mapHandoff.js';
import { openMapDoor } from '../utils/mapDoors.js';
import { doorFromRequest } from '../utils/mapOpenRequest.js';
import { doorLensPlan, showsAllNamed } from '../utils/mapDoorPlans.js';
import { showAllFrame } from '../components/map/camera/cameraGeometry.js';

/** A door whose named places must all be seen (a plan's "See on the map"): no lens carried, filters stood aside. */
const request = {
  win: { date: '2026-05-10', eventType: 'SUNRISE' },
  focus: {
    kind: 'names', showAll: true, focusNames: ['Sample Tor', 'Invented Pool'], focusPoints: [[1, 2], [3, 4]],
  },
};

describe('a show-all door', () => {
  const door = doorFromRequest(request, []);

  it('carries the names, the points and the mark into the handoff, and none of the page\'s lens', () => {
    const onOpenMapTab = vi.fn();
    openMapDoor({
      openSheetLayer: () => {}, onOpenMapTab, ratingLens: { minRating: 4 }, reachLens: { tier: { limitMinutes: 45 } }, door,
    });
    const sent = onOpenMapTab.mock.calls[0][0];
    expect(sent).toMatchObject({ showAll: true, minRating: null, limitMinutes: null });
    expect(planMapHandoff(sent)).toMatchObject({
      showAll: true, focusNames: ['Sample Tor', 'Invented Pool'], focusPoints: [[1, 2], [3, 4]],
    });
  });

  it('leaves an ordinary names door as it was', () => {
    const plain = doorFromRequest({ ...request, focus: { kind: 'names', focusNames: ['Sample Tor'] } }, []);
    expect(plain).not.toHaveProperty('showAll');
    expect(planMapHandoff(plain)).not.toHaveProperty('showAll');
  });

  it('empties the subject chips and dark sky, remembering both for the lens\'s clear', () => {
    const base = { types: new Set(['SEASCAPE']), dark: true };
    expect(doorLensPlan(door, base)).toStrictEqual({
      types: new Set(), dark: false, applied: { active: true, before: base, doorTypes: new Set(), doorDark: true },
    });
  });

  it('stands the drive tier aside only while its own names are the lens', () => {
    expect(showsAllNamed(door, new Set(['Invented Pool', 'Sample Tor']))).toBe(true);
    expect(showsAllNamed(door, new Set(['Sample Tor']))).toBe(false);
    expect(showsAllNamed(door, new Set(['Sample Tor', 'Other']))).toBe(false);
    expect(showsAllNamed(door, null)).toBe(false);
    expect(showsAllNamed(null, new Set(['Sample Tor']))).toBe(false);
  });

  it('frames a short map with insets that leave it room, and a tall one clear of its controls', () => {
    expect(showAllFrame(false, 140)).toMatchObject({ paddingTopLeft: [80, 28], paddingBottomRight: [80, 28] });
    expect(showAllFrame(true, 330)).toMatchObject({ paddingTopLeft: [56, 66], paddingBottomRight: [56, 99] });
    expect(showAllFrame(true, 0)).toMatchObject({ paddingTopLeft: [56, 70], paddingBottomRight: [56, 110] });
    expect(showAllFrame(false, 700)).toMatchObject({ paddingTopLeft: [80, 70], paddingBottomRight: [80, 60] });
  });

  it('is taken whole over the open map, where another door only moves the window', () => {
    const { result } = renderHook(() => useMapHandoffs({
      rewind: null, selectDate: () => {}, visibleLocations: [], briefingScores: new Map(),
      todayStr: '2026-05-09', tomorrowStr: '2026-05-10',
    }));
    act(() => result.current.openMapTabFromPlan({ ...door, inPlace: true }));
    expect(result.current.mapTabHandoff).toMatchObject({ source: 'plan', showAll: true });
    act(() => result.current.openMapTabFromPlan({ ...door, showAll: undefined, inPlace: true }));
    expect(result.current.mapTabHandoff).toMatchObject({ source: 'map' });
    expect(result.current.mapTabHandoff).not.toHaveProperty('focusNames');
  });
});
