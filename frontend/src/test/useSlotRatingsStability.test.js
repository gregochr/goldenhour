/**
 * `useSlotRatings` across renders: what keeps its identity, and that a failed read is not asked again by a render
 * that changes nothing. The read rules themselves are in `useSlotRatings.test.js`.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { fetchAllRatingsForSlot } from '../api/outcomeRatingApi.js';
import { rowKey } from '../hooks/useOutcomeRatings.js';
import { useSlotRatings } from '../hooks/useSlotRatings.js';

vi.mock('../api/outcomeRatingApi.js', () => ({
  fetchAllRatingsForSlot: vi.fn(),
}));

const PROPS = {
  enabled: true, locationId: 7, date: '2026-06-14', eventType: 'SUNSET', open: true,
};
const KEY = rowKey(7, '2026-06-14', 'SUNSET');
const answer = (name) => ({
  eventTime: '2026-06-14T20:10:00Z', forecastRunAt: '2026-06-14T17:05:00Z',
  ratings: [{ username: name, rating: 4, updatedAt: '2026-06-14T21:30:00Z', mine: true }],
});

async function settle() {
  await act(async () => { await Promise.resolve(); });
}

const mount = () => renderHook((p) => useSlotRatings(p), { initialProps: PROPS });

beforeEach(() => {
  vi.resetAllMocks();
  fetchAllRatingsForSlot.mockResolvedValue(answer('a'));
});

describe('useSlotRatings — across renders', () => {
  it('returns the same object and rows while nothing changes', async () => {
    const view = mount();
    await settle();
    const first = view.result.current;
    view.rerender({ ...PROPS });

    expect(view.result.current).toBe(first);
    expect(Object.keys(first)).toEqual(['rows', 'eventTime', 'forecastRunAt', 'loading', 'failed', 'refetch']);
  });

  it('keeps the rows object while a re-fetch is out, and makes a new one when it answers', async () => {
    const view = mount();
    await settle();
    const first = view.result.current;
    let land;
    fetchAllRatingsForSlot.mockReturnValue(new Promise((resolve) => { land = resolve; }));
    act(() => view.result.current.refetch(KEY));
    view.rerender({ ...PROPS, open: false });

    expect(view.result.current.rows).toBe(first.rows);
    expect(view.result.current.refetch).toBe(first.refetch);

    await act(async () => { land(answer('b')); });
    expect(view.result.current.rows).not.toBe(first.rows);
  });

  it('does not ask again after a failure when a render changes nothing', async () => {
    fetchAllRatingsForSlot.mockRejectedValue(new Error('502'));
    const view = mount();
    await settle();
    view.rerender({ ...PROPS });
    view.rerender({ ...PROPS });
    await settle();

    expect(fetchAllRatingsForSlot).toHaveBeenCalledTimes(1);
    expect(view.result.current.failed).toBe(true);
  });

  it('drops the rows when the reader may no longer have them, and reads afresh if they may again', async () => {
    const view = mount();
    await settle();
    view.rerender({ ...PROPS, enabled: false });
    expect(view.result.current.rows).toBeNull();
    fetchAllRatingsForSlot.mockResolvedValue(answer('b'));
    view.rerender({ ...PROPS });
    await settle();

    expect(fetchAllRatingsForSlot).toHaveBeenCalledTimes(2);
    expect(view.result.current.rows.map((r) => r.username)).toEqual(['b']);
  });
});
