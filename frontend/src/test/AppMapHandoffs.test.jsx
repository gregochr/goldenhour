import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import App from '../App.jsx';
import * as briefingContext from '../context/WindowFirstBriefingContext.jsx';
import { setRewind } from '../utils/rewind.js';
import { resetLinkTokenForTests } from '../utils/oneTimeLinkToken.js';
import { resetInviteTokenForTests } from '../utils/inviteLinkToken.js';

/**
 * What `App` hands the Map pane and the shell through its map handoffs and its banner doors
 * (shell-app-split-plan.md, step A8), written against the code before they moved into `hooks/useMapHandoffs.js` and
 * `hooks/useBannerDoors.js`. The shell and the pane are stand-ins that record the props `App` gives them; the real
 * banner is pressed for the aurora door.
 */

vi.mock('../utils/mapChunk.js', async () => (await import('./appMapHandoffsMocks.jsx')).mapChunkMock());
vi.mock('../utils/mapDoor.js', async (importOriginal) => (
  (await import('./appMapHandoffsMocks.jsx')).mapDoorMock(await importOriginal())
));
vi.mock('../components/WindowFirstShell.jsx', async () => (await import('./appMapHandoffsMocks.jsx')).shellMock());
vi.mock('../hooks/useHealthStatus.js', () => ({
  useHealthStatus: () => ({ status: 'UP', services: [], checkedAt: null, degraded: false }),
}));
vi.mock('../api/forecastApi.js', async () => (
  (await import('./appMapHandoffsMocks.jsx')).apiMock('fetchForecasts', 'fetchLocations', 'clearForecastDetailCache')
));
vi.mock('../api/settingsApi.js', async () => (await import('./appMapHandoffsMocks.jsx')).apiMock('getSettings', 'getReach'));
vi.mock('../api/lightApi.js', async () => (await import('./appMapHandoffsMocks.jsx')).apiMock('getTodaysLight'));
vi.mock('../api/auroraApi.js', async () => (await import('./appMapHandoffsMocks.jsx')).auroraApiMock());
vi.mock('../hooks/useAuroraViewline.js', () => ({ useAuroraViewline: () => ({ viewline: null }) }));
vi.mock('../components/AuroraFieldThumb.jsx', () => ({ default: () => null }));
vi.mock('../api/nlcApi.js', async () => (await import('./appMapHandoffsMocks.jsx')).apiMock('getNlcSighting'));
vi.mock('../api/subRegionApi.js', async () => (await import('./appMapHandoffsMocks.jsx')).apiMock('getSubRegions'));
vi.mock('../api/authApi.js', async () => (await import('./appMapHandoffsMocks.jsx')).apiMock('logout', 'refreshAccessToken'));

import {
  seen, primeApis, serve, MIDDAY, SMALL_HOURS, COLOUR_FORECASTS, REAL_STRONG, PLAN_DOOR, SPOT, FIND_PICK, LOCATION_TRIGGER,
} from './appMapHandoffsHarness.jsx';

/** The idle callbacks the page asked for and has not yet been given. */
let idleQueue;
const settle = () => act(async () => { await Promise.resolve(); await Promise.resolve(); });

/** Mounts `App` at the given instant for the given role, forecasts and aurora status. */
const mountApp = async ({ now = MIDDAY, role = 'PRO_USER', rows = COLOUR_FORECASTS, status = null } = {}) => {
  vi.setSystemTime(new Date(now));
  localStorage.setItem('goldenhour_role', role);
  serve(rows, status);
  await act(async () => { render(<App />); });
  await settle();
  await settle();
};

/** Runs `change` inside `act` and settles what it set off. */
const press = async (change) => {
  await act(async () => { change(); });
  await settle();
};

describe('App — the map handoffs and the banner doors', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    resetInviteTokenForTests();
    resetLinkTokenForTests();
    idleQueue = [];
    localStorage.clear();
    localStorage.setItem('goldenhour_token', 'access');
    localStorage.setItem('goldenhour_refresh', 'refresh');
    window.requestIdleCallback = vi.fn((callback) => idleQueue.push(callback));
    window.cancelIdleCallback = vi.fn();
    window.history.replaceState(null, '', '/');
    seen.pane = null;
    seen.shell = null;
    seen.doorCtx = [];
    vi.clearAllMocks();
    primeApis();
    const real = briefingContext.useWindowFirstBriefing;
    // The Plan's live lens, as the banner reads it from the briefing context.
    vi.spyOn(briefingContext, 'useWindowFirstBriefing').mockImplementation(() => ({
      ...real(), ratingLens: { minRating: 4 }, reachLens: { tier: { limitMinutes: 90 } },
    }));
  });

  afterEach(() => {
    act(() => { cleanup(); });
    setRewind(null);
    vi.restoreAllMocks();
    vi.useRealTimers();
    delete window.requestIdleCallback;
    delete window.cancelIdleCallback;
    localStorage.clear();
  });

  describe('what reaches the pane unchanged', () => {
    it('hands the pane an empty score map before the shell lifts any', async () => {
      await mountApp();

      expect(seen.pane.briefingScores).toEqual(new Map());
    });

    it('hands the pane the very score map the shell lifted', async () => {
      await mountApp();
      const scores = new Map([['Bamburgh|2026-08-14|SUNSET', { rating: 4 }]]);
      await press(() => seen.shell.onEvaluationScoresChange(scores));

      expect(seen.pane.briefingScores).toBe(scores);
    });

    it('hands the pane no seasonal features before the shell lifts any', async () => {
      await mountApp();

      expect(seen.pane.seasonalFeatures).toEqual([]);
    });

    it('hands the pane the very seasonal features the shell lifted', async () => {
      await mountApp();
      const features = [{ id: 'bluebells', label: 'Bluebells' }];
      await press(() => seen.shell.onSeasonalFeaturesChange(features));

      expect(seen.pane.seasonalFeatures).toBe(features);
    });

    it('hands the pane no find pick before one is made', async () => {
      await mountApp();

      expect(seen.pane.findPick).toBe(null);
    });

    it('hands the pane the find pick with the first nonce', async () => {
      await mountApp();
      await press(() => seen.shell.onFindOnMap(FIND_PICK));

      expect(seen.pane.findPick).toEqual({ kind: 'location', id: 7, name: 'Bamburgh', nonce: 0 });
    });

    it('hands the pane Find as closed before the shell reports it open', async () => {
      await mountApp();

      expect(seen.pane.findOpen).toBe(false);
    });

    it('hands the pane Find as open once the shell reports it', async () => {
      await mountApp();
      await press(() => seen.shell.onFindOpenChange(true));

      expect(seen.pane.findOpen).toBe(true);
    });

    it('hands the pane Find as closed again once the shell reports that', async () => {
      await mountApp();
      await press(() => seen.shell.onFindOpenChange(true));
      await press(() => seen.shell.onFindOpenChange(false));

      expect(seen.pane.findOpen).toBe(false);
    });

    it('hands the pane the same locations the shell was given', async () => {
      await mountApp();

      expect(seen.pane.locations).toBe(seen.shell.locations);
    });
  });

  describe('the door from Plan onto the map', () => {
    /** Presses the Plan door with a `location` trigger (plus `extra`) and returns what it was resolved against. */
    const resolveTrigger = async (extra = {}) => {
      await press(() => seen.shell.onOpenMapTab({ ...LOCATION_TRIGGER, ...extra }));
      return seen.doorCtx[0];
    };

    it('hands the pane no handoff before any door is pressed', async () => {
      await mountApp();

      expect(seen.pane.handoff).toBe(null);
    });

    it('hands the pane the plan payload with the Plan lens and the first nonce', async () => {
      await mountApp();
      await press(() => seen.shell.onOpenMapTab(PLAN_DOOR));

      expect(seen.pane.handoff).toEqual({
        source: 'plan', eventType: 'SUNSET', date: '2026-08-15', region: 'Northumberland', minRating: 4,
        limitMinutes: 90, locationName: 'Bamburgh', nonce: 0,
      });
    });

    it('fills the lens fields a bare door lacks with null', async () => {
      await mountApp();
      await press(() => seen.shell.onOpenMapTab({ date: '2026-08-15', targetType: 'SUNRISE' }));

      expect(seen.pane.handoff).toEqual({
        source: 'plan', eventType: 'SUNRISE', date: '2026-08-15', region: null, minRating: null,
        limitMinutes: null, locationName: null, nonce: 0,
      });
    });

    it('moves the map to the date the door names', async () => {
      await mountApp();
      await press(() => seen.shell.onOpenMapTab(PLAN_DOOR));

      expect(seen.pane.selectedDate).toBe('2026-08-15');
    });

    it('hands the pane a map-sourced payload with no lens for an in-place door', async () => {
      await mountApp();
      await press(() => seen.shell.onOpenMapTab({ ...PLAN_DOOR, inPlace: true }));

      expect(seen.pane.handoff).toEqual({
        source: 'map', eventType: 'SUNSET', date: '2026-08-15', locationName: 'Bamburgh', nonce: 0,
      });
    });

    it('keeps a night selected as a night when the door names one', async () => {
      await mountApp({ now: SMALL_HOURS, status: REAL_STRONG });
      await press(() => seen.shell.onOpenMapTab({
        date: '2026-08-13', targetType: 'AURORA', night: { kind: 'aurora', date: '2026-08-13' },
      }));

      expect(seen.pane.selectedDate).toBe('2026-08-13');
    });

    it('turns a trigger into a door with the locations the pane shows', async () => {
      await mountApp();
      const ctx = await resolveTrigger();

      expect(ctx.locations).toBe(seen.pane.locations);
    });

    it('turns a trigger into a door with the scores the shell lifted', async () => {
      await mountApp();
      const scores = new Map([['Bamburgh|2026-08-15|SUNSET', { rating: 4 }]]);
      await press(() => seen.shell.onEvaluationScoresChange(scores));
      const ctx = await resolveTrigger();

      expect(ctx.briefingScores).toBe(scores);
    });

    it('turns a trigger into a door with the UK today and tomorrow', async () => {
      await mountApp();
      const ctx = await resolveTrigger();

      expect([ctx.todayStr, ctx.tomorrowStr]).toEqual(['2026-08-14', '2026-08-15']);
    });

    it('turns a trigger into a door with the outlier marks the shell rode on it', async () => {
      await mountApp();
      const outlierKeys = new Set(['Bamburgh|2026-08-15|SUNSET']);
      const ctx = await resolveTrigger({ outlierKeys });

      expect(ctx.outlierKeys).toBe(outlierKeys);
    });

    it('passes a plain door through without asking for a trigger resolution', async () => {
      await mountApp();
      await press(() => seen.shell.onOpenMapTab(PLAN_DOOR));

      expect(seen.doorCtx).toEqual([]);
    });
  });

  describe('the location sheet request', () => {
    it('hands the shell no sheet request before one is made', async () => {
      await mountApp();

      expect(seen.shell.locationSheetHandoff).toBe(null);
    });

    it('hands the shell the spot with the first nonce', async () => {
      await mountApp();
      await press(() => seen.pane.onOpenLocationSheet(SPOT));

      expect(seen.shell.locationSheetHandoff).toEqual({
        id: 7, name: 'Bamburgh', regionName: 'Northumberland', inPlan: true, date: '2026-08-14',
        targetType: 'SUNSET', nonce: 0,
      });
    });

    it('leaves the map handoff alone', async () => {
      await mountApp();
      await press(() => seen.pane.onOpenLocationSheet(SPOT));

      expect(seen.pane.handoff).toBe(null);
    });
  });

  describe('the nonce shared by the three channels', () => {
    it('gives two plan doors in a row nonces 0 and 1', async () => {
      await mountApp();
      await press(() => seen.shell.onOpenMapTab(PLAN_DOOR));
      const first = seen.pane.handoff.nonce;
      await press(() => seen.shell.onOpenMapTab(PLAN_DOOR));

      expect([first, seen.pane.handoff.nonce]).toEqual([0, 1]);
    });

    it('gives the same door pressed twice two different payloads', async () => {
      await mountApp();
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
      await mountApp();
      await first();
      await second();

      expect(read()).toBe(1);
    });

    it('leaves an earlier channel\'s payload as it was when a later channel takes a nonce', async () => {
      await mountApp();
      await press(() => seen.shell.onFindOnMap(FIND_PICK));
      await press(() => seen.pane.onOpenLocationSheet(SPOT));

      expect(seen.pane.findPick.nonce).toBe(0);
    });
  });

  describe('the rewind seed', () => {
    const FOCUS_ON_THE_15TH = { date: '2026-08-15', eventType: 'SUNSET' };

    it('hands the pane a map-sourced handoff for the rewind\'s window with the reserved nonce', async () => {
      setRewind(MIDDAY, FOCUS_ON_THE_15TH);
      await mountApp();

      expect(seen.pane.handoff).toEqual({
        source: 'map', eventType: 'SUNSET', date: '2026-08-15', locationName: null, nonce: -1,
      });
    });

    it('hands the pane no handoff for a rewind with no focus', async () => {
      setRewind(MIDDAY);
      await mountApp();

      expect(seen.pane.handoff).toBe(null);
    });

    it('gives the first live door nonce 0 after the seed', async () => {
      setRewind(MIDDAY, FOCUS_ON_THE_15TH);
      await mountApp();
      await press(() => seen.shell.onOpenMapTab(PLAN_DOOR));

      expect(seen.pane.handoff.nonce).toBe(0);
    });

    it('seeds a rewound mount from the rewind\'s focus, not from the real clock', async () => {
      setRewind('2026-03-02T10:00:00Z', { date: '2026-03-03', eventType: 'SUNRISE' });
      await mountApp({ now: '2026-03-02T10:00:00Z', rows: [], status: REAL_STRONG });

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
      await mountApp(ALERT);
      await pressBanner();

      expect(seen.pane.handoff).toEqual({
        source: 'plan', eventType: 'AURORA', date: '2026-08-13', region: null, minRating: 4, limitMinutes: 90,
        locationName: null, night: { kind: 'aurora', date: '2026-08-13' }, nonce: 0,
      });
    });

    it('asks the shell to show the view when it is closed', async () => {
      await mountApp(ALERT);
      const doors = { open: vi.fn(), close: vi.fn() };
      await press(() => seen.shell.registerOpenMap(doors));
      await pressBanner();

      expect(doors.open).toHaveBeenCalledWith({});
    });

    it('does not close the shell\'s dialogs when the view is closed', async () => {
      await mountApp(ALERT);
      const closer = vi.fn();
      await press(() => seen.shell.registerCloseDialogs(closer));
      await pressBanner();

      expect(closer).toHaveBeenCalledTimes(0);
    });

    it('hands the pane a map-sourced night with no lens when the view is open', async () => {
      await mountApp(ALERT);
      await press(() => seen.shell.onScreenChange('map'));
      await pressBanner();

      expect(seen.pane.handoff).toEqual({
        source: 'map', eventType: 'AURORA', date: '2026-08-13', locationName: null,
        night: { kind: 'aurora', date: '2026-08-13' }, nonce: 0,
      });
    });

    it('closes the shell\'s dialogs once when the view is open', async () => {
      await mountApp(ALERT);
      const closer = vi.fn();
      await press(() => seen.shell.registerCloseDialogs(closer));
      await press(() => seen.shell.onScreenChange('map'));
      await pressBanner();

      expect(closer).toHaveBeenCalledTimes(1);
    });

    it('does not ask the shell to show a view that is already open', async () => {
      await mountApp(ALERT);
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
      await mountApp({ role: 'ADMIN' });

      expect(seen.shell.operationsOpen).toBe(false);
    });

    it('opens Operations on its landing from the shell\'s own opener', async () => {
      await mountApp({ role: 'ADMIN' });
      await press(() => seen.shell.onOpenOperations());

      expect([seen.shell.operationsOpen, window.location.hash]).toEqual([true, '#manage/runs']);
    });

    it('closes Operations from the shell\'s closer', async () => {
      await mountApp({ role: 'ADMIN' });
      await press(() => seen.shell.onOpenOperations());
      await press(() => seen.shell.onCloseOperations());

      expect(seen.shell.operationsOpen).toBe(false);
    });

    it('withholds the shell\'s opener from a Pro reader', async () => {
      await mountApp({ role: 'PRO_USER' });

      expect(seen.shell.onOpenOperations).toBe(undefined);
    });

    it('opens Operations on Start a run from a simulated alert\'s banner', async () => {
      await mountApp(SIMULATED);
      fireEvent.click(await screen.findByTestId('aurora-banner'));
      await waitFor(() => expect(seen.shell.operationsOpen).toBe(true));

      expect(window.location.hash).toBe('#manage/runs/start');
    });

    it('closes the shell\'s dialogs before opening Operations from the banner', async () => {
      await mountApp(SIMULATED);
      const closer = vi.fn();
      await press(() => seen.shell.registerCloseDialogs(closer));
      fireEvent.click(await screen.findByTestId('aurora-banner'));
      await waitFor(() => expect(seen.shell.operationsOpen).toBe(true));

      expect(closer).toHaveBeenCalledTimes(1);
    });

    it('closes an open map view without restoring focus before opening Operations from the banner', async () => {
      await mountApp(SIMULATED);
      const doors = { open: vi.fn(), close: vi.fn() };
      await press(() => seen.shell.registerOpenMap(doors));
      await press(() => seen.shell.onScreenChange('map'));
      fireEvent.click(await screen.findByTestId('aurora-banner'));
      await waitFor(() => expect(seen.shell.operationsOpen).toBe(true));

      expect(doors.close).toHaveBeenCalledWith({ restoreFocus: false });
    });

    it('does not close a map view that is not open when opening Operations from the banner', async () => {
      await mountApp(SIMULATED);
      const doors = { open: vi.fn(), close: vi.fn() };
      await press(() => seen.shell.registerOpenMap(doors));
      fireEvent.click(await screen.findByTestId('aurora-banner'));
      await waitFor(() => expect(seen.shell.operationsOpen).toBe(true));

      expect(doors.close).toHaveBeenCalledTimes(0);
    });
  });
});
