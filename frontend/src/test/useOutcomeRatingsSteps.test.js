/**
 * `hooks/useOutcomeRatings.js` — the steps the hook is built from, exercised through the hook: the rights
 * a later render hands to an async write, a read that fails after it settled, a read overtaken by a newer
 * one, a read that begins while a write is in flight, the rollback bookkeeping, the other kind's failure
 * flag, a tag that queued behind a star that failed, an unmount mid-flight and the per-slot queue.
 *
 * Same style as `useOutcomeRatings.test.js`: the API module is mocked at its boundary with promises each
 * test settles by hand, inside an awaited `act`.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';

vi.mock('../api/outcomeRatingApi.js', () => ({
  fetchMyRatings: vi.fn(),
  putRating: vi.fn(),
}));

import { fetchMyRatings, putRating } from '../api/outcomeRatingApi.js';
import { rowKey, useOutcomeRatings } from '../hooks/useOutcomeRatings.js';

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

const SLOT = [7, '2026-06-14', 'SUNSET'];
const KEY = rowKey(...SLOT);

const ROW = (locationId, rating) => ({
  locationId,
  eventDate: '2026-06-14',
  eventType: 'SUNSET',
  rating,
  updatedAt: 'read',
});

const PROPS = {
  role: 'PRO_USER', rewound: false, from: '2026-06-13', to: '2026-06-15', refreshKey: 'a',
};

let fetches;
let puts;

function mount(overrides = {}) {
  return renderHook((p) => useOutcomeRatings(p), { initialProps: { ...PROPS, ...overrides } });
}

async function settle() {
  await act(async () => { for (let i = 0; i < 6; i += 1) await Promise.resolve(); });
}

/** Mounts with the first read answered empty. */
async function mountRead(overrides = {}) {
  const view = mount(overrides);
  await act(async () => { fetches[0].resolve([]); });
  return view;
}

/** Starts a call inside `act` and hands back what it will resolve to. */
async function start(view, name, ...args) {
  const out = { value: undefined, done: false };
  await act(async () => {
    view.result.current[name](...args).then((v) => { out.value = v; out.done = true; });
  });
  return out;
}

beforeEach(() => {
  vi.clearAllMocks();
  fetches = [];
  puts = [];
  fetchMyRatings.mockImplementation(() => {
    const d = deferred();
    fetches.push(d);
    return d.promise;
  });
  putRating.mockImplementation(() => {
    const d = deferred();
    puts.push(d);
    return d.promise;
  });
});

describe('useOutcomeRatings steps — the rights a later render hands to a write', () => {
  it('lets an ADMIN rate', async () => {
    const view = await mountRead({ role: 'ADMIN' });
    expect(view.result.current.canRate).toBe(true);
    const out = await start(view, 'rate', ...SLOT, 4);
    expect(putRating).toHaveBeenCalledTimes(1);
    await act(async () => { puts[0].resolve({ rating: 4, updatedAt: 'srv' }); });
    expect(out).toStrictEqual({ value: true, done: true });
  });

  it('refuses a rate once the role has changed to LITE_USER, asking the server nothing', async () => {
    const view = await mountRead();
    await act(async () => { view.rerender({ ...PROPS, role: 'LITE_USER' }); });
    const out = await start(view, 'rate', ...SLOT, 4);
    expect(out).toStrictEqual({ value: false, done: true });
    expect(putRating).not.toHaveBeenCalled();
  });

  it('refuses a rate once an admin rewind has begun, asking the server nothing', async () => {
    const view = await mountRead();
    await act(async () => { view.rerender({ ...PROPS, rewound: true }); });
    const out = await start(view, 'rate', ...SLOT, 4);
    expect(out).toStrictEqual({ value: false, done: true });
    expect(putRating).not.toHaveBeenCalled();
  });
});

describe('useOutcomeRatings steps — the read', () => {
  // KNOWN GAP, pinned on purpose: this pins the current behaviour, not the wanted one. The rows are
  // shaped AFTER `settle()` has marked the read settled, so a row that cannot be shaped throws into the
  // catch, where `settle()` now refuses: the hook stays `loaded: false` and `readFailed: false` for good.
  // A later fix should parse the rows before `settle()`; it will then have to change this test.
  it('pins the current behaviour: a row that cannot be shaped leaves the hook neither loaded nor failed', async () => {
    const view = mount();
    await act(async () => { fetches[0].resolve([null]); });
    expect(view.result.current.loaded).toBe(false);
    expect(view.result.current.readFailed).toBe(false);
    expect(view.result.current.mine.size).toBe(0);
  });

  it('drops a read overtaken by a newer one, whichever order they arrive in', async () => {
    const view = mount();
    await act(async () => { view.rerender({ ...PROPS, refreshKey: 'b' }); });
    expect(fetches.length).toBe(2);
    await act(async () => { fetches[1].resolve([ROW(7, 4)]); });
    await act(async () => { fetches[0].resolve([ROW(7, 1), ROW(8, 2)]); });
    expect([...view.result.current.mine.entries()]).toStrictEqual([[KEY, { rating: 4, updatedAt: 'read' }]]);
  });

  it('keeps a save that landed after a read began, over what that read says', async () => {
    const view = await mountRead();
    await start(view, 'rate', ...SLOT, 3);
    await act(async () => { view.rerender({ ...PROPS, refreshKey: 'b' }); });
    await act(async () => { puts[0].resolve({ rating: 3, updatedAt: 'srv' }); });
    await act(async () => { fetches[1].resolve([ROW(7, 1)]); });
    expect(view.result.current.mine.get(KEY)).toStrictEqual({ rating: 3, updatedAt: 'srv' });
  });

  it('keeps a failed save\'s rollback after a read began, over what that read says', async () => {
    const view = await mountRead();
    await start(view, 'rate', ...SLOT, 3);
    await act(async () => { view.rerender({ ...PROPS, refreshKey: 'b' }); });
    await act(async () => { puts[0].reject(new Error('down')); });
    await act(async () => { fetches[1].resolve([ROW(7, 1)]); });
    expect(view.result.current.mine.has(KEY)).toBe(false);
  });

  it('takes a LATER read\'s word for a key whose failed save is long over', async () => {
    const view = await mountRead();
    await start(view, 'rate', ...SLOT, 3);
    await act(async () => { puts[0].reject(new Error('down')); });
    await act(async () => { view.rerender({ ...PROPS, refreshKey: 'b' }); });
    await act(async () => { fetches[1].resolve([ROW(7, 2)]); });
    expect(view.result.current.mine.get(KEY)).toStrictEqual({ rating: 2, updatedAt: 'read' });
  });
});

describe('useOutcomeRatings steps — the rollback bookkeeping', () => {
  it('restores what a later read said, not an older failed save\'s starting point, when the next save fails', async () => {
    const view = await mountRead();
    await start(view, 'rate', ...SLOT, 5);
    await act(async () => { puts[0].reject(new Error('down')); });
    await act(async () => { view.rerender({ ...PROPS, refreshKey: 'b' }); });
    await act(async () => { fetches[1].resolve([ROW(7, 2)]); });
    await start(view, 'rate', ...SLOT, 4);
    await act(async () => { puts[1].reject(new Error('down again')); });
    expect(view.result.current.mine.get(KEY)).toStrictEqual({ rating: 2, updatedAt: 'read' });
    expect([...view.result.current.saveError]).toStrictEqual([KEY]);
  });

  it('clears a stale tag failure when a star save lands, and reports no star failure', async () => {
    const view = await mountRead();
    await start(view, 'rate', ...SLOT, 4);
    await act(async () => { puts[0].resolve({ rating: 4, updatedAt: 's1' }); });
    await start(view, 'rateTag', ...SLOT, 'MIST');
    await act(async () => { puts[1].reject(new Error('tag down')); });
    expect([...view.result.current.tagSaveError]).toStrictEqual([KEY]);
    await start(view, 'rate', ...SLOT, 5);
    await act(async () => { puts[2].resolve({ rating: 5, updatedAt: 's2' }); });
    expect([...view.result.current.tagSaveError]).toStrictEqual([]);
    expect([...view.result.current.saveError]).toStrictEqual([]);
  });

  it('clears a stale star failure when a tag save lands, and reports no tag failure', async () => {
    const view = await mountRead();
    await start(view, 'rate', ...SLOT, 4);
    await act(async () => { puts[0].resolve({ rating: 4, updatedAt: 's1' }); });
    await start(view, 'rate', ...SLOT, 5);
    await act(async () => { puts[1].reject(new Error('star down')); });
    expect([...view.result.current.saveError]).toStrictEqual([KEY]);
    await start(view, 'rateTag', ...SLOT, 'MIST');
    await act(async () => { puts[2].resolve({ rating: 4, updatedAt: 's3', seen: 'MIST' }); });
    expect([...view.result.current.saveError]).toStrictEqual([]);
    expect([...view.result.current.tagSaveError]).toStrictEqual([]);
  });

  it('resolves false and asks nothing for a tag whose star was rolled back while it waited', async () => {
    const view = await mountRead();
    await start(view, 'rate', ...SLOT, 4);
    const tag = await start(view, 'rateTag', ...SLOT, 'MIST');
    expect(putRating).toHaveBeenCalledTimes(1);
    await act(async () => { puts[0].reject(new Error('down')); });
    await settle();
    expect(tag).toStrictEqual({ value: false, done: true });
    expect(putRating).toHaveBeenCalledTimes(1);
    expect(view.result.current.mine.has(KEY)).toBe(false);
  });
});

describe('useOutcomeRatings steps — an unmount mid-flight', () => {
  it('resolves false for a save answered after the hook is gone', async () => {
    const view = await mountRead();
    const out = await start(view, 'rate', ...SLOT, 4);
    await act(async () => { view.unmount(); });
    await act(async () => { puts[0].resolve({ rating: 4, updatedAt: 'srv' }); });
    expect(out).toStrictEqual({ value: false, done: true });
  });

  it('resolves false for a save refused after the hook is gone', async () => {
    const view = await mountRead();
    const out = await start(view, 'rate', ...SLOT, 4);
    await act(async () => { view.unmount(); });
    await act(async () => { puts[0].reject(new Error('down')); });
    expect(out).toStrictEqual({ value: false, done: true });
  });
});

describe('useOutcomeRatings steps — the per-slot queue', () => {
  it('keeps a third write for the slot waiting behind the second, not just behind the first', async () => {
    const view = await mountRead();
    await start(view, 'rate', ...SLOT, 1);
    await start(view, 'rate', ...SLOT, 2);
    expect(putRating).toHaveBeenCalledTimes(1);
    await act(async () => { puts[0].resolve({ rating: 1, updatedAt: 'a' }); });
    await settle();
    expect(putRating).toHaveBeenCalledTimes(2);
    await start(view, 'rate', ...SLOT, 3);
    expect(putRating).toHaveBeenCalledTimes(2);
    await act(async () => { puts[1].resolve({ rating: 2, updatedAt: 'b' }); });
    await settle();
    expect(putRating).toHaveBeenCalledTimes(3);
  });
});

describe('a failed mark that the next read disproves', () => {
  /** A save of 4 fails (its answer lost, or a true failure), then the forecasts refresh and the range is read. */
  async function failThenRead(rows) {
    const view = await mountRead();
    await start(view, 'rate', ...SLOT, 4);
    await act(async () => { puts[0].reject(new Error('lost')); });
    await act(async () => { view.rerender({ ...PROPS, refreshKey: 'b' }); });
    await act(async () => { fetches[1].resolve(rows); });
    return view.result.current;
  }

  it.each([
    ['is dropped when the read shows the star saved', [ROW(7, 4)], false],
    ['stays when the read shows nothing saved', [], true],
  ])('%s', async (_name, rows, failed) => {
    const ratings = await failThenRead(rows);

    expect(ratings.saveError.has(KEY)).toBe(failed);
  });
});
