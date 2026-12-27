import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import useFirstDrawHold, { FIRST_DRAW_CAP_MS } from '../hooks/useFirstDrawHold.js';
import { FavouritesContext } from '../context/FavouritesContext.jsx';
import { favouritesValue } from './favouritesKit.jsx';

const warnings = vi.hoisted(() => ({ pending: false }));
const pending = vi.hoisted(() => ({ trips: 'off', aurora: false }));
vi.mock('../context/TripPlanContext.jsx', () => ({ useTripPlans: () => ({ status: pending.trips }) }));
vi.mock('../hooks/useAuroraStatus.js', () => ({ useAuroraStatus: () => ({ loading: pending.aurora }) }));
vi.mock('../context/WarningsContext.jsx', () => ({ useWarnings: () => ({ pending: warnings.pending }) }));

let favouritesStatus;
const wrapper = ({ children }) => (
  <FavouritesContext.Provider value={favouritesValue({ status: favouritesStatus })}>{children}</FavouritesContext.Provider>
);

const hold = (ready = true, settingsPending = false) => renderHook(
  (p) => useFirstDrawHold(p.ready, p.settingsPending),
  { initialProps: { ready, settingsPending }, wrapper },
);

beforeEach(() => {
  vi.useFakeTimers();
  warnings.pending = false;
  pending.trips = 'off';
  pending.aurora = false;
  favouritesStatus = 'ready';
});

afterEach(() => { vi.useRealTimers(); });

describe('useFirstDrawHold', () => {
  it('draws at once when nothing is outstanding', () => {
    expect(hold().result.current).toBe(false);
  });

  it.each([
    ['the warnings', () => { warnings.pending = true; }, () => { warnings.pending = false; }, false],
    ['the favourites', () => { favouritesStatus = 'loading'; }, () => { favouritesStatus = 'error'; }, false],
    ['the settings', () => {}, () => {}, true],
  ])('holds for %s until they answer or fail', (_, start, settle, settingsPending) => {
    start();
    const { result, rerender } = hold(true, settingsPending);
    expect(result.current).toBe(true);

    settle();
    rerender({ ready: true, settingsPending: false });

    expect(result.current).toBe(false);
  });

  it('gives up at the cap, counted from when the briefing is ready', () => {
    warnings.pending = true;
    const { result, rerender } = hold(false);
    act(() => { vi.advanceTimersByTime(FIRST_DRAW_CAP_MS * 3); });

    rerender({ ready: true, settingsPending: false });
    act(() => { vi.advanceTimersByTime(FIRST_DRAW_CAP_MS - 1); });
    expect(result.current).toBe(true);

    act(() => { vi.advanceTimersByTime(1); });
    expect(result.current).toBe(false);
  });

  it('leaves no timer behind when the screen goes during the hold', () => {
    warnings.pending = true;
    const { unmount } = hold();
    expect(vi.getTimerCount()).toBe(1);

    unmount();

    expect(vi.getTimerCount()).toBe(0);
  });

  it('never holds again once released, however late a later request is', () => {
    const { result, rerender } = hold();

    warnings.pending = true;
    favouritesStatus = 'loading';
    rerender({ ready: true, settingsPending: true });

    expect(result.current).toBe(false);
  });
});

describe('useFirstDrawHold, for the trip plans and the aurora status', () => {
  it.each([
    ['the trip plans', () => { pending.trips = 'loading'; }, () => { pending.trips = 'error'; }],
    ['the aurora status', () => { pending.aurora = true; }, () => { pending.aurora = false; }],
  ])('holds for %s until they answer or fail', (_, start, settle) => {
    start();
    const { result, rerender } = hold();
    expect(result.current).toBe(true);

    settle();
    rerender({ ready: true, settingsPending: false });

    expect(result.current).toBe(false);
  });
});
