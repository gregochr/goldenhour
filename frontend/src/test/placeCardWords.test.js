import { describe, it, expect, vi, beforeAll } from 'vitest';

/**
 * The words and cells of the place card at their edges. What breaks if these fail: a sunrise wears the sunset's
 * colour, a high-water cell claims a night rating or a travel day, a missing figure is printed as "0%" or "no rain",
 * or the card fails outright while the night conditions are still loading. The module is imported afresh so its
 * headline-sky table is the one under test.
 */

let card;

beforeAll(async () => {
  vi.resetModules();
  card = await import('../utils/placeCard.js');
});

const RANGES = [{ startDate: '2026-12-01', endDate: '2026-12-31' }];
const solar = (eventType, extra = {}) => ({
  id: `${eventType}-1`, kind: 'solar', eventType, date: '2026-12-10', ...extra,
});

describe('the window\'s class and spoken name', () => {
  it.each([
    [{ kind: 'solar', eventType: 'SUNRISE' }, 'am'],
    [{ kind: 'solar', eventType: 'SUNSET' }, 'pm'],
    [{ kind: 'hw' }, 'hw'],
    [{ kind: 'night', eventType: 'AURORA' }, 'aurora'],
    [{ kind: 'night', eventType: 'ASTRO' }, 'night'],
  ])('classes %o as %s', (event, expected) => {
    expect(card.kindClass(event)).toBe(expected);
  });

  it('speaks the word alone when the window has no date', () => {
    expect(card.spokenWindow({ kind: 'solar', eventType: 'SUNRISE' })).toBe('sunrise');
  });

  it('keeps another word for a past window', () => {
    expect(card.pastUnratedWord('Rain', true)).toBe('Rain');
  });

  it('is never away for a high water on a travel day', () => {
    expect(card.isAwayWindow({ kind: 'hw', date: '2026-12-10' }, RANGES)).toBe(false);
  });
});

describe('night stars and the fallback rating', () => {
  it.each(['astro', 'aurora'])('has no %s stars before the conditions arrive', (kind) => {
    expect(card.nightStars({ kind, date: '2026-12-10' }, { name: 'Wall' }, {})).toBeNull();
  });

  const cellsFor = (location, rows) => card.buildPlaceCells({
    event: solar('SUNRISE', { id: 'other' }),
    current: { state: 'loading', rating: null, word: 'Loading…' },
    evRows: rows,
    location,
    scoreIndex: new Map(),
    slotIndex: new Map(),
    scoresKnown: true,
    travelRanges: [],
    pendingNightRowIds: new Set(['hw']),
    outsidePicks: false,
    isHide: false,
  });

  it('takes the sunset forecast for a sunset', () => {
    const forecastsByDate = new Map([['2026-12-10', { sunrise: { rating: 2 }, sunset: { rating: 4 } }]]);

    const [cell] = cellsFor({ id: 1, name: 'Wall', forecastsByDate }, [solar('SUNSET')]);

    expect(cell.rating).toBe(4);
  });

  it('copes with a place that carries no forecasts', () => {
    const [cell] = cellsFor({ id: 1, name: 'Wall' }, [solar('SUNSET')]);

    expect(cell.rating).toBeNull();
  });

  it('leaves a high water out of the row even while night rows are pending', () => {
    const cells = cellsFor({ id: 1, name: 'Wall' }, [{ id: 'hw', kind: 'hw', date: '2026-12-10' }]);

    expect(cells).toEqual([]);
  });
});

describe('the verdict line', () => {
  it('names a high water by its day alone, with no confidence', () => {
    const line = card.verdictWhen(
      { kind: 'hw', date: '2026-12-10', time: '08:30' },
      { rated: true, slot: { confidence: 'HIGH' } },
    );

    expect(line).toEqual({ when: 'high water Thu', confidence: null });
  });
});

describe('the conditions line', () => {
  it.each([
    ['nothing about rain when none is served', { precipitationMm: null }, null],
    ['no rain for a zero chance', { precipitationProbabilityPercent: 0 }, 'no rain'],
    ['the temperature alone without a feels-like', { temperatureCelsius: 12 }, '12°C'],
  ])('says %s', (_name, slot, expected) => {
    expect(card.conditionsLine(slot)).toBe(expected);
  });

  it('headlines fog', () => {
    expect(card.skyHeadline('FOG')).toBeTruthy();
  });

  it('prints no stamp for a time that cannot be read', () => {
    expect(card.forecastStamp({ evaluatedAt: 'not a time' })).toBeNull();
  });
});
