import { describe, it, expect, vi } from 'vitest';

// F4b deletes the lock; this file proves paletteFor and rampFor serve the light set once it is gone.
vi.mock('../utils/themeLock.js', () => ({ THEME_LOCK: null }));

const { PALETTE, paletteFor } = await import('../utils/palette.js');
const { RAMPS, rampFor } = await import('../utils/scoreRamp.js');

describe('the themed sets with the lock removed', () => {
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
