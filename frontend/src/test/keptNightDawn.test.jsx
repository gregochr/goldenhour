import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useMapDateDomain } from '../hooks/useMapDateDomain.js';
import { useMapHandoffs } from '../hooks/useMapHandoffs.js';
import { useMapRowWriters, useMapWindowState } from '../hooks/useMapWindow.js';

/**
 * A night the reader chose days ahead is held by the map (`App` will not take its date), and `App`'s own date moves
 * with the clock underneath it. `App`'s date domain, its doors and the map's window state run together here.
 */
const alert = vi.hoisted(() => ({ status: null }));
vi.mock('../hooks/useAuroraStatus.js', () => ({ useAuroraStatus: () => ({ status: alert.status }) }));
vi.mock('../utils/mapChunk.js', () => ({ preloadMapChunk: () => () => {} }));

const day = (n) => new Date(Date.UTC(2026, 11, 26 + n, 12)).toISOString().slice(0, 10);
const FAR = day(6);
const LOCATIONS = [{
  name: 'Fixture', enabled: true, locationType: ['LANDSCAPE'],
  forecastsByDate: new Map([-1, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => [day(n), {
    sunrise: { solarEventTime: `${day(n)}T08:25:00` }, sunset: { solarEventTime: `${day(n)}T15:40:00` },
  }])),
}];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  alert.status = null;
});
afterEach(() => { vi.useRealTimers(); });

/** Opens at 15:00 today, on today's own window, with no choice made. */
async function open({ isLite = false } = {}) {
  vi.setSystemTime(new Date(`${day(0)}T15:00:00Z`));
  const view = renderHook(() => {
    const domain = useMapDateDomain({ locations: LOCATIONS, rewind: null, role: 'PRO_USER', streamsReady: false });
    const { openMapTabFromPlan } = useMapHandoffs({
      rewind: null, selectDate: domain.selectDate, visibleLocations: domain.visibleLocations, briefingScores: new Map(),
      todayStr: domain.todayStr, tomorrowStr: domain.tomorrowStr,
    });
    const window = useMapWindowState({
      locations: LOCATIONS, date: domain.effectiveDate, dateChoice: domain.dateChoice, isLite,
    });
    const { followWindowRow } = useMapRowWriters({
      ...window, mapTodayStr: domain.todayStr, auroraNight: alert.status?.currentNightDate ?? domain.todayStr,
      date: domain.effectiveDate, planHandoff: null, appliedPlanNightNonceRef: { current: null },
      spendTopicDoor: () => {}, onSelectDate: domain.selectDate,
    });
    return { ...window, date: domain.effectiveDate, openDoor: openMapTabFromPlan, followWindowRow };
  });
  const now = () => view.result.current;
  /** Moves the clock and renders again, as a poll would. */
  const at = async (iso, then = () => {}) => {
    vi.setSystemTime(new Date(iso));
    await act(async () => { then(); view.rerender(); });
  };
  const keep = async (kind, night = FAR) => {
    await act(async () => { now().setEventType(kind); now().setLocalNightDate(night); });
  };
  return { now, at, keep };
}

/** The backend's night in progress, as a Pro or Admin reader's status names it (Lite has none). */
const nightInProgress = (date) => { alert.status = { currentNightDate: date }; };

describe('a night kept by the map while the date moves under it', () => {
  it.each([['AURORA', 'Pro or Admin'], ['ASTRO', 'Pro or Admin'], ['ASTRO', 'Lite']])(
    'keeps a %s night through two midnights and dawns (%s)', async (kind, who) => {
      const map = await open({ isLite: who === 'Lite' });
      if (who !== 'Lite') nightInProgress(day(0));
      await map.keep(kind);
      for (const n of [1, 2]) {
        if (who !== 'Lite') nightInProgress(day(n - 1));
        await map.at(`${day(n)}T00:05:00Z`);
        expect([map.now().date, map.now().nightDate]).toEqual([day(n), FAR]);
        if (who !== 'Lite') nightInProgress(day(n));
        await map.at(`${day(n)}T08:00:00Z`);
        expect(map.now().nightDate).toBe(FAR);
      }
    },
  );

  it('keeps it while its own night is running, and lets it go once it has ended', async () => {
    const map = await open();
    await map.keep('AURORA');
    nightInProgress(FAR);
    await map.at(`${day(7)}T00:05:00Z`);
    expect(map.now().nightDate).toBe(FAR);
    nightInProgress(day(7));
    await map.at(`${day(7)}T08:00:00Z`);
    expect([map.now().localNightDate, map.now().nightDate]).toEqual([null, day(7)]);
  });

  it('lets a kept night go at dawn though the date moved at midnight, while it was still running', async () => {
    const map = await open();
    nightInProgress(day(0));
    await map.keep('AURORA', day(0));
    await map.at(`${day(1)}T00:05:00Z`);
    expect([map.now().date, map.now().localNightDate]).toEqual([day(1), day(0)]);
    nightInProgress(day(1));
    await map.at(`${day(1)}T08:00:00Z`);
    expect([map.now().localNightDate, map.now().nightDate]).toEqual([null, day(1)]);
  });

  it('takes no notice of a null status at 02:00, and still acts at dawn', async () => {
    const map = await open();
    nightInProgress(day(0));
    await map.keep('AURORA', day(0));
    await map.at(`${day(1)}T00:05:00Z`);
    alert.status = null;
    await map.at(`${day(1)}T02:00:00Z`);
    expect(map.now().nightDate).toBe(day(0));
    nightInProgress(day(0));
    await map.at(`${day(1)}T02:05:00Z`);
    expect(map.now().nightDate).toBe(day(0));
    nightInProgress(day(1));
    await map.at(`${day(1)}T08:00:00Z`);
    expect(map.now().nightDate).toBe(day(1));
  });

  it('keeps a night running through midnight when the status is null as the date moves', async () => {
    const map = await open();
    nightInProgress(day(0));
    await map.keep('AURORA', day(0));
    alert.status = null;
    await map.at(`${day(1)}T00:05:00Z`);
    expect([map.now().date, map.now().nightDate]).toEqual([day(1), day(0)]);
  });

  it('keeps an ended night the reader picks again, even one it has just let go', async () => {
    const map = await open();
    nightInProgress(day(0));
    await map.keep('AURORA', day(0));
    nightInProgress(day(1));
    await map.at(`${day(1)}T08:00:00Z`);
    expect(map.now().localNightDate).toBeNull();
    await map.keep('AURORA', day(0));
    await map.at(`${day(1)}T08:05:00Z`);
    expect(map.now().nightDate).toBe(day(0));
  });

  it('ends a Lite reader’s kept night when the date moves at midnight, with no status to ask', async () => {
    const map = await open({ isLite: true });
    await map.keep('ASTRO', day(0));
    await map.at(`${day(1)}T00:05:00Z`);
    expect([map.now().localNightDate, map.now().nightDate]).toEqual([null, day(1)]);
  });

  it('keeps an ended night picked straight from one that was running', async () => {
    const map = await open();
    nightInProgress(day(1));
    await map.keep('AURORA');
    await map.keep('AURORA', day(0));
    await map.at(`${day(0)}T15:05:00Z`);
    expect(map.now().nightDate).toBe(day(0));
  });

  const nightRow = (date) => ({ kind: 'aurora', eventType: 'AURORA', date, inForecastDomain: true });
  const arrive = (map, date) => act(async () => { map.now().followWindowRow(nightRow(date)); });

  it('gives way to a card pressed in the same commit as the roll', async () => {
    const map = await open();
    await map.keep('AURORA');
    await map.at(`${day(1)}T00:05:00Z`, () => map.now().openDoor({ date: day(1), eventType: 'SUNSET' }));
    expect([map.now().localNightDate, map.now().date]).toEqual([null, day(1)]);
  });

  it('gives way to a card pressed before the roll, and stays gone after it', async () => {
    const map = await open();
    await map.keep('AURORA');
    await act(async () => { map.now().openDoor({ date: day(2), eventType: 'SUNSET' }); });
    expect(map.now().localNightDate).toBeNull();
    await map.at(`${day(1)}T00:05:00Z`);
    expect(map.now().nightDate).toBe(day(2));
  });

  it.each([['the aurora banner', 'aurora'], ['a night’s address', 'astro']])(
    'holds through %s and the roll in one commit, then gives way to its row', async (_door, kind) => {
      const map = await open();
      await map.keep('AURORA');
      await map.at(`${day(1)}T00:05:00Z`, () => map.now().openDoor({ kind, date: day(1) }));
      expect(map.now().nightDate).toBe(FAR);
      await arrive(map, day(1));
      expect([map.now().localNightDate, map.now().nightDate]).toEqual([null, day(1)]);
    },
  );

  it.each([['the aurora banner', 'aurora'], ['a night’s address', 'astro']])(
    'holds through %s until its row comes, after the roll too', async (_door, kind) => {
      const map = await open();
      await map.keep('AURORA');
      await act(async () => { map.now().openDoor({ kind, date: day(2) }); });
      await map.at(`${day(1)}T00:05:00Z`);
      expect(map.now().nightDate).toBe(FAR);
      await arrive(map, day(2));
      expect([map.now().localNightDate, map.now().nightDate]).toEqual([null, day(2)]);
    },
  );

  it('keeps a night picked after a door that left the date alone', async () => {
    const map = await open();
    await act(async () => { map.now().openDoor({ date: day(0), eventType: 'SUNSET' }); });
    await map.keep('AURORA');
    await map.at(`${day(1)}T00:05:00Z`);
    expect(map.now().nightDate).toBe(FAR);
  });

  it('follows the clock where nothing was chosen', async () => {
    const map = await open();
    await act(async () => { map.now().setEventType('AURORA'); });
    await map.at(`${day(1)}T00:05:00Z`);
    expect(map.now().nightDate).toBe(day(1));
  });
});
