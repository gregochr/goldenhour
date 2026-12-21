import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import useFurtherAheadFeed from '../hooks/useFurtherAheadFeed.js';
import * as warningsContext from '../context/WarningsContext.jsx';
import { getAlmanac } from '../api/almanacApi.js';
import { markComingUpSeen } from '../api/settingsApi.js';
import { response, warning } from './warningsFixture.js';

/**
 * The Further ahead feed's hook (shell-app-split-plan.md W4a): the fetch keyed on the polled warning set, the listed ids,
 * the NEW badge, the watching count, the jump's name, and the two writes that mark the feed seen. Every dependency
 * of every memo and callback is pinned by a change to that one input alone.
 */
vi.mock('../api/almanacApi.js', () => ({ getAlmanac: vi.fn(), ALMANAC_DAYS: 90 }));
vi.mock('../api/settingsApi.js', () => ({ markComingUpSeen: vi.fn() }));

const TODAY = '2026-12-01';
const BANDS = { list: 5.0, announce: 7.5, interrupt: 10.0 };
const entry = (type, startDate, bits) => ({
  id: `${type}:${startDate}`,
  type,
  startDate,
  endDate: startDate,
  kind: 'ALMANAC',
  family: 'sun-moon',
  title: type,
  enteredWindow: '2026-12-01',
  bits,
  interim: false,
});
const SUPERMOON = entry('supermoon', '2026-12-04', 8.2);
const METEOR = entry('meteor', '2026-12-13', 8.0);
const ECLIPSE = entry('eclipse', '2027-08-02', 11.6);
const feed = (...entries) => ({ builtFor: TODAY, bands: BANDS, counts: null, conditions: [], entries });
const served = (warnings) => response(warnings);
const WIND = warning({ warningId: 'w-yellow-wind', level: 'YELLOW' });
const RAIN = warning({ warningId: 'w-amber-rain', level: 'AMBER' });
const favourites = (keys, status = 'ready') => ({ status, dates: keys.map((key) => ({ key, createdAt: null })) });

const base = () => ({
  todayStr: TODAY,
  comingUpLastSeenDate: '2026-11-20',
  setComingUpLastSeenAt: vi.fn(),
  favouritesState: favourites([]),
});
const run = (inputs = base()) => renderHook((p) => useFurtherAheadFeed(p), { initialProps: inputs });
const flush = () => act(async () => { await Promise.resolve(); });

let polled;
beforeEach(() => {
  getAlmanac.mockReset();
  getAlmanac.mockResolvedValue(feed(SUPERMOON, ECLIPSE));
  markComingUpSeen.mockReset();
  markComingUpSeen.mockResolvedValue({ comingUpLastSeenDate: TODAY });
  polled = vi.spyOn(warningsContext, 'useWarnings').mockReturnValue(served([WIND]));
});
afterEach(() => { vi.restoreAllMocks(); });

describe('useFurtherAheadFeed: the feed and its ids', () => {
  it('serves the feed and lists every entry id once it is ready', async () => {
    const { result } = run();
    await flush();
    expect(result.current.comingUp.status).toBe('ready');
    expect(result.current.comingUp.events).toEqual(feed(SUPERMOON, ECLIPSE));
    expect([...result.current.comingUpEntryIds]).toEqual(['supermoon:2026-12-04', 'eclipse:2027-08-02']);
    expect(getAlmanac).toHaveBeenCalledTimes(1);
  });

  it('keeps the same ids Set across renders while the feed holds still', async () => {
    const { result, rerender } = run();
    await flush();
    const ids = result.current.comingUpEntryIds;
    rerender(base());
    expect(result.current.comingUpEntryIds).toBe(ids);
  });

  it('lists no ids while a retry loads, and the new feed\'s ids when it lands', async () => {
    const { result } = run();
    await flush();
    let land;
    getAlmanac.mockReturnValueOnce(new Promise((resolve) => { land = resolve; }));
    act(() => result.current.comingUp.retry());
    await flush();
    expect(result.current.comingUp.status).toBe('loading');
    expect(result.current.comingUp.events).toEqual(feed(SUPERMOON, ECLIPSE));
    expect(result.current.comingUpEntryIds.size).toBe(0);
    await act(async () => { land(feed(METEOR)); });
    expect([...result.current.comingUpEntryIds]).toEqual(['meteor:2026-12-13']);
  });

  it('a silent refetch under a new warning set swaps the ids without the status moving', async () => {
    const { result, rerender } = run();
    await flush();
    getAlmanac.mockResolvedValueOnce(feed(METEOR));
    polled.mockReturnValue(served([WIND, RAIN]));
    rerender(base());
    await flush();
    expect(result.current.comingUp.status).toBe('ready');
    expect([...result.current.comingUpEntryIds]).toEqual(['meteor:2026-12-13']);
  });
});

describe('useFurtherAheadFeed: what keys the fetch', () => {
  it('refetches when a warning is added or raised, and not for an equal set in a new object', async () => {
    const { rerender } = run();
    await flush();
    polled.mockReturnValue(served([WIND]));
    rerender(base());
    await flush();
    expect(getAlmanac).toHaveBeenCalledTimes(1);
    polled.mockReturnValue(served([WIND, RAIN]));
    rerender(base());
    await flush();
    expect(getAlmanac).toHaveBeenCalledTimes(2);
    polled.mockReturnValue(served([WIND, { ...RAIN, level: 'RED' }]));
    rerender(base());
    await flush();
    expect(getAlmanac).toHaveBeenCalledTimes(3);
  });

  it('refetches when the UK date rolls', async () => {
    const { rerender } = run();
    await flush();
    rerender({ ...base(), todayStr: '2026-12-02' });
    await flush();
    expect(getAlmanac).toHaveBeenCalledTimes(2);
  });
});

describe('useFurtherAheadFeed: the NEW badge', () => {
  it('is an announce count for new arrivals over the announce edge, and a count-less interrupt over the top edge', async () => {
    getAlmanac.mockResolvedValue(feed(SUPERMOON, METEOR));
    const announce = run();
    await flush();
    expect(announce.result.current.comingUpBadge).toEqual({ band: 'announce', count: 2 });
    getAlmanac.mockResolvedValue(feed(SUPERMOON, ECLIPSE));
    const interrupt = run();
    await flush();
    expect(interrupt.result.current.comingUpBadge).toEqual({ band: 'interrupt', count: null });
  });

  it('is null for a reader who has never seen the feed, one not yet answered, and one who is up to date', async () => {
    for (const comingUpLastSeenDate of [null, undefined, '2026-12-01']) {
      const { result, unmount } = run({ ...base(), comingUpLastSeenDate });
      await flush();
      expect(result.current.comingUpBadge).toBeNull();
      unmount();
    }
  });

  it('follows the last-seen date alone: a new date clears it, and the old one brings it back', async () => {
    const { result, rerender } = run();
    await flush();
    expect(result.current.comingUpBadge).toEqual({ band: 'interrupt', count: null });
    rerender({ ...base(), comingUpLastSeenDate: '2026-12-01' });
    expect(result.current.comingUpBadge).toBeNull();
    rerender(base());
    expect(result.current.comingUpBadge).toEqual({ band: 'interrupt', count: null });
  });

  it('leaves out an entry a lane already carries, through the graduated set the shell hands the heat strip', async () => {
    getAlmanac.mockResolvedValue(feed(SUPERMOON));
    const { result } = run();
    await flush();
    expect(result.current.graduatedIds).toEqual(new Set());
    expect(result.current.comingUpBadge).toEqual({ band: 'announce', count: 1 });
    const lanes = new Set(['supermoon:2026-12-04']);
    act(() => result.current.setGraduatedIds(lanes));
    expect(result.current.graduatedIds).toBe(lanes);
    expect(result.current.comingUpBadge).toBeNull();
  });
});

describe('useFurtherAheadFeed: the watching count and the jump\'s name', () => {
  const watching = (...keys) => ({ ...base(), favouritesState: favourites(keys) });
  const named = async (inputs, entries) => {
    getAlmanac.mockResolvedValue(feed(...entries));
    const { result } = run(inputs);
    await flush();
    return result.current;
  };

  it('has no name at all with no badge and nothing watched', async () => {
    const { watchingCount, furtherAheadJumpLabel } = await named({ ...base(), comingUpLastSeenDate: TODAY }, [SUPERMOON]);
    expect(watchingCount).toBe(0);
    expect(furtherAheadJumpLabel).toBeUndefined();
  });

  it('names the watched dates still to come, once each, and not one that has passed', async () => {
    const { watchingCount, furtherAheadJumpLabel } = await named(
      { ...watching('supermoon:2026-12-04', 'meteor:2026-11-01'), comingUpLastSeenDate: TODAY },
      [SUPERMOON],
    );
    expect(watchingCount).toBe(1);
    expect(furtherAheadJumpLabel).toBe('Further ahead, 1 watching');
  });

  it('counts a watch whose key date has passed while the served run is still going, by the feed\'s own entries', async () => {
    const run20 = { ...entry('meteor', '2026-11-20', 8.0), endDate: '2026-12-20' };
    const inputs = { ...watching('meteor:2026-11-28'), comingUpLastSeenDate: TODAY };
    expect((await named(inputs, [run20])).watchingCount).toBe(1);
    expect((await named(inputs, [SUPERMOON])).watchingCount).toBe(0);
  });

  it('counts nothing for a list that has not landed or is locked', async () => {
    for (const status of ['loading', 'locked', 'error']) {
      const inputs = { ...base(), favouritesState: favourites(['supermoon:2026-12-04'], status), comingUpLastSeenDate: TODAY };
      expect((await named(inputs, [SUPERMOON])).watchingCount).toBe(0);
    }
  });

  it('says one new date, several new dates, and one rare date added', async () => {
    expect((await named(base(), [SUPERMOON])).furtherAheadJumpLabel).toBe('Further ahead, 1 new date');
    expect((await named(base(), [SUPERMOON, METEOR])).furtherAheadJumpLabel).toBe('Further ahead, 2 new dates');
    expect((await named(base(), [ECLIPSE])).furtherAheadJumpLabel).toBe('Further ahead, one rare date added');
  });

  it('puts the badge first and the watching count last', async () => {
    const { furtherAheadJumpLabel } = await named(watching('supermoon:2026-12-04', 'eclipse:2027-08-02'), [SUPERMOON, ECLIPSE]);
    expect(furtherAheadJumpLabel).toBe('Further ahead, one rare date added, 2 watching');
  });
});

describe('useFurtherAheadFeed: markSeen', () => {
  it('publishes today at once, then the date the server echoes, and nothing for an empty reply', async () => {
    markComingUpSeen.mockResolvedValue({ comingUpLastSeenDate: '2026-11-30' });
    const inputs = base();
    const { result } = run(inputs);
    await flush();
    act(() => result.current.markSeen());
    expect(inputs.setComingUpLastSeenAt).toHaveBeenCalledTimes(1);
    expect(inputs.setComingUpLastSeenAt).toHaveBeenLastCalledWith('2026-12-01');
    await flush();
    expect(inputs.setComingUpLastSeenAt).toHaveBeenCalledTimes(2);
    expect(inputs.setComingUpLastSeenAt).toHaveBeenLastCalledWith('2026-11-30');
    for (const reply of [{ comingUpLastSeenDate: null }, undefined]) {
      inputs.setComingUpLastSeenAt.mockClear();
      markComingUpSeen.mockResolvedValue(reply);
      act(() => result.current.markSeen());
      await flush();
      expect(inputs.setComingUpLastSeenAt).toHaveBeenCalledTimes(1);
    }
  });

  it('leaves the optimistic date alone when the write fails', async () => {
    markComingUpSeen.mockRejectedValue(new Error('offline'));
    const inputs = base();
    const { result } = run(inputs);
    await flush();
    act(() => result.current.markSeen());
    await flush();
    expect(inputs.setComingUpLastSeenAt).toHaveBeenCalledTimes(1);
    expect(inputs.setComingUpLastSeenAt).toHaveBeenCalledWith('2026-12-01');
  });

  it('uses the date and the setter of the latest render, and keeps its identity while neither moves', async () => {
    const inputs = base();
    const { result, rerender } = run(inputs);
    await flush();
    const first = result.current.markSeen;
    rerender({ ...inputs, comingUpLastSeenDate: '2026-11-25' });
    expect(result.current.markSeen).toBe(first);
    rerender({ ...inputs, todayStr: '2026-12-02' });
    expect(result.current.markSeen).not.toBe(first);
    act(() => result.current.markSeen());
    expect(inputs.setComingUpLastSeenAt).toHaveBeenLastCalledWith('2026-12-02');
    const next = vi.fn();
    rerender({ ...inputs, todayStr: '2026-12-02', setComingUpLastSeenAt: next });
    inputs.setComingUpLastSeenAt.mockClear();
    act(() => result.current.markSeen());
    expect(next).toHaveBeenCalledWith('2026-12-02');
    expect(inputs.setComingUpLastSeenAt).not.toHaveBeenCalled();
  });
});

describe('useFurtherAheadFeed: the bootstrap write', () => {
  const never = () => ({ ...base(), comingUpLastSeenDate: null });

  it('fires only for a last-seen date of exactly null, once, and echoes the server\'s date', async () => {
    markComingUpSeen.mockResolvedValue({ comingUpLastSeenDate: '2026-11-30' });
    const inputs = never();
    const { result } = run(inputs);
    await flush();
    act(() => result.current.handleFurtherAheadSeen());
    act(() => result.current.handleFurtherAheadSeen());
    await flush();
    expect(markComingUpSeen).toHaveBeenCalledTimes(1);
    expect(inputs.setComingUpLastSeenAt).toHaveBeenCalledTimes(1);
    expect(inputs.setComingUpLastSeenAt).toHaveBeenCalledWith('2026-11-30');
  });

  it.each([['names no date', {}], ['has no body at all', undefined]])('falls back to today when the reply %s', async (_, reply) => {
    markComingUpSeen.mockResolvedValue(reply);
    const inputs = never();
    const { result } = run(inputs);
    await flush();
    act(() => result.current.handleFurtherAheadSeen());
    await flush();
    expect(inputs.setComingUpLastSeenAt).toHaveBeenCalledWith('2026-12-01');
    act(() => result.current.handleFurtherAheadSeen());
    await flush();
    expect(markComingUpSeen).toHaveBeenCalledTimes(1);
  });

  it('never writes for a reader whose date is unanswered or already set', async () => {
    for (const comingUpLastSeenDate of [undefined, '2026-11-20']) {
      const { result, unmount } = run({ ...base(), comingUpLastSeenDate });
      await flush();
      act(() => result.current.handleFurtherAheadSeen());
      await flush();
      expect(markComingUpSeen).not.toHaveBeenCalled();
      unmount();
    }
  });

  it('is spent by a first press and reset by a failed write, so the next press retries once', async () => {
    markComingUpSeen.mockRejectedValueOnce(new Error('offline')).mockResolvedValue({ comingUpLastSeenDate: TODAY });
    const { result } = run(never());
    await flush();
    act(() => result.current.handleFurtherAheadSeen());
    await flush();
    act(() => result.current.handleFurtherAheadSeen());
    await flush();
    act(() => result.current.handleFurtherAheadSeen());
    await flush();
    expect(markComingUpSeen).toHaveBeenCalledTimes(2);
  });

  it('keeps one handler while its inputs hold, and hands out a new one when any of them moves', async () => {
    const inputs = never();
    const { result, rerender } = run(inputs);
    await flush();
    const first = result.current.handleFurtherAheadSeen;
    rerender({ ...inputs });
    expect(result.current.handleFurtherAheadSeen).toBe(first);
    rerender({ ...inputs, todayStr: '2026-12-02' });
    const second = result.current.handleFurtherAheadSeen;
    expect(second).not.toBe(first);
    rerender({ ...inputs, todayStr: '2026-12-02', setComingUpLastSeenAt: vi.fn() });
    const third = result.current.handleFurtherAheadSeen;
    expect(third).not.toBe(second);
    rerender({ ...inputs, todayStr: '2026-12-02', comingUpLastSeenDate: '2026-11-20' });
    expect(result.current.handleFurtherAheadSeen).not.toBe(third);
  });

  it('reads the date it is called with: unanswered then null fires, and null then set does not', async () => {
    const inputs = base();
    const early = run({ ...inputs, comingUpLastSeenDate: undefined });
    await flush();
    early.rerender({ ...inputs, comingUpLastSeenDate: null });
    act(() => early.result.current.handleFurtherAheadSeen());
    await flush();
    expect(markComingUpSeen).toHaveBeenCalledTimes(1);
    markComingUpSeen.mockClear();
    const late = run({ ...inputs, comingUpLastSeenDate: null });
    await flush();
    late.rerender({ ...inputs, comingUpLastSeenDate: '2026-11-20' });
    act(() => late.result.current.handleFurtherAheadSeen());
    await flush();
    expect(markComingUpSeen).not.toHaveBeenCalled();
  });

  it('writes with the latest today, and then with the latest setter, each changed on its own', async () => {
    markComingUpSeen.mockResolvedValue({});
    const inputs = never();
    const { result, rerender } = run(inputs);
    await flush();
    rerender({ ...inputs, todayStr: '2026-12-02' });
    act(() => result.current.handleFurtherAheadSeen());
    await flush();
    expect(inputs.setComingUpLastSeenAt).toHaveBeenCalledTimes(1);
    expect(inputs.setComingUpLastSeenAt).toHaveBeenCalledWith('2026-12-02');
    markComingUpSeen.mockRejectedValueOnce(new Error('offline'));
    const retry = run(inputs);
    await flush();
    act(() => retry.result.current.handleFurtherAheadSeen());
    await flush();
    const next = vi.fn();
    retry.rerender({ ...inputs, setComingUpLastSeenAt: next });
    act(() => retry.result.current.handleFurtherAheadSeen());
    await flush();
    expect(next).toHaveBeenCalledWith('2026-12-01');
    expect(inputs.setComingUpLastSeenAt).toHaveBeenCalledTimes(1);
  });
});
