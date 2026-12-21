import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import App from '../App.jsx';
import { setRewind } from '../utils/rewind.js';
import { resetLinkTokenForTests } from '../utils/oneTimeLinkToken.js';
import { resetInviteTokenForTests } from '../utils/inviteLinkToken.js';

/**
 * What `App` derives for the Map's date domain and hands the shell and the Map pane (shell-app-split-plan.md,
 * step A7), written against the code before that domain moved into `hooks/useMapDateDomain.js`. The shell and
 * the pane are stand-ins that record the props `App` gives them; `requestIdleCallback` is held so first paint
 * can be told apart from what comes after it, and `utils/mapChunk.js` is mocked so the preload can be seen.
 */

const seen = vi.hoisted(() => ({ shell: null, pane: null }));

vi.mock('../utils/mapChunk.js', () => ({
  loadMapChunk: () => Promise.resolve({
    default: (props) => {
      seen.pane = props;
      return <div data-testid="pane-stub" />;
    },
  }),
  preloadMapChunk: vi.fn(),
}));
vi.mock('../utils/settingsModalChunk.js', () => ({
  loadSettingsModal: vi.fn(() => Promise.resolve({ default: () => null })),
  warmSettingsModal: vi.fn(),
}));
vi.mock('../components/WindowFirstShell.jsx', () => ({
  default: (props) => {
    seen.shell = props;
    return <div data-testid="shell-stub">{props.mapPane}</div>;
  },
}));
vi.mock('../hooks/useHealthStatus.js', () => ({
  useHealthStatus: () => ({ status: 'UP', services: [], checkedAt: null, degraded: false }),
}));
vi.mock('../api/forecastApi.js');
vi.mock('../api/settingsApi.js');
vi.mock('../api/lightApi.js');
vi.mock('../api/auroraApi.js');
vi.mock('../api/nlcApi.js');
vi.mock('../api/subRegionApi.js');
vi.mock('../api/authApi.js');

import { preloadMapChunk } from '../utils/mapChunk.js';
import { fetchForecasts, fetchLocations } from '../api/forecastApi.js';
import { getSettings, getReach } from '../api/settingsApi.js';
import { getTodaysLight } from '../api/lightApi.js';
import { getAuroraNights, getAuroraStatus, getAuroraAlert } from '../api/auroraApi.js';
import { getNlcSighting } from '../api/nlcApi.js';
import { getSubRegions } from '../api/subRegionApi.js';

/** 11:00 UK on 14 August; the sun sets at 20:37 UK, so the next event is today's sunset. */
const MIDDAY = '2026-08-14T10:00:00Z';
/** 02:00 UK on 14 August: the night in progress began on the 13th. */
const SMALL_HOURS = '2026-08-14T01:00:00Z';

/** A location's catalogue entry; the region and the enabled flag are the same for every place here. */
const catalogue = (id, name, [lat, lon], rest) => ({
  id, name, lat, lon, region: { name: 'Northumberland' }, enabled: true, ...rest,
});
const BAMBURGH = catalogue(7, 'Bamburgh', [55.608, -1.719], {
  locationType: ['SEASCAPE'], tideType: ['HIGH'], solarEventType: ['SUNRISE', 'SUNSET'], bortleClass: 4,
});
const GOSFORTH_HIDE = catalogue(21, 'Gosforth Nature Reserve', [55.0, -1.62], {
  locationType: ['WILDLIFE'], tideType: [], solarEventType: [], bortleClass: 5,
});

const colourRow = (date, targetType, sunset) => ({
  locationName: BAMBURGH.name,
  locationLat: String(BAMBURGH.lat),
  locationLon: String(BAMBURGH.lon),
  targetDate: date,
  targetType,
  solarEventTime: `${date}T${sunset}`,
  forecastRunAt: '2026-01-01T06:00:00',
  rating: 3,
});
const hideRow = (date) => ({
  locationName: GOSFORTH_HIDE.name,
  locationLat: String(GOSFORTH_HIDE.lat),
  locationLon: String(GOSFORTH_HIDE.lon),
  targetDate: date,
  targetType: 'HOURLY',
  solarEventTime: `${date}T09:00:00`,
  forecastRunAt: '2026-01-01T06:00:00',
  temperatureCelsius: 8,
});

/** The 13th (past), the 14th (today, both windows), the 15th, and the 18th (T+4, beyond This week's last day). */
const COLOUR_FORECASTS = [
  colourRow('2026-08-13', 'SUNSET', '19:39:00'),
  colourRow('2026-08-14', 'SUNRISE', '04:30:00'),
  colourRow('2026-08-14', 'SUNSET', '19:37:00'),
  colourRow('2026-08-15', 'SUNSET', '19:35:00'),
  colourRow('2026-08-18', 'SUNSET', '19:28:00'),
];
const REAL_STRONG = {
  active: true, level: 'STRONG', currentNightDate: '2026-08-13',
  currentNightEndsAt: '2026-08-14T04:00:00Z', simulated: false,
};

/** The idle callbacks the page asked for and has not yet been given. */
let idleQueue;
const flushIdle = () => act(async () => {
  const due = idleQueue;
  idleQueue = [];
  due.forEach((callback) => callback());
});
const settle = () => act(async () => { await Promise.resolve(); await Promise.resolve(); });

/** Mounts `App` at the given instant with the given forecasts, locations and aurora status. */
const mountApp = async ({ now = MIDDAY, rows = COLOUR_FORECASTS, meta = [BAMBURGH], status = null } = {}) => {
  vi.setSystemTime(new Date(now));
  fetchForecasts.mockResolvedValue(rows);
  fetchLocations.mockResolvedValue(meta);
  getAuroraStatus.mockResolvedValue(status);
  let view;
  await act(async () => { view = render(<App />); });
  await settle();
  await settle();
  return view;
};

describe('App — the Map date domain', () => {
  let cancelPreload;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    resetInviteTokenForTests();
    resetLinkTokenForTests();
    idleQueue = [];
    localStorage.clear();
    localStorage.setItem('goldenhour_role', 'PRO_USER');
    window.cancelIdleCallback = vi.fn();
    localStorage.setItem('goldenhour_token', 'access');
    window.requestIdleCallback = vi.fn((callback) => idleQueue.push(callback));
    localStorage.setItem('goldenhour_refresh', 'refresh');
    window.history.replaceState(null, '', '/');
    seen.pane = null;
    seen.shell = null;
    vi.clearAllMocks();
    cancelPreload = vi.fn();
    preloadMapChunk.mockReturnValue(cancelPreload);
    getSettings.mockResolvedValue({ role: 'PRO_USER' });
    getReach.mockResolvedValue({});
    getTodaysLight.mockResolvedValue(null);
    getAuroraNights.mockResolvedValue({ nights: [], currentNightEndsAt: null });
    getAuroraAlert.mockResolvedValue(null);
    getNlcSighting.mockResolvedValue(null);
    getSubRegions.mockResolvedValue(null);
  });

  afterEach(() => {
    act(() => { cleanup(); });
    setRewind(null);
    vi.useRealTimers();
    delete window.requestIdleCallback;
    delete window.cancelIdleCallback;
    localStorage.clear();
  });

  describe('the preload of the map chunk', () => {
    it('does not start before first paint', async () => {
      await mountApp();

      expect(preloadMapChunk).toHaveBeenCalledTimes(0);
    });

    it('starts once after first paint for a reader with forecast data', async () => {
      await mountApp();
      await flushIdle();

      expect(preloadMapChunk).toHaveBeenCalledTimes(1);
    });

    it('does not start for a reader with nothing to map', async () => {
      await mountApp({ rows: [] });
      await flushIdle();

      expect(preloadMapChunk).toHaveBeenCalledTimes(0);
    });

    it('starts for a reader whose only offer is a real aurora alert', async () => {
      await mountApp({ now: SMALL_HOURS, rows: [], status: REAL_STRONG });
      await flushIdle();

      expect(preloadMapChunk).toHaveBeenCalledTimes(1);
    });

    it('is not cancelled while the app is mounted', async () => {
      await mountApp();
      await flushIdle();

      expect(cancelPreload).toHaveBeenCalledTimes(0);
    });

    it('is cancelled when the app unmounts', async () => {
      const { unmount } = await mountApp();
      await flushIdle();
      act(() => { unmount(); });

      expect(cancelPreload).toHaveBeenCalledTimes(1);
    });

    it('does not start again when the app re-renders', async () => {
      setRewind(MIDDAY, { date: '2026-08-15', eventType: 'SUNSET' });
      await mountApp();
      await flushIdle();
      await act(async () => { setRewind(MIDDAY, { date: '2026-08-14', eventType: 'SUNSET' }); });
      await flushIdle();

      expect(preloadMapChunk).toHaveBeenCalledTimes(1);
    });
  });

  describe('the rewind seed', () => {
    const FOCUS_ON_THE_15TH = { date: '2026-08-15', eventType: 'SUNSET' };

    it('opens the Map on the date the rewind was chosen for', async () => {
      setRewind(MIDDAY, FOCUS_ON_THE_15TH);
      await mountApp();

      expect(seen.pane.selectedDate).toBe('2026-08-15');
    });

    it('is read again when the rewind moves to another instant', async () => {
      setRewind(MIDDAY, FOCUS_ON_THE_15TH);
      await mountApp();
      await act(async () => { setRewind('2026-08-14T10:30:00Z', { date: '2026-08-14', eventType: 'SUNSET' }); });
      await settle();
      await settle();

      expect(seen.pane.selectedDate).toBe('2026-08-14');
    });

    it('is read once per mount, not again when the rewind keeps its instant and changes its focus', async () => {
      setRewind(MIDDAY, FOCUS_ON_THE_15TH);
      await mountApp();
      await act(async () => { setRewind(MIDDAY, { date: '2026-08-14', eventType: 'SUNSET' }); });
      await settle();

      expect(seen.pane.selectedDate).toBe('2026-08-15');
    });
  });

  describe('with forecast data on the day', () => {
    it('hands the pane today\'s date, the next event\'s own', async () => {
      await mountApp();

      expect(seen.pane.selectedDate).toBe('2026-08-14');
    });

    it('hands the pane the colour dates up to This week\'s last day, past ones kept', async () => {
      await mountApp();

      expect(seen.pane.dates).toEqual(['2026-08-13', '2026-08-14', '2026-08-15']);
    });

    it('hands the pane the next event\'s type', async () => {
      await mountApp();

      expect(seen.pane.autoEventType).toBe('SUNSET');
    });

    it('hands the shell the same dates as the settled forecast dates', async () => {
      await mountApp();

      expect(seen.shell.forecastDates).toEqual(['2026-08-13', '2026-08-14', '2026-08-15']);
    });

    it('hands the pane tomorrow\'s date once the afterglow has gone', async () => {
      await mountApp({ now: '2026-08-14T20:15:00Z' });

      expect(seen.pane.selectedDate).toBe('2026-08-15');
    });

    it('hands the pane tomorrow\'s sunrise once the afterglow has gone', async () => {
      await mountApp({ now: '2026-08-14T20:15:00Z' });

      expect(seen.pane.autoEventType).toBe('SUNRISE');
    });

    it('offers the plan door onto the map', async () => {
      await mountApp();

      expect(typeof seen.shell.onOpenMapTab).toBe('function');
    });

    it('holds the map on a past window the pane named as past', async () => {
      await mountApp();
      await act(async () => { seen.pane.onSelectDate('2026-08-13', { isPast: true }); });

      expect(seen.pane.selectedDate).toBe('2026-08-13');
    });

    it('returns to today for the same past date when it is not named as past', async () => {
      await mountApp();
      await act(async () => { seen.pane.onSelectDate('2026-08-13'); });

      expect(seen.pane.selectedDate).toBe('2026-08-14');
    });

    it('moves the map to a live date the pane picks', async () => {
      await mountApp();
      await act(async () => { seen.pane.onSelectDate('2026-08-15'); });

      expect(seen.pane.selectedDate).toBe('2026-08-15');
    });

    it('refuses the past date unflagged after a live pick followed the flagged one', async () => {
      await mountApp();
      await act(async () => { seen.pane.onSelectDate('2026-08-13', { isPast: true }); });
      await act(async () => { seen.pane.onSelectDate('2026-08-15'); });
      await act(async () => { seen.pane.onSelectDate('2026-08-13'); });

      expect(seen.pane.selectedDate).toBe('2026-08-14');
    });
  });

  describe('with a hides-only forecast', () => {
    const HIDES_ONLY = { rows: [hideRow('2026-08-14')], meta: [GOSFORTH_HIDE] };

    it('hands the pane no window dates', async () => {
      await mountApp(HIDES_ONLY);

      expect(seen.pane.dates).toEqual([]);
    });

    it('still gives the pane today as its date', async () => {
      await mountApp(HIDES_ONLY);

      expect(seen.pane.selectedDate).toBe('2026-08-14');
    });

    it('hands the pane no automatic event', async () => {
      await mountApp(HIDES_ONLY);

      expect(seen.pane.autoEventType).toBe(null);
    });

    it('still offers the plan door onto the map', async () => {
      await mountApp(HIDES_ONLY);

      expect(typeof seen.shell.onOpenMapTab).toBe('function');
    });
  });

  describe('on a real aurora alert and no forecast data', () => {
    const ALERT_ONLY = { now: SMALL_HOURS, rows: [], status: REAL_STRONG };

    it('opens the pane on the night in progress, yesterday\'s date in the small hours', async () => {
      await mountApp(ALERT_ONLY);

      expect(seen.pane.selectedDate).toBe('2026-08-13');
    });

    it('hands the pane no window dates', async () => {
      await mountApp(ALERT_ONLY);

      expect(seen.pane.dates).toEqual([]);
    });

    it('withholds the plan door onto the map', async () => {
      await mountApp(ALERT_ONLY);

      expect(seen.shell.onOpenMapTab).toBe(undefined);
    });

    it('offers Find\'s door onto the map', async () => {
      await mountApp(ALERT_ONLY);

      expect(typeof seen.shell.onFindOnMap).toBe('function');
    });
  });

  describe('on an alert that offers no map', () => {
    const SIMULATED = { now: SMALL_HOURS, rows: [], status: { ...REAL_STRONG, simulated: true } };
    const MINOR = { now: SMALL_HOURS, rows: [], status: { ...REAL_STRONG, level: 'MINOR' } };

    it('mounts no pane for a simulated alert', async () => {
      await mountApp(SIMULATED);

      expect(screen.queryByTestId('pane-stub')).toBe(null);
    });

    it('withholds Find\'s door for a simulated alert', async () => {
      await mountApp(SIMULATED);

      expect(seen.shell.onFindOnMap).toBe(undefined);
    });

    it('mounts no pane for an alert below moderate', async () => {
      await mountApp(MINOR);

      expect(screen.queryByTestId('pane-stub')).toBe(null);
    });

    it('withholds Find\'s door for an alert below moderate', async () => {
      await mountApp(MINOR);

      expect(seen.shell.onFindOnMap).toBe(undefined);
    });
  });

  describe('with nothing to map', () => {
    it('mounts no pane', async () => {
      await mountApp({ rows: [] });

      expect(screen.queryByTestId('pane-stub')).toBe(null);
    });

    it('withholds Find\'s door onto the map', async () => {
      await mountApp({ rows: [] });

      expect(seen.shell.onFindOnMap).toBe(undefined);
    });
  });
});
