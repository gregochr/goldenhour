import { describe, it, expect } from 'vitest';
import { PALETTE, paletteFor } from '../utils/palette.js';
import { RAMPS, rampFor } from '../utils/scoreRamp.js';

describe('the themed sets (Fell F4b)', () => {
  it('serves each theme its own set, and dark for anything it does not know', () => {
    expect(paletteFor('dark')).toBe(PALETTE.dark);
    expect(paletteFor('light')).toBe(PALETTE.light);
    expect(paletteFor('mauve-theme')).toBe(PALETTE.dark);
    expect(rampFor('dark')).toBe(RAMPS.dark);
    expect(rampFor('light')).toBe(RAMPS.light);
    expect(rampFor('mauve-theme')).toBe(RAMPS.dark);
  });

  it('takes no bloom in light and keeps it in dark', () => {
    expect(paletteFor('light').bloom).toBeNull();
    expect(paletteFor('dark').bloom).toEqual([255, 138, 66]);
  });
});
