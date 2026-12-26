import { describe, it, expect } from 'vitest';
import { SKY_ORDER, commonSky } from '../utils/skyCondition.js';

/** The common sky compared whole, and the tie rule across the served order. */
describe('commonSky: whole answers', () => {
  const of = (...skies) => commonSky(skies.map((sky) => ({ sky })));

  it('gives a tie to the sky earliest in the order, whichever came first in the pool', () => {
    const [first, second] = SKY_ORDER;
    expect(of(second, first).sky).toBe(first);
    expect(of(first, second).sky).toBe(first);
    expect(of(second, second, first).sky).toBe(second);
  });

  it('returns the keys in order', () => {
    const out = of('CLEAR', 'CLEAR', 'RAIN');
    expect(out).toStrictEqual({ sky: 'CLEAR', count: 2, total: 3, share: '2 of 3 places', short: '2 of 3' });
    expect(Object.keys(out)).toEqual(['sky', 'count', 'total', 'share', 'short']);
  });

  it('ignores unknown skies and pools with none', () => {
    expect(commonSky(null)).toBeNull();
    expect(of('BOGUS', undefined, 5)).toBeNull();
    expect(of('CLEAR')).toMatchObject({ share: '1 of 1 place' });
  });
});
