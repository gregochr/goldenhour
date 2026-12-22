import { describe, it, expect, vi, beforeEach } from 'vitest';
import { nextPressOrder, pressOrderOf } from '../utils/pressOrder.js';
import { act, renderHook } from '@testing-library/react';
import { useMapHandoffs } from '../hooks/useMapHandoffs.js';

/**
 * The Map handoffs, on their own (shell-app-split-plan.md, step A8): the three channels, the one nonce they share and
 * the three handlers that write them. `doorFromTrigger` is wrapped in a spy so the context a trigger is resolved
 * against can be read; the rest is real.
 */

const mockDoor = vi.hoisted(() => ({ doorFromTrigger: null }));
vi.mock('../utils/mapDoor.js', async (importOriginal) => {
  const actual = await importOriginal();
  mockDoor.doorFromTrigger = vi.fn(actual.doorFromTrigger);
  return { ...actual, doorFromTrigger: mockDoor.doorFromTrigger };
});

const BAMBURGH = {
  name: 'Bamburgh', regionName: 'Northumberland', lat: 55.608, lon: -1.719, enabled: true, forecastsByDate: new Map(),
};
const LOCATIONS = [BAMBURGH];
const SCORES = new Map([['Bamburgh|2026-08-15|SUNSET', { rating: 4 }]]);
const SELECT_DATE = vi.fn();
const FOCUS = { date: '2026-08-15', eventType: 'SUNSET' };
const PLAN_DOOR = {
  locationName: 'Bamburgh', limitMinutes: 90, minRating: 4, region: 'Northumberland', targetType: 'SUNSET',
  date: '2026-08-15',
};
const SPOT = {
  name: 'Bamburgh', id: 7, regionName: 'Northumberland', date: '2026-08-14', inPlan: true, targetType: 'SUNSET',
};
const PICK = { kind: 'location', id: 7, name: 'Bamburgh' };
const LOCATION_TRIGGER = { kind: 'location', locationName: 'Bamburgh', date: '2026-08-15', eventType: 'SUNSET' };
const OUTLIERS = new Set(['Bamburgh|2026-08-15|SUNSET']);
const TRIGGER = { ...LOCATION_TRIGGER, outlierKeys: OUTLIERS };

const defaults = () => ({
  rewind: null, selectDate: SELECT_DATE, visibleLocations: LOCATIONS, briefingScores: SCORES,
  todayStr: '2026-08-14', tomorrowStr: '2026-08-15',
});
const render = (over = {}) => renderHook((props) => useMapHandoffs(props), { initialProps: { ...defaults(), ...over } });
/** The context a `location` trigger was resolved against, from a fresh render. */
const resolvedContext = () => {
  call(render(), 'openMapTabFromPlan', TRIGGER);
  return mockDoor.doorFromTrigger.mock.calls[0][1];
};
/** Calls a handler of the latest render inside `act`. */
const call = (view, name, ...args) => act(() => { view.result.current[name](...args); });

describe('useMapHandoffs', () => {
  beforeEach(() => {
    SELECT_DATE.mockClear();
    mockDoor.doorFromTrigger.mockClear();
  });

  describe('the channels at rest', () => {
    it('starts the map handoff empty', () => {
      expect(render().result.current.mapTabHandoff).toBe(null);
    });

    it('starts the sheet request empty', () => {
      expect(render().result.current.locationSheetHandoff).toBe(null);
    });

    it('starts Find\'s pick empty', () => {
      expect(render().result.current.mapFindPick).toBe(null);
    });

    it('starts Find closed', () => {
      expect(render().result.current.mapFindOpen).toBe(false);
    });
  });

  describe('the rewind seed', () => {
    it('seeds the map handoff with the rewind\'s window as a map-sourced handoff', () => {
      expect(render({ rewind: { focus: FOCUS } }).result.current.mapTabHandoff).toEqual({
        source: 'map', eventType: 'SUNSET', date: '2026-08-15', locationName: null, nonce: -1,
      });
    });

    it('seeds nothing for a rewind with no focus', () => {
      expect(render({ rewind: { focus: null } }).result.current.mapTabHandoff).toBe(null);
    });

    it('is read once per mount, not again when the rewind changes', () => {
      const view = render({ rewind: { focus: FOCUS } });
      view.rerender({ ...defaults(), rewind: { focus: { date: '2026-08-16', eventType: 'SUNRISE' } } });

      expect(view.result.current.mapTabHandoff.date).toBe('2026-08-15');
    });

    it('leaves the first live door with nonce 0 after the seed', () => {
      const view = render({ rewind: { focus: FOCUS } });
      call(view, 'openMapTabFromPlan', PLAN_DOOR);

      expect(view.result.current.mapTabHandoff.nonce).toBe(0);
    });
  });

  describe('openMapTabFromPlan', () => {
    it('hands the map the plan payload for a plain door', () => {
      const view = render();
      call(view, 'openMapTabFromPlan', PLAN_DOOR);

      expect(view.result.current.mapTabHandoff).toEqual({
        source: 'plan', eventType: 'SUNSET', date: '2026-08-15', region: 'Northumberland', minRating: 4,
        limitMinutes: 90, locationName: 'Bamburgh', nonce: 0,
      });
    });

    it('hands the map a map-sourced payload for an in-place door', () => {
      const view = render();
      call(view, 'openMapTabFromPlan', { ...PLAN_DOOR, inPlace: true });

      expect(view.result.current.mapTabHandoff).toEqual({
        source: 'map', eventType: 'SUNSET', date: '2026-08-15', locationName: 'Bamburgh', nonce: 0,
      });
    });

    it('selects the door\'s date with no flags for a solar door', () => {
      call(render(), 'openMapTabFromPlan', PLAN_DOOR);

      expect(SELECT_DATE.mock.calls).toEqual([['2026-08-15']]);
    });

    it('selects the door\'s date as a night for a night door', () => {
      call(render(), 'openMapTabFromPlan', {
        date: '2026-08-13', targetType: 'AURORA', night: { kind: 'aurora', date: '2026-08-13' },
      });

      expect(SELECT_DATE.mock.calls).toEqual([['2026-08-13', { isNight: true }]]);
    });

    it('selects the door\'s date for an in-place door too', () => {
      call(render(), 'openMapTabFromPlan', { ...PLAN_DOOR, inPlace: true });

      expect(SELECT_DATE.mock.calls).toEqual([['2026-08-15']]);
    });

    it('resolves a trigger against the visible locations', () => {
      expect(resolvedContext().locations).toBe(LOCATIONS);
    });

    it('resolves a trigger against the lifted scores', () => {
      expect(resolvedContext().briefingScores).toBe(SCORES);
    });

    it('resolves a trigger against the UK today', () => {
      expect(resolvedContext().todayStr).toBe('2026-08-14');
    });

    it('resolves a trigger against the UK tomorrow', () => {
      expect(resolvedContext().tomorrowStr).toBe('2026-08-15');
    });

    it('resolves a trigger against the outlier marks it carries', () => {
      expect(resolvedContext().outlierKeys).toBe(OUTLIERS);
    });

    it('hands the map the door a trigger resolves to', () => {
      const view = render();
      call(view, 'openMapTabFromPlan', TRIGGER);

      expect(view.result.current.mapTabHandoff).toEqual({
        source: 'plan', eventType: 'SUNSET', date: '2026-08-15', region: null, minRating: null,
        limitMinutes: null, locationName: 'Bamburgh', nonce: 0,
      });
    });

    it('does not resolve a plain door as a trigger', () => {
      call(render(), 'openMapTabFromPlan', PLAN_DOOR);

      expect(mockDoor.doorFromTrigger).toHaveBeenCalledTimes(0);
    });

    it('does not touch the sheet request', () => {
      const view = render();
      call(view, 'openMapTabFromPlan', PLAN_DOOR);

      expect(view.result.current.locationSheetHandoff).toBe(null);
    });
  });

  describe('openLocationSheet', () => {
    it('hands the shell the spot with the first nonce', () => {
      const view = render();
      call(view, 'openLocationSheet', SPOT);

      expect(view.result.current.locationSheetHandoff).toEqual({ ...SPOT, nonce: 0 });
    });

    it('does not touch the map handoff', () => {
      const view = render();
      call(view, 'openLocationSheet', SPOT);

      expect(view.result.current.mapTabHandoff).toBe(null);
    });
  });

  describe('openFindOnMap', () => {
    it('hands the map the pick with the first nonce', () => {
      const view = render();
      call(view, 'openFindOnMap', PICK);

      expect(view.result.current.mapFindPick).toEqual({ ...PICK, nonce: 0 });
    });

    it('does not touch the map handoff', () => {
      const view = render();
      call(view, 'openFindOnMap', PICK);

      expect(view.result.current.mapTabHandoff).toBe(null);
    });

    it('opens Find through its setter', () => {
      const view = render();
      call(view, 'setMapFindOpen', true);

      expect(view.result.current.mapFindOpen).toBe(true);
    });

    it('closes Find through its setter', () => {
      const view = render();
      call(view, 'setMapFindOpen', true);
      call(view, 'setMapFindOpen', false);

      expect(view.result.current.mapFindOpen).toBe(false);
    });
  });

  describe('the nonce the three channels share', () => {
    it('numbers two doors in a row 0 and 1', () => {
      const view = render();
      call(view, 'openMapTabFromPlan', PLAN_DOOR);
      const first = view.result.current.mapTabHandoff.nonce;
      call(view, 'openMapTabFromPlan', PLAN_DOOR);

      expect([first, view.result.current.mapTabHandoff.nonce]).toEqual([0, 1]);
    });

    const DOOR = (view) => call(view, 'openMapTabFromPlan', PLAN_DOOR);
    const IN_PLACE = (view) => call(view, 'openMapTabFromPlan', { ...PLAN_DOOR, inPlace: true });
    const PICK_IT = (view) => call(view, 'openFindOnMap', PICK);
    const SHEET = (view) => call(view, 'openLocationSheet', SPOT);

    it.each([
      ['a pick after a door', [DOOR], PICK_IT, (r) => r.mapFindPick.nonce, 1],
      ['a pick after an in-place door', [IN_PLACE], PICK_IT, (r) => r.mapFindPick.nonce, 1],
      ['a sheet request after a pick', [DOOR, PICK_IT], SHEET, (r) => r.locationSheetHandoff.nonce, 2],
      ['an in-place door after a sheet request', [SHEET], IN_PLACE, (r) => r.mapTabHandoff.nonce, 1],
    ])('numbers %s from the one counter', (_name, before, last, read, expected) => {
      const view = render();
      before.forEach((step) => step(view));
      last(view);

      expect(read(view.result.current)).toBe(expected);
    });

    it('keeps counting across a re-render', () => {
      const view = render();
      call(view, 'openMapTabFromPlan', PLAN_DOOR);
      view.rerender(defaults());
      call(view, 'openFindOnMap', PICK);

      expect(view.result.current.mapFindPick.nonce).toBe(1);
    });

    it('leaves an earlier channel\'s nonce as it was', () => {
      const view = render();
      call(view, 'openFindOnMap', PICK);
      call(view, 'openLocationSheet', SPOT);

      expect(view.result.current.mapFindPick.nonce).toBe(0);
    });
  });

  describe('identity', () => {
    it('re-creates openMapTabFromPlan on every render', () => {
      const view = render();
      const before = view.result.current.openMapTabFromPlan;
      view.rerender(defaults());

      expect(view.result.current.openMapTabFromPlan).not.toBe(before);
    });

    it('re-creates openLocationSheet on every render', () => {
      const view = render();
      const before = view.result.current.openLocationSheet;
      view.rerender(defaults());

      expect(view.result.current.openLocationSheet).not.toBe(before);
    });

    it('re-creates openFindOnMap on every render', () => {
      const view = render();
      const before = view.result.current.openFindOnMap;
      view.rerender(defaults());

      expect(view.result.current.openFindOnMap).not.toBe(before);
    });

    it('keeps Find\'s setter the same across renders', () => {
      const view = render();
      const before = view.result.current.setMapFindOpen;
      view.rerender(defaults());

      expect(view.result.current.setMapFindOpen).toBe(before);
    });

    it('reads the latest inputs in the handler of the latest render', () => {
      const later = vi.fn();
      const view = render();
      view.rerender({ ...defaults(), selectDate: later });
      call(view, 'openMapTabFromPlan', PLAN_DOOR);

      expect([SELECT_DATE.mock.calls.length, later.mock.calls.length]).toEqual([0, 1]);
    });
  });

  describe('the press a door was made with', () => {
    it('is recorded for a door from the screen and one pressed on the map, in the order pressed, and not for the seed', () => {
      expect(pressOrderOf(render({ rewind: { focus: FOCUS } }).result.current.mapTabHandoff)).toBe(0);
      const view = render();
      const before = nextPressOrder();
      call(view, 'openMapTabFromPlan', PLAN_DOOR);
      const fromScreen = pressOrderOf(view.result.current.mapTabHandoff);
      call(view, 'openMapTabFromPlan', { ...PLAN_DOOR, inPlace: true });
      const onMap = pressOrderOf(view.result.current.mapTabHandoff);

      expect(fromScreen).toBeGreaterThan(before);
      expect(onMap).toBeGreaterThan(fromScreen);
    });
  });
});
