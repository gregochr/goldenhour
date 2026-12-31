import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import {
  useMapNight, useMapNightPreview, useMapLiveNight,
} from '../hooks/useMapNight.js';
import { useNightSequence } from '../hooks/useNightNav.js';
import { getAstroConditions } from '../api/astroApi.js';
import { getAuroraForecastResults } from '../api/auroraApi.js';
import { auroraBlock, darkSkyBlock, night as servedNight, readyNights } from './nightFixtures.js';

const aurora = vi.hoisted(() => ({ status: null, liteAlert: null, viewline: null }));
vi.mock('../hooks/useAuroraStatus.js', () => ({
  useAuroraStatus: () => ({ status: aurora.status, liteAlert: aurora.liteAlert }),
}));
vi.mock('../hooks/useAuroraViewline.js', () => ({ useAuroraViewline: () => ({ viewline: aurora.viewline }) }));
vi.mock('../api/auroraApi.js', () => ({
  getAuroraLocations: vi.fn().mockResolvedValue([]),
  getAuroraForecastResults: vi.fn().mockResolvedValue([]),
}));
vi.mock('../api/astroApi.js', () => ({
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
    const result = await draw(useMapNight, args);
    expect(result.current).toMatchObject({
      auroraNight: TODAY, auroraAlertLevel: null, liveAuroraOnScreen: true, viewlineEligible: false,
      showViewlineUpsell: false,
    });
  });

  it('offers aurora and the viewline on a live alert, for the alert’s night only', async () => {
    aurora.status = ALERT;
    const result = await draw(useMapNight, args);
    expect(result.current).toMatchObject({
      auroraAlertLevel: 'MODERATE', viewlineEligible: true,
    });
    const other = await draw(useMapNight, { ...args, nightDate: '2026-10-23' });
    expect(other.current).toMatchObject({ liveAuroraOnScreen: false, viewlineEligible: false });
  });

  it('keeps the served night in progress for a Lite reader, who has no aurora status', async () => {
    vi.setSystemTime(new Date(`${TODAY}T01:00:00Z`));
    const served = { currentNightDate: '2026-10-21', currentNightEndsAt: `${TODAY}T06:00:00Z` };
    const result = await draw(useMapNight, { ...args, role: 'LITE_USER', served });
    expect(result.current.auroraNight).toBe('2026-10-21');
  });

  it('shows a Lite reader the upsell for a shown alert until it is dismissed', async () => {
    // The alert answers for last night (no end served), so the chip's night is the alert's, not today.
    aurora.liteAlert = { ...ALERT, currentNightDate: '2026-10-21' };
    const result = await draw(useMapNight, { ...args, role: 'LITE_USER' });
    expect(result.current).toMatchObject({
      showViewlineUpsell: true, auroraAlertLevel: 'MODERATE', auroraAlertNight: '2026-10-21',
    });
    act(() => { result.current.setViewlineUpsellDismissed(true); });
    expect(result.current.showViewlineUpsell).toBe(false);
  });
});

const night = (over = {}) => ({
  auroraStatus: null, auroraNight: TODAY, auroraScores: {}, storedAuroraAnswer: null, astroAnswer: null, ...over,
});

describe('useMapNightPreview', () => {
  const NONE = [];
  const ASTRO_DATES = [TODAY, '2026-10-23'];

  it('fetches the nights it is given, each kind from its own list, and draws the night on screen', async () => {
    getAstroConditions.mockClear().mockImplementation((d) => Promise.resolve([{ locationName: `astro-${d}` }]));
    getAuroraForecastResults.mockClear().mockResolvedValue([]);
    const result = await draw(useMapNightPreview, {
      night: night(), eventType: 'ASTRO', nightDate: TODAY, astroPreviewDates: ASTRO_DATES, auroraPreviewDates: NONE,
    });
    expect([...result.current.astroConditionsByDate.keys()]).toEqual(ASTRO_DATES);
    expect(Object.keys(result.current.astroScores)).toEqual([`astro-${TODAY}`]);
    expect(result.current.auroraResultsByDate.size).toBe(0);
    expect(getAuroraForecastResults).not.toHaveBeenCalled();
  });

  it('asks about only the served nights that are scored for that layer', async () => {
    const nights = [
      servedNight(TODAY, { aurora: auroraBlock() }),
      servedNight('2026-10-23', { darkSky: darkSkyBlock({ scored: false }) }),
      servedNight('2026-10-24'),
    ];
    const result = await draw(useNightSequence, {
      nights: readyNights(nights), interests: null, eventType: 'ASTRO', nightDate: TODAY, mapTodayStr: TODAY,
      forecastDates: [TODAY], choices: { layerByDate: {}, showDarkSkyVisit: false },
    });
    expect(result.current.astroPreviewDates).toEqual([TODAY, '2026-10-24']);
    expect(result.current.auroraPreviewDates).toEqual([TODAY]);
  });
});

describe('useMapLiveNight', () => {
  const scores = { Bamburgh: { location: { name: 'Bamburgh' }, stars: 4 } };
  const none = new Map();

  it('adds the live night’s rows on a real alert with nothing stored', async () => {
    const result = await draw(useMapLiveNight, {
      night: night({ auroraStatus: ALERT, auroraScores: scores }), role: 'PRO_USER', auroraResultsByDate: none,
    });
    expect(result.current.realAlert).toBe(true);
    expect(result.current.auroraNightRows.get(TODAY)).toEqual([{ locationName: 'Bamburgh', stars: 4, nightStart: null }]);
  });

  it('takes a stored night outside the preview from its own answer', async () => {
    const rows = { Bamburgh: { locationName: 'Bamburgh', stars: 3 } };
    const result = await draw(useMapLiveNight, {
      night: night({ auroraStatus: ALERT, storedAuroraAnswer: { night: TODAY, byName: rows } }),
      role: 'PRO_USER',
      auroraResultsByDate: none,
    });
    expect(result.current.auroraNightRows.get(TODAY)).toEqual([rows.Bamburgh]);
  });

  const tonightStored = { auroraStatus: ALERT };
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

  it('adds a live place the stored run missed, the stored rating winning where both rate one', async () => {
    const preview = new Map([[TODAY, [{ locationName: 'Craster', stars: 5 }]]]);
    const live = {
      Craster: { location: { name: 'Craster' }, stars: 1 }, Bamburgh: { location: { name: 'Bamburgh' }, stars: 4 },
    };
    const result = await draw(useMapLiveNight, {
      night: night({ ...tonightStored, auroraScores: live }), role: 'PRO_USER', auroraResultsByDate: preview,
    });
    expect(result.current.auroraNightRows.get(TODAY).map((r) => [r.locationName, r.stars]).sort())
      .toEqual([['Bamburgh', 4], ['Craster', 5]]);
  });

  it('hands back the stored map itself with no alert', async () => {
    const result = await draw(useMapLiveNight, { night: night(), role: 'PRO_USER', auroraResultsByDate: none });
    expect(result.current.auroraNightRows).toBe(none);
  });
});
