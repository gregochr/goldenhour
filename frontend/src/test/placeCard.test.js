/**
 * `utils/placeCard.js` - the pure half of the map place card (one-place-card-plan.md §5): the precedence a cell and the
 * verdict share, which windows the row holds, the amber dot, the star breakdown, the conditions line and the stamp.
 */
import { describe, it, expect } from 'vitest';
import {
  bestCellId, buildPlaceCells, cellText, conditionsLine, forecastStamp, mergeTopics, placeRows, skyHeadline,
  hasProWords, scoresClash, tideReason, unratedFaceOf, unratedWordFor, verdictWhen, windowState,
} from '../utils/placeCard.js';

const solar = (date, eventType, extra = {}) => ({
  id: `solar:${date}:${eventType}`, kind: 'solar', eventType, date, ...extra,
});
const night = (kind, date) => ({
  id: `${kind}:${date}`, kind: kind === 'astro' ? 'astro' : 'aur', eventType: kind === 'astro' ? 'ASTRO' : 'AURORA', date,
});
const HERE = { id: 1, name: 'Bamburgh', forecastsByDate: new Map() };

describe('windowState', () => {
  const all = {
    isHighWater: true, away: true, rating: 4.4, comfort: true, outsidePicks: true, known: true, unratedWord: 'Not rated',
  };
  it.each([
    ['hw', {}],
    ['away', { isHighWater: false }],
    ['rating', { isHighWater: false, away: false }],
    ['comfort', { isHighWater: false, away: false, rating: null }],
    ['outside', {
      isHighWater: false, away: false, rating: null, comfort: false,
    }],
    ['word', {
      isHighWater: false, away: false, rating: null, comfort: false, outsidePicks: false,
    }],
    ['retry', {
      isHighWater: false, away: false, rating: null, comfort: false, outsidePicks: false, known: false, retrying: true,
    }],
    ['loading', {
      isHighWater: false, away: false, rating: null, comfort: false, outsidePicks: false, known: false,
    }],
  ])('takes %s first in the one precedence', (state, override) => {
    expect(windowState({ ...all, ...override }).state).toBe(state);
  });

  it('rounds a fractional rating and words each state for its cell', () => {
    expect(windowState({ rating: 3.6 }).rating).toBe(4);
    expect(cellText({ state: 'rating', rating: 1 })).toEqual({ text: '1★', spoken: '1 star' });
    expect(cellText({ state: 'rating', rating: 5 }, true)).toEqual({ spoken: 'Worth it, Standout' });
    expect(cellText({ state: 'comfort', word: 'Comfort only' })).toEqual({ text: '—', spoken: 'comfort only' });
    expect(cellText({ state: 'outside', word: 'Outside your sub-regions' }).text).toBe('—');
    expect(cellText({ state: 'loading', word: 'Loading…' })).toEqual({ text: '…', spoken: 'loading' });
    expect(cellText({ state: 'away', word: 'Not forecast' })).toEqual({ text: 'Not forecast', spoken: 'not forecast' });
  });

  it('drops "yet" from a past window with no score', () => {
    expect(unratedWordFor({ past: true }, null, null)).toBe('Not scored');
    expect(unratedWordFor({ past: false }, null, null)).toBe('Not scored yet');
  });
});

describe('placeRows and the cells', () => {
  const rows = [
    solar('2026-06-15', 'SUNSET'),
    night('astro', '2026-06-15'),
    night('astro', '2026-06-16'),
    { id: 'hw:1', kind: 'hw', eventType: 'HIGH_WATER', date: '2026-06-16' },
    solar('2026-06-16', 'SUNRISE'),
  ];
  const base = {
    evRows: rows,
    currentId: rows[0].id,
    location: HERE,
    pendingNightRowIds: new Set(),
    astroConditionsByDate: new Map([['2026-06-16', [{ locationName: 'Bamburgh', stars: 3 }]]]),
  };

  it('keeps every solar window, a night the place is rated for, and drops high water and unrated nights', () => {
    expect(placeRows(base).map((r) => r.id)).toEqual([rows[0].id, 'astro:2026-06-16', rows[4].id]);
  });

  it('keeps a night whose preview has not answered, and always the window on screen', () => {
    expect(placeRows({ ...base, currentId: 'hw:1', pendingNightRowIds: new Set(['astro:2026-06-15']) })
      .map((r) => r.id)).toEqual([rows[0].id, 'astro:2026-06-15', 'astro:2026-06-16', 'hw:1', rows[4].id]);
  });

  it('restates the headline in the cell on screen and reads the other rows through the map accessor', () => {
    const cells = buildPlaceCells({
      ...base,
      event: rows[0],
      current: windowState({ rating: 2 }),
      scoresKnown: true,
      travelRanges: [],
      ratingFor: () => 5,
    });
    // The astro night in the middle draws a mark too (night-words-plan.md N1).
    expect(cells.map((c) => c.text)).toEqual([undefined, undefined, undefined]);
    expect(cells.map((c) => c.spoken)).toEqual(['Poor', 'Maybe', 'Worth it, Standout']);
    expect(cells.map((c) => c.best)).toEqual([false, false, true]);
  });

  it('says the away word on a travel day, never a stale rating, and never dots it', () => {
    const cells = buildPlaceCells({
      ...base,
      event: rows[0],
      current: windowState({ rating: 2 }),
      scoresKnown: true,
      travelRanges: [{ startDate: '2026-06-16', endDate: '2026-06-16' }],
      ratingFor: () => 5,
    });
    expect(cells.at(-1).text).toBe('Not forecast');
    expect(cells.some((c) => c.best)).toBe(false);
  });

  it('falls back to the score index, then the forecast row, when no accessor is handed in', () => {
    const location = {
      ...HERE, forecastsByDate: new Map([['2026-06-16', { sunrise: { rating: 4 } }]]),
    };
    const cells = buildPlaceCells({
      ...base, location, event: rows[0], current: windowState({ rating: 2 }), scoresKnown: true, travelRanges: [],
    });
    expect(cells.at(-1).spoken).toBe('Worth it');
  });

  it('reads "…" until the scores land, and a past row is known by its own forecast row', () => {
    const past = solar('2026-06-14', 'SUNSET', { past: true });
    const cells = buildPlaceCells({
      ...base,
      evRows: [past, rows[4], rows[0]],
      event: rows[0],
      current: windowState({ rating: 2 }),
      scoresKnown: false,
      travelRanges: [],
    });
    expect(cells.map((c) => c.spoken)).toEqual(['not scored', 'loading', 'Poor']);
  });
});

describe('bestCellId', () => {
  const cell = (id, rating, extra = {}) => ({ row: { id, kind: 'solar', ...extra }, state: 'rating', rating });
  it('is the highest upcoming solar rating, earliest on a tie', () => {
    expect(bestCellId([cell('a', 3), cell('b', 5), cell('c', 5)])).toBe('b');
  });
  it('is nobody with fewer than two rated, and never a past window or a night', () => {
    expect(bestCellId([cell('a', 5)])).toBeNull();
    expect(bestCellId([cell('a', 5, { past: true }), cell('b', 3)])).toBeNull();
    expect(bestCellId([cell('a', 5, { kind: 'astro' }), cell('b', 3), cell('c', 4)])).toBe('c');
  });
});

describe('scoresClash', () => {
  // Red Sky: Strong from 72, Weak under 55. Golden Hour: Strong from 74, Weak under 55.
  it.each([
    ['Poor with a Strong Red Sky', 2, 72, 20, true],
    ['Poor with a Strong Golden Hour', 1, 20, 74, true],
    ['Poor with neither Strong', 2, 71, 73, false],
    ['Poor with no scores', 2, null, null, false],
    ['Worth it with both Weak', 4, 54, 54, true],
    ['Standout with both Weak', 5, 10, 10, true],
    ['Worth it with a Moderate Red Sky and a Weak Golden Hour', 4, 55, 54, true],
    ['Worth it with a Weak Red Sky and a Moderate Golden Hour', 4, 52, 60, true],
    ['Standout with Weak and Moderate', 5, 60, 40, true],
    ['Worth it with both Moderate', 4, 60, 60, false],
    ['Worth it with a Strong Red Sky and a Weak Golden Hour', 4, 72, 10, false],
    ['Worth it with a Weak Red Sky and a Strong Golden Hour', 5, 10, 74, false],
    ['Maybe with Weak and Moderate', 3, 52, 60, false],
    ['Worth it with one score missing', 4, 20, null, false],
    ['Maybe, whatever the words', 3, 90, 10, false],
    ['no rating', null, 90, 90, false],
  ])('%s', (_, rating, fiery, golden, clash) => {
    expect(scoresClash({ rating, fiery, golden })).toBe(clash);
  });
});

describe('tideReason', () => {
  const fact = (over) => ({ skyRating: 4, slotRating: 3, good: false, ...over });
  const say = (over) => tideReason({
    rating: 3, fact: fact(), coastal: true, ...over,
  });

  it('gives the tide as the reason when it took the word down', () => {
    expect(say()).toBe('Maybe · Worth it sky, tide badly timed');
    expect(say({ rating: 2, fact: fact({ skyRating: 3, slotRating: 2 }) }))
      .toBe('Poor · Maybe sky, tide badly timed');
  });

  it.each([
    ['inland', { coastal: false }],
    ['no fact', { fact: null }],
    ['no sky score', { fact: fact({ skyRating: null }) }],
    ['a slot a payload apart from the printed star', { fact: fact({ slotRating: 4 }) }],
    ['a cost that leaves the word as it was (2 to 1)', { rating: 1, fact: fact({ skyRating: 2, slotRating: 1 }) }],
    ['a cost that only takes Standout (5 to 4)', { rating: 4, fact: fact({ skyRating: 5, slotRating: 4 }) }],
    ['a lift', { rating: 5, fact: fact({ slotRating: 5, good: true }) }],
    ['a tide that fits', { fact: fact({ good: true }) }],
    ['a tide unknown', { fact: fact({ good: null }) }],
    ['two stars apart', { fact: fact({ skyRating: 5 }) }],
    ['no change', { rating: 4, fact: fact({ slotRating: 4 }) }],
    ['no rating', { rating: null }],
  ])('says nothing for %s', (_, over) => {
    expect(say(over)).toBeNull();
  });
});

describe('the words around a window', () => {
  it('names the window and its confidence only for a rated upcoming solar one', () => {
    const event = solar('2026-06-19', 'SUNRISE', { time: '08:30' });
    expect(verdictWhen(event, { rated: true, slot: { confidence: 'medium' } }))
      .toEqual({ when: 'sunrise Fri 08:30', confidence: 'medium confidence' });
    expect(verdictWhen(event, { rated: false, slot: { confidence: 'medium' } }).confidence).toBeNull();
    expect(verdictWhen({ ...event, past: true }, { rated: true, slot: { confidence: 'medium' } }).confidence).toBeNull();
    expect(verdictWhen(event, { rated: true, slot: { confidence: 'sure' } }).confidence).toBeNull();
    expect(verdictWhen(event, { rated: true, slot: null }).confidence).toBeNull();
  });

  it.each([
    ['THUNDER', 'Thunder'], ['SNOW', 'Snow'], ['SLEET', 'Sleet'], ['RAIN', 'Rain'],
    ['SHOWERS', 'Showers'], ['DRIZZLE', 'Drizzle'], ['FOG', 'Fog'], ['MIST', 'Mist'],
  ])('names a %s sky in the conditions box', (sky, word) => {
    expect(skyHeadline(sky)).toBe(word);
  });

  it.each(['HIGH_CLOUD', 'CLEAR', 'MOSTLY_CLEAR', 'PARTLY_CLOUDY', 'CLOUDY', 'OVERCAST', 'HAIL', undefined, null])(
    'names no sky for %s', (sky) => {
      expect(skyHeadline(sky)).toBeNull();
    },
  );

  it('joins the slot weather into one line, wording the rain by what is known', () => {
    const slot = {
      temperatureCelsius: 12.4, apparentTemperatureCelsius: 9, windSpeedMs: 6, windDirectionDegrees: 225,
    };
    expect(conditionsLine({ ...slot, precipitationMm: 0 })).toBe('12°C feels 9°C · 13.4 mph SW · no rain');
    expect(conditionsLine({ ...slot, precipitationProbabilityPercent: 18 })).toContain('18% rain chance');
    expect(conditionsLine({ ...slot, precipitationMm: 1.2 })).toContain('1.2 mm');
    expect(conditionsLine({ ...slot })).toBe('12°C feels 9°C · 13.4 mph SW');
    expect(conditionsLine({})).toBeNull();
    expect(conditionsLine(null)).toBeNull();
  });

  it('stamps the score with its own time and a model only when the row names one', () => {
    expect(forecastStamp({ evaluatedAt: '2026-12-22T05:04:00Z' })).toBe('Forecast 22 Dec 05:04');
    expect(forecastStamp({ evaluatedAt: '2026-12-22T05:04:00Z', evaluationModel: 'SONNET' }))
      .toContain('05:04 by ');
    expect(forecastStamp({ evaluatedAt: '2026-12-22T05:04:00Z', evaluationModel: 'WILDLIFE' }))
      .toBe('Forecast 22 Dec 05:04');
    expect(forecastStamp({ evaluatedAt: null })).toBeNull();
    expect(forecastStamp(null)).toBeNull();
  });

  it('names a topic once, with a selected mark adding its detail', () => {
    const merged = mergeTopics(
      [{ type: 'KING_TIDE', label: 'King tide' }],
      [{ type: 'KING_TIDE', name: 'King tide', detail: 'HW on the light' }, { type: 'MIST', name: 'Mist' }],
    );
    expect(merged.entries).toEqual([{ type: 'KING_TIDE', label: 'King tide', detail: 'HW on the light' }]);
    expect(merged.extraMarks.map((m) => m.type)).toEqual(['MIST']);
  });

  const kind = (type, detail = null) => ({ type, name: type, detail });
  const family = (type, kinds) => ({
    type, name: type, detail: null, icon: kinds[0].type, kinds,
  });
  const badge = (type) => ({ type, label: `${type} badge` });
  const snow = () => family('SNOW', [kind('SNOW_FRESH', '4 cm lying'), kind('SNOW_TOPS', 'above 600 m')]);

  it('a family mark gives a named kind\'s detail to its badge and keeps the other kinds only', () => {
    const merged = mergeTopics([badge('SNOW_FRESH')], [snow()]);
    expect(merged.entries).toEqual([{ type: 'SNOW_FRESH', label: 'SNOW_FRESH badge', detail: '4 cm lying' }]);
    expect(merged.extraMarks).toEqual([family('SNOW', [kind('SNOW_FRESH', '4 cm lying'), kind('SNOW_TOPS', 'above 600 m')])]
      .map((m) => ({ ...m, kinds: [kind('SNOW_TOPS', 'above 600 m')] })));
  });

  it('a family mark whose every kind a badge names adds nothing of its own (the tops)', () => {
    const merged = mergeTopics([badge('SNOW_TOPS')], [family('SNOW', [kind('SNOW_TOPS', 'above 600 m')])]);
    expect(merged.entries).toEqual([{ type: 'SNOW_TOPS', label: 'SNOW_TOPS badge', detail: 'above 600 m' }]);
    expect(merged.extraMarks).toEqual([]);
  });

  it('a MIST badge takes the mist kind\'s detail, not the family mark that shares its name', () => {
    const merged = mergeTopics([badge('MIST')], [family('MIST', [kind('MIST', 'valley mist')])]);
    expect(merged.entries).toEqual([{ type: 'MIST', label: 'MIST badge', detail: 'valley mist' }]);
    expect(merged.extraMarks).toEqual([]);
  });

  it('a MIST badge leaves an unnamed SEA_MIST kind under the family mark', () => {
    const merged = mergeTopics([badge('MIST')], [family('MIST', [kind('MIST', 'valley mist'), kind('SEA_MIST', 'haar')])]);
    expect(merged.entries[0].detail).toBe('valley mist');
    expect(merged.extraMarks.map((m) => m.kinds)).toEqual([[kind('SEA_MIST', 'haar')]]);
  });

  it('with no badge the family mark is kept whole', () => {
    expect(mergeTopics([], [snow()])).toEqual({ entries: [], extraMarks: [snow()] });
  });
});

describe('hasProWords', () => {
  it.each([
    [{ fiery: 80 }, true],
    [{ golden: 10 }, true],
    [{ tide: { good: false } }, true],
    [{ tide: { fitPhrase: 'high water' } }, false],
    [{}, false],
  ])('%j: %s', (figures, expected) => {
    expect(hasProWords({
      fiery: null, golden: null, tide: null, ...figures,
    })).toBe(expected);
  });
});

describe('unratedFaceOf: a past window with no score row (stood-down-is-poor-plan.md)', () => {
  const row = { past: true, date: '2026-12-01', eventType: 'SUNRISE' };
  const withRow = (forecast) => ({ forecastsByDate: new Map([['2026-12-01', { sunrise: forecast }]]) });

  it.each([['HIGH_CLOUD'], ['PRECIPITATION'], ['LOW_VISIBILITY'], ['GENERIC']])(
    'reads the forecast row\'s %s stand-down as Poor', (triageReason) => {
      expect(unratedFaceOf(row, withRow({ triageReason }), null, null)).toEqual({ unratedWord: 'Poor', ruledOut: true });
    },
  );

  it.each([
    ['a tide-only reason', { triageReason: 'TIDE_MISALIGNED' }],
    ['a rated row', { triageReason: 'HIGH_CLOUD', rating: 3 }],
    ['no reason', { triageReason: null }],
    ['no forecast row', undefined],
  ])('reads %s as Not scored', (_, forecast) => {
    expect(unratedFaceOf(row, withRow(forecast), null, null)).toEqual({ unratedWord: 'Not scored', ruledOut: false });
  });

  it('does not read the forecast row for a window still to come', () => {
    const coming = { ...row, past: false };
    expect(unratedFaceOf(coming, withRow({ triageReason: 'HIGH_CLOUD' }), null, null).ruledOut).toBe(false);
  });

  it('lets a score row speak over the forecast row', () => {
    const score = { displayVerdict: 'UNRATED', rating: null, triageReason: null };
    expect(unratedFaceOf(row, withRow({ triageReason: 'HIGH_CLOUD' }), score, null).ruledOut).toBe(false);
  });
});
