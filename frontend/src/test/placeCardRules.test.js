import { describe, it, expect } from 'vitest';
import { hasPlaceCard, isDayCard } from '../utils/placeCardRules.js';

const EVENT = { id: 'e' };

describe('the place card rules', () => {
  it.each([
    ['a hide with no window on a map in day mode', [null, true, true], true],
    ['a window', [EVENT, true, true], false],
    ['a map not in day mode', [null, false, true], false],
    ['a place that is no hide', [null, true, false], false],
  ])('is the day card for %s: %#', (_name, args, day) => {
    expect(isDayCard(...args)).toBe(day);
  });

  it.each([
    ['a place and a window', [{ id: 1 }, EVENT, false], true],
    ['a day card', [{ id: 1 }, null, true], true],
    ['no window', [{ id: 1 }, null, false], false],
    ['no place', [null, EVENT, true], false],
  ])('draws for %s: %#', (_name, args, drawn) => {
    expect(hasPlaceCard(...args)).toBe(drawn);
  });
});
