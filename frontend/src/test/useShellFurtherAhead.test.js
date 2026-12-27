import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import useShellFurtherAhead from '../hooks/useShellFurtherAhead.js';
import useFurtherAheadFeed from '../hooks/useFurtherAheadFeed.js';

const calls = vi.hoisted(() => []);
const favourites = vi.hoisted(() => ({ status: 'ready' }));
vi.mock('../context/FavouritesContext.jsx', () => ({ useFavourites: () => favourites }));
vi.mock('../hooks/useFurtherAheadFeed.js', () => ({ default: vi.fn(() => ({ watchingCount: 2 })) }));
vi.mock('../hooks/useFurtherAheadShellState.js', () => ({
  default: () => ({
    comingUpFocus: 'focus',
    scrollToThisWeek: () => calls.push('scroll'),
    requestFurtherAheadFocus: () => calls.push('focus'),
  }),
}));

const setSeen = vi.fn();
const run = () => renderHook(() => useShellFurtherAhead({
  todayStr: '2026-12-24',
  comingUpLastSeenDate: '2026-12-20',
  setComingUpLastSeenAt: setSeen,
  closeShellLayers: () => calls.push('close'),
})).result.current;

beforeEach(() => {
  calls.length = 0;
  vi.clearAllMocks();
});

describe('useShellFurtherAhead', () => {
  it('reads the feed with the day, the reader\'s seen mark and their favourites', () => {
    const state = run();
    expect(useFurtherAheadFeed).toHaveBeenCalledWith({
      todayStr: '2026-12-24',
      comingUpLastSeenDate: '2026-12-20',
      setComingUpLastSeenAt: setSeen,
      favouritesState: favourites,
    });
    expect(state).toMatchObject({ favouritesState: favourites, watchingCount: 2, comingUpFocus: 'focus' });
  });

  it('goes to the plan by closing the layers and then scrolling', () => {
    run().goToPlan('2026-12-26');
    expect(calls).toStrictEqual(['close', 'scroll']);
  });

  it('opens Further ahead by storing the focus request and then closing the layers', () => {
    run().openFurtherAhead();
    expect(calls).toStrictEqual(['focus', 'close']);
  });
});
