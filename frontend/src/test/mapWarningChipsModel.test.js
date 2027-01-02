/**
 * The Map's warning chip and popover steps (mapWarningChipsModel.js): the counts, labels and ids they print.
 *
 * <p>What breaks if these fail: a place count reads "1 places", the hidden figure disagrees with the strip's, a phone
 * keeps three chips instead of two, the open warning's chip is collapsed away, or a popover id keeps a space
 * (aria-controls stops resolving).
 */
import { describe, it, expect } from 'vitest';
import {
  hiddenCount, moreLabel, placeTotal, regionDomId, visibleWarnings, whereCount, whereCountSpoken,
} from '../components/map/mapWarningChipsModel.js';

describe('placeTotal', () => {
  it('is the length of the served locationIds', () => {
    expect(placeTotal({ locationIds: [1, 2, 3] })).toBe(3);
  });

  it('is 0 for an empty list', () => {
    expect(placeTotal({ locationIds: [] })).toBe(0);
  });

  it('is 0 when locationIds is missing', () => {
    expect(placeTotal({})).toBe(0);
  });

  it('is 0 when locationIds is not an array', () => {
    expect(placeTotal({ locationIds: 'abc' })).toBe(0);
  });
});

describe('hiddenCount', () => {
  it('reads the warning\'s figure from the map', () => {
    expect(hiddenCount(new Map([['w1', 5]]), 'w1')).toBe(5);
  });

  it('is 0 when the map has no entry for the warning', () => {
    expect(hiddenCount(new Map([['w1', 5]]), 'w2')).toBe(0);
  });

  it('is 0 when there is no map (undefined)', () => {
    expect(hiddenCount(undefined, 'w1')).toBe(0);
  });

  it('is 0 when there is no map (null)', () => {
    expect(hiddenCount(null, 'w1')).toBe(0);
  });
});

describe('whereCount', () => {
  it('uses the singular for one place', () => {
    expect(whereCount(1, 0)).toBe('1 place');
  });

  it('uses the plural for several places', () => {
    expect(whereCount(23, 0)).toBe('23 places');
  });

  it('uses the plural for none', () => {
    expect(whereCount(0, 0)).toBe('0 places');
  });

  it('appends the hidden figure when the filters hide some', () => {
    expect(whereCount(23, 5)).toBe('23 places · 5 hidden');
  });

  it('appends the hidden figure to a single place', () => {
    expect(whereCount(1, 1)).toBe('1 place · 1 hidden');
  });
});

describe('whereCountSpoken', () => {
  it('uses the singular for one place', () => {
    expect(whereCountSpoken(1, 0)).toBe('1 place');
  });

  it('uses the plural for several places', () => {
    expect(whereCountSpoken(4, 0)).toBe('4 places');
  });

  it('says the places are hidden by the filters', () => {
    expect(whereCountSpoken(23, 5)).toBe('23 places, 5 hidden by your filters');
  });
});

describe('visibleWarnings', () => {
  const five = ['a', 'b', 'c', 'd', 'e'].map((warningId) => ({ warningId }));
  const ids = (list) => list.map((w) => w.warningId);

  it('draws every chip while they fit two lines', () => {
    expect(visibleWarnings(five, false, false)).toBe(five);
    expect(visibleWarnings(five, false, true)).toBe(five);
  });

  it('keeps three when collapsed on a laptop and two on a phone', () => {
    expect(ids(visibleWarnings(five, true, false))).toEqual(['a', 'b', 'c']);
    expect(ids(visibleWarnings(five, true, true))).toEqual(['a', 'b']);
  });

  it('never collapses the warning whose popover is open, and keeps served order', () => {
    expect(ids(visibleWarnings(five, true, true, 'd'))).toEqual(['a', 'b', 'd']);
  });
});

describe('moreLabel', () => {
  it('is singular for one more', () => {
    expect(moreLabel(1)).toBe('+1 more warning');
  });

  it('is plural for several more', () => {
    expect(moreLabel(3)).toBe('+3 more warnings');
  });
});

describe('regionDomId', () => {
  it('joins the uid and the warning id', () => {
    expect(regionDomId(':r1:', 'w-9')).toBe('wf-mw-:r1:-w-9');
  });

  it('turns every whitespace character into an underscore', () => {
    expect(regionDomId(':r1:', 'a b\tc\nd')).toBe('wf-mw-:r1:-a_b_c_d');
  });
});
