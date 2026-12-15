/**
 * The Map's warning-row steps (mapWarningChipsModel.js): the counts, labels, ids and class lists the rows print.
 *
 * <p>What breaks if these fail: a place count reads "1 places", the hidden figure disagrees with the strip's, the phone
 * shows three rows instead of two, a region id keeps a space (aria-controls stops resolving), or a row loses its
 * 44px phone height.
 */
import { describe, it, expect } from 'vitest';
import {
  hiddenCount, moreLabel, placeTotal, regionDomId, rowClassName, toggleClassName, visibleWarnings, whereCount,
  whereCountSpoken, whereRowClassName,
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
  const five = ['a', 'b', 'c', 'd', 'e'];

  it('shows three rows on a laptop', () => {
    expect(visibleWarnings(five, false, false)).toEqual(['a', 'b', 'c']);
  });

  it('shows two rows on a phone', () => {
    expect(visibleWarnings(five, false, true)).toEqual(['a', 'b']);
  });

  it('shows every row once "+N more" has been pressed, on a laptop', () => {
    expect(visibleWarnings(five, true, false)).toBe(five);
  });

  it('shows every row once "+N more" has been pressed, on a phone', () => {
    expect(visibleWarnings(five, true, true)).toBe(five);
  });

  it('shows all of a short list', () => {
    expect(visibleWarnings(['a'], false, true)).toEqual(['a']);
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

describe('rowClassName', () => {
  const tail = ' w-full items-center gap-2 px-2 py-1.5 text-left hover:bg-plex-surface-light aria-expanded:bg-plex-surface-light focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-plex-gold';

  it('is at least 44px high on a phone', () => {
    expect(rowClassName(true)).toBe(`flex min-h-11${tail}`);
  });

  it('is 36px high elsewhere', () => {
    expect(rowClassName(false)).toBe(`flex min-h-[36px]${tail}`);
  });
});

describe('toggleClassName', () => {
  it('is a 34px secondary button inside an opened region', () => {
    expect(toggleClassName(true)).toBe('inline-flex h-[34px] flex-none items-center whitespace-nowrap rounded-ctl border border-plex-border-light bg-plex-surface px-3 tabular-nums text-meta text-plex-text hover:bg-plex-surface-light aria-pressed:border-plex-text aria-pressed:bg-plex-text aria-pressed:text-plex-bg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-plex-gold');
  });

  it('is a pill under the row', () => {
    expect(toggleClassName(false)).toBe('pointer-events-auto inline-flex min-h-(--h-chip) flex-none items-center whitespace-nowrap rounded-full border border-plex-border-light px-3 tabular-nums text-meta text-plex-text hover:bg-plex-surface-light aria-pressed:border-plex-text aria-pressed:bg-plex-text aria-pressed:text-plex-bg max-sm:min-h-11 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-plex-gold');
  });
});

describe('whereRowClassName', () => {
  const base = 'flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-plex-border px-2 py-1.5 max-sm:min-h-11 ';

  it('is shaded while the lens is on', () => {
    expect(whereRowClassName(true)).toBe(`${base}bg-plex-surface-light`);
  });

  it('is unshaded (a trailing space) while the lens is off', () => {
    expect(whereRowClassName(false)).toBe(base);
  });
});
