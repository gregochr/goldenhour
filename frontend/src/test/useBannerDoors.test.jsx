import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useBannerDoors } from '../hooks/useBannerDoors.js';

/**
 * The aurora banner's two doors and Operations' route, on their own (shell-app-split-plan.md, step A8). The dialog
 * history's settle is held by hand so the order of a close and the hash that follows it can be seen; the route's own
 * hook is real, against jsdom's address.
 */

const mockHistory = vi.hoisted(() => ({ whenSettled: null }));
vi.mock('../utils/dialogHistory.js', async (importOriginal) => ({
  ...await importOriginal(),
  whenSettled: (...args) => mockHistory.whenSettled(...args),
}));

const NIGHT = '2026-08-13';
/** The trigger the banner builds for that night, before the Plan's lens is added. */
const aurora = (lens) => ({ kind: 'aurora', date: NIGHT, ...lens });

let openMapTabFromPlan;
let order;
let closer;
let doors;

const defaults = () => ({
  isAdmin: true,
  mapViewOpen: false,
  closeShellDialogs: { current: closer },
  mapViewDoors: { current: doors },
  auroraNightStr: NIGHT,
  openMapTabFromPlan,
});
const render = (over = {}) => renderHook((props) => useBannerDoors(props), {
  initialProps: { ...defaults(), ...over },
});
/** Presses the banner's Map door on a fresh render with `over` as its inputs and `lens` as the Plan's lens. */
const pressDoor = (over = {}, lens = undefined) => {
  const view = render(over);
  act(() => { view.result.current.handleAuroraViewOnMap(lens); });
  return view;
};
/** Runs an async handler of the latest render, letting the settle resolve on the way. */
const run = (view, name, ...args) => act(async () => {
  const pending = view.result.current[name](...args);
  await vi.advanceTimersByTimeAsync(1);
  await pending;
});

describe('useBannerDoors', () => {
  beforeEach(() => {
    order = [];
    closer = vi.fn(() => order.push('closeDialogs'));
    doors = { open: vi.fn(() => order.push('open')), close: vi.fn(() => order.push('closeView')) };
    openMapTabFromPlan = vi.fn(() => order.push('door'));
    mockHistory.whenSettled = vi.fn(() => {
      order.push('settle');
      return Promise.resolve();
    });
    window.history.replaceState(null, '', '/');
    vi.useFakeTimers({ toFake: ['setTimeout'] });
  });

  afterEach(() => {
    vi.useRealTimers();
    act(() => { window.history.replaceState(null, '', '/'); });
  });

  describe('Operations\' route', () => {
    it('is closed on the bare address', () => {
      expect(render().result.current.operations.isOpen).toBe(false);
    });

    it('is open for an admin on a #manage address', () => {
      window.history.replaceState(null, '', '/#manage/runs');

      expect(render().result.current.operations.isOpen).toBe(true);
    });

    it('is closed for a reader who is not an admin', () => {
      window.history.replaceState(null, '', '/#manage/runs');

      expect(render({ isAdmin: false }).result.current.operations.isOpen).toBe(false);
    });

    it('clears a #manage address for a reader who is not an admin', () => {
      window.history.replaceState(null, '', '/#manage/runs');
      render({ isAdmin: false });

      expect(window.location.hash).toBe('');
    });

    it('opens on its landing for an admin', () => {
      const view = render();
      act(() => { view.result.current.operations.open(); });

      expect(window.location.hash).toBe('#manage/runs');
    });

    it('opens nothing for a reader who is not an admin', () => {
      const view = render({ isAdmin: false });
      act(() => { view.result.current.operations.open(); });

      expect(window.location.hash).toBe('');
    });
  });

  describe('handleAuroraViewOnMap with the map view closed', () => {
    it('hands the door the night\'s trigger with no lens by default', () => {
      pressDoor();

      expect(openMapTabFromPlan.mock.calls).toEqual([[aurora({ minRating: null, limitMinutes: null })]]);
    });

    it('hands the door the Plan\'s lens', () => {
      pressDoor({}, { minRating: 4, limitMinutes: 90 });

      expect(openMapTabFromPlan.mock.calls).toEqual([[aurora({ minRating: 4, limitMinutes: 90 })]]);
    });

    it('names the night the banner was given', () => {
      pressDoor({ auroraNightStr: '2026-08-14' });

      expect(openMapTabFromPlan.mock.calls[0][0].date).toBe('2026-08-14');
    });

    it('hands the door over before asking the shell to show the view', () => {
      pressDoor();

      expect(order).toEqual(['door', 'open']);
    });

    it('opens the view with an empty request', () => {
      pressDoor();

      expect(doors.open.mock.calls).toEqual([[{}]]);
    });

    it('leaves the shell\'s dialogs alone', () => {
      pressDoor();

      expect(closer).toHaveBeenCalledTimes(0);
    });

  });

  describe('handleAuroraViewOnMap with a shell that has registered nothing', () => {
    it.each([
      ['no openers, the view closed', { mapViewDoors: { current: null } }],
      ['no closer, the view open', { mapViewOpen: true, closeShellDialogs: { current: null } }],
    ])('does not fail with %s', (_name, over) => {
      expect(() => pressDoor(over)).not.toThrow();
    });
  });

  describe('handleAuroraViewOnMap with the map view open', () => {
    it('closes the shell\'s dialogs before the door', () => {
      pressDoor({ mapViewOpen: true });

      expect(order).toEqual(['closeDialogs', 'door']);
    });

    it('hands the door the trigger marked in place', () => {
      pressDoor({ mapViewOpen: true }, { minRating: 4, limitMinutes: 90 });

      expect(openMapTabFromPlan.mock.calls).toEqual([[aurora({ minRating: 4, limitMinutes: 90, inPlace: true })]]);
    });

    it('does not ask the shell to show a view that is open', () => {
      pressDoor({ mapViewOpen: true });

      expect(doors.open).toHaveBeenCalledTimes(0);
    });
  });

  describe('openOperations with the map view closed', () => {
    it('closes the shell\'s dialogs once', async () => {
      const view = render();
      await run(view, 'openOperations');

      expect(closer).toHaveBeenCalledTimes(1);
    });

    it('opens Operations on Start a run', async () => {
      const view = render();
      await run(view, 'openOperations');

      expect(window.location.hash).toBe('#manage/runs/start');
    });

    it('writes the address without waiting', () => {
      const view = render();
      act(() => { view.result.current.openOperations(); });

      expect(window.location.hash).toBe('#manage/runs/start');
    });

    it('does not close the view', async () => {
      const view = render();
      await run(view, 'openOperations');

      expect(doors.close).toHaveBeenCalledTimes(0);
    });

    it('does not wait for the history', async () => {
      const view = render();
      await run(view, 'openOperations');

      expect(mockHistory.whenSettled).toHaveBeenCalledTimes(0);
    });

    it('opens nothing for a reader who is not an admin', async () => {
      const view = render({ isAdmin: false });
      await run(view, 'openOperations');

      expect(window.location.hash).toBe('');
    });

  });

  describe('openOperations with a shell that has registered nothing', () => {
    it.each([
      ['no closer, the view closed', { closeShellDialogs: { current: null } }],
      ['no openers, the view open', { mapViewOpen: true, mapViewDoors: { current: null } }],
    ])('still opens Operations with %s', async (_name, over) => {
      await run(render(over), 'openOperations');

      expect(window.location.hash).toBe('#manage/runs/start');
    });
  });

  describe('openOperations with the map view open', () => {
    it('closes the shell\'s dialogs, then the view, then waits for the history, in that order', async () => {
      const view = render({ mapViewOpen: true });
      await run(view, 'openOperations');

      expect(order).toEqual(['closeDialogs', 'closeView', 'settle']);
    });

    it('closes the view without restoring focus', async () => {
      const view = render({ mapViewOpen: true });
      await run(view, 'openOperations');

      expect(doors.close.mock.calls).toEqual([[{ restoreFocus: false }]]);
    });

    it('does not ask the history before a tick has passed', async () => {
      const view = render({ mapViewOpen: true });
      let pending;
      act(() => { pending = view.result.current.openOperations(); });
      const before = mockHistory.whenSettled.mock.calls.length;
      await act(async () => { await vi.advanceTimersByTimeAsync(1); await pending; });

      expect([before, mockHistory.whenSettled.mock.calls.length]).toEqual([0, 1]);
    });

    it('writes the address only once the history has settled', async () => {
      let settle;
      mockHistory.whenSettled = vi.fn(() => new Promise((resolve) => { settle = resolve; }));
      const view = render({ mapViewOpen: true });
      let pending;
      act(() => { pending = view.result.current.openOperations(); });
      await act(async () => { await vi.advanceTimersByTimeAsync(10); });
      const before = window.location.hash;
      await act(async () => { settle(); await pending; });

      expect([before, window.location.hash]).toEqual(['', '#manage/runs/start']);
    });
  });

  describe('identity', () => {
    it('re-creates handleAuroraViewOnMap on every render', () => {
      const view = render();
      const before = view.result.current.handleAuroraViewOnMap;
      view.rerender(defaults());

      expect(view.result.current.handleAuroraViewOnMap).not.toBe(before);
    });

    it('re-creates openOperations on every render', () => {
      const view = render();
      const before = view.result.current.openOperations;
      view.rerender(defaults());

      expect(view.result.current.openOperations).not.toBe(before);
    });

    it('reads the map view\'s state at the render the handler came from', () => {
      const view = render();
      const closed = view.result.current.handleAuroraViewOnMap;
      view.rerender({ ...defaults(), mapViewOpen: true });
      act(() => { closed(); });

      expect(openMapTabFromPlan.mock.calls[0][0].inPlace).toBe(undefined);
    });
  });
});
