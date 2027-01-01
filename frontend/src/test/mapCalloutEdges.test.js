/**
 * Edge behaviour of `utils/mapCallout.js` (facts): the dark-sky threshold. Companion to mapCallout.test.js; each case pins an
 * answer the happy-path suite never asks for.
 */
import { describe, it, expect } from 'vitest';
import { calloutFacts } from '../utils/mapCallout.js';
import { DARK_SKY_THRESHOLD } from '../utils/darkSky.js';

/** A journey with no walk recorded unless one is named. */
const trip = (driveMinutes, walkMinutes = null) => ({ driveMinutes, walkMinutes });

describe('calloutFacts — the dark-sky threshold', () => {
  const dark = (bortleClass) => calloutFacts({ journey: trip(null), bortleClass })[0];

  it('labels a sky exactly at the threshold dark', () => {
    expect(dark(DARK_SKY_THRESHOLD)).toEqual({
      key: 'dark', label: 'Dark sky', value: `${DARK_SKY_THRESHOLD} · dark`,
    });
  });

  it('labels a sky one class brighter than the threshold with its bare class', () => {
    expect(dark(DARK_SKY_THRESHOLD + 1)).toEqual({
      key: 'dark', label: 'Dark sky', value: `${DARK_SKY_THRESHOLD + 1}`,
    });
  });

  it('labels a sky one class darker than the threshold dark', () => {
    expect(dark(DARK_SKY_THRESHOLD - 1).value).toBe(`${DARK_SKY_THRESHOLD - 1} · dark`);
  });
});
