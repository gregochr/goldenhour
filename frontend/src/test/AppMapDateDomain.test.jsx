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
import * as appPanes from '../components/app/appPanes.jsx';
import * as settingsHost from '../components/app/SettingsDialogHost.jsx';
import { markPlacesHintDismissed } from '../api/settingsApi.js';
import { logout as apiLogout } from '../api/authApi.js';
import { __resetMapRouteForTests } from '../utils/mapRoute.js';
import { FIRST_CHOICE } from './subRegionFixtures.js';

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

  describe('map handoffs and banner doors (plan A8)', () => {
    /** A door from the Plan card for Bamburgh's sunset on the 15th, carrying the Plan's own lens. */
    const PLAN_DOOR = {
      date: '2026-08-15', targetType: 'SUNSET', region: 'Northumberland', minRating: 4, limitMinutes: 90,
      locationName: 'Bamburgh',
    };
    /** A location sheet's identity, as the callout builds it. */
    const SPOT = {
      id: 7, name: 'Bamburgh', regionName: 'Northumberland', inPlan: true, date: '2026-08-14', targetType: 'SUNSET',
    };
    const FIND_PICK = { kind: 'location', id: 7, name: 'Bamburgh' };
    /** A `location` trigger as the shell hands it to the door. */
    const LOCATION_TRIGGER = {
      kind: 'location', locationName: 'Bamburgh', date: '2026-08-15', eventType: 'SUNSET',
    };

    /** Mounts `App` for the given role (Pro unless told otherwise) with the shared harness's own mount. */
    const mount = async ({ role = 'PRO_USER', ...rest } = {}) => {
      localStorage.setItem('goldenhour_role', role);
      return mountApp(rest);
    };
    /** Runs `change` inside `act` and settles what it set off. */
    const press = async (change) => {
      await act(async () => { change(); });
      await settle();
    };

    let briefingSpy;
    beforeEach(() => {
      doorCalls.length = 0;
      getAuroraLocations.mockResolvedValue([]);
      getAuroraForecastResults.mockResolvedValue([]);
      const real = briefingContext.useWindowFirstBriefing;
      // The Plan's live lens, as the banner reads it from the briefing context.
      briefingSpy = vi.spyOn(briefingContext, 'useWindowFirstBriefing').mockImplementation(() => ({
        ...real(), ratingLens: { minRating: 4 }, reachLens: { tier: { limitMinutes: 90 } },
      }));
    });
    afterEach(() => { briefingSpy.mockRestore(); });

    describe('what reaches the pane unchanged', () => {
      it('hands the pane an empty score map before the shell lifts any', async () => {
        await mount();

        expect(seen.pane.briefingScores).toEqual(new Map());
      });

      it('hands the pane the very score map the shell lifted', async () => {
        await mount();
        const scores = new Map([['Bamburgh|2026-08-14|SUNSET', { rating: 4 }]]);
        await press(() => seen.shell.onEvaluationScoresChange(scores));

        expect(seen.pane.briefingScores).toBe(scores);
      });

      it('hands the pane no seasonal features before the shell lifts any', async () => {
        await mount();

        expect(seen.pane.seasonalFeatures).toEqual([]);
      });

      it('hands the pane the very seasonal features the shell lifted', async () => {
        await mount();
        const features = [{ id: 'bluebells', label: 'Bluebells' }];
        await press(() => seen.shell.onSeasonalFeaturesChange(features));

        expect(seen.pane.seasonalFeatures).toBe(features);
      });

      it('hands the pane no find pick before one is made', async () => {
        await mount();

        expect(seen.pane.findPick).toBe(null);
      });

      it('hands the pane the find pick with the first nonce', async () => {
        await mount();
        await press(() => seen.shell.onFindOnMap(FIND_PICK));

        expect(seen.pane.findPick).toEqual({ kind: 'location', id: 7, name: 'Bamburgh', nonce: 0 });
      });

      it('hands the pane Find as closed before the shell reports it open', async () => {
        await mount();

        expect(seen.pane.findOpen).toBe(false);
      });

      it('hands the pane Find as open once the shell reports it', async () => {
        await mount();
        await press(() => seen.shell.onFindOpenChange(true));

        expect(seen.pane.findOpen).toBe(true);
      });

      it('hands the pane Find as closed again once the shell reports that', async () => {
        await mount();
        await press(() => seen.shell.onFindOpenChange(true));
        await press(() => seen.shell.onFindOpenChange(false));

        expect(seen.pane.findOpen).toBe(false);
      });

      it('hands the pane the same locations the shell was given', async () => {
        await mount();

        expect(seen.pane.locations).toBe(seen.shell.locations);
      });
    });

    describe('the door from Plan onto the map', () => {
      /** Presses the Plan door with a `location` trigger (plus `extra`) and returns what it was resolved against. */
      const resolveTrigger = async (extra = {}) => {
        await press(() => seen.shell.onOpenMapTab({ ...LOCATION_TRIGGER, ...extra }));
        return doorCalls[0];
      };

      it('hands the pane no handoff before any door is pressed', async () => {
        await mount();

        expect(seen.pane.handoff).toBe(null);
      });

      it('hands the pane the plan payload with the Plan lens and the first nonce', async () => {
        await mount();
        await press(() => seen.shell.onOpenMapTab(PLAN_DOOR));

        expect(seen.pane.handoff).toEqual({
          source: 'plan', eventType: 'SUNSET', date: '2026-08-15', region: 'Northumberland', minRating: 4,
          limitMinutes: 90, locationName: 'Bamburgh', nonce: 0,
        });
      });

      it('fills the lens fields a bare door lacks with null', async () => {
        await mount();
        await press(() => seen.shell.onOpenMapTab({ date: '2026-08-15', targetType: 'SUNRISE' }));

        expect(seen.pane.handoff).toEqual({
          source: 'plan', eventType: 'SUNRISE', date: '2026-08-15', region: null, minRating: null,
          limitMinutes: null, locationName: null, nonce: 0,
        });
      });

      it('moves the map to the date the door names', async () => {
        await mount();
        await press(() => seen.shell.onOpenMapTab(PLAN_DOOR));

        expect(seen.pane.selectedDate).toBe('2026-08-15');
      });

      it('hands the pane a map-sourced payload with no lens for an in-place door', async () => {
        await mount();
        await press(() => seen.shell.onOpenMapTab({ ...PLAN_DOOR, inPlace: true }));

        expect(seen.pane.handoff).toEqual({
          source: 'map', eventType: 'SUNSET', date: '2026-08-15', locationName: 'Bamburgh', nonce: 0,
        });
      });

      it('keeps a night selected as a night when the door names one', async () => {
        await mount({ now: SMALL_HOURS, status: REAL_STRONG });
        await press(() => seen.shell.onOpenMapTab({
          date: '2026-08-13', targetType: 'AURORA', night: { kind: 'aurora', date: '2026-08-13' },
        }));

        expect(seen.pane.selectedDate).toBe('2026-08-13');
      });

      it('turns a trigger into a door with the locations the pane shows', async () => {
        await mount();
        const ctx = await resolveTrigger();

        expect(ctx.locations).toBe(seen.pane.locations);
      });

      it('turns a trigger into a door with the scores the shell lifted', async () => {
        await mount();
        const scores = new Map([['Bamburgh|2026-08-15|SUNSET', { rating: 4 }]]);
        await press(() => seen.shell.onEvaluationScoresChange(scores));
        const ctx = await resolveTrigger();

        expect(ctx.briefingScores).toBe(scores);
      });

      it('turns a trigger into a door with the UK today', async () => {
        await mount();
        const ctx = await resolveTrigger();

        expect(ctx.todayStr).toBe('2026-08-14');
      });

      it('turns a trigger into a door with the UK tomorrow', async () => {
        await mount();
        const ctx = await resolveTrigger();

        expect(ctx.tomorrowStr).toBe('2026-08-15');
      });

      it('turns a trigger into a door with the outlier marks the shell rode on it', async () => {
        await mount();
        const outlierKeys = new Set(['Bamburgh|2026-08-15|SUNSET']);
        const ctx = await resolveTrigger({ outlierKeys });

        expect(ctx.outlierKeys).toBe(outlierKeys);
      });

      it('passes a plain door through without asking for a trigger resolution', async () => {
        await mount();
        await press(() => seen.shell.onOpenMapTab(PLAN_DOOR));

        expect(doorCalls).toEqual([]);
      });
    });

    describe('the location sheet request', () => {
      it('hands the shell no sheet request before one is made', async () => {
        await mount();

        expect(seen.shell.locationSheetHandoff).toBe(null);
      });

      it('hands the shell the spot with the first nonce', async () => {
        await mount();
        await press(() => seen.pane.onOpenLocationSheet(SPOT));

        expect(seen.shell.locationSheetHandoff).toEqual({
          id: 7, name: 'Bamburgh', regionName: 'Northumberland', inPlan: true, date: '2026-08-14',
          targetType: 'SUNSET', nonce: 0,
        });
      });

      it('leaves the map handoff alone', async () => {
        await mount();
        await press(() => seen.pane.onOpenLocationSheet(SPOT));

        expect(seen.pane.handoff).toBe(null);
      });
    });

    describe('the nonce shared by the three channels', () => {
      it('gives two plan doors in a row nonces 0 and 1', async () => {
        await mount();
        await press(() => seen.shell.onOpenMapTab(PLAN_DOOR));
        const first = seen.pane.handoff.nonce;
        await press(() => seen.shell.onOpenMapTab(PLAN_DOOR));

        expect([first, seen.pane.handoff.nonce]).toEqual([0, 1]);
      });

      it('gives the same door pressed twice two different payloads', async () => {
        await mount();
        await press(() => seen.shell.onOpenMapTab(PLAN_DOOR));
        const first = seen.pane.handoff;
        await press(() => seen.shell.onOpenMapTab(PLAN_DOOR));

        expect(seen.pane.handoff).not.toBe(first);
      });

      const DOOR = () => press(() => seen.shell.onOpenMapTab(PLAN_DOOR));
      const IN_PLACE = () => press(() => seen.shell.onOpenMapTab({ ...PLAN_DOOR, inPlace: true }));
      const PICK = () => press(() => seen.shell.onFindOnMap(FIND_PICK));
      const SHEET = () => press(() => seen.pane.onOpenLocationSheet(SPOT));

      it.each([
        ['a find pick after a plan door', DOOR, PICK, () => seen.pane.findPick.nonce],
        ['a sheet request after a find pick', PICK, SHEET, () => seen.shell.locationSheetHandoff.nonce],
        ['a plan door after a sheet request', SHEET, DOOR, () => seen.pane.handoff.nonce],
        ['an in-place door after a plan door', DOOR, IN_PLACE, () => seen.pane.handoff.nonce],
      ])('gives %s the next nonce', async (_name, first, second, read) => {
        await mount();
        await first();
        await second();

        expect(read()).toBe(1);
      });

      it('leaves an earlier channel\'s payload as it was when a later channel takes a nonce', async () => {
        await mount();
        await press(() => seen.shell.onFindOnMap(FIND_PICK));
        await press(() => seen.pane.onOpenLocationSheet(SPOT));

        expect(seen.pane.findPick.nonce).toBe(0);
      });
    });

    describe('the rewind seed on the handoff', () => {
      const REWOUND_TO_THE_15TH = { eventType: 'SUNSET', date: '2026-08-15' };

      it('hands the pane a map-sourced handoff for the rewind\'s window with the reserved nonce', async () => {
        setRewind(MIDDAY, REWOUND_TO_THE_15TH);
        await mount();

        expect(seen.pane.handoff).toEqual({
          source: 'map', eventType: 'SUNSET', date: '2026-08-15', locationName: null, nonce: -1,
        });
      });

      it('hands the pane no handoff for a rewind with no focus', async () => {
        setRewind(MIDDAY);
        await mount();

        expect(seen.pane.handoff).toBe(null);
      });

      it('gives the first live door nonce 0 after the seed', async () => {
        setRewind(MIDDAY, REWOUND_TO_THE_15TH);
        await mount();
        await press(() => seen.shell.onOpenMapTab(PLAN_DOOR));

        expect(seen.pane.handoff.nonce).toBe(0);
      });

      it('seeds a rewound mount from the rewind\'s focus, not from the real clock', async () => {
        setRewind('2026-03-02T10:00:00Z', { date: '2026-03-03', eventType: 'SUNRISE' });
        await mount({ now: '2026-03-02T10:00:00Z', rows: [], status: REAL_STRONG });

        expect(seen.pane.handoff).toEqual({
          source: 'map', eventType: 'SUNRISE', date: '2026-03-03', locationName: null, nonce: -1,
        });
      });
    });

    describe('the aurora banner\'s View on map', () => {
      const pressBanner = async () => {
        fireEvent.click(await screen.findByTestId('aurora-banner'));
        await settle();
      };
      const ALERT = { now: SMALL_HOURS, status: REAL_STRONG };

      it('hands the pane the plan door for the night, with the Plan lens, when the view is closed', async () => {
        await mount(ALERT);
        await pressBanner();

        expect(seen.pane.handoff).toEqual({
          source: 'plan', eventType: 'AURORA', date: '2026-08-13', region: null, minRating: 4, limitMinutes: 90,
          locationName: null, night: { kind: 'aurora', date: '2026-08-13' }, nonce: 0,
        });
      });

      it('asks the shell to show the view when it is closed', async () => {
        await mount(ALERT);
        const doors = { open: vi.fn(), close: vi.fn() };
        await press(() => seen.shell.registerOpenMap(doors));
        await pressBanner();

        expect(doors.open).toHaveBeenCalledWith({});
      });

      it('does not close the shell\'s dialogs when the view is closed', async () => {
        await mount(ALERT);
        const closer = vi.fn();
        await press(() => seen.shell.registerCloseDialogs(closer));
        await pressBanner();

        expect(closer).toHaveBeenCalledTimes(0);
      });

      it('hands the pane a map-sourced night with no lens when the view is open', async () => {
        await mount(ALERT);
        await press(() => seen.shell.onScreenChange('map'));
        await pressBanner();

        expect(seen.pane.handoff).toEqual({
          source: 'map', eventType: 'AURORA', date: '2026-08-13', locationName: null,
          night: { kind: 'aurora', date: '2026-08-13' }, nonce: 0,
        });
      });

      it('closes the shell\'s dialogs once when the view is open', async () => {
        await mount(ALERT);
        const closer = vi.fn();
        await press(() => seen.shell.registerCloseDialogs(closer));
        await press(() => seen.shell.onScreenChange('map'));
        await pressBanner();

        expect(closer).toHaveBeenCalledTimes(1);
      });

      it('does not ask the shell to show a view that is already open', async () => {
        await mount(ALERT);
        const doors = { open: vi.fn(), close: vi.fn() };
        await press(() => seen.shell.registerOpenMap(doors));
        await press(() => seen.shell.onScreenChange('map'));
        await pressBanner();

        expect(doors.open).toHaveBeenCalledTimes(0);
      });
    });

    describe('Operations', () => {
      const SIMULATED = { now: SMALL_HOURS, role: 'ADMIN', status: { ...REAL_STRONG, simulated: true } };

      it('hands the shell Operations as closed at first', async () => {
        await mount({ role: 'ADMIN' });

        expect(seen.shell.operationsOpen).toBe(false);
      });

      it('opens Operations from the shell\'s own opener', async () => {
        await mount({ role: 'ADMIN' });
        await press(() => seen.shell.onOpenOperations());

        expect(seen.shell.operationsOpen).toBe(true);
      });

      it('lands the shell\'s own opener on the Runs address', async () => {
        await mount({ role: 'ADMIN' });
        await press(() => seen.shell.onOpenOperations());

        expect(window.location.hash).toBe('#manage/runs');
      });

      it('keeps Operations closed for a Pro reader mounted on a #manage address', async () => {
        window.history.replaceState(null, '', '/#manage/runs');
        await mount({ role: 'PRO_USER' });

        expect(seen.shell.operationsOpen).toBe(false);
      });

      it('clears a #manage address for a Pro reader', async () => {
        window.history.replaceState(null, '', '/#manage/runs');
        await mount({ role: 'PRO_USER' });

        expect(window.location.hash).toBe('');
      });

      it('closes Operations from the shell\'s closer', async () => {
        await mount({ role: 'ADMIN' });
        await press(() => seen.shell.onOpenOperations());
        await press(() => seen.shell.onCloseOperations());

        expect(seen.shell.operationsOpen).toBe(false);
      });

      it('withholds the shell\'s opener from a Pro reader', async () => {
        await mount({ role: 'PRO_USER' });

        expect(seen.shell.onOpenOperations).toBe(undefined);
      });

      it('opens Operations on Start a run from a simulated alert\'s banner', async () => {
        await mount(SIMULATED);
        fireEvent.click(await screen.findByTestId('aurora-banner'));
        await waitFor(() => expect(seen.shell.operationsOpen).toBe(true));

        expect(window.location.hash).toBe('#manage/runs/start');
      });

      it('closes the shell\'s dialogs before opening Operations from the banner', async () => {
        await mount(SIMULATED);
        const closer = vi.fn();
        await press(() => seen.shell.registerCloseDialogs(closer));
        fireEvent.click(await screen.findByTestId('aurora-banner'));
        await waitFor(() => expect(seen.shell.operationsOpen).toBe(true));

        expect(closer).toHaveBeenCalledTimes(1);
      });

      it('closes an open map view without restoring focus before opening Operations from the banner', async () => {
        await mount(SIMULATED);
        const doors = { open: vi.fn(), close: vi.fn() };
        await press(() => seen.shell.registerOpenMap(doors));
        await press(() => seen.shell.onScreenChange('map'));
        fireEvent.click(await screen.findByTestId('aurora-banner'));
        await waitFor(() => expect(seen.shell.operationsOpen).toBe(true));

        expect(doors.close).toHaveBeenCalledWith({ restoreFocus: false });
      });

      it('does not close a map view that is not open when opening Operations from the banner', async () => {
        await mount(SIMULATED);
        const doors = { open: vi.fn(), close: vi.fn() };
        await press(() => seen.shell.registerOpenMap(doors));
        fireEvent.click(await screen.findByTestId('aurora-banner'));
        await waitFor(() => expect(seen.shell.operationsOpen).toBe(true));

        expect(doors.close).toHaveBeenCalledTimes(0);
      });
    });
  });

  describe('what the screen below the hooks is handed (plan A10)', () => {
    beforeEach(() => {
      __resetMapRouteForTests();
      markPlacesHintDismissed.mockResolvedValue(undefined);
      apiLogout.mockResolvedValue(undefined);
    });
    afterEach(() => { __resetMapRouteForTests(); });

    /** Runs `change` inside `act` and settles what it set off. */
    const press = async (change) => {
      await act(async () => { change(); });
      await settle();
    };

    describe('the load-time map route', () => {
      const ADDRESS = '/#map/2026-08-14/sunset';

      it('hands the shell the window the page\'s address named', async () => {
        window.history.replaceState(null, '', ADDRESS);
        await mountApp();

        expect(seen.shell.loadMapRoute).toEqual({ date: '2026-08-14', eventType: 'SUNSET', locationId: null });
      });

      it('does not replay the route after the shell has handled it', async () => {
        window.history.replaceState(null, '', ADDRESS);
        await mountApp();
        await press(() => seen.shell.onLoadMapRouteHandled());
        await press(() => setRewind(MIDDAY));

        expect(seen.shell.loadMapRoute).toBe(null);
      });
    });

    describe('the one-time places hint', () => {
      beforeEach(() => { getSettings.mockResolvedValue({ role: 'PRO_USER', placesHintDue: true }); });

      it('tells the shell the hint is due', async () => {
        await mountApp();

        expect(seen.shell.placesHintDue).toBe(true);
      });

      it('records a dismissal the shell reports', async () => {
        await mountApp();
        await press(() => seen.shell.onDismissPlacesHint());

        expect(markPlacesHintDismissed).toHaveBeenCalledTimes(1);
      });

      it('drops the hint once the shell settles it', async () => {
        await mountApp();
        await press(() => seen.shell.onSettlePlacesHint());

        expect(seen.shell.placesHintDue).toBe(false);
      });

      it('sends no dismissal when the shell settles the hint', async () => {
        await mountApp();
        await press(() => seen.shell.onSettlePlacesHint());

        expect(markPlacesHintDismissed).toHaveBeenCalledTimes(0);
      });
    });

    describe('the reader\'s own facts', () => {
      it('hands the shell today\'s light as it was answered', async () => {
        const light = { date: '2026-08-14' };
        getTodaysLight.mockResolvedValue(light);
        await mountApp();

        expect(seen.shell.light).toBe(light);
      });

      it('hands the shell the home coordinates', async () => {
        getSettings.mockResolvedValue({ role: 'PRO_USER', homeLatitude: 54.97, homeLongitude: -1.61 });
        await mountApp();

        expect(seen.shell.homeCoords).toEqual({ lat: 54.97, lon: -1.61 });
      });

      it('ends the session when the shell signs out', async () => {
        await mountApp();
        await press(() => seen.shell.onSignOut());

        expect(localStorage.getItem('goldenhour_token')).toBe(null);
      });
    });

    describe('the sub-region sign-in prompt', () => {
      it('stays away under a rewind', async () => {
        localStorage.setItem('goldenhour_role', 'LITE_USER');
        getSubRegions.mockResolvedValue(FIRST_CHOICE);
        setRewind(MIDDAY);
        await mountApp();

        expect(screen.queryByRole('dialog', { name: 'Choose your sub-regions' })).toBe(null);
      });
    });

    describe('when a pane fails to build', () => {
      let paneSpy;
      let consoleSpy;

      beforeEach(() => { consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {}); });
      afterEach(() => {
        paneSpy.mockRestore();
        consoleSpy.mockRestore();
      });

      /** Mounts, opens settings, then has the next render throw while it builds the map pane. */
      const crashWithSettingsOpen = async () => {
        await mountApp();
        await press(() => seen.shell.onOpenSettings());
        paneSpy = vi.spyOn(appPanes, 'buildMapPane').mockImplementation(() => { throw new Error('pane broke'); });
        await press(() => seen.shell.onEvaluationScoresChange(new Map()));
      };

      it('shows the Plan\'s fallback rather than a blank page', async () => {
        await crashWithSettingsOpen();

        expect(screen.getByRole('heading', { name: 'This week stopped working' })).toBeInTheDocument();
      });

      it('leaves the open settings dialog standing', async () => {
        const hostSpy = vi.spyOn(settingsHost, 'default')
          .mockImplementation(() => <div role="dialog" aria-label="Settings stand-in" />);
        await crashWithSettingsOpen();

        expect(screen.getByRole('dialog', { name: 'Settings stand-in' })).toBeInTheDocument();
        hostSpy.mockRestore();
      });

      it('signs the reader out from the fallback', async () => {
        await crashWithSettingsOpen();
        await press(() => fireEvent.click(screen.getByRole('button', { name: 'Sign out' })));

        expect(localStorage.getItem('goldenhour_token')).toBe(null);
      });
    });

    describe('the dates the briefing serves', () => {
      let served;
      let briefingSpy;

      beforeEach(() => {
        const real = briefingContext.useWindowFirstBriefing;
        briefingSpy = vi.spyOn(briefingContext, 'useWindowFirstBriefing').mockImplementation(() => ({
          ...real(), upcomingEvents: served,
        }));
      });
      afterEach(() => { briefingSpy.mockRestore(); });

      /** Mounts with `first` served, then re-renders the app with `next` served; returns both date lists. */
      const serveThen = async (first, next) => {
        served = first.map((date) => ({ date }));
        await mountApp();
        const before = seen.shell.forecastDates;
        served = next.map((date) => ({ date }));
        await press(() => seen.shell.onEvaluationScoresChange(new Map()));
        return [before, seen.shell.forecastDates];
      };

      it('keeps the date list when a later answer serves the same dates in another order', async () => {
        const [before, after] = await serveThen(['2026-08-18', '2026-08-14'], ['2026-08-14', '2026-08-18']);

        expect(after).toBe(before);
      });

      it('keeps the date list when a later answer repeats a served date', async () => {
        const [before, after] = await serveThen(['2026-08-18'], ['2026-08-18', '2026-08-18']);

        expect(after).toBe(before);
      });

      it('keeps This week\'s own cut while the briefing serves no date', async () => {
        served = [];
        await mountApp();

        expect(seen.shell.forecastDates).toEqual(['2026-08-13', '2026-08-14', '2026-08-15']);
      });
    });
  });
});

// Plan A8 (map handoffs and banner doors): `doorFromTrigger` records the context it is asked to resolve against, and
// the banner's card asks for the two aurora lists the automock above leaves undefined.
const doorCalls = vi.hoisted(() => []);
vi.mock('../utils/mapDoor.js', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    doorFromTrigger: (trigger, ctx) => {
      doorCalls.push(ctx);
      return actual.doorFromTrigger(trigger, ctx);
    },
  };
});
import * as briefingContext from '../context/WindowFirstBriefingContext.jsx';
import { getAuroraLocations, getAuroraForecastResults } from '../api/auroraApi.js';
import { fireEvent, waitFor } from '@testing-library/react';
