import { describe, it, expect } from 'vitest';
import { fixtureRows, formatPct, laneMonthlyGbp } from '../utils/skyEval.js';

describe('Sky Eval edges', () => {
  it('rounds 99.95 per cent up to 100', () => {
    expect(formatPct(99.95)).toBe('100%');
  });

  it.each(['BATCH_NEAR_TERM', 'BATCH_FAR_TERM'])('has no monthly figure for %s without served stats', (runType) => {
    expect(laneMonthlyGbp(undefined, runType)).toBeUndefined();
  });

  it('keeps the served order of fixtures that tie on rate and misses', () => {
    const fixtures = [{ name: 'a' }, { name: 'b' }, { name: 'c' }];
    const rated = fixtures.map(({ name }) => ({
      model: 'M', fixture: name, last4Pct: 50, last4Misses: 1,
    }));

    expect(fixtureRows(fixtures, rated, 'M').map((row) => row.fixture.name)).toEqual(['a', 'b', 'c']);
  });
});
