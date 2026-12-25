import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import {
  useMapNight, useMapNightPreview, useMapLiveNight, useMapNightOnScreen,
} from '../hooks/useMapNight.js';

const aurora = vi.hoisted(() => ({ status: null, liteAlert: null, viewline: null }));
vi.mock('../hooks/useAuroraStatus.js', () => ({
  useAuroraStatus: () => ({ status: aurora.status, liteAlert: aurora.liteAlert }),
}));
vi.mock('../hooks/useAuroraViewline.js', () => ({ useAuroraViewline: () => ({ viewline: aurora.viewline }) }));
vi.mock('../api/auroraApi.js', () => ({
  getAuroraLocations: vi.fn().mockResolvedValue([]),
  getAuroraNights: vi.fn().mockResolvedValue({ nights: [], currentNightEndsAt: null }),
  getAuroraForecastAvailableDates: vi.fn().mockResolvedValue([]),
  getAuroraForecastResults: vi.fn().mockResolvedValue([]),
}));
vi.mock('../api/astroApi.js', () => ({
  getAstroAvailableDates: vi.fn().mockResolvedValue([]),
  getAstroConditions: vi.fn().mockResolvedValue([]),
}));

const TODAY = '2026-10-22';
const ALERT = {
  level: 'MODERATE', active: true, simulated: false, currentNightDate: TODAY, currentNightEndsAt: null,
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(`${TODAY}T20:00:00Z`));
  Object.assign(aurora, { status: null, liteAlert: null, viewline: null });
});
afterEach(() => { vi.useRealTimers(); });

async function draw(hook, props) {
  let view;
  await act(async () => { view = renderHook(hook, { initialProps: props }); });
  return view.result;
}

describe('useMapNight', () => {
  const args = { role: 'PRO_USER', eventType: 'AURORA', nightDate: TODAY };

  it('is quiet with no alert: today’s night, no viewline, no aurora to offer', async () => {
    aurora.status = { active: false, currentNightDate: TODAY };
    const result = await draw(useMapNight, args);
    expect(result.current).toMatchObject({
      auroraNight: TODAY, auroraAlertLevel: null, liveAuroraOnScreen: true, viewlineEligible: false,
      showViewlineUpsell: false, auroraAvailable: false,
    });
  });

  it('offers aurora and the viewline on a live alert, for the alert’s night only', async () => {
    aurora.status = ALERT;
    const result = await draw(useMapNight, args);
    expect(result.current).toMatchObject({
      auroraAlertLevel: 'MODERATE', viewlineEligible: true, auroraAvailable: true,
    });
    const other = await draw(useMapNight, { ...args, nightDate: '2026-10-23' });
    expect(other.current).toMatchObject({ liveAuroraOnScreen: false, viewlineEligible: false });
  });

  it('shows a Lite reader the upsell for a shown alert until it is dismissed', async () => {
    // The alert answers for last night (no end served), so the chip's night is the alert's, not today.
    aurora.liteAlert = { ...ALERT, currentNightDate: '2026-10-21' };
    const result = await draw(useMapNight, { ...args, role: 'LITE_USER' });
    expect(result.current).toMatchObject({
      showViewlineUpsell: true, auroraAvailable: false, auroraAlertLevel: 'MODERATE', auroraAlertNight: '2026-10-21',
    });
    act(() => { result.current.setViewlineUpsellDismissed(true); });
    expect(result.current.showViewlineUpsell).toBe(false);
  });
});

const night = (over = {}) => ({
  auroraStatus: null, auroraNight: TODAY, auroraDatesLoaded: true, auroraAvailableDates: [], astroAvailableDates: [],
  auroraScores: {}, storedAuroraAnswer: null, astroAnswer: null, ...over,
});

describe('useMapNightPreview', () => {
  const horizonDates = [TODAY, '2026-10-23'];
  const dates = [TODAY, '2026-10-23', '2026-11-30'];

  it('previews only the nights inside the horizon', async () => {
    const props = {
      night: night({ astroAvailableDates: dates, auroraAvailableDates: dates }),
      eventType: 'ASTRO', nightDate: TODAY, mapTodayStr: TODAY, horizonDates,
    };
    const result = await draw(useMapNightPreview, props);
    expect(result.current.astroPreviewDates).toEqual(horizonDates);
    expect(result.current.auroraPreviewDates).toEqual(horizonDates);
  });

  it.each([
    ['ASTRO', 'astroPreviewDates', 'auroraPreviewDates'],
    ['AURORA', 'auroraPreviewDates', 'astroPreviewDates'],
  ])('adds the ended night on screen to the %s preview alone', async (eventType, mine, other) => {
    const ended = '2026-10-20';
    const props = {
      night: night({ astroAvailableDates: [ended], auroraAvailableDates: [ended] }),
      eventType, nightDate: ended, mapTodayStr: TODAY, horizonDates,
    };
    const result = await draw(useMapNightPreview, props);
    expect(result.current[mine]).toEqual([ended]);
    expect(result.current[other]).toEqual([]);
  });
});

describe('useMapLiveNight', () => {
  const scores = { Bamburgh: { location: { name: 'Bamburgh' }, stars: 4 } };
  const none = new Map();

  it('adds the live night’s rows on a real alert with nothing stored', async () => {
    const result = await draw(useMapLiveNight, {
      night: night({ auroraStatus: ALERT, auroraScores: scores }), role: 'PRO_USER', auroraResultsByDate: none,
    });
    expect(result.current).toMatchObject({ realAlert: true, liveNightOffered: true });
    expect(result.current.auroraNightRows.get(TODAY)).toEqual([{ locationName: 'Bamburgh', stars: 4, nightStart: null }]);
  });

  it('takes a stored night outside the preview from its own answer', async () => {
    const rows = { Bamburgh: { locationName: 'Bamburgh', stars: 3 } };
    const result = await draw(useMapLiveNight, {
      night: night({
        auroraStatus: ALERT, auroraAvailableDates: [TODAY], storedAuroraAnswer: { night: TODAY, byName: rows },
      }),
      role: 'PRO_USER',
      auroraResultsByDate: none,
    });
    expect(result.current.liveNightOffered).toBe(false);
    expect(result.current.auroraNightRows.get(TODAY)).toEqual([rows.Bamburgh]);
  });

  const tonightStored = {
    auroraStatus: ALERT, auroraAvailableDates: [TODAY, '2026-10-23'],
  };
  const rowsOf = { Bamburgh: { locationName: 'Bamburgh', stars: 3 } };

  it('leaves tonight’s row alone while the selected answer is another night’s', async () => {
    const result = await draw(useMapLiveNight, {
      night: night({ ...tonightStored, storedAuroraAnswer: { night: '2026-10-23', byName: rowsOf } }),
      role: 'PRO_USER',
      auroraResultsByDate: none,
    });
    expect(result.current.auroraNightRows).toBe(none);
  });

  it('keeps the preview’s rows for tonight over the selected answer', async () => {
    const preview = new Map([[TODAY, [{ locationName: 'Craster', stars: 5 }]]]);
    const result = await draw(useMapLiveNight, {
      night: night({ ...tonightStored, storedAuroraAnswer: { night: TODAY, byName: rowsOf } }),
      role: 'PRO_USER',
      auroraResultsByDate: preview,
    });
    expect(result.current.auroraNightRows).toBe(preview);
  });

  it('adds no stored row for a night the stored list does not name', async () => {
    const result = await draw(useMapLiveNight, {
      night: night({
        auroraStatus: ALERT, auroraDatesLoaded: false, storedAuroraAnswer: { night: TODAY, byName: rowsOf },
      }),
      role: 'PRO_USER',
      auroraResultsByDate: none,
    });
    expect(result.current.auroraNightRows).toBe(none);
  });

  it('hands back the stored map itself with no alert', async () => {
    const result = await draw(useMapLiveNight, { night: night(), role: 'PRO_USER', auroraResultsByDate: none });
    expect(result.current.auroraNightRows).toBe(none);
  });
});

describe('useMapNightOnScreen', () => {
  const base = {
    night: night({ auroraAvailableDates: ['2026-10-21'] }), isAstroMode: false, isAuroraMode: false,
    eventType: 'SUNSET', nightDate: TODAY, liveNightOffered: false,
  };

  it('names no night on a solar window, and the stored aurora dates as they are', async () => {
    const result = await draw(useMapNightOnScreen, base);
    expect(result.current.nightOnScreen).toBeNull();
    expect(result.current.eventAuroraDates).toBe(base.night.auroraAvailableDates);
  });

  it.each([['ASTRO', 'isAstroMode'], ['AURORA', 'isAuroraMode']])('names the %s night, with the live one', async (eventType, mode) => {
    const result = await draw(useMapNightOnScreen, {
      ...base, [mode]: true, eventType, liveNightOffered: true,
    });
    expect(result.current.nightOnScreen).toEqual({ eventType, date: TODAY });
    expect(result.current.eventAuroraDates).toEqual(['2026-10-21', TODAY]);
  });
});
