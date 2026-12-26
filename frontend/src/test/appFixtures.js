/** Fixtures and arrange helpers the `App`-level suites share. The module mocks live in the `app*Mocks` files. */
import { vi } from 'vitest';
import { fetchForecasts, fetchLocations } from '../api/forecastApi.js';
import { getDailyBriefing } from '../api/briefingApi.js';
import { getAllEvaluationScores } from '../api/briefingEvaluationApi.js';
import { getSettings, getReach } from '../api/settingsApi.js';
import { fetchTravelDayRanges } from '../api/travelDayApi.js';
import { getAuroraStatus } from '../api/auroraApi.js';
import { getNlcSighting } from '../api/nlcApi.js';
import { getAstroConditions } from '../api/astroApi.js';
import { getAlmanac } from '../api/almanacApi.js';
import { getTodaysLight } from '../api/lightApi.js';

/** Derwentwater, the one roster entry most `App` suites need. */
export const DERWENTWATER = [{
  id: 1, name: 'Derwentwater', lat: 54.58, lon: -3.14, enabled: true,
  locationType: ['LANDSCAPE'], tideType: [], solarEventType: ['SUNRISE', 'SUNSET'],
  bortleClass: 3, region: { name: 'Lake District' },
}];

/** Bamburgh, the coastal roster entry. */
export const BAMBURGH = {
  id: 7, name: 'Bamburgh', lat: 55.608, lon: -1.719, enabled: true,
  locationType: ['SEASCAPE'], tideType: ['HIGH'], solarEventType: ['SUNRISE', 'SUNSET'],
  bortleClass: 4, region: { name: 'Northumberland' },
};

/** One forecast row for `meta` on `targetDate`, as `GET /api/forecast` serves it. */
export const forecastRow = (meta, targetDate, targetType) => ({
  locationName: meta.name,
  locationLat: String(meta.lat),
  locationLon: String(meta.lon),
  targetDate,
  targetType,
  forecastRunAt: '2026-01-01T06:00:00',
  rating: 3,
});

/** A sunrise and a sunset row for each location on each date. */
export const solarRows = (metas, dates) => dates.flatMap((date) => metas.flatMap(
  (meta) => ['SUNRISE', 'SUNSET'].map((targetType) => forecastRow(meta, date, targetType)),
));

/** The settings of a reader with no postcode saved. */
export const noHomeSettings = (role) => ({
  role, homePostcode: null, homePlaceName: null, homeLatitude: null,
  homeLongitude: null, driveTimesCalculatedAt: null,
  comingUpLastSeenDate: null,
});

/** A reach lens at the 45 minute tier. */
export const reachLens = () => ({
  tier: { id: '45', limitMinutes: 45, label: '45 min' },
  tierId: '45',
  defaultTier: { id: '45', limitMinutes: 45, label: '45 min' },
  defaultTierId: '45',
  weekend: false,
  overridden: false,
  locked: false,
  selectTier: vi.fn(),
  resetToDefault: vi.fn(),
});

/** A briefing context with no windows: enough for `App` to mount the shell. */
export const emptyBriefingContext = () => ({
  briefing: { generatedAt: '2026-08-14T12:00:00', days: [] },
  loading: false, windowCards: [], paneItems: [], upcomingEvents: [], travelDayDates: new Set(),
  reachById: new Map(), effectiveReachById: new Map(), isPro: true, isLiteUser: false,
  evaluationScores: new Map(), scoresLoaded: true, scoreRows: [], scoreIndex: new Map(),
  heatStripCards: [], heatSpots: [], heatPointSets: new Map(), regionSeries: new Map(),
  todayStr: '2026-08-14', tomorrowStr: '2026-08-15', reachLens: reachLens(),
  ratingLens: {
    floor: { id: 'any', min: null, label: 'Any rating' }, floorId: 'any', minRating: null,
    selectFloor: vi.fn(),
  },
  homePlace: null, origin: null, setOrigin: vi.fn(), regions: [],
  comingUpLastSeenDate: '2026-08-14', setComingUpLastSeenAt: vi.fn(),
});

const CARD = {
  key: '2026-08-14:SUNSET',
  date: '2026-08-14',
  targetType: 'SUNSET',
  lead: true,
  kicker: 'Tonight',
  when: 'Sunset',
  time: '20:37',
  verdict: 'WORTH_IT',
  verdictLabel: 'Worth it',
  bestRating: 4,
  confidence: 'high',
  badges: [],
  allBadges: [],
  rows: [],
  pick: null,
  spots: [{
    key: '1', locationId: 1, locationName: 'Derwentwater', regionName: 'Lake District',
    solarEventTime: '2026-08-14T19:41:00', rating: 4, driveMinutes: 12,
  }],
  allSpots: [],
  reachTotal: 1,
  reachedTotal: 1,
};

/**
 * The shell's context with one window the matrix can open, one place, and no home, so the tick line carries the
 * postcode nudge and not the origin button.
 */
export const oneWindowContext = () => ({
  ...emptyBriefingContext(),
  briefing: {
    generatedAt: '2026-08-14T12:00:00',
    days: [{
      date: '2026-08-14',
      eventSummaries: [{
        targetType: 'SUNSET',
        regions: [{
          regionName: 'Lake District', displayVerdict: 'WORTH_IT', meanRating: 4.2, bestRating: 4,
          confidence: 'high',
          slots: [{
            canopy: false, locationId: 1, locationName: 'Derwentwater',
            solarEventTime: '2026-08-14T19:41:00',
          }],
        }],
        unregioned: [],
      }],
    }],
  },
  windowCards: [CARD],
  paneItems: [{ kind: 'card', key: CARD.key, card: CARD }],
  scoreRows: [{
    locationId: 1, locationName: 'Derwentwater', date: '2026-08-14', targetType: 'SUNSET',
    rating: 4, summary: 'Broken cloud clearing from the west.',
  }],
  heatStripCards: [{
    key: CARD.key, date: CARD.date, targetType: CARD.targetType, dow: 'Fri', sunrise: false,
    label: 'Tonight Sunset', time: CARD.time, verdict: CARD.verdict,
    verdictLabel: CARD.verdictLabel, pickKind: null, away: false, confidence: 'high',
  }],
  heatSpots: [{
    id: 1, name: 'Derwentwater', lat: 54.58, lng: -3.14, regionName: 'Lake District',
    rid: 'Lake District', skySubject: true, bortleClass: 3, scores: [4],
  }],
  regions: [{ id: 7, name: 'Lake District', baseName: 'Keswick', baseLat: 54.6, baseLon: -3.1 }],
});

/** Signs a reader in the way the real `AuthProvider` reads it. */
export function seedAuth(role) {
  localStorage.setItem('goldenhour_token', 'test-token');
  localStorage.setItem('goldenhour_role', role);
}

/**
 * Re-asserts every read `App` makes (reset, so nothing queued or resolved leaks between tests). The names are the
 * values a suite can give; every other read answers empty.
 */
export function stubAppData({
  forecasts = [], locations = [], settings = {}, reach = [], auroraStatus = null,
} = {}) {
  fetchForecasts.mockReset().mockResolvedValue(forecasts);
  fetchLocations.mockReset().mockResolvedValue(locations);
  getDailyBriefing.mockReset().mockResolvedValue(null); // 204: the shell keeps its empty state
  getAllEvaluationScores.mockReset().mockResolvedValue([]);
  getSettings.mockReset().mockResolvedValue(settings);
  getReach.mockReset().mockResolvedValue(reach);
  fetchTravelDayRanges.mockReset().mockResolvedValue([]);
  getAuroraStatus.mockReset().mockResolvedValue(auroraStatus);
  getNlcSighting.mockReset().mockResolvedValue(null);
  getAstroConditions.mockReset().mockResolvedValue(null);
  getAlmanac.mockReset().mockResolvedValue({ entries: [], bands: null });
  getTodaysLight.mockReset().mockResolvedValue(null); // 204: no home postcode saved
}

/**
 * Holds `useAfterFirstPaint` at false (an idle callback that never fires), so the long-lived SSE streams never open a
 * real `fetch` stream (`setup.js` makes an unmocked `fetch` throw). Pair with {@link releaseIdle}.
 */
export function holdIdle() {
  window.requestIdleCallback = () => 1;
  window.cancelIdleCallback = () => {};
}

/** Undoes {@link holdIdle}. */
export function releaseIdle() {
  delete window.requestIdleCallback;
  delete window.cancelIdleCallback;
}
