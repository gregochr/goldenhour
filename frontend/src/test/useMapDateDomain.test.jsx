import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useMapDateDomain } from '../hooks/useMapDateDomain.js';
import { setRewind } from '../utils/rewind.js';

/**
 * The Map's date domain, on its own (shell-app-split-plan.md, step A7). The aurora status is the one thing
 * stood in for, and the map chunk's preload is a spy; the clock is pinned to a UK summer day so every date
 * below is a literal.
 */

const mockAurora = vi.hoisted(() => ({ status: null }));
vi.mock('../hooks/useAuroraStatus.js', () => ({ useAuroraStatus: () => ({ status: mockAurora.status }) }));
vi.mock('../utils/mapChunk.js', () => ({ preloadMapChunk: vi.fn() }));

import { preloadMapChunk } from '../utils/mapChunk.js';

/** 11:00 UK on 14 August 2026: the sun sets at 20:37 UK, so the next event is today's sunset. */
const MIDDAY = '2026-08-14T10:00:00Z';
/** 02:00 UK on 14 August: the night in progress began on the 13th. */
const SMALL_HOURS = '2026-08-14T01:00:00Z';
const REAL_STRONG = {
  active: true, level: 'STRONG', currentNightDate: '2026-08-13',
  currentNightEndsAt: '2026-08-14T04:00:00Z', simulated: false,
};

const colour = (sunsetUtc) => ({ sunrise: null, sunset: { solarEventTime: sunsetUtc } });
const bamburghDates = () => new Map([
  ['2026-08-13', colour('2026-08-13T19:39:00')],
  ['2026-08-14', colour('2026-08-14T19:37:00')],
  ['2026-08-15', colour('2026-08-15T19:35:00')],
  ['2026-08-18', colour('2026-08-18T19:28:00')],
]);
const place = (name, forecastsByDate, over = {}) => ({
  name, enabled: true, locationType: ['SEASCAPE'], forecastsByDate, ...over,
});
const BAMBURGH = place('Bamburgh', bamburghDates());
const ALNMOUTH = place('Alnmouth', new Map([['2026-08-14', colour('2026-08-14T19:38:00')]]));
const HIDE = place('Gosforth Nature Reserve', new Map([['2026-08-14', { sunrise: null, sunset: null }]]), {
  locationType: ['WILDLIFE'],
});
const EMPTY = place('Embleton', new Map());

const FRESH = { locations: [BAMBURGH], rewind: null, role: 'PRO_USER', streamsReady: false };
/** Renders at 02:00 UK with a real STRONG alert running, so the night in progress is the 13th. */
const renderInSmallHours = (over = {}) => {
  vi.setSystemTime(new Date(SMALL_HOURS));
  mockAurora.status = REAL_STRONG;
  return render(over);
};
const render = (over = {}) => renderHook((props) => useMapDateDomain(props), { initialProps: { ...FRESH, ...over } });

let cancelPreload;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(MIDDAY));
  mockAurora.status = null;
  vi.clearAllMocks();
  cancelPreload = vi.fn();
  preloadMapChunk.mockReturnValue(cancelPreload);
});

afterEach(() => {
  setRewind(null);
  vi.useRealTimers();
});

describe('useMapDateDomain — the visible locations', () => {
  it('lists them by name', () => {
    const { result } = render({ locations: [BAMBURGH, ALNMOUTH] });

    expect(result.current.visibleLocations.map((l) => l.name)).toEqual(['Alnmouth', 'Bamburgh']);
  });

  it('leaves out a disabled location', () => {
    const { result } = render({ locations: [BAMBURGH, place('Seahouses', new Map(), { enabled: false })] });

    expect(result.current.visibleLocations.map((l) => l.name)).toEqual(['Bamburgh']);
  });

  it('keeps a location that says nothing about being enabled', () => {
    const { result } = render({ locations: [place('Seahouses', new Map(), { enabled: undefined })] });

    expect(result.current.visibleLocations.map((l) => l.name)).toEqual(['Seahouses']);
  });

  it('does not reorder the list it was given', () => {
    const given = [BAMBURGH, ALNMOUTH];
    render({ locations: given });

    expect(given.map((l) => l.name)).toEqual(['Bamburgh', 'Alnmouth']);
  });

  it('keeps the same list while the locations are the same', () => {
    const given = [BAMBURGH, ALNMOUTH];
    const { result, rerender } = render({ locations: given });
    const before = result.current.visibleLocations;
    rerender({ ...FRESH, locations: given, role: 'ADMIN' });

    expect(result.current.visibleLocations).toBe(before);
  });

  it('follows a new list of locations', () => {
    const { result, rerender } = render({ locations: [BAMBURGH] });
    rerender({ ...FRESH, locations: [BAMBURGH, ALNMOUTH] });

    expect(result.current.visibleLocations.map((l) => l.name)).toEqual(['Alnmouth', 'Bamburgh']);
  });
});

describe('useMapDateDomain — the dates that get a window', () => {
  it('are the colour dates up to This week\'s last day, past ones kept', () => {
    const { result } = render();

    expect(result.current.allDates).toEqual(['2026-08-13', '2026-08-14', '2026-08-15']);
  });

  it('leave out a date holding only a wildlife hide\'s hourly rows', () => {
    const { result } = render({ locations: [HIDE] });

    expect(result.current.allDates).toEqual([]);
  });

  it('follow a new list of locations', () => {
    const { result, rerender } = render({ locations: [ALNMOUTH] });
    rerender({ ...FRESH, locations: [BAMBURGH] });

    expect(result.current.allDates).toEqual(['2026-08-13', '2026-08-14', '2026-08-15']);
  });

  it('widen when the UK date moves on under an open tab', () => {
    const { result, rerender } = render();
    vi.setSystemTime(new Date('2026-08-15T10:00:00Z'));
    rerender({ ...FRESH });

    expect(result.current.allDates).toEqual(['2026-08-13', '2026-08-14', '2026-08-15', '2026-08-18']);
  });

  it('keep a date beyond the cut that the briefing serves', () => {
    const { result } = render();
    act(() => { result.current.setServedDates(['2026-08-18']); });

    expect(result.current.allDates).toEqual(['2026-08-13', '2026-08-14', '2026-08-15', '2026-08-18']);
  });

  it('do not invent a date the briefing serves but nothing was forecast for', () => {
    const { result } = render();
    act(() => { result.current.setServedDates(['2026-08-19']); });

    expect(result.current.allDates).toEqual(['2026-08-13', '2026-08-14', '2026-08-15']);
  });
});

describe('useMapDateDomain — whether the forecast returned anything', () => {
  it('is true when a visible location has a date', () => {
    const { result } = render();

    expect(result.current.hasForecastData).toBe(true);
  });

  it('is true for a hides-only forecast, whose dates list is empty', () => {
    const { result } = render({ locations: [HIDE] });

    expect(result.current.hasForecastData).toBe(true);
  });

  it('is false when no visible location has a date', () => {
    const { result } = render({ locations: [EMPTY] });

    expect(result.current.hasForecastData).toBe(false);
  });

  it('is false when only a disabled location has a date', () => {
    const { result } = render({ locations: [{ ...BAMBURGH, enabled: false }] });

    expect(result.current.hasForecastData).toBe(false);
  });

  it('follows a new list of locations', () => {
    const { result, rerender } = render({ locations: [EMPTY] });
    rerender({ ...FRESH, locations: [BAMBURGH] });

    expect(result.current.hasForecastData).toBe(true);
  });
});

describe('useMapDateDomain — the automatic selection', () => {
  it('is none while no location is visible', () => {
    const { result } = render({ locations: [] });

    expect(result.current.autoSelection).toBe(null);
  });

  it('is today\'s sunset before it has gone', () => {
    const { result } = render();

    expect(result.current.autoSelection).toEqual({ date: '2026-08-14', eventType: 'SUNSET' });
  });

  it('is tomorrow\'s sunrise once the afterglow has gone', () => {
    vi.setSystemTime(new Date('2026-08-14T20:15:00Z'));
    const { result } = render();

    expect(result.current.autoSelection).toEqual({ date: '2026-08-15', eventType: 'SUNRISE' });
  });

  it('is read from the rewound clock while a rewind is set', () => {
    setRewind('2026-08-14T20:15:00Z');
    const { result } = render();

    expect(result.current.autoSelection).toEqual({ date: '2026-08-15', eventType: 'SUNRISE' });
  });

  it('follows a new list of locations', () => {
    const { result, rerender } = render({ locations: [] });
    rerender({ ...FRESH, locations: [BAMBURGH] });

    expect(result.current.autoSelection).toEqual({ date: '2026-08-14', eventType: 'SUNSET' });
  });

  it('characterises: the pick is not recomputed while the locations stand, whatever the clock does', () => {
    const { result, rerender } = render();
    const before = result.current.autoSelection;
    vi.setSystemTime(new Date('2026-08-14T20:15:00Z'));
    rerender({ ...FRESH });

    expect(result.current.autoSelection).toBe(before);
  });
});

describe('useMapDateDomain — today and tomorrow', () => {
  it('are the UK dates', () => {
    const { result } = render();

    expect(result.current.todayStr).toBe('2026-08-14');
  });

  it('name the day after, for tomorrow', () => {
    const { result } = render();

    expect(result.current.tomorrowStr).toBe('2026-08-15');
  });

  it('turn over at UK midnight, not UTC midnight', () => {
    vi.setSystemTime(new Date('2026-08-14T23:30:00Z'));
    const { result } = render();

    expect(result.current.todayStr).toBe('2026-08-15');
  });

  it('turn tomorrow over with it', () => {
    vi.setSystemTime(new Date('2026-08-14T23:30:00Z'));
    const { result } = render();

    expect(result.current.tomorrowStr).toBe('2026-08-16');
  });
});

describe('useMapDateDomain — the aurora offer', () => {
  it('names the night in progress, yesterday\'s date in the small hours', () => {
    const { result } = renderInSmallHours();

    expect(result.current.auroraNightStr).toBe('2026-08-13');
  });

  it('names today when there is no status', () => {
    const { result } = render();

    expect(result.current.auroraNightStr).toBe('2026-08-14');
  });

  it('is on for a Pro reader on a real alert', () => {
    const { result } = renderInSmallHours();

    expect(result.current.auroraTabOn).toBe(true);
  });

  it('is on for an Admin on a real alert', () => {
    const { result } = renderInSmallHours({ role: 'ADMIN' });

    expect(result.current.auroraTabOn).toBe(true);
  });

  it('is off for a Lite reader on a real alert', () => {
    const { result } = renderInSmallHours({ role: 'LITE_USER' });

    expect(result.current.auroraTabOn).toBe(false);
  });

  it('is off for a simulated alert', () => {
    vi.setSystemTime(new Date(SMALL_HOURS));
    mockAurora.status = { ...REAL_STRONG, simulated: true };
    const { result } = render();

    expect(result.current.auroraTabOn).toBe(false);
  });

  it('is off with no status', () => {
    const { result } = render();

    expect(result.current.auroraTabOn).toBe(false);
  });
});

describe('useMapDateDomain — whether the map is offered', () => {
  it('is on for forecast data alone', () => {
    const { result } = render();

    expect(result.current.mapOffered).toBe(true);
  });

  it('is on for a real alert alone', () => {
    const { result } = renderInSmallHours({ locations: [EMPTY] });

    expect(result.current.mapOffered).toBe(true);
  });

  it('is off with neither', () => {
    const { result } = render({ locations: [EMPTY] });

    expect(result.current.mapOffered).toBe(false);
  });
});

describe('useMapDateDomain — the selection', () => {
  it('is the date the rewind was chosen for, when there is one', () => {
    const { result } = render({ rewind: { to: MIDDAY, focus: { date: '2026-08-15', eventType: 'SUNSET' } } });

    expect(result.current.effectiveDate).toBe('2026-08-15');
  });

  it('is read from the rewind once, not again when it changes', () => {
    const { result, rerender } = render({ rewind: { to: MIDDAY, focus: { date: '2026-08-15', eventType: 'SUNSET' } } });
    rerender({ ...FRESH, rewind: { to: MIDDAY, focus: { date: '2026-08-14', eventType: 'SUNSET' } } });

    expect(result.current.effectiveDate).toBe('2026-08-15');
  });

  it('is the automatic date when nothing was chosen', () => {
    const { result } = render({ rewind: { to: MIDDAY, focus: null } });

    expect(result.current.effectiveDate).toBe('2026-08-14');
  });

  it('keeps the same selectDate across re-renders with new props', () => {
    const { result, rerender } = render();
    const before = result.current.selectDate;
    rerender({ ...FRESH, role: 'ADMIN', locations: [BAMBURGH, ALNMOUTH] });

    expect(result.current.selectDate).toBe(before);
  });

  it('takes a live date the reader picks', () => {
    const { result } = render();
    act(() => { result.current.selectDate('2026-08-15'); });

    expect(result.current.effectiveDate).toBe('2026-08-15');
  });

  it('refuses a past date picked without the past flag', () => {
    const { result } = render();
    act(() => { result.current.selectDate('2026-08-13'); });

    expect(result.current.effectiveDate).toBe('2026-08-14');
  });

  it('holds a past date picked with the past flag', () => {
    const { result } = render();
    act(() => { result.current.selectDate('2026-08-13', { isPast: true }); });

    expect(result.current.effectiveDate).toBe('2026-08-13');
  });

  it('drops the past flag on the next pick', () => {
    const { result } = render();
    act(() => { result.current.selectDate('2026-08-13', { isPast: true }); });
    act(() => { result.current.selectDate('2026-08-13'); });

    expect(result.current.effectiveDate).toBe('2026-08-14');
  });

  it('holds a night picked with the night flag', () => {
    const { result } = renderInSmallHours();
    act(() => { result.current.selectDate('2026-08-13', { isNight: true }); });

    expect(result.current.effectiveDate).toBe('2026-08-13');
  });

  it('drops the night flag on the next pick', () => {
    const { result } = renderInSmallHours();
    act(() => { result.current.selectDate('2026-08-13', { isNight: true }); });
    act(() => { result.current.selectDate('2026-08-13'); });

    expect(result.current.effectiveDate).toBe('2026-08-14');
  });
});

describe('useMapDateDomain — the date the pane is handed', () => {
  it('falls back to today when a selected night has ended', () => {
    const { result, rerender } = renderInSmallHours();
    act(() => { result.current.selectDate('2026-08-13', { isNight: true }); });
    vi.setSystemTime(new Date('2026-08-14T05:00:00Z'));
    rerender({ ...FRESH });

    expect(result.current.effectiveDate).toBe('2026-08-14');
  });

  it('refuses a past date the rewind seeded, which names no night', () => {
    const focus = { date: '2026-08-13', eventType: 'SUNSET' };
    const { result } = renderInSmallHours({ rewind: { to: SMALL_HOURS, focus } });

    expect(result.current.effectiveDate).toBe('2026-08-14');
  });

  it('is today for a hides-only forecast, which has no date to window', () => {
    const { result } = render({ locations: [HIDE] });

    expect(result.current.effectiveDate).toBe('2026-08-14');
  });

  it('is the aurora night when only a real alert offers the map', () => {
    const { result } = renderInSmallHours({ locations: [EMPTY] });

    expect(result.current.effectiveDate).toBe('2026-08-13');
  });

  it('is none when nothing offers the map', () => {
    const { result } = render({ locations: [EMPTY] });

    expect(result.current.effectiveDate).toBe(null);
  });
});

describe('useMapDateDomain — the preload of the map chunk', () => {
  it('does not start before the page has painted', () => {
    render({ streamsReady: false });

    expect(preloadMapChunk).toHaveBeenCalledTimes(0);
  });

  it('starts once the page has painted, for a reader with something to map', () => {
    render({ streamsReady: true });

    expect(preloadMapChunk).toHaveBeenCalledTimes(1);
  });

  it('does not start for a reader with nothing to map', () => {
    render({ streamsReady: true, locations: [EMPTY] });

    expect(preloadMapChunk).toHaveBeenCalledTimes(0);
  });

  it('starts when the page paints after the forecast arrived', () => {
    const { rerender } = render({ streamsReady: false });
    rerender({ ...FRESH, streamsReady: true });

    expect(preloadMapChunk).toHaveBeenCalledTimes(1);
  });

  it('starts when the forecast arrives after the page painted', () => {
    const { rerender } = render({ streamsReady: true, locations: [EMPTY] });
    rerender({ ...FRESH, streamsReady: true, locations: [BAMBURGH] });

    expect(preloadMapChunk).toHaveBeenCalledTimes(1);
  });

  it('does not start again on a re-render that changes neither', () => {
    const { rerender } = render({ streamsReady: true });
    rerender({ ...FRESH, streamsReady: true, role: 'ADMIN' });

    expect(preloadMapChunk).toHaveBeenCalledTimes(1);
  });

  it('is cancelled when the map stops being offered', () => {
    const { rerender } = render({ streamsReady: true });
    rerender({ ...FRESH, streamsReady: true, locations: [EMPTY] });

    expect(cancelPreload).toHaveBeenCalledTimes(1);
  });

  it('is cancelled on unmount', () => {
    const { unmount } = render({ streamsReady: true });
    unmount();

    expect(cancelPreload).toHaveBeenCalledTimes(1);
  });

  it('is not cancelled while mounted', () => {
    render({ streamsReady: true });

    expect(cancelPreload).toHaveBeenCalledTimes(0);
  });

  it('has nothing to cancel when it never started', () => {
    const { unmount } = render({ streamsReady: false });
    unmount();

    expect(cancelPreload).toHaveBeenCalledTimes(0);
  });
});

describe('useMapDateDomain — a stale aurora status', () => {
  const STALE = { ...REAL_STRONG, currentNightEndsAt: '2026-08-14T04:00:00Z' };
  const renderStale = () => {
    mockAurora.status = STALE;
    return render({ locations: [EMPTY] });
  };

  it('names today for the night', () => {
    expect(renderStale().result.current.auroraNightStr).toBe('2026-08-14');
  });

  it('does not offer the map', () => {
    expect(renderStale().result.current.auroraTabOn).toBe(false);
  });

  it('leaves the map unoffered', () => {
    expect(renderStale().result.current.mapOffered).toBe(false);
  });

  it('leaves no date for the pane', () => {
    expect(renderStale().result.current.effectiveDate).toBe(null);
  });
});

describe('useMapDateDomain — a rewound clock', () => {
  /** The system clock reads 02:00 on the 14th; the rewind says it is 05:00, after that night ended. */
  const renderRewound = () => {
    vi.setSystemTime(new Date(SMALL_HOURS));
    mockAurora.status = REAL_STRONG;
    setRewind('2026-08-14T05:00:00Z');
    return render();
  };

  it('moves tomorrow with it', () => {
    setRewind('2026-08-20T10:00:00Z');
    const { result } = render();

    expect(result.current.tomorrowStr).toBe('2026-08-21');
  });

  it('moves the aurora night with it', () => {
    expect(renderRewound().result.current.auroraNightStr).toBe('2026-08-14');
  });

  it('moves the aurora offer with it', () => {
    expect(renderRewound().result.current.auroraTabOn).toBe(false);
  });
});
