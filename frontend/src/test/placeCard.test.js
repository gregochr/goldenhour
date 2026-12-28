/**
 * `utils/placeCard.js` - the pure half of the map place card (one-place-card-plan.md §5): the precedence a cell and the
 * verdict share, which windows the row holds, the amber dot, the star breakdown, the conditions line and the stamp.
 */
import { describe, it, expect } from 'vitest';
import {
  bestCellId, buildPlaceCells, cellText, conditionsLine, forecastStamp, mergeTopics, placeRows, skyHeadline,
  hasProWords, scoresClash, starBreakdown, unratedWordFor, verdictWhen, windowState,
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
    expect(cells.map((c) => c.text)).toEqual(['2★', '3★', '5★']);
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
    expect(cells.at(-1).text).toBe('4★');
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
    expect(cells.map((c) => c.text)).toEqual(['Not scored', '…', '2★']);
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
    ['Worth it with one Moderate', 4, 55, 54, false],
    ['Worth it with one score missing', 4, 20, null, false],
    ['Maybe, whatever the words', 3, 90, 10, false],
    ['no rating', null, 90, 90, false],
  ])('%s', (_, rating, fiery, golden, clash) => {
    expect(scoresClash({ rating, fiery, golden })).toBe(clash);
  });
});

describe('starBreakdown', () => {
  const fact = (over) => ({
    skyRating: 4, slotRating: 5, aligned: true, onTheLight: true, ...over,
    // The index serves `good` beside `aligned`; a case that sets only `aligned` means both.
    good: over && 'good' in over ? over.good : (over && 'aligned' in over ? over.aligned : true),
  });
  it('words a lift by whether the water is on the light', () => {
    expect(starBreakdown({ rating: 5, fact: fact(), coastal: true })).toEqual({ sky: 4, detail: 'tide on the light +1' });
    expect(starBreakdown({ rating: 5, fact: fact({ onTheLight: null }), coastal: true }).detail)
      .toBe('the tide it wants +1');
  });
  it('words a cost only for a tide served as missing', () => {
    expect(starBreakdown({
      rating: 3, fact: fact({ slotRating: 3, aligned: false }), coastal: true,
    })).toEqual({ sky: 4, detail: 'tide badly timed −1' });
  });

  it('says nothing for a bluebell place, whose stars the bluebells can move', () => {
    expect(starBreakdown({
      rating: 5, fact: fact(), coastal: true, locationType: ['SEASCAPE', 'BLUEBELL'],
    })).toBeNull();
  });

  it.each([
    ['inland', { coastal: false }],
    ['no fact', { fact: null }],
    ['no sky score', { fact: fact({ skyRating: null }) }],
    ['a slot a payload apart from the printed star', { fact: fact({ slotRating: 4 }) }],
    ['a lift from a 3 star sky', { rating: 4, fact: fact({ skyRating: 3, slotRating: 4 }) }],
    ['a lift with the tide unknown', { fact: fact({ aligned: null }) }],
    ['a lift with a tide that misses', { fact: fact({ aligned: false }) }],
    ['a cost with a tide that fits', { rating: 3, fact: fact({ slotRating: 3 }) }],
    ['two stars apart', { rating: 5, fact: fact({ skyRating: 3 }) }],
    ['no change', { rating: 4, fact: fact({ slotRating: 4 }) }],
    ['no rating', { rating: null }],
  ])('prints nothing for %s', (_, over) => {
    expect(starBreakdown({
      rating: 5, fact: fact(), coastal: true, ...over,
    })).toBeNull();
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
