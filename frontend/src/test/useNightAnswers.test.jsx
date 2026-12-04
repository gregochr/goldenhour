/**
 * `useNightAnswers` — the map view's night-answer fetch layer: the helpers it was built from
 * (`askNightUntilAnswered`, `nightScoresFor`, `mergePreviewRun`) and the small hooks that compose it.
 * The API modules are mocked; timers are fake where a retry or a poll is under test.
 */
import {
  describe, it, expect, beforeEach, afterEach, vi,
} from 'vitest';
import { renderHook, act } from '@testing-library/react';

vi.mock('../api/auroraApi.js', () => ({
  getAuroraLocations: vi.fn(),
  getAuroraForecastResults: vi.fn(),
  getAuroraForecastAvailableDates: vi.fn(),
  getAuroraNights: vi.fn(),
}));
vi.mock('../api/astroApi.js', () => ({
  getAstroConditions: vi.fn(),
  getAstroAvailableDates: vi.fn(),
}));

const {
  getAuroraLocations, getAuroraForecastResults, getAuroraForecastAvailableDates, getAuroraNights,
} = await import('../api/auroraApi.js');
const { getAstroConditions, getAstroAvailableDates } = await import('../api/astroApi.js');
const {
  ALERT_WORTHY_LEVELS, EMPTY_AURORA_SCORES, NO_NIGHT_ROWS, NIGHT_RETRY_STEADY_MS, AURORA_NIGHTS_POLL_MS,
  byLocationName, nightScoresFor, askNightUntilAnswered, mergePreviewRun, useLiveAuroraScores,
  useNightAnswer, useAvailableNightDates, useAuroraNightsServed, useNightPreviewRuns, useNightAnswers,
  useNightScores,
} = await import('../hooks/useNightAnswers.js');

/** Lets promise callbacks run, with fake timers on. */
async function flush() {
  await act(async () => { await vi.advanceTimersByTimeAsync(0); });
}

/** Advances fake time inside act. */
async function tick(ms) {
  await act(async () => { await vi.advanceTimersByTimeAsync(ms); });
}

/** A promise settled from outside. */
function deferred() {
  let resolve; let reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  getAuroraLocations.mockResolvedValue([]);
  getAuroraForecastResults.mockResolvedValue([]);
  getAuroraForecastAvailableDates.mockResolvedValue([]);
  getAuroraNights.mockResolvedValue({ nights: [], currentNightEndsAt: null });
  getAstroConditions.mockResolvedValue([]);
  getAstroAvailableDates.mockResolvedValue([]);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('helpers', () => {
  it('byLocationName keys rows by name, skips nameless rows and throws on a non-array', () => {
    expect(byLocationName([{ locationName: 'A', v: 1 }, { v: 2 }, null])).toEqual({ A: { locationName: 'A', v: 1 } });
    expect(() => byLocationName({})).toThrow();
  });

  it('nightScoresFor: no night is the shared empty set', () => {
    expect(nightScoresFor(null, { night: 'd1', byName: { A: 1 } }, new Map())).toBe(NO_NIGHT_ROWS);
  });

  it('nightScoresFor: the answer for the night wins over the preview', () => {
    const byName = { A: 1 };
    expect(nightScoresFor('d1', { night: 'd1', byName }, new Map([['d1', [{ locationName: 'B' }]]]))).toBe(byName);
  });

  it('nightScoresFor: another night\'s answer is ignored and the preview rows fill in', () => {
    const preview = new Map([['d1', [{ locationName: 'B' }]]]);
    expect(nightScoresFor('d1', { night: 'd0', byName: { A: 1 } }, preview)).toEqual({ B: { locationName: 'B' } });
  });

  it('nightScoresFor: a missing or non-array preview is NO_NIGHT_ROWS by identity', () => {
    expect(nightScoresFor('d1', null, new Map())).toBe(NO_NIGHT_ROWS);
    expect(nightScoresFor('d1', null, new Map([['d1', 'nope']]))).toBe(NO_NIGHT_ROWS);
  });

  it('mergePreviewRun: a failed night keeps its earlier rows and a never-answered one stays out', () => {
    const prev = new Map([['d1', [1]], ['d2', [2]]]);
    const next = mergePreviewRun(prev, [
      { d: 'd1', failed: true }, { d: 'd2', rows: [3] }, { d: 'd3', failed: true },
    ]);
    expect(next.get('d1')).toEqual([1]);
    expect(next.get('d2')).toEqual([3]);
    expect(next.has('d3')).toBe(false);
  });

  it('ALERT_WORTHY_LEVELS is MODERATE and STRONG only', () => {
    expect([...ALERT_WORTHY_LEVELS]).toEqual(['MODERATE', 'STRONG']);
  });
});

describe('askNightUntilAnswered', () => {
  it('answers once with a successful response and asks nothing more', async () => {
    const request = vi.fn().mockResolvedValue(['r']);
    const onAnswer = vi.fn();
    const stop = askNightUntilAnswered(request, onAnswer);
    await flush();
    expect(onAnswer).toHaveBeenCalledWith(['r']);
    await tick(NIGHT_RETRY_STEADY_MS * 2);
    expect(request).toHaveBeenCalledTimes(1);
    stop();
  });

  it('retries after 2 s, 10 s, 60 s and then every 10 minutes, calling onRetrying each failure', async () => {
    const request = vi.fn().mockRejectedValue(new Error('down'));
    const onRetrying = vi.fn();
    const stop = askNightUntilAnswered(request, vi.fn(), { onRetrying });
    await flush();
    expect(request).toHaveBeenCalledTimes(1);
    expect(onRetrying).toHaveBeenCalledTimes(1);
    await tick(1999); expect(request).toHaveBeenCalledTimes(1);
    await tick(1); expect(request).toHaveBeenCalledTimes(2);
    await tick(10000); expect(request).toHaveBeenCalledTimes(3);
    await tick(60000); expect(request).toHaveBeenCalledTimes(4);
    await tick(NIGHT_RETRY_STEADY_MS - 1); expect(request).toHaveBeenCalledTimes(4);
    await tick(1); expect(request).toHaveBeenCalledTimes(5);
    await tick(NIGHT_RETRY_STEADY_MS); expect(request).toHaveBeenCalledTimes(6);
    expect(onRetrying).toHaveBeenCalledTimes(6);
    stop();
  });

  it('works without an onRetrying callback', async () => {
    const request = vi.fn().mockRejectedValue(new Error('down'));
    const stop = askNightUntilAnswered(request, vi.fn());
    await flush();
    await tick(2000);
    expect(request).toHaveBeenCalledTimes(2);
    stop();
  });

  it('asks again at once on focus or on visibilitychange to visible, only while a retry waits', async () => {
    const request = vi.fn().mockRejectedValue(new Error('down'));
    const stop = askNightUntilAnswered(request, vi.fn());
    await flush();
    expect(request).toHaveBeenCalledTimes(1);
    await act(async () => { window.dispatchEvent(new Event('focus')); });
    await flush();
    expect(request).toHaveBeenCalledTimes(2);
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
    await flush();
    expect(request).toHaveBeenCalledTimes(3);
    stop();
  });

  it('does not ask early while a request is in flight or while the document is hidden', async () => {
    const d = deferred();
    const request = vi.fn().mockReturnValue(d.promise);
    const stop = askNightUntilAnswered(request, vi.fn());
    await act(async () => { window.dispatchEvent(new Event('focus')); });
    expect(request).toHaveBeenCalledTimes(1);
    d.reject(new Error('down'));
    await flush();
    const spy = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    await act(async () => { window.dispatchEvent(new Event('focus')); });
    await flush();
    expect(request).toHaveBeenCalledTimes(1);
    spy.mockRestore();
    stop();
  });

  it('stop cancels the pending timer, drops a late answer and removes its listeners', async () => {
    const d = deferred();
    const request = vi.fn().mockReturnValue(d.promise);
    const onAnswer = vi.fn();
    const stop = askNightUntilAnswered(request, onAnswer);
    stop();
    d.resolve(['late']);
    await flush();
    expect(onAnswer).not.toHaveBeenCalled();

    const failing = vi.fn().mockRejectedValue(new Error('down'));
    const onRetrying = vi.fn();
    const stop2 = askNightUntilAnswered(failing, vi.fn(), { onRetrying });
    await flush();
    stop2();
    await tick(NIGHT_RETRY_STEADY_MS);
    await act(async () => { window.dispatchEvent(new Event('focus')); });
    expect(failing).toHaveBeenCalledTimes(1);
  });

  it('a failure that lands after stop arms nothing and reports nothing', async () => {
    const d = deferred();
    const request = vi.fn().mockReturnValue(d.promise);
    const onRetrying = vi.fn();
    const stop = askNightUntilAnswered(request, vi.fn(), { onRetrying });
    stop();
    d.reject(new Error('late'));
    await flush();
    await tick(NIGHT_RETRY_STEADY_MS);
    expect(onRetrying).not.toHaveBeenCalled();
    expect(request).toHaveBeenCalledTimes(1);
  });
});

describe('useLiveAuroraScores', () => {
  it('is empty with no status and below MODERATE, without asking', async () => {
    const { result, rerender } = renderHook(({ s }) => useLiveAuroraScores(s), { initialProps: { s: null } });
    await flush();
    expect(result.current).toBe(EMPTY_AURORA_SCORES);
    rerender({ s: { level: 'MINOR' } });
    await flush();
    expect(result.current).toBe(EMPTY_AURORA_SCORES);
    expect(getAuroraLocations).not.toHaveBeenCalled();
  });

  it('keys the answer by location name on a MODERATE status', async () => {
    getAuroraLocations.mockResolvedValue([{ location: { name: 'A' }, stars: 4 }]);
    const status = { level: 'MODERATE' };
    const { result } = renderHook(() => useLiveAuroraScores(status));
    await flush();
    expect(getAuroraLocations).toHaveBeenCalledWith({ maxBortle: 9, minStars: 1 });
    expect(result.current).toEqual({ A: { location: { name: 'A' }, stars: 4 } });
  });

  it('clears to the empty set when the alert ends, and refetches only on a new status object', async () => {
    getAuroraLocations.mockResolvedValue([{ location: { name: 'A' }, stars: 4 }]);
    const s1 = { level: 'STRONG' };
    const { result, rerender } = renderHook(({ s }) => useLiveAuroraScores(s), { initialProps: { s: s1 } });
    await flush();
    rerender({ s: s1 });
    await flush();
    expect(getAuroraLocations).toHaveBeenCalledTimes(1);
    rerender({ s: { level: 'STRONG' } });
    await flush();
    expect(getAuroraLocations).toHaveBeenCalledTimes(2);
    rerender({ s: { level: 'NONE' } });
    await flush();
    expect(result.current).toBe(EMPTY_AURORA_SCORES);
  });

  it('a failed refetch keeps the last answer', async () => {
    getAuroraLocations.mockResolvedValueOnce([{ location: { name: 'A' }, stars: 4 }]);
    const { result, rerender } = renderHook(({ s }) => useLiveAuroraScores(s), {
      initialProps: { s: { level: 'STRONG' } },
    });
    await flush();
    getAuroraLocations.mockRejectedValueOnce(new Error('down'));
    rerender({ s: { level: 'STRONG' } });
    await flush();
    expect(Object.keys(result.current)).toEqual(['A']);
  });

  it('drops a response whose status has since been superseded', async () => {
    const first = deferred();
    getAuroraLocations.mockReturnValueOnce(first.promise);
    const { result, rerender } = renderHook(({ s }) => useLiveAuroraScores(s), {
      initialProps: { s: { level: 'STRONG' } },
    });
    rerender({ s: { level: 'NONE' } });
    first.resolve([{ location: { name: 'A' }, stars: 5 }]);
    await flush();
    expect(result.current).toBe(EMPTY_AURORA_SCORES);
  });
});

describe('useNightAnswer', () => {
  const request = vi.fn();

  beforeEach(() => request.mockReset());

  it('asks nothing while inactive or without a night', async () => {
    renderHook(() => useNightAnswer({ active: false, nightDate: 'd1', request }));
    renderHook(() => useNightAnswer({ active: true, nightDate: null, request }));
    await flush();
    expect(request).not.toHaveBeenCalled();
  });

  it('tags the answer with its night', async () => {
    request.mockResolvedValue([{ locationName: 'A', stars: 3 }]);
    const { result } = renderHook(() => useNightAnswer({ active: true, nightDate: 'd1', request }));
    await flush();
    expect(request).toHaveBeenCalledWith('d1');
    expect(result.current.answer).toEqual({ night: 'd1', byName: { A: { locationName: 'A', stars: 3 } } });
    expect(result.current.retry).toBeNull();
  });

  it('drops a late response for a night the reader has left', async () => {
    const d1 = deferred();
    request.mockReturnValueOnce(d1.promise).mockResolvedValueOnce([{ locationName: 'B' }]);
    const { result, rerender } = renderHook(
      ({ n }) => useNightAnswer({ active: true, nightDate: n, request }),
      { initialProps: { n: 'd1' } },
    );
    rerender({ n: 'd2' });
    await flush();
    d1.resolve([{ locationName: 'A' }]);
    await flush();
    expect(result.current.answer.night).toBe('d2');
    expect(Object.keys(result.current.answer.byName)).toEqual(['B']);
  });

  it('records a failure as {night}, keeps the record\'s identity while it repeats, and clears on cleanup', async () => {
    const request = vi.fn(() => Promise.reject(new Error('down')));
    const { result, rerender, unmount } = renderHook(
      ({ n }) => useNightAnswer({ active: true, nightDate: n, request }),
      { initialProps: { n: 'd1' } },
    );
    await flush();
    const first = result.current.retry;
    expect(first).toEqual({ night: 'd1' });
    await tick(2000);
    expect(request).toHaveBeenCalledTimes(2);
    expect(result.current.retry).toBe(first);
    rerender({ n: 'd2' });
    await flush();
    expect(result.current.retry).toEqual({ night: 'd2' });
    expect(result.current.retry).not.toBe(first);
    unmount();
  });

  it('clears the retry record when the reader leaves the mode', async () => {
    const request = vi.fn(() => Promise.reject(new Error('down')));
    const { result, rerender } = renderHook(
      ({ a }) => useNightAnswer({ active: a, nightDate: 'd1', request }),
      { initialProps: { a: true } },
    );
    await flush();
    expect(result.current.retry).toEqual({ night: 'd1' });
    rerender({ a: false });
    await flush();
    expect(result.current.retry).toBeNull();
  });
});

describe('useAvailableNightDates', () => {
  it('reads both lists for a Pro reader and marks the aurora one loaded', async () => {
    getAuroraForecastAvailableDates.mockResolvedValue(['2026-12-04']);
    getAstroAvailableDates.mockResolvedValue(['2026-12-05']);
    const { result } = renderHook(() => useAvailableNightDates('PRO_USER'));
    expect(result.current.auroraDatesLoaded).toBe(false);
    await flush();
    expect(result.current).toEqual({
      auroraAvailableDates: ['2026-12-04'], auroraDatesLoaded: true, astroAvailableDates: ['2026-12-05'],
    });
  });

  it('a LITE reader skips the aurora list and never marks it loaded', async () => {
    getAstroAvailableDates.mockResolvedValue(['2026-12-05']);
    const { result } = renderHook(() => useAvailableNightDates('LITE_USER'));
    await flush();
    expect(getAuroraForecastAvailableDates).not.toHaveBeenCalled();
    expect(result.current.auroraDatesLoaded).toBe(false);
    expect(result.current.astroAvailableDates).toEqual(['2026-12-05']);
  });

  it('marks the aurora list loaded on failure too, and leaves the astro list empty on failure', async () => {
    getAuroraForecastAvailableDates.mockRejectedValue(new Error('down'));
    getAstroAvailableDates.mockRejectedValue(new Error('down'));
    const { result } = renderHook(() => useAvailableNightDates('ADMIN'));
    await flush();
    expect(result.current.auroraDatesLoaded).toBe(true);
    expect(result.current.auroraAvailableDates).toEqual([]);
    expect(result.current.astroAvailableDates).toEqual([]);
  });
});

describe('useAuroraNightsServed', () => {
  it('polls only for a LITE reader', async () => {
    renderHook(() => useAuroraNightsServed('PRO_USER'));
    await flush();
    expect(getAuroraNights).not.toHaveBeenCalled();
    const { result } = renderHook(() => useAuroraNightsServed('LITE_USER'));
    getAuroraNights.mockResolvedValue({ nights: ['d1'], currentNightEndsAt: 'x' });
    await flush();
    expect(getAuroraNights).toHaveBeenCalled();
    await tick(AURORA_NIGHTS_POLL_MS);
    expect(result.current).toEqual({ nights: ['d1'], currentNightEndsAt: 'x' });
  });

  it('keeps the held object when an unchanged answer arrives, and swaps it when it changes', async () => {
    getAuroraNights.mockResolvedValue({ nights: ['d1'], currentNightEndsAt: 'x' });
    const { result } = renderHook(() => useAuroraNightsServed('LITE_USER'));
    await flush();
    const held = result.current;
    getAuroraNights.mockResolvedValue({ nights: ['d1'], currentNightEndsAt: 'x' });
    await tick(AURORA_NIGHTS_POLL_MS);
    expect(result.current).toBe(held);
    getAuroraNights.mockResolvedValue({ nights: ['d1', 'd2'], currentNightEndsAt: 'x' });
    await tick(AURORA_NIGHTS_POLL_MS);
    expect(result.current.nights).toEqual(['d1', 'd2']);
    getAuroraNights.mockResolvedValue({ nights: ['d1', 'd3'], currentNightEndsAt: 'x' });
    await tick(AURORA_NIGHTS_POLL_MS);
    expect(result.current.nights).toEqual(['d1', 'd3']);
    getAuroraNights.mockResolvedValue({ nights: ['d1', 'd3'], currentNightEndsAt: 'y' });
    await tick(AURORA_NIGHTS_POLL_MS);
    expect(result.current.currentNightEndsAt).toBe('y');
  });

  it('drops a superseded run\'s answer on a role change and survives a failed poll', async () => {
    const slow = deferred();
    getAuroraNights.mockReturnValueOnce(slow.promise);
    const { result, rerender } = renderHook(({ r }) => useAuroraNightsServed(r), {
      initialProps: { r: 'LITE_USER' },
    });
    rerender({ r: 'PRO_USER' });
    slow.resolve({ nights: ['stale'], currentNightEndsAt: 'z' });
    await flush();
    expect(result.current).toEqual({ nights: [], currentNightEndsAt: null });
    getAuroraNights.mockRejectedValue(new Error('down'));
    rerender({ r: 'LITE_USER' });
    await flush();
    expect(result.current).toEqual({ nights: [], currentNightEndsAt: null });
  });
});

describe('useNightPreviewRuns', () => {
  it('has empty maps for empty date lists', async () => {
    const none = { astroPreviewDates: [], auroraPreviewDates: [] };
    const { result } = renderHook(() => useNightPreviewRuns(none));
    await flush();
    expect(result.current.astroConditionsByDate.size).toBe(0);
    expect(result.current.auroraResultsByDate.size).toBe(0);
  });

  it('merges each night\'s answer, and a failed night stays out', async () => {
    getAstroConditions.mockImplementation((d) => (d === 'd2' ? Promise.reject(new Error('x')) : Promise.resolve([d])));
    getAuroraForecastResults.mockImplementation((d) => Promise.resolve([`a-${d}`]));
    const dates = { astroPreviewDates: ['d1', 'd2'], auroraPreviewDates: ['d3'] };
    const { result } = renderHook(() => useNightPreviewRuns(dates));
    await flush();
    expect([...result.current.astroConditionsByDate]).toEqual([['d1', ['d1']]]);
    expect([...result.current.auroraResultsByDate]).toEqual([['d3', ['a-d3']]]);
  });

  it('a failed re-run keeps the earlier rows, and emptying the dates clears the map', async () => {
    getAstroConditions.mockResolvedValueOnce(['one']);
    const noAurora = [];
    const { result, rerender } = renderHook(({ d }) => useNightPreviewRuns({
      astroPreviewDates: d, auroraPreviewDates: noAurora,
    }), { initialProps: { d: ['d1'] } });
    await flush();
    getAstroConditions.mockImplementation(() => Promise.reject(new Error('x')));
    rerender({ d: ['d1', 'd2'] });
    await flush();
    expect(result.current.astroConditionsByDate.get('d1')).toEqual(['one']);
    expect(result.current.astroConditionsByDate.has('d2')).toBe(false);
    rerender({ d: noAurora });
    await flush();
    expect(result.current.astroConditionsByDate.size).toBe(0);
  });

  it('ignores a cancelled run', async () => {
    const slow = deferred();
    getAstroConditions.mockReturnValueOnce(slow.promise).mockResolvedValue(['fresh']);
    const noAurora = [];
    const { result, rerender } = renderHook(({ d }) => useNightPreviewRuns({
      astroPreviewDates: d, auroraPreviewDates: noAurora,
    }), { initialProps: { d: ['d1'] } });
    rerender({ d: ['d9'] });
    await flush();
    slow.resolve(['stale']);
    await flush();
    expect(result.current.astroConditionsByDate.has('d1')).toBe(false);
    expect(result.current.astroConditionsByDate.get('d9')).toEqual(['fresh']);
  });
});

describe('useNightAnswers and useNightScores', () => {
  it('fetches the stored aurora answer for AURORA and the astro answer for ASTRO, never both', async () => {
    getAuroraForecastResults.mockResolvedValue([{ locationName: 'A' }]);
    getAstroConditions.mockResolvedValue([{ locationName: 'B' }]);
    const { result, rerender } = renderHook(
      ({ e }) => useNightAnswers({ role: 'ADMIN', eventType: e, nightDate: 'd1', auroraStatus: null }),
      { initialProps: { e: 'AURORA' } },
    );
    await flush();
    expect(result.current.storedAuroraAnswer.night).toBe('d1');
    expect(result.current.astroAnswer).toBeNull();
    expect(result.current.auroraScores).toBe(EMPTY_AURORA_SCORES);
    rerender({ e: 'ASTRO' });
    await flush();
    expect(result.current.astroAnswer.byName).toEqual({ B: { locationName: 'B' } });
    expect(Object.keys(result.current)).toEqual(expect.arrayContaining([
      'storedAuroraRetry', 'astroRetry', 'auroraAvailableDates', 'auroraDatesLoaded',
      'astroAvailableDates', 'auroraNightsServed',
    ]));
  });

  it('useNightScores reads the answer for the active mode and the preview otherwise', () => {
    const preview = new Map([['d1', [{ locationName: 'P' }]]]);
    const { result } = renderHook(() => useNightScores({
      eventType: 'ASTRO',
      nightDate: 'd1',
      storedAuroraAnswer: null,
      astroAnswer: null,
      astroConditionsByDate: preview,
      auroraResultsByDate: preview,
    }));
    expect(result.current.astroScores).toEqual({ P: { locationName: 'P' } });
    expect(result.current.storedAuroraResults).toBe(NO_NIGHT_ROWS);
  });
});
