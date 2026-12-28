import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  ANY_RATING_ID,
  PLAN_RATING_KEY,
  RATING_FLOORS,
  floorIdFor,
  gateSpotsByRating,
  ratingFloorById,
  readStoredRatingFloorId,
  writeStoredRatingFloorId,
} from '../utils/ratingLens.js';

/** A spot as `buildWindowSpots` emits one — only the rating matters to this module. */
const spot = (rating, key = String(rating)) => ({ key, locationName: `L${key}`, rating });

describe('ratingLens — the vocabulary', () => {
  it('runs Any → Maybe and up → Worth it, loosest first', () => {
    expect(RATING_FLOORS.map((f) => f.id)).toEqual(['any', '3', '4']);
    expect(RATING_FLOORS.map((f) => f.label)).toEqual(['Any', 'Maybe and up', 'Worth it']);
  });

  it('gives the loosest step a null threshold rather than a zero', () => {
    // A number would make "Any" a comparison that happens to pass everything, and an
    // unrated spot fails every comparison — so zero would silently drop the unrated.
    expect(ratingFloorById(ANY_RATING_ID).min).toBeNull();
    expect(ratingFloorById('3').min).toBe(3);
    expect(ratingFloorById('4').min).toBe(4);
  });

  it('resolves nothing for an id no build offers, the retired 5 included', () => {
    expect(ratingFloorById('5')).toBeNull();
    expect(ratingFloorById('2')).toBeNull();
    expect(ratingFloorById(undefined)).toBeNull();
  });

  it.each([[1, 'any'], [2, 'any'], [3, '3'], [4, '4'], [5, '4'], ['5', '4']])('reads a floor of %s as %s', (floor, id) => {
    expect(floorIdFor(floor)).toBe(id);
  });
});

describe('ratingLens — the gate', () => {
  it('keeps a spot exactly at the floor, so "Worth it" includes a 4', () => {
    expect(gateSpotsByRating([spot(4)], 4).map((s) => s.rating)).toEqual([4]);
  });

  it('drops everything below it', () => {
    expect(gateSpotsByRating([spot(2), spot(3), spot(5)], 4).map((s) => s.rating)).toEqual([5]);
  });

  it('DROPS an unrated spot, which is the opposite of what the reach gate does', () => {
    // Deliberately not symmetrical with `gateSpotsByReach`, where an unknown drive time passes
    // every tier. "Worth it" is a claim about what was measured, and an unknown does not meet it.
    expect(gateSpotsByRating([spot(null, 'u'), spot(4)], 4).map((s) => s.key)).toEqual(['4']);
  });

  it('does not coerce a null rating to zero — the coercion that rendered ☆☆☆☆☆ once', () => {
    // With `(rating ?? 0) >= min` this passes for min 0; the explicit null test is what makes an
    // unrated spot fail every floor rather than only the ones above zero.
    expect(gateSpotsByRating([spot(null, 'u')], 3)).toEqual([]);
  });

  it('returns the input untouched under a null minimum, identity included', () => {
    const spots = [spot(1), spot(null, 'u')];
    expect(gateSpotsByRating(spots, null)).toBe(spots);
  });

  it('preserves the order it was handed', () => {
    // It filters; it does not sort. `compareSpots` is the one ordering, applied elsewhere.
    const ordered = [spot(3, 'a'), spot(5, 'b'), spot(4, 'c')];
    expect(gateSpotsByRating(ordered, 3).map((s) => s.key)).toEqual(['a', 'b', 'c']);
  });
});

describe('ratingLens — persistence', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.restoreAllMocks());

  it('round-trips a floor under its own key', () => {
    writeStoredRatingFloorId('4');
    expect(readStoredRatingFloorId()).toBe('4');
  });

  it('writes only the rating, so nothing else under any key can ride along', () => {
    localStorage.setItem(PLAN_RATING_KEY, JSON.stringify({ rating: '3', smuggled: 'x' }));
    writeStoredRatingFloorId('4');
    expect(JSON.parse(localStorage.getItem(PLAN_RATING_KEY))).toEqual({ rating: '4' });
  });

  it('carries NO day stamp — a rating floor is taste, not a today-only choice like reach', () => {
    writeStoredRatingFloorId('4');
    expect(Object.keys(JSON.parse(localStorage.getItem(PLAN_RATING_KEY)))).toEqual(['rating']);
  });

  it('reads null when there is no key at all', () => {
    expect(readStoredRatingFloorId()).toBeNull();
  });

  it('reads null rather than throwing on unparseable JSON', () => {
    localStorage.setItem(PLAN_RATING_KEY, 'not json');
    expect(readStoredRatingFloorId()).toBeNull();
  });

  it.each([['1', 'any'], ['2', 'any'], ['3', '3'], ['4', '4'], ['5', '4']])(
    'reads a stored %s as the floor it now stands for, %s',
    (stored, id) => {
      localStorage.setItem(PLAN_RATING_KEY, JSON.stringify({ rating: stored }));
      expect(readStoredRatingFloorId()).toBe(id);
    },
  );

  it('round-trips Any', () => {
    writeStoredRatingFloorId('any');
    expect(readStoredRatingFloorId()).toBe('any');
  });

  it.each([['0'], ['6'], ['3.5'], ['best'], [null]])('reads null for a stored %s, which names no floor', (stored) => {
    localStorage.setItem(PLAN_RATING_KEY, JSON.stringify({ rating: stored }));
    expect(readStoredRatingFloorId()).toBeNull();
  });

  it('does not use the reach key — the two expire differently and must not share one object', () => {
    writeStoredRatingFloorId('4');
    expect(localStorage.getItem('photocast.planReach')).toBeNull();
  });

  it('swallows a write that throws, because the choice still applies for this session', () => {
    // Private browsing and a full quota both throw here. The sibling module pins this guard
    // (`reachLens.test.js`), and the sheet used to pin it for this one before the floor moved to
    // the bar — so without this the move would have quietly dropped a guard rather than relocating
    // it. `afterEach` restores the stub even if the assertion throws first.
    //
    // ⚠️ The owner is RESOLVED rather than assumed. `setup.js` installs a plain-object localStorage
    // only when jsdom does not supply one, so `Storage.prototype` is the owner in one environment
    // and bypassed in the other — `WindowFirstShellTabs.test.jsx` records CI catching exactly this,
    // where both spellings pass locally and one records nothing. A `Storage.prototype` spy that is
    // bypassed never throws, so `.not.toThrow()` passes without entering the guard at all: the
    // assertion would be vacuous in the environment that matters. Same resolution as
    // `swrCache.test.js`, plus a call assertion so a bypassed spy fails loudly instead of silently.
    const owner = Object.prototype.hasOwnProperty.call(localStorage, 'setItem')
      ? localStorage
      : (Object.getPrototypeOf(localStorage) ?? Storage.prototype);
    const spy = vi.spyOn(owner, 'setItem').mockImplementation(() => { throw new Error('quota'); });

    expect(() => writeStoredRatingFloorId('4')).not.toThrow();
    expect(spy).toHaveBeenCalled();
  });
});
