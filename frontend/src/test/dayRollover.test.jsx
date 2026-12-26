/**
 * The UK day changing under an open page. `useMapDateDomain` is the hook `App` calls, so its redraw at UK midnight is
 * what renames every day on the screen; the briefing provider below it is real, its requests are spies.
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, renderHook, screen } from '@testing-library/react';
import { useMapDateDomain } from '../hooks/useMapDateDomain.js';
import { WindowFirstBriefingProvider, useWindowFirstBriefing } from '../context/WindowFirstBriefingContext.jsx';
import { dayName } from '../utils/dayNames.js';
import { setRewind } from '../utils/rewind.js';
import { getDailyBriefing } from '../api/briefingApi.js';

const clock = vi.hoisted(() => ({ read: null }));
vi.mock('../utils/rewind.js', async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, appNow: () => (clock.read ? clock.read() : actual.appNow()) };
});
vi.mock('../hooks/useAuroraStatus.js', () => ({ useAuroraStatus: () => ({ status: null }) }));
vi.mock('../api/briefingApi.js', () => ({ getDailyBriefing: vi.fn(() => Promise.resolve(null)) }));
vi.mock('../api/briefingEvaluationApi.js', () => ({ getAllEvaluationScores: vi.fn(() => Promise.resolve([])) }));
vi.mock('../api/travelDayApi.js', () => ({ fetchTravelDayRanges: vi.fn(() => Promise.resolve([])) }));
vi.mock('../api/settingsApi.js', () => ({ getReach: vi.fn(() => Promise.resolve({})) }));
vi.mock('../context/AuthContext.jsx', () => ({ useAuth: () => ({ role: 'PRO_USER', username: 'reader' }) }));

const MINUTE = 60 * 1000;
const OPTIONS = { locations: [], rewind: null, role: 'PRO_USER', streamsReady: false };
/** A minute before the UK midnight that ends 14 August 2026 (BST). */
const BEFORE = '2026-08-14T22:59:00Z';
const advance = (ms) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const days = (result) => [result.current.todayStr, result.current.tomorrowStr];
const mount = (options = OPTIONS) => renderHook(() => useMapDateDomain(options));
/** One place with two sunsets ahead, so the picked date is not the one the map would choose. */
const WITH_A_PLACE = {
  ...OPTIONS,
  locations: [{
    name: 'Bamburgh',
    forecastsByDate: new Map(['2026-08-15', '2026-08-16'].map(
      (date) => [date, { sunrise: null, sunset: { solarEventTime: `${date}T19:35:00` } }],
    )),
  }],
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
  vi.setSystemTime(new Date(BEFORE));
  localStorage.clear();
  vi.clearAllMocks();
});

afterEach(() => {
  clock.read = null;
  setRewind(null);
  vi.useRealTimers();
  delete document.visibilityState;
});

describe('the UK day changing under an open page', () => {
  it.each([
    ['the clocks go forward, the night before', '2026-03-28T23:59:00Z', '2026-03-29', '2026-03-30'],
    ['the clocks go forward, the 23-hour day ends', '2026-03-29T22:59:00Z', '2026-03-30', '2026-03-31'],
    ['the clocks go back, the night before', '2026-10-24T22:59:00Z', '2026-10-25', '2026-10-26'],
    ['the clocks go back, the 25-hour day ends', '2026-10-25T23:59:00Z', '2026-10-26', '2026-10-27'],
  ])('moves today and tomorrow on by itself when %s', async (_name, from, today, tomorrow) => {
    vi.setSystemTime(new Date(from));
    const { result } = mount();
    const before = days(result);
    // Two separate steps: a redraw asked for too early would otherwise be drawn only once both had passed.
    await advance(59 * 1000);
    expect(days(result)).toEqual(before);
    await advance(2 * 1000);

    expect(days(result)).toEqual([today, tomorrow]);
  });

  it('turns over at UK midnight for a reader whose own zone is behind it', async () => {
    const zone = process.env.TZ;
    process.env.TZ = 'America/Los_Angeles';
    try {
      const { result } = mount();
      await advance(2 * MINUTE);

      expect(days(result)).toEqual(['2026-08-15', '2026-08-16']);
    } finally {
      process.env.TZ = zone;
    }
  });

  it('turns over as soon as a sleeping page is looked at again', async () => {
    const { result } = mount();
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
    vi.setSystemTime(new Date('2026-08-15T06:00:00Z'));
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });

    expect(days(result)).toEqual(['2026-08-15', '2026-08-16']);
  });

  it('turns over again the following midnight', async () => {
    const { result } = mount();
    await advance(2 * MINUTE);
    await advance(24 * 60 * MINUTE);

    expect(days(result)).toEqual(['2026-08-16', '2026-08-17']);
  });

  it('keeps the date the reader picked', async () => {
    const { result } = mount(WITH_A_PLACE);
    act(() => { result.current.selectDate('2026-08-16'); });
    await advance(2 * MINUTE);

    expect([result.current.effectiveDate, result.current.dateChoice]).toEqual(['2026-08-16', 1]);
  });

  it.each([1, 2, 3, 4])('never holds two days apart when midnight passes at clock read %i', (turn) => {
    let reads = 0;
    clock.read = () => {
      reads += 1;
      return new Date(reads < turn ? '2026-08-14T22:59:59.999Z' : '2026-08-14T23:00:00.001Z');
    };
    const { result } = mount();

    expect(['2026-08-14 2026-08-15', '2026-08-15 2026-08-16']).toContain(days(result).join(' '));
  });

  it('draws again when midnight passed between the draw and its effects', async () => {
    let reads = 0;
    clock.read = () => {
      reads += 1;
      return new Date(reads === 1 ? '2026-08-14T22:59:59.999Z' : '2026-08-14T23:00:00.200Z');
    };
    const { result } = mount();
    await advance(1);

    expect(days(result)).toEqual(['2026-08-15', '2026-08-16']);
  });

  it('stands still under Rewind, with no timer', async () => {
    setRewind('2026-08-10T21:00:00Z');
    const { result } = mount();
    const timers = vi.getTimerCount();
    await advance(48 * 60 * MINUTE);

    expect([timers, ...days(result)]).toEqual([0, '2026-08-10', '2026-08-11']);
  });

  it('leaves no timer behind', () => {
    const { unmount } = mount();
    const armed = vi.getTimerCount();
    unmount();

    expect([armed, vi.getTimerCount()]).toEqual([1, 0]);
  });
});

function Name() {
  const { todayStr } = useWindowFirstBriefing();
  return <p data-testid="name">{dayName('2026-08-15', todayStr).label}</p>;
}

const drawnPage = vi.fn();
/** The hook over the provider, as `App` over `AppScreen`. */
function Page() {
  useMapDateDomain(OPTIONS);
  drawnPage();
  return <WindowFirstBriefingProvider><Name /></WindowFirstBriefingProvider>;
}

describe('This week over midnight', () => {
  it('renames tomorrow as today, once, without fetching the briefing again', async () => {
    await act(async () => { render(<Page />); });
    expect(screen.getByTestId('name')).toHaveTextContent('Tomorrow');
    const drawn = drawnPage.mock.calls.length;
    const asked = getDailyBriefing.mock.calls.length;
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
    vi.setSystemTime(new Date('2026-08-14T23:00:30Z'));
    await advance(31 * 1000);

    expect(screen.getByTestId('name')).toHaveTextContent('Today');
    await advance(5 * MINUTE);
    expect([drawnPage.mock.calls.length - drawn, getDailyBriefing.mock.calls.length - asked]).toEqual([1, 0]);
  });
});
