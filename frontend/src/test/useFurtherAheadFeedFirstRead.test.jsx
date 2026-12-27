import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import useFurtherAheadFeed, { WARNINGS_FIRST_READ_CAP_MS } from '../hooks/useFurtherAheadFeed.js';
import { WARNINGS_POLL_MS, WarningsProvider } from '../context/WarningsContext.jsx';
import { getAlmanac } from '../api/almanacApi.js';
import { getWarnings } from '../api/warningsApi.js';
import { response, warning } from './warningsFixture.js';

/**
 * When the feed is first asked for, against the real warnings provider: after the first warnings read answers or fails,
 * capped, so a live warning does not fetch the almanac twice at load.
 */
vi.mock('../api/almanacApi.js', () => ({ getAlmanac: vi.fn(), ALMANAC_DAYS: 90 }));
vi.mock('../api/warningsApi.js', () => ({ getWarnings: vi.fn() }));
vi.mock('../api/settingsApi.js', () => ({ markComingUpSeen: vi.fn() }));

const TODAY = '2026-12-01';
const WIND = warning({ warningId: 'w-yellow-wind', level: 'YELLOW' });
const RAIN = warning({ warningId: 'w-amber-rain', level: 'AMBER' });
const inputs = (todayStr = TODAY) => ({
  todayStr,
  comingUpLastSeenDate: TODAY,
  setComingUpLastSeenAt: () => {},
  favouritesState: { status: 'ready', dates: [] },
});
const mount = (wrapper = WarningsProvider) => renderHook((p) => useFurtherAheadFeed(p), {
  initialProps: inputs(),
  wrapper,
});
const advance = (ms) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

/** A first warnings read that the test answers when it chooses. */
function heldFirstRead() {
  const held = {};
  getWarnings.mockReturnValueOnce(new Promise((resolve, reject) => {
    held.answer = (body) => act(async () => { resolve(body); });
    held.fail = () => act(async () => { reject(new Error('offline')); });
  }));
  return held;
}

beforeEach(() => {
  vi.useFakeTimers();
  getAlmanac.mockReset();
  getAlmanac.mockResolvedValue({ entries: [] });
  getWarnings.mockReset();
  getWarnings.mockResolvedValue(response([WIND]));
});
afterEach(() => { vi.useRealTimers(); });

describe('useFurtherAheadFeed: the first request waits for the first warnings read', () => {
  it('asks for nothing while the read is out, and reads as loading', async () => {
    heldFirstRead();
    const { result } = mount();
    await advance(WARNINGS_FIRST_READ_CAP_MS - 1);
    expect(getAlmanac).not.toHaveBeenCalled();
    expect(result.current.comingUp.status).toBe('loading');
  });

  it.each([
    ['a live warning', response([WIND])],
    ['no warning', response([])],
    ['the feature off', response([], { enabled: false })],
  ])('asks exactly once when the read answers with %s', async (_, body) => {
    const first = heldFirstRead();
    // Later reads say the same (turning the feature off restarts the poll, which reads again at once).
    getWarnings.mockResolvedValue(body);
    const { result } = mount();
    await advance(100);
    await first.answer(body);
    await advance(WARNINGS_FIRST_READ_CAP_MS);
    expect(getAlmanac).toHaveBeenCalledTimes(1);
    expect(result.current.comingUp.status).toBe('ready');
  });

  it('asks once when the first read fails, and again when a later read brings a warning', async () => {
    const first = heldFirstRead();
    mount();
    await advance(100);
    await first.fail();
    expect(getAlmanac).toHaveBeenCalledTimes(1);
    await advance(WARNINGS_POLL_MS);
    expect(getAlmanac).toHaveBeenCalledTimes(2);
  });

  it('asks at the cap when the read does not answer, and again when a late answer carries a warning', async () => {
    const first = heldFirstRead();
    mount();
    await advance(WARNINGS_FIRST_READ_CAP_MS);
    expect(getAlmanac).toHaveBeenCalledTimes(1);
    await first.answer(response([WIND]));
    expect(getAlmanac).toHaveBeenCalledTimes(2);
  });

  it('refetches for a later change of the warning set, and not for an unchanged poll', async () => {
    mount();
    await advance(0);
    expect(getAlmanac).toHaveBeenCalledTimes(1);
    await advance(WARNINGS_POLL_MS);
    expect(getAlmanac).toHaveBeenCalledTimes(1);
    getWarnings.mockResolvedValue(response([WIND, RAIN]));
    await advance(WARNINGS_POLL_MS);
    expect(getAlmanac).toHaveBeenCalledTimes(2);
  });

  it('refetches when the UK date rolls', async () => {
    const { rerender } = mount();
    await advance(0);
    rerender(inputs('2026-12-02'));
    await advance(0);
    expect(getAlmanac).toHaveBeenCalledTimes(2);
  });

  it('asks at once with no provider', () => {
    mount(({ children }) => children);
    expect(getAlmanac).toHaveBeenCalledTimes(1);
    expect(getWarnings).not.toHaveBeenCalled();
  });
});
