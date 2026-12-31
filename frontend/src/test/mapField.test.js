import { describe, it, expect } from 'vitest';
import {
  activeStatesFor, astroPointsFor, auroraPointsFor, colourKeyFor, heatSpotPoolFor, heatWindowFor, nightConfidenceFor,
  outsideGroundFor, unlensedPointsFor, unratedPointsFor, windowUnscoredFor,
} from '../utils/mapField.js';
import { confidenceScalar, daysOut, resolveConfidence } from '../utils/confidenceUtils.js';
import { EMPTY_POINTS } from '../utils/mapViewModel.js';
import { AURORA_RAMP } from '../utils/auroraRamp.js';
import { VERDICT_WORDS } from '../utils/verdictWords.js';

const spot = (id, name, bortleClass = 2) => ({ id, name, lat: id, lng: -id, rid: 'r', bortleClass });
const DARK = spot(1, 'Dark', 3);
const BRIGHT = spot(2, 'Bright', 7);
const HEAT = { spots: [DARK, BRIGHT] };
const point = (s, score) => ({ id: s.id, name: s.name, lat: s.lat, lng: s.lng, rid: s.rid, r: [score] });
const WINDOW = { key: '2026-01-15:SUNSET', bestRating: 4 };
const namesOf = (points) => points.map((p) => p.name);

describe('colourKeyFor', () => {
  it('runs the aurora key from Poor to Worth it, and says it is an aurora rating', () => {
    const key = colourKeyFor(true, { gradientCss: 'solar' });
    expect([key.aurora, key.gradient, key.low, key.high]).toEqual([true, AURORA_RAMP.gradientCss(), VERDICT_WORDS.STAND_DOWN, VERDICT_WORDS.WORTH_IT]);
    expect(key.label).toContain('aurora rating');
  });

  it('uses the given ramp for a solar key', () => {
    const key = colourKeyFor(false, { gradientCss: 'solar' });
    expect([key.aurora, key.gradient, key.low, key.high]).toEqual([undefined, 'solar', VERDICT_WORDS.STAND_DOWN, VERDICT_WORDS.WORTH_IT]);
  });
});

describe('heatWindowFor', () => {
  const look = (heat, over = {}) => heatWindowFor({
    heatOffered: true, heat, date: '2026-01-15', eventType: 'SUNSET', activeWindowPast: false, ...over,
  });

  it('finds the window of the date and event on screen', () => {
    expect(look({ windows: [{ key: '2026-01-15:SUNRISE' }, WINDOW] })).toBe(WINDOW);
  });

  it('has none where no field is offered', () => {
    expect(look({ windows: [WINDOW] }, { heatOffered: false })).toBeNull();
  });

  it('has none for a date the briefing does not cover', () => {
    expect(look({})).toBeNull();
  });

  it('drops a past entry while the view has not seen the window go', () => {
    expect(look({ windows: [{ ...WINDOW, past: true }] })).toBeNull();
  });

  it('keeps a past entry once the window has gone', () => {
    const past = { ...WINDOW, past: true };
    expect(look({ windows: [past] }, { activeWindowPast: true })).toBe(past);
  });
});

describe('heatSpotPoolFor', () => {
  it('keeps the dark places while the dark-sky filter is on', () => {
    expect(heatSpotPoolFor({ heatOffered: true, heat: HEAT, darkSkyFilter: true })).toEqual([DARK]);
  });

  it('is null with the filter off', () => {
    expect(heatSpotPoolFor({ heatOffered: true, heat: HEAT, darkSkyFilter: false })).toBeNull();
  });

  it('is null where no field is offered', () => {
    expect(heatSpotPoolFor({ heatOffered: false, heat: HEAT, darkSkyFilter: true })).toBeNull();
  });
});

describe('activeStatesFor', () => {
  const states = new Map([['#1', 'rated']]);
  const heat = { ...HEAT, windowStates: new Map([[WINDOW.key, { states }]]) };
  const ask = (over = {}) => activeStatesFor({
    shaped: true, heatOffered: true, isAstroMode: false, isAuroraMode: false, heat, astroScores: {},
    heatWindow: WINDOW, ...over,
  });

  it('hands back the states of the solar window', () => {
    expect(ask()).toBe(states);
  });

  it('marks an astro place outside the picks as gated', () => {
    const got = ask({ isAstroMode: true, astroScores: { Dark: { stars: 4 }, Bright: { gated: true } } });
    expect([...got]).toEqual([['#1', 'rated'], ['#2', 'gated']]);
  });

  it.each([
    ['the body is not shaped', { shaped: false }],
    ['no field is offered', { heatOffered: false }],
    ['the night is an aurora one', { isAuroraMode: true }],
    ['the map is on no window', { heatWindow: null }],
    ['the window holds no states', { heatWindow: { key: 'other' } }],
  ])('claims nothing where %s', (_why, over) => {
    expect(ask(over)).toBeNull();
  });
});

describe('outsideGroundFor', () => {
  const states = new Map([['#1', 'gated'], ['#2', 'rated']]);
  const ask = (over = {}) => outsideGroundFor({
    activeStates: states, shaped: true, heat: HEAT, heatSpotPool: null, focusLensNames: null, ...over,
  });

  it('splits the catalogue into outside and allowed', () => {
    const got = ask();
    expect([namesOf(got.outside), namesOf(got.allowed)]).toEqual([['Dark'], ['Bright']]);
  });

  it('splits only the dark-sky pool while there is one', () => {
    const got = ask({ heatSpotPool: [BRIGHT] });
    expect([namesOf(got.outside), namesOf(got.allowed)]).toEqual([[], ['Bright']]);
  });

  it('splits only the places a door named', () => {
    const got = ask({ focusLensNames: new Set(['Bright']) });
    expect([namesOf(got.outside), namesOf(got.allowed)]).toEqual([[], ['Bright']]);
  });

  it('is null without states', () => {
    expect(ask({ activeStates: null })).toBeNull();
  });
});

describe('astroPointsFor', () => {
  it('carries a point for each place with a finite star', () => {
    const got = astroPointsFor({ isAstroMode: true, heat: HEAT, astroScores: { Dark: { stars: 3 } } });
    expect(got).toEqual([point(DARK, 3)]);
  });

  it('leaves out a place whose star is not a number', () => {
    const astroScores = { Dark: { stars: Number.NaN }, Bright: { stars: '4' } };
    expect(astroPointsFor({ isAstroMode: true, heat: HEAT, astroScores })).toEqual([]);
  });

  it('is the shared empty array outside astro mode', () => {
    expect(astroPointsFor({ isAstroMode: false, heat: HEAT, astroScores: {} })).toBe(EMPTY_POINTS);
  });
});

describe('auroraPointsFor', () => {
  const ask = (over = {}) => auroraPointsFor({
    isAuroraMode: true, heat: HEAT, liveAuroraOnScreen: true, auroraScores: { Dark: { stars: 5 } },
    storedAuroraResults: { Dark: { stars: 1 }, Bright: { stars: 2 } }, ...over,
  });

  it('takes the stored star first, falling back to the live one only where nothing is stored', () => {
    expect(ask()).toEqual([point(DARK, 1), point(BRIGHT, 2)]);
    expect(ask({ storedAuroraResults: { Bright: { stars: 2 } } })).toEqual([point(DARK, 5), point(BRIGHT, 2)]);
  });

  it('lets a stored star of zero win over the live one', () => {
    expect(ask({ storedAuroraResults: { Dark: { stars: 0 } } })[0]).toEqual(point(DARK, 0));
  });

  it('takes only stored stars for another night', () => {
    expect(ask({ liveAuroraOnScreen: false })).toEqual([point(DARK, 1), point(BRIGHT, 2)]);
  });

  it('leaves out a place whose stored star is not a number', () => {
    expect(ask({ auroraScores: {}, storedAuroraResults: { Dark: { stars: Number.NaN } } })).toEqual([]);
  });

  it('leaves out a place with no star', () => {
    expect(ask({ auroraScores: {}, storedAuroraResults: {} })).toEqual([]);
  });

  it('is the shared empty array outside aurora mode', () => {
    expect(ask({ isAuroraMode: false })).toBe(EMPTY_POINTS);
  });
});

describe('nightConfidenceFor', () => {
  it('is the capped inference for how far off the night is', () => {
    const expected = confidenceScalar(resolveConfidence(null, daysOut('2026-01-18', '2026-01-15')));
    expect(nightConfidenceFor(true, '2026-01-18', '2026-01-15')).toBe(expected);
  });

  it('is null with the mode off', () => {
    expect(nightConfidenceFor(false, '2026-01-18', '2026-01-15')).toBeNull();
  });
});

describe('unlensedPointsFor', () => {
  const solar = [point(DARK, 4), point(BRIGHT, 3)];
  const ask = (over = {}) => unlensedPointsFor({
    isAstroMode: false, astroHeatPoints: ['astro'], isAuroraMode: false, auroraHeatPoints: solar,
    heatOffered: true, heatWindow: WINDOW, heat: { pointsByKey: new Map([[WINDOW.key, solar]]) },
    heatSpotPool: null, ...over,
  });

  it('paints the astro points in astro mode', () => {
    expect(ask({ isAstroMode: true })).toEqual(['astro']);
  });

  it('paints every aurora point without a pool', () => {
    expect(ask({ isAuroraMode: true })).toBe(solar);
  });

  it('narrows the aurora points to the dark-sky pool', () => {
    expect(namesOf(ask({ isAuroraMode: true, heatSpotPool: [DARK] }))).toEqual(['Dark']);
  });

  it('paints the window points', () => {
    expect(ask()).toBe(solar);
  });

  it('narrows the window points to the dark-sky pool', () => {
    expect(namesOf(ask({ heatSpotPool: [DARK] }))).toEqual(['Dark']);
  });

  it.each([
    ['no field is offered', { heatOffered: false }],
    ['the map is on no window', { heatWindow: null }],
    ['the window has no points', { heatWindow: { key: 'other' } }],
  ])('paints nothing where %s', (_why, over) => {
    expect(ask(over)).toBe(EMPTY_POINTS);
  });
});

describe('unratedPointsFor', () => {
  const heat = {
    windowStates: new Map([[WINDOW.key, { unrated: [DARK, BRIGHT], states: new Map([['#1', 'rated']]) }]]),
  };
  const ask = (over = {}) => unratedPointsFor({
    isAstroMode: false, isAuroraMode: false, heatOffered: true, heatWindow: WINDOW, heat, heatSpotPool: null,
    focusLensNames: null, shaped: false, ...over,
  });

  it('hatches the unrated places of a rated window', () => {
    expect(namesOf(ask())).toEqual(['Dark', 'Bright']);
  });

  it('narrows the hatch to the dark-sky pool', () => {
    expect(namesOf(ask({ heatSpotPool: [DARK] }))).toEqual(['Dark']);
  });

  it('narrows the hatch to the places a door named', () => {
    expect(namesOf(ask({ focusLensNames: new Set(['Bright']) }))).toEqual(['Bright']);
  });

  it('asks a shaped body for a rated place rather than a best star', () => {
    expect(namesOf(ask({ shaped: true, heatWindow: { key: WINDOW.key, bestRating: null } }))).toHaveLength(2);
  });

  it.each([
    ['the mode is astro', { isAstroMode: true }],
    ['the mode is aurora', { isAuroraMode: true }],
    ['no field is offered', { heatOffered: false }],
    ['the map is on no window', { heatWindow: null }],
    ['the window has no rating', { heatWindow: { key: WINDOW.key, bestRating: null } }],
    ['the window has no unrated list', { heatWindow: { key: 'other', bestRating: 4 } }],
  ])('hatches nothing where %s', (_why, over) => {
    expect(ask(over)).toBe(EMPTY_POINTS);
  });
});

describe('windowUnscoredFor', () => {
  const ask = (over = {}) => windowUnscoredFor({
    heatOffered: true, isAstroMode: false, astroHeatPoints: [], isAuroraMode: false, auroraHeatPoints: [],
    shaped: false, activeStates: null, heatWindow: WINDOW, ...over,
  });

  it.each([
    ['no field is offered', { heatOffered: false }, false],
    ['astro has no points', { isAstroMode: true }, true],
    ['astro has a point', { isAstroMode: true, astroHeatPoints: [1] }, false],
    ['aurora has no points', { isAuroraMode: true }, true],
    ['aurora has a point', { isAuroraMode: true, auroraHeatPoints: [1] }, false],
    ['a shaped window holds a rated place', { shaped: true, activeStates: new Map([['#1', 'rated']]) }, false],
    ['a shaped window holds no rated place', { shaped: true, activeStates: new Map([['#1', 'gated']]) }, true],
    ['the window has a best star', {}, false],
    ['the window has no best star', { heatWindow: { bestRating: null } }, true],
    ['the map is on no window', { heatWindow: null }, true],
  ])('answers where %s', (_why, over, expected) => {
    expect(ask(over)).toBe(expected);
  });
});
