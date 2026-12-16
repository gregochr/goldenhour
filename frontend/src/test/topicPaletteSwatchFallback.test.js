import { describe, it, expect } from 'vitest';
import { topicStyle } from '../utils/topicPalette.js';
import { paletteFor } from '../utils/palette.js';

// A topic added to the type table without a swatch colour must still draw (in the neutral grey) rather than render
// an undefined colour. The palette is frozen now (F4a), so the drift is reproduced with a palette that lacks the entry.
describe('topicStyle swatch fallback', () => {
  it('uses the neutral colour for a known type that has no swatch entry, keeping its own name and glyph', () => {
    const palette = paletteFor('dark');
    const saved = palette.topicSwatch.MIST;
    expect(saved).toBeDefined();
    expect(topicStyle('MIST', null, palette).colour).toBe(saved);
    const { MIST, ...without } = palette.topicSwatch;
    expect(MIST).toBe(saved);
    const style = topicStyle('mist', null, { ...palette, topicSwatch: without });
    expect(style.colour).toBe(palette.topicFallback);
    expect(style.name).toBe('Mist');
  });

  it('serves a frozen palette, so a swatch cannot be changed under a painter', () => {
    expect(Object.isFrozen(paletteFor('dark').topicSwatch)).toBe(true);
  });
});
