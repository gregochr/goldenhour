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

  it('blooms in both themes: additive ember in dark, subtractive ink in light', () => {
    // The ink bloom is the light ramp's own 5★ colour; dark's ember is a different colour.
    expect(paletteFor('light').bloom).toEqual(rampFor('light').rgb(5));
    expect(paletteFor('light').bloom).not.toEqual(paletteFor('dark').bloom);
    expect(paletteFor('light').bloomComposite).toBe('multiply');
    expect(paletteFor('dark').bloomComposite).toBe('lighter');
    expect(paletteFor('dark').bloom).toEqual([255, 138, 66]);
  });
});
