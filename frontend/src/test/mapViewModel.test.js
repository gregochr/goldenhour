/**
 * Exact-value tests for the pure computations MapView's memos and callbacks call (`utils/mapViewModel.js`):
 * the rating accessor, the stand-down ground, one label spot, and the Ask-pick and topic-mark additions to the
 * label list. One case per branch; every expected value is written out by hand.
 */
import { describe, it, expect, vi } from 'vitest';
import {
  EMPTY_POINTS, NO_STAND_GROUND, addAskPickSpots, buildSpot, markedSpotsFor, markOnlySpotsFor, marksOf, ratingForLocation,
  standGroundFor, topicMarksFor,
} from '../utils/mapViewModel.js';

// ── ratingForLocation ─────────────────────────────────────────────────────────────────────────────────────────

const DATE = '2026-03-05';

function ratingArgs(overrides = {}) {
  return {
    loc: {
      name: 'Bamburgh',
      forecastsByDate: new Map([[DATE, { sunrise: { rating: 2 }, sunset: { rating: 3 } }]]),
    },
    eventType: 'SUNRISE',
    date: DATE,
    briefingScoreIndex: new Map(),
    storedAuroraResults: {},
    liveAuroraOnScreen: false,
    auroraScores: {},
    astroScores: {},
    solarWindowOnScreen: () => true,
    activeWindowPast: false,
    ...overrides,
  };
}

describe('ratingForLocation', () => {
  it('answers an aurora night from the stored results first', () => {
    const args = ratingArgs({
      eventType: 'AURORA',
      storedAuroraResults: { Bamburgh: { stars: 4 } },
      liveAuroraOnScreen: true,
      auroraScores: { Bamburgh: { stars: 1 } },
    });
    expect(ratingForLocation(args)).toBe(4);
  });

  it('falls back to the live aurora scores on the night in progress', () => {
    const args = ratingArgs({
      eventType: 'AURORA', liveAuroraOnScreen: true, auroraScores: { Bamburgh: { stars: 3 } },
    });
    expect(ratingForLocation(args)).toBe(3);
  });

  it('never reads the live aurora scores for any other night', () => {
    const args = ratingArgs({
      eventType: 'AURORA', liveAuroraOnScreen: false, auroraScores: { Bamburgh: { stars: 3 } },
    });
    expect(ratingForLocation(args)).toBeNull();
  });

  it('reads an aurora place the live night has no entry for as null', () => {
    const args = ratingArgs({ eventType: 'AURORA', liveAuroraOnScreen: true, auroraScores: {} });
    expect(ratingForLocation(args)).toBeNull();
  });

  it('answers an astro night from the astro scores', () => {
    expect(ratingForLocation(ratingArgs({ eventType: 'ASTRO', astroScores: { Bamburgh: { stars: 5 } } }))).toBe(5);
  });

  it('answers an astro place with no score as null', () => {
    expect(ratingForLocation(ratingArgs({ eventType: 'ASTRO', astroScores: {} }))).toBeNull();
  });

  it('answers the daylight High-water row as null without asking whether a solar window is on screen', () => {
    const solarWindowOnScreen = vi.fn(() => true);
    expect(ratingForLocation(ratingArgs({ eventType: 'HIGH_WATER', solarWindowOnScreen }))).toBeNull();
    expect(solarWindowOnScreen).not.toHaveBeenCalled();
  });

  it('answers null for a solar window the tab has no row for', () => {
    const index = new Map([[`${DATE}|SUNRISE|Bamburgh`, { rating: 5 }]]);
    expect(ratingForLocation(ratingArgs({ solarWindowOnScreen: () => false, briefingScoreIndex: index }))).toBeNull();
  });

  it('lets the briefing score win over the forecast row', () => {
    const index = new Map([[`${DATE}|SUNRISE|Bamburgh`, { rating: 5 }]]);
    expect(ratingForLocation(ratingArgs({ briefingScoreIndex: index }))).toBe(5);
  });

  it('falls back to the forecast sunrise row when the briefing holds nothing', () => {
    expect(ratingForLocation(ratingArgs())).toBe(2);
  });

  it('falls back to the forecast sunset row for a sunset window', () => {
    expect(ratingForLocation(ratingArgs({ eventType: 'SUNSET' }))).toBe(3);
  });

  it('falls through a briefing score with a null rating to the forecast row', () => {
    const index = new Map([[`${DATE}|SUNRISE|Bamburgh`, { rating: null }]]);
    expect(ratingForLocation(ratingArgs({ briefingScoreIndex: index }))).toBe(2);
  });

  it('reads a past window from the forecast row alone, never the briefing index', () => {
    const index = new Map([[`${DATE}|SUNRISE|Bamburgh`, { rating: 5 }]]);
    expect(ratingForLocation(ratingArgs({ briefingScoreIndex: index, activeWindowPast: true }))).toBe(2);
  });

  it('answers null when the location has no forecast for the date', () => {
    const args = ratingArgs({ loc: { name: 'Bamburgh', forecastsByDate: new Map() } });
    expect(ratingForLocation(args)).toBeNull();
  });
});

// ── standGroundFor ────────────────────────────────────────────────────────────────────────────────────────────

const spotA = { id: 1, name: 'Alnwick', rid: 'north' };
const spotB = { id: 2, name: 'Bamburgh', rid: 'north' };
const spotC = { id: 3, name: 'Cresswell', rid: 'south' };

function groundArgs(overrides = {}) {
  const entry = {
    states: new Map([['#1', 'stood'], ['#2', 'stood'], ['#3', 'rated']]),
    stood: [
      { key: '#1', reason: 'HIGH_CLOUD', rid: 'north', lat: 55.4, lng: -1.7 },
      { key: '#2', reason: 'HIGH_CLOUD', rid: 'north', lat: 55.6, lng: -1.7 },
    ],
  };
  return {
    isAstroMode: false,
    isAuroraMode: false,
    heatOffered: true,
    heatWindow: { key: 'w1', past: false },
    heat: { spots: [spotA, spotB, spotC], windowStates: new Map([['w1', entry]]) },
    heatSpotPool: null,
    focusLensNames: null,
    regionVerdictIndex: new Map(),
    date: DATE,
    eventType: 'SUNSET',
    ...overrides,
  };
}

describe('standGroundFor', () => {
  it('returns the shared empty ground for an astro night', () => {
    expect(standGroundFor(groundArgs({ isAstroMode: true }))).toBe(NO_STAND_GROUND);
  });

  it('returns the shared empty ground for an aurora night', () => {
    expect(standGroundFor(groundArgs({ isAuroraMode: true }))).toBe(NO_STAND_GROUND);
  });

  it('returns the shared empty ground when no heat field is offered', () => {
    expect(standGroundFor(groundArgs({ heatOffered: false }))).toBe(NO_STAND_GROUND);
  });

  it('returns the shared empty ground when there is no heat window', () => {
    expect(standGroundFor(groundArgs({ heatWindow: null }))).toBe(NO_STAND_GROUND);
  });

  it('returns the shared empty ground when the window has no entry', () => {
    expect(standGroundFor(groundArgs({ heat: { spots: [spotA], windowStates: new Map() } }))).toBe(NO_STAND_GROUND);
  });

  it('returns the shared empty ground when the heat roster has no window states at all', () => {
    expect(standGroundFor(groundArgs({ heat: { spots: [spotA] } }))).toBe(NO_STAND_GROUND);
  });

  it('returns the shared empty ground when the window holds no rated or stood place', () => {
    const entry = { states: new Map([['#1', 'unrated']]), stood: [] };
    const heat = { spots: [spotA], windowStates: new Map([['w1', entry]]) };
    expect(standGroundFor(groundArgs({ heat }))).toBe(NO_STAND_GROUND);
  });

  it('names the weather-stood places and the region that stood down whole', () => {
    const args = groundArgs();
    const ground = standGroundFor(args);
    const entry = args.heat.windowStates.get('w1');
    expect(ground.entry).toBe(entry);
    expect(ground.stood).toEqual(entry.stood);
    expect(ground.regions).toEqual([{ rid: 'north', cause: 'cloud', points: entry.stood }]);
  });

  it('drops a tide-stood place from the stood list', () => {
    const args = groundArgs();
    args.heat.windowStates.get('w1').stood.push({ key: '#9', reason: 'TIDE_MISALIGNED', rid: 'north' });
    expect(standGroundFor(args).stood.map((p) => p.key)).toEqual(['#1', '#2']);
  });

  it('keeps an empty stood list as the empty ground carrying only the entry', () => {
    const entry = { states: new Map([['#3', 'rated']]), stood: [] };
    const heat = { spots: [spotC], windowStates: new Map([['w1', entry]]) };
    const ground = standGroundFor(groundArgs({ heat }));
    expect(ground.entry).toBe(entry);
    expect(ground.stood).toBe(EMPTY_POINTS);
    expect(ground.regions).toBe(EMPTY_POINTS);
  });

  it('holds the stood points to the dark-sky pool', () => {
    const ground = standGroundFor(groundArgs({ heatSpotPool: [spotA, spotC] }));
    expect(ground.stood.map((p) => p.key)).toEqual(['#1']);
  });

  it('holds the stood points and the region spots to the door lens', () => {
    const args = groundArgs({ focusLensNames: new Set(['Bamburgh']) });
    const ground = standGroundFor(args);
    const stoodB = args.heat.windowStates.get('w1').stood[1];
    expect(ground.stood).toEqual([stoodB]);
    expect(ground.regions).toEqual([{ rid: 'north', cause: 'cloud', points: [stoodB] }]);
  });

  it('intersects the dark-sky pool with the door lens', () => {
    const ground = standGroundFor(groundArgs({
      heatSpotPool: [spotA, spotB], focusLensNames: new Set(['Alnwick', 'Cresswell']),
    }));
    expect(ground.stood.map((p) => p.key)).toEqual(['#1']);
  });

  it('falls back to an empty pool when the heat roster has no spots', () => {
    const args = groundArgs();
    args.heat.spots = undefined;
    expect(standGroundFor(args).regions).toEqual([{ rid: 'north', cause: 'cloud', points: args.heat.windowStates.get('w1').stood }]);
  });

  it('withholds a region the served verdict gives a mean for, on a served window', () => {
    const regionVerdictIndex = new Map([[`${DATE}|SUNSET|north`, { meanRating: 3 }]]);
    expect(standGroundFor(groundArgs({ regionVerdictIndex })).regions).toEqual([]);
  });

  it('ignores the served mean on a past window', () => {
    const regionVerdictIndex = new Map([[`${DATE}|SUNSET|north`, { meanRating: 3 }]]);
    const ground = standGroundFor(groundArgs({ regionVerdictIndex, heatWindow: { key: 'w1', past: true } }));
    expect(ground.regions.map((r) => r.rid)).toEqual(['north']);
  });

  it('keys the served mean by the window event', () => {
    const regionVerdictIndex = new Map([[`${DATE}|SUNRISE|north`, { meanRating: 3 }]]);
    expect(standGroundFor(groundArgs({ regionVerdictIndex })).regions.map((r) => r.rid)).toEqual(['north']);
  });
});

// ── buildSpot ─────────────────────────────────────────────────────────────────────────────────────────────────

function spotArgs(overrides = {}) {
  return {
    loc: {
      id: 7, name: 'Craster', lat: 55.47, lon: -1.59, regionName: 'North East', bortleClass: 3,
      tideType: ['KING_TIDE'],
    },
    tide: {
      onTheLight: true, phrase: 'High water at sunrise', aligned: true, good: true, shortfall: 'none', state: 'HIGH',
      skyRating: 4, fitPhrase: 'Fits',
    },
    rating: 4,
    driveMinutes: 35,
    tideCuesOn: true,
    activeStates: null,
    activeWindowPast: false,
    outcomeRatings: null,
    date: DATE,
    eventType: 'SUNRISE',
    ...overrides,
  };
}

describe('buildSpot', () => {
  it('builds the full spot for a coastal place on the tide light', () => {
    expect(buildSpot(spotArgs())).toEqual({
      id: 7,
      name: 'Craster',
      lat: 55.47,
      lng: -1.59,
      rid: 'North East',
      rating: 4,
      gated: false,
      bortleClass: 3,
      driveMinutes: 35,
      onTheLight: true,
      nearestSolarOffsetPhrase: 'High water at sunrise',
      tideTypes: ['KING_TIDE'],
      coastal: true,
      tideTier: 'match',
      tideShortfall: 'none',
      tideState: 'HIGH',
      tideTimed: true,
      tideAssessed: true,
      tideFitPhrase: 'Fits',
      myRating: null,
    });
  });

  it('lists the spot fields in the order the label layers have always read them', () => {
    expect(Object.keys(buildSpot(spotArgs()))).toEqual([
      'id', 'name', 'lat', 'lng', 'rid', 'rating', 'gated', 'bortleClass', 'driveMinutes', 'onTheLight',
      'nearestSolarOffsetPhrase', 'tideTypes', 'coastal', 'tideTier', 'tideShortfall', 'tideState', 'tideTimed', 'tideAssessed',
      'tideFitPhrase', 'myRating',
    ]);
  });

  it('carries null for a missing id, empty string for a missing region and null for a missing Bortle class', () => {
    const spot = buildSpot(spotArgs({ loc: { name: 'Craster', lat: 1, lon: 2 }, tide: undefined, rating: null }));
    expect(spot.id).toBeNull();
    expect(spot.rid).toBe('');
    expect(spot.bortleClass).toBeNull();
  });

  it('reads an inland place with no tide entry as untouched by the tide', () => {
    const spot = buildSpot(spotArgs({ loc: { id: 1, name: 'Hill', lat: 1, lon: 2 }, tide: undefined, rating: null }));
    expect(spot.onTheLight).toBe(false);
    expect(spot.nearestSolarOffsetPhrase).toBeNull();
    expect(spot.tideTypes).toEqual([]);
    expect(spot.coastal).toBe(false);
    expect(spot.tideTier).toBeNull();
    expect(spot.tideShortfall).toBeNull();
    expect(spot.tideState).toBeNull();
    expect(spot.tideAssessed).toBe(false);
    expect(spot.tideFitPhrase).toBeNull();
  });

  it('gives a null phrase when the place is on the light but the entry carries none', () => {
    const spot = buildSpot(spotArgs({ tide: { onTheLight: true, aligned: false, good: false } }));
    expect(spot.nearestSolarOffsetPhrase).toBeNull();
    expect(spot.tideTier).toBe('miss');
  });

  it('gives no phrase when the place is not on the light, even if the entry has one', () => {
    const spot = buildSpot(spotArgs({ tide: { onTheLight: false, phrase: 'x', aligned: true, good: true } }));
    expect(spot.onTheLight).toBe(false);
    expect(spot.nearestSolarOffsetPhrase).toBeNull();
  });

  it('reads an entry with no aligned flag as no tier, whatever else it carries', () => {
    const spot = buildSpot(spotArgs({
      tide: { onTheLight: true, phrase: 'p', state: 'HIGH', skyRating: 3, fitPhrase: 'f', shortfall: 'HIGHER' },
    }));
    expect(spot).toEqual({
      id: 7,
      name: 'Craster',
      lat: 55.47,
      lng: -1.59,
      rid: 'North East',
      rating: 4,
      gated: false,
      bortleClass: 3,
      driveMinutes: 35,
      onTheLight: true,
      nearestSolarOffsetPhrase: 'p',
      tideTypes: ['KING_TIDE'],
      coastal: true,
      tideTier: null,
      tideShortfall: 'HIGHER',
      tideState: 'HIGH',
      tideTimed: false,
      tideAssessed: true,
      tideFitPhrase: 'f',
      myRating: null,
    });
  });

  it('hides the tier, shortfall and fit phrase when tide cues are off, and keeps the rest', () => {
    const spot = buildSpot(spotArgs({ tideCuesOn: false }));
    expect(spot.tideTier).toBeNull();
    expect(spot.tideShortfall).toBeNull();
    expect(spot.tideFitPhrase).toBeNull();
    expect(spot.tideState).toBe('HIGH');
    expect(spot.onTheLight).toBe(true);
  });

  it('carries null for a missing shortfall and fit phrase when cues are on', () => {
    const spot = buildSpot(spotArgs({ tide: { aligned: true, good: true } }));
    expect(spot.tideShortfall).toBeNull();
    expect(spot.tideFitPhrase).toBeNull();
  });

  it('marks the light assessed when the tide entry has a sky rating even though the place is unrated', () => {
    const spot = buildSpot(spotArgs({ rating: null, tide: { skyRating: 2 } }));
    expect(spot.tideAssessed).toBe(true);
  });

  it('marks the light assessed when the place is rated even though the tide entry has no sky rating', () => {
    const spot = buildSpot(spotArgs({ rating: 3, tide: { aligned: true, good: true } }));
    expect(spot.tideAssessed).toBe(true);
  });

  it('marks the light unassessed when neither a sky rating nor a rating exists', () => {
    const spot = buildSpot(spotArgs({ rating: null, tide: { aligned: true, good: true } }));
    expect(spot.tideAssessed).toBe(false);
  });

  it('marks a place outside the reader\'s sub-regions as gated', () => {
    const spot = buildSpot(spotArgs({ activeStates: new Map([['#7', 'gated']]) }));
    expect(spot.gated).toBe(true);
  });

  it('does not mark a place gated when its state is something else', () => {
    const spot = buildSpot(spotArgs({ activeStates: new Map([['#7', 'rated']]) }));
    expect(spot.gated).toBe(false);
  });

  it('joins the reader\'s own outcome rating on a past window', () => {
    const outcomeRatings = {
      readFailed: false, wasRead: (d) => d === DATE, mine: new Map([[`7|${DATE}|SUNRISE`, { rating: 5 }]]),
    };
    expect(buildSpot(spotArgs({ activeWindowPast: true, outcomeRatings })).myRating).toBe(5);
  });

  it('never joins an outcome rating on a window that is not past', () => {
    const outcomeRatings = {
      readFailed: false, wasRead: () => true, mine: new Map([[`7|${DATE}|SUNRISE`, { rating: 5 }]]),
    };
    expect(buildSpot(spotArgs({ activeWindowPast: false, outcomeRatings })).myRating).toBeNull();
  });

  it('draws no badge on a past window whose ratings were never read', () => {
    expect(buildSpot(spotArgs({ activeWindowPast: true, outcomeRatings: null })).myRating).toBeNull();
  });
});

// ── addAskPickSpots ───────────────────────────────────────────────────────────────────────────────────────────

const askLocations = [
  { id: 1, name: 'Alnwick', lat: 55.4, lon: -1.7 },
  { id: 2, name: 'Bamburgh', lat: 55.6, lon: -1.7 },
  { id: 3, name: 'Nowhere', lat: null, lon: null },
];
const spotOf = (loc) => ({ name: loc.name, id: loc.id, fromSpotOf: true });

function pick(rank, overrides = {}) {
  return {
    rank,
    locationId: 1,
    name: 'Alnwick',
    eventType: 'SUNSET',
    shortWindow: `win${rank}`,
    rating: rank + 1,
    verdict: `verdict${rank}`,
    label: `label${rank}`,
    ...overrides,
  };
}

describe('addAskPickSpots', () => {
  it('appends a pick whose place the filters dropped, carrying the pick facts', () => {
    const spots = [{ name: 'Bamburgh' }];
    addAskPickSpots(spots, { askPicks: [pick(1)], askSelectedRank: null, locations: askLocations, spotOf });
    expect(spots).toEqual([
      { name: 'Bamburgh' },
      {
        name: 'Alnwick',
        id: 1,
        fromSpotOf: true,
        askPick: {
          rank: 1, shortWindow: 'win1', rating: 2, label: 'label1', selected: false, eventType: 'SUNSET',
        },
      },
    ]);
  });

  it('replaces a spot already on the list with a copy carrying the pick', () => {
    const original = { name: 'Alnwick', rating: 4 };
    const spots = [original];
    addAskPickSpots(spots, { askPicks: [pick(1)], askSelectedRank: 1, locations: askLocations, spotOf });
    expect(spots).toEqual([{
      name: 'Alnwick',
      rating: 4,
      askPick: {
        rank: 1, shortWindow: 'win1', rating: 2, label: 'label1', selected: true, eventType: 'SUNSET',
      },
    }]);
    expect(original).toEqual({ name: 'Alnwick', rating: 4 });
  });

  it('returns the same list it was handed', () => {
    const spots = [];
    expect(addAskPickSpots(spots, { askPicks: [], askSelectedRank: null, locations: askLocations, spotOf })).toBe(spots);
  });

  it('skips a pick whose location the catalogue does not hold', () => {
    const spots = [];
    const askPicks = [pick(1, { locationId: 99, name: 'Missing' })];
    addAskPickSpots(spots, { askPicks, askSelectedRank: null, locations: askLocations, spotOf });
    expect(spots).toEqual([]);
  });

  it('skips a pick whose location has no coordinates', () => {
    const spots = [];
    const askPicks = [pick(1, { locationId: 3, name: 'Nowhere' })];
    addAskPickSpots(spots, { askPicks, askSelectedRank: null, locations: askLocations, spotOf });
    expect(spots).toEqual([]);
  });

  it('skips a pick whose location has a latitude but no longitude', () => {
    const spots = [];
    const askPicks = [pick(1, { locationId: 4, name: 'Half' })];
    const locations = [{ id: 4, name: 'Half', lat: 55, lon: null }];
    addAskPickSpots(spots, { askPicks, askSelectedRank: null, locations, spotOf });
    expect(spots).toEqual([]);
  });

  it('finds a location by name when the pick id matches none', () => {
    const spots = [];
    const askPicks = [pick(1, { locationId: 99, name: 'Bamburgh' })];
    addAskPickSpots(spots, { askPicks, askSelectedRank: null, locations: askLocations, spotOf });
    expect(spots).toEqual([{
      name: 'Bamburgh',
      id: 2,
      fromSpotOf: true,
      askPick: {
        rank: 1, shortWindow: 'win1', rating: 2, label: 'label1', selected: false, eventType: 'SUNSET',
      },
    }]);
  });

  it('prefers the pick\'s location id over its name when they name different places', () => {
    const spots = [];
    const askPicks = [pick(1, { locationId: 1, name: 'Bamburgh' })];
    addAskPickSpots(spots, { askPicks, askSelectedRank: null, locations: askLocations, spotOf });
    expect(spots).toEqual([{
      name: 'Alnwick',
      id: 1,
      fromSpotOf: true,
      askPick: {
        rank: 1, shortWindow: 'win1', rating: 2, label: 'label1', selected: false, eventType: 'SUNSET',
      },
    }]);
  });

  it('draws one chip carrying every rank a place won, selecting the chosen pick', () => {
    const spots = [];
    const askPicks = [pick(3, { shortWindow: 'late', rating: 5, verdict: 'v3', label: 'L3' }), pick(1)];
    addAskPickSpots(spots, { askPicks, askSelectedRank: 3, locations: askLocations, spotOf });
    expect(spots).toEqual([{
      name: 'Alnwick',
      id: 1,
      fromSpotOf: true,
      askPick: {
        rank: 1,
        shortWindow: 'late',
        rating: 5,
        label: 'Ask picks 1, 3, Alnwick, late, Worth it, Standout: label1; L3',
        selected: true,
        ranks: [1, 3],
        selectedRank: 3,
        eventType: 'SUNSET',
      },
    }]);
  });

  it('shows the lowest rank\'s facts for a multi-rank chip with nothing chosen', () => {
    const spots = [];
    const askPicks = [pick(2), pick(1)];
    addAskPickSpots(spots, { askPicks, askSelectedRank: null, locations: askLocations, spotOf });
    expect(spots[0].askPick).toEqual({
      rank: 1,
      shortWindow: 'win1',
      rating: 2,
      label: 'Ask picks 1, 2, Alnwick, win1, Poor: label1; label2',
      selected: false,
      ranks: [1, 2],
      selectedRank: null,
      eventType: 'SUNSET',
    });
  });

  it('tells a chip the shown pick\'s own kind, and words a multi-rank name by it', () => {
    const spots = [];
    const askPicks = [pick(1, { eventType: 'ASTRO', rating: 5 }), pick(2, { eventType: 'AURORA', rating: 5 })];
    addAskPickSpots(spots, { askPicks, askSelectedRank: null, locations: askLocations, spotOf });
    expect(spots[0].askPick.eventType).toBe('ASTRO');
    expect(spots[0].askPick.label).toBe('Ask picks 1, 2, Alnwick, win1, Worth it: label1; label2');

    const chosen = [];
    addAskPickSpots(chosen, { askPicks, askSelectedRank: 2, locations: askLocations, spotOf });
    expect(chosen[0].askPick.eventType).toBe('AURORA');
    expect(chosen[0].askPick.label).toBe('Ask picks 1, 2, Alnwick, win2, Worth it, Standout: label1; label2');
  });

  it('draws one chip per place for picks that name different places', () => {
    const spots = [];
    const askPicks = [pick(2, { locationId: 2, name: 'Bamburgh' }), pick(1)];
    addAskPickSpots(spots, { askPicks, askSelectedRank: 2, locations: askLocations, spotOf });
    expect(spots).toEqual([
      {
        name: 'Alnwick',
        id: 1,
        fromSpotOf: true,
        askPick: {
          rank: 1, shortWindow: 'win1', rating: 2, label: 'label1', selected: false, eventType: 'SUNSET',
        },
      },
      {
        name: 'Bamburgh',
        id: 2,
        fromSpotOf: true,
        askPick: {
          rank: 2, shortWindow: 'win2', rating: 3, label: 'label2', selected: true, eventType: 'SUNSET',
        },
      },
    ]);
  });
});

// ── topicMarksFor / markedSpotsFor ────────────────────────────────────────────────────────────────────────────

const ringLocations = [
  { id: 1, name: 'Alnwick', lat: 55.4, lon: -1.7 },
  { id: 2, name: 'Bamburgh', lat: 55.6, lon: -1.7 },
  { id: 5, name: 'Dunstan', lat: 55.5, lon: -1.6 },
  { id: 6, name: 'Flat', lat: null, lon: -1.6 },
  { id: 8, name: 'NoLon', lat: 55.5, lon: undefined },
];
const ringById = new Map(ringLocations.map((l) => [l.id, l]));
const ringSpotOf = (loc) => ({ name: loc.name, id: loc.id, added: true });
const MARKS = [{ type: 'MIST', name: 'Mist', detail: null }];

/** The marked spots for one MIST chip over the given places. */
function ring(labelSpots, places) {
  const marks = topicMarksFor([{ type: 'MIST', name: 'Mist', places }], ['MIST']);
  return markedSpotsFor({
    labelSpots, marks, locationsById: ringById, locations: ringLocations, spotOf: ringSpotOf,
  });
}

describe('topicMarksFor', () => {
  const chips = [
    {
      type: 'SNOW_FRESH',
      name: 'Fresh snow',
      topics: [{ glance: null }, { glance: { value: '12 cm' } }, { glance: { value: 'later' } }],
      places: [{ id: 1, name: 'Alnwick' }, { name: 'Dunstan' }],
    },
    { type: 'MIST', name: 'Mist', topics: [{}], places: [{ id: 1, name: 'Alnwick' }] },
    { type: 'AURORA', name: 'Aurora possible', wholeSky: true, places: null },
    { type: 'DUST', name: 'Dust', places: undefined },
    { type: 'BIG_SEAS', name: 'Big seas', topics: [], places: [{ id: 2, name: 'Bamburgh' }] },
  ];

  it('keys a place by its id, else its name, listing its topics in selection order', () => {
    const marks = topicMarksFor(chips, ['MIST', 'SNOW_FRESH']);
    expect([...marks.keys()]).toEqual([1, 'Dunstan']);
    expect(marks.get(1)).toEqual([
      { type: 'MIST', name: 'Mist', detail: null },
      { type: 'SNOW_FRESH', name: 'Fresh snow', detail: '12 cm' },
    ]);
    expect(marks.get('Dunstan')).toEqual([{ type: 'SNOW_FRESH', name: 'Fresh snow', detail: '12 cm' }]);
  });

  it('carries the first served glance value of the chip\'s topics as the detail, and none when no topic has one', () => {
    expect(topicMarksFor(chips, ['SNOW_FRESH']).get(1)[0].detail).toBe('12 cm');
    expect(topicMarksFor(chips, ['MIST']).get(1)[0].detail).toBeNull();
    expect(topicMarksFor([{ type: 'MIST', name: 'Mist', places: [{ id: 5, name: 'X' }] }], ['MIST']).get(5)[0].detail)
      .toBeNull();
  });

  it('merges two chips that name the same place differently (by id and by name) into one list in selection order', () => {
    const merged = [
      { type: 'MIST', name: 'Mist', places: [{ name: 'Alnwick' }] },
      { type: 'SNOW_FRESH', name: 'Fresh snow', places: [{ id: 1, name: 'Alnwick' }] },
    ];
    const catalogue = [{ id: 1, name: 'Alnwick' }];
    const marks = topicMarksFor(merged, ['MIST', 'SNOW_FRESH'], catalogue);
    expect([...marks.keys()]).toEqual([1]);
    expect(marks.get(1).map((m) => m.type)).toEqual(['MIST', 'SNOW_FRESH']);
    expect(topicMarksFor(merged, ['SNOW_FRESH', 'MIST'], catalogue).get(1).map((m) => m.type))
      .toEqual(['SNOW_FRESH', 'MIST']);
    // Without the catalogue the two spellings stay apart (the name is all there is to go on).
    expect([...topicMarksFor(merged, ['MIST', 'SNOW_FRESH']).keys()]).toEqual(['Alnwick', 1]);
  });

  it('skips whole-sky chips, chips with no places and types that are not selected', () => {
    expect(topicMarksFor(chips, ['AURORA', 'DUST', 'NOPE']).size).toBe(0);
    expect(topicMarksFor(chips, []).size).toBe(0);
  });

  it('marks a type once per place however many times the chip lists it', () => {
    const twice = [{ type: 'MIST', name: 'Mist', places: [{ id: 1, name: 'A' }, { id: 1, name: 'A' }] }];
    expect(topicMarksFor(twice, ['MIST']).get(1)).toHaveLength(1);
  });

  it('includes Big seas, whose places are the day\'s structures', () => {
    expect(topicMarksFor(chips, ['BIG_SEAS']).get(2))
      .toEqual([{ type: 'BIG_SEAS', name: 'Big seas', detail: null }]);
  });

  it('skips a place with neither id nor name', () => {
    expect(topicMarksFor([{ type: 'MIST', name: 'Mist', places: [{}] }], ['MIST']).size).toBe(0);
  });
});

describe('marksOf', () => {
  const marks = new Map([[1, MARKS], ['Dunstan', MARKS]]);

  it('finds a place by id, by name, and through the catalogue when the mark is keyed by id', () => {
    expect(marksOf(marks, ringById, { id: 1, name: 'x' })).toBe(MARKS);
    expect(marksOf(marks, ringById, { id: 9, name: 'Dunstan' })).toBe(MARKS);
    expect(marksOf(marks, ringById, { name: 'Alnwick' })).toBe(MARKS);
  });

  it('is empty for an unmarked place, no place and no marks', () => {
    expect(marksOf(marks, ringById, { id: 4, name: 'Plain' })).toEqual([]);
    expect(marksOf(marks, ringById, null)).toEqual([]);
    expect(marksOf(new Map(), ringById, { id: 1, name: 'Alnwick' })).toEqual([]);
  });
});

describe('markedSpotsFor', () => {
  it('returns the very same labelSpots reference when nothing is marked', () => {
    const labelSpots = [{ id: 1, name: 'x' }];
    const marks = topicMarksFor([], []);
    expect(markedSpotsFor({
      labelSpots, marks, locationsById: ringById, locations: ringLocations, spotOf: ringSpotOf,
    })).toBe(labelSpots);
  });

  it('marks a drawn spot by id', () => {
    const spots = ring([{ id: 1, name: 'x' }], [{ id: 1, name: 'other' }]);
    expect(spots).toEqual([{ id: 1, name: 'x', topicMarks: MARKS }]);
  });

  it('marks a drawn spot by name', () => {
    const spots = ring([{ id: 9, name: 'Alnwick' }], [{ name: 'Alnwick' }]);
    expect(spots).toEqual([{ id: 9, name: 'Alnwick', topicMarks: MARKS }]);
  });

  it('leaves an unmarked spot as the same object, with no topicMarks key at all', () => {
    const plain = { id: 4, name: 'Plain' };
    const spots = ring([plain], [{ id: 1, name: 'Alnwick' }]);
    expect(spots[0]).toBe(plain);
    expect('topicMarks' in spots[0]).toBe(false);
  });

  it('does not match a spot with no id against a marked id whose catalogue row is another place', () => {
    const plain = { name: 'Plain' };
    expect(ring([plain], [{ id: 1, name: 'Alnwick' }])[0]).toBe(plain);
  });

  it('appends a marked place the filters dropped, flagged as added', () => {
    const spots = ring([{ id: 1, name: 'Alnwick' }], [{ id: 2, name: 'Bamburgh' }]);
    expect(spots).toEqual([
      { id: 1, name: 'Alnwick' },
      {
        name: 'Bamburgh', id: 2, added: true, topicMarks: MARKS, topicMarkAdded: true,
      },
    ]);
  });

  it('finds the catalogue row by name when a marked place has no id', () => {
    const spots = ring([], [{ name: 'Dunstan' }]);
    expect(spots).toEqual([{
      name: 'Dunstan', id: 5, added: true, topicMarks: MARKS, topicMarkAdded: true,
    }]);
  });

  it('skips a marked place whose id the catalogue does not hold', () => {
    expect(ring([], [{ id: 99, name: 'Ghost' }])).toEqual([]);
  });

  it('skips a marked place with no latitude', () => {
    expect(ring([], [{ id: 6, name: 'Flat' }])).toEqual([]);
  });

  it('skips a marked place with no longitude', () => {
    expect(ring([], [{ id: 8, name: 'NoLon' }])).toEqual([]);
  });

  it('does not append a place whose name is already drawn', () => {
    const spots = ring([{ id: 77, name: 'Bamburgh' }], [{ id: 2, name: 'Bamburgh' }]);
    expect(spots).toEqual([{ id: 77, name: 'Bamburgh', topicMarks: MARKS }]);
  });

  it('does not append a place whose id is already drawn under another name', () => {
    const spots = ring([{ id: 2, name: 'Renamed' }], [{ id: 2, name: 'Bamburgh' }]);
    expect(spots).toEqual([{ id: 2, name: 'Renamed', topicMarks: MARKS }]);
  });

  it('does not append a place whose catalogue id is already drawn when the marked place has no id', () => {
    const spots = ring([{ id: 5, name: 'Renamed' }], [{ name: 'Dunstan' }]);
    expect(spots).toEqual([{ id: 5, name: 'Renamed' }]);
  });

  it('appends a place only once when it is marked twice', () => {
    const spots = ring([], [{ id: 2, name: 'Bamburgh' }, { id: 2, name: 'Bamburgh' }]);
    expect(spots).toEqual([{
      name: 'Bamburgh', id: 2, added: true, topicMarks: MARKS, topicMarkAdded: true,
    }]);
  });

  it('appends a place found by catalogue id once even when two entries name it differently', () => {
    const spots = ring([], [{ id: 2, name: 'Bamburgh' }, { name: 'Bamburgh' }]);
    expect(spots).toEqual([{
      name: 'Bamburgh', id: 2, added: true, topicMarks: MARKS, topicMarkAdded: true,
    }]);
  });

  it('marks a Big seas structure where it already is but never appends one', () => {
    const seas = {
      type: 'BIG_SEAS', name: 'Big seas', topics: [], places: [{ id: 2, name: 'Bamburgh' }, { id: 1, name: 'Alnwick' }],
    };
    const marks = topicMarksFor([seas], ['BIG_SEAS']);
    const spots = markedSpotsFor({
      labelSpots: [{ id: 2, name: 'Bamburgh' }],
      marks,
      locationsById: ringById,
      locations: ringLocations,
      spotOf: ringSpotOf,
    });
    expect(spots).toEqual([{
      id: 2, name: 'Bamburgh', topicMarks: [{ type: 'BIG_SEAS', name: 'Big seas', detail: null }],
    }]);
  });

  it('returns a Big seas structure no label spot names as a mark-only spot, never one a spot already names', () => {
    const seas = {
      type: 'BIG_SEAS', name: 'Big seas', topics: [], places: [{ id: 2, name: 'Bamburgh' }, { id: 1, name: 'Alnwick' }],
    };
    const marks = topicMarksFor([seas], ['BIG_SEAS']);
    const args = {
      labelSpots: [{ id: 1, name: 'Alnwick' }], marks, locationsById: ringById, locations: ringLocations, spotOf: ringSpotOf,
    };
    expect(markOnlySpotsFor(args)).toEqual([{
      id: 2, name: 'Bamburgh', added: true, topicMarks: [{ type: 'BIG_SEAS', name: 'Big seas', detail: null }],
      topicMarkAdded: true,
    }]);
    // The structure is not appended to the chip pool by markedSpotsFor.
    expect(markedSpotsFor(args).map((sp) => sp.name)).toEqual(['Alnwick']);
  });

  it('has no mark-only spots when nothing is marked, when another topic also marks the place, or without coordinates', () => {
    const none = markOnlySpotsFor({
      labelSpots: [], marks: new Map(), locationsById: ringById, locations: ringLocations, spotOf: ringSpotOf,
    });
    expect(none).toEqual([]);
    const both = topicMarksFor([
      { type: 'BIG_SEAS', name: 'Big seas', places: [{ id: 2, name: 'Bamburgh' }] },
      { type: 'MIST', name: 'Mist', places: [{ id: 2, name: 'Bamburgh' }] },
    ], ['BIG_SEAS', 'MIST']);
    expect(markOnlySpotsFor({
      labelSpots: [], marks: both, locationsById: ringById, locations: ringLocations, spotOf: ringSpotOf,
    })).toEqual([]);
    const flat = topicMarksFor([{ type: 'BIG_SEAS', name: 'Big seas', places: [{ id: 6, name: 'Flat' }, { id: 99, name: 'Ghost' }, { name: 'Dunstan' }] }], ['BIG_SEAS']);
    const spots = markOnlySpotsFor({
      labelSpots: [], marks: flat, locationsById: ringById, locations: ringLocations, spotOf: ringSpotOf,
    });
    expect(spots.map((sp) => sp.name)).toEqual(['Dunstan']);
  });

  it('appends a place marked by Big seas AND another topic, carrying both marks', () => {
    const marks = topicMarksFor([
      { type: 'BIG_SEAS', name: 'Big seas', places: [{ id: 2, name: 'Bamburgh' }] },
      { type: 'MIST', name: 'Mist', places: [{ id: 2, name: 'Bamburgh' }] },
    ], ['BIG_SEAS', 'MIST']);
    const spots = markedSpotsFor({
      labelSpots: [], marks, locationsById: ringById, locations: ringLocations, spotOf: ringSpotOf,
    });
    expect(spots).toHaveLength(1);
    expect(spots[0].topicMarks.map((m) => m.type)).toEqual(['BIG_SEAS', 'MIST']);
    expect(spots[0].topicMarkAdded).toBe(true);
  });
});

describe('markedSpotsFor — identity edges', () => {
  const idless = { name: 'NoId', lat: 55.2, lon: -1.2 };

  function ringWith(locations, labelSpots, places) {
    const locationsById = new Map();
    for (const l of locations) if (l.id != null && !locationsById.has(l.id)) locationsById.set(l.id, l);
    const marks = topicMarksFor([{ type: 'MIST', name: 'Mist', places }], ['MIST']);
    return markedSpotsFor({
      labelSpots, marks, locationsById, locations, spotOf: ringSpotOf,
    });
  }

  it('resolves a marked place by its id even when its name matches no catalogue row', () => {
    const spots = ring([], [{ id: 5, name: 'Renamed' }]);
    expect(spots).toEqual([{
      name: 'Dunstan', id: 5, added: true, topicMarks: MARKS, topicMarkAdded: true,
    }]);
  });

  it('does not append a place whose id is drawn when the catalogue holds no row for that id', () => {
    const locations = [{ id: 5, name: 'Dunstan', lat: 55.5, lon: -1.6 }];
    const spots = ringWith(locations, [{ id: 99, name: 'Other' }], [{ id: 99, name: 'Dunstan' }]);
    expect(spots).toEqual([{ id: 99, name: 'Other', topicMarks: MARKS }]);
  });

  it('does not append a second row that shares an id already appended under another name', () => {
    const locations = [
      { id: 2, name: 'Bamburgh', lat: 55.6, lon: -1.7 },
      { id: 2, name: 'Alias', lat: 55.7, lon: -1.8 },
    ];
    const spots = ringWith(locations, [], [{ id: 2, name: 'Bamburgh' }, { name: 'Alias' }]);
    expect(spots).toEqual([{
      name: 'Bamburgh', id: 2, added: true, topicMarks: MARKS, topicMarkAdded: true,
    }]);
  });

  it('appends a catalogue row with no id once when it is marked twice by name', () => {
    const spots = ringWith([idless], [], [{ name: 'NoId' }, { name: 'NoId' }]);
    expect(spots).toEqual([{
      name: 'NoId', id: undefined, added: true, topicMarks: MARKS, topicMarkAdded: true,
    }]);
  });

  it('finds an id-less row by name when the catalogue index keys every id-less row under undefined', () => {
    // MapView builds `new Map(locations.map((loc) => [loc.id, loc]))`, so id-less rows collide on the key undefined
    // and the last one wins; a marked place with no id must still resolve by its own name.
    const y = { name: 'Y', lat: 55.1, lon: -1.1 };
    const x = { name: 'X', lat: 55.2, lon: -1.2 };
    const locations = [y, x];
    const marks = topicMarksFor([{ type: 'MIST', name: 'Mist', places: [{ name: 'Y' }] }], ['MIST']);
    const spots = markedSpotsFor({
      labelSpots: [],
      marks,
      locationsById: new Map(locations.map((loc) => [loc.id, loc])),
      locations,
      spotOf: ringSpotOf,
    });
    expect(spots).toEqual([{
      name: 'Y', id: undefined, added: true, topicMarks: MARKS, topicMarkAdded: true,
    }]);
  });

  it('prefers the marked place\'s id over its name when they name different catalogue rows', () => {
    const spots = ring([], [{ id: 1, name: 'Bamburgh' }]);
    expect(spots).toEqual([{
      name: 'Alnwick', id: 1, added: true, topicMarks: MARKS, topicMarkAdded: true,
    }]);
  });
});

describe('the shared empties', () => {
  it('shares one empty list', () => {
    expect(EMPTY_POINTS).toEqual([]);
  });

  it('hands out one freshly built empty list from every export that returns it', async () => {
    // A module-level constant runs at import, outside any test, so mutation testing (ignoreStatic) cannot tie it to
    // one; loading a fresh copy inside the test does.
    vi.resetModules();
    const fresh = await import('../utils/mapViewModel.js');
    expect(fresh.EMPTY_POINTS).toEqual([]);
    expect(fresh.EMPTY_POINTS).not.toBe(EMPTY_POINTS);
    expect(fresh.NO_STAND_GROUND.stood).toBe(fresh.EMPTY_POINTS);
    expect(fresh.NO_STAND_GROUND.regions).toBe(fresh.EMPTY_POINTS);
    const ground = fresh.standGroundFor({ isAstroMode: true });
    expect(ground).toBe(fresh.NO_STAND_GROUND);
    expect(ground.stood).toBe(fresh.EMPTY_POINTS);
  });

  it('shares one frozen empty stand-down ground', () => {
    expect(NO_STAND_GROUND).toEqual({ stood: [], regions: [], entry: null });
    expect(Object.isFrozen(NO_STAND_GROUND)).toBe(true);
  });
});
