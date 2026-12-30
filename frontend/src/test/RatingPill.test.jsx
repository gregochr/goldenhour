/**
 * The place card's rating pill (golden-labels-plan.md §7 #6): in words it takes the marks' colours, the aurora's on an
 * aurora night, with the page colour as ink; in stars (a past window) it stays on the score ramp.
 */
import {
  describe, it, expect,
} from 'vitest';
import { render } from '@testing-library/react';
import RatingPill, { RuledOutPill } from '../components/map/place/RatingPill.jsx';
import { composite, contrast } from './colourContrast.js';
import { hexToken } from './themeCss.js';
import { readCssNoComments } from './cssTestKit.js';

const pill = (props) => render(<RatingPill {...props} />).container.firstElementChild;

describe('the pill in words', () => {
  it.each([[1, 'poor', 'Poor'], [3, 'maybe', 'Maybe'], [4, 'worth-it', 'Worth it'], [5, 'standout', 'Worth it']])(
    '%i is marked %s and reads %s, coloured by the stylesheet', (rating, mark, word) => {
      const el = pill({ rating, words: true, eventType: 'SUNSET' });

      expect(el).toHaveAttribute('data-mark', mark);
      expect(el).toHaveTextContent(word);
      expect(el).not.toHaveAttribute('data-night');
      expect(el).not.toHaveAttribute('style');
    },
  );

  it('carries the aurora\'s greens on an aurora night, and an astro 5 is Worth it', () => {
    expect(pill({ rating: 4, words: true, eventType: 'AURORA' })).toHaveAttribute('data-night', 'aurora');
    expect(pill({ rating: 5, words: true, eventType: 'ASTRO' })).toHaveAttribute('data-mark', 'worth-it');
  });

  it('a ruled-out place takes the grey of a rated Poor', () => {
    const el = render(<RuledOutPill />).container.firstElementChild;

    expect(el).toHaveAttribute('data-mark', 'poor');
    expect(el).not.toHaveAttribute('style');
  });

  it('in stars it stays on the ramp', () => {
    const el = pill({ rating: 4 });

    expect(el).not.toHaveAttribute('data-mark');
    expect(el.style.background).not.toBe('');
  });
});

/**
 * Each mark's pill: the tokens its fill is made from (the second is an aurora night's; a rated Poor keeps its grey
 * there), and their share against the ink.
 */
const FILLS = {
  poor: [['rate-quiet'], 0.9],
  maybe: [['rate-mark-maybe', 'aurora-mark-maybe'], 0.9],
  'worth-it': [['rate-mark-worth', 'aurora-mark-worth'], 0.9],
  standout: [['rate-flip-fill', 'aurora-mark-worth'], 1],
};

describe('the pill\'s colours in the stylesheet', () => {
  const css = readCssNoComments();

  it('writes the page colour on the fills below, for the place card\'s pill and the List\'s badge alike', () => {
    const both = ':is(.wf-callout-verdict-score, .wf-spot-rating)';
    expect(css).toContain(`${both}[data-mark] { color: var(--color-bg); }`);
    expect(css).toContain(`${both}[data-mark='poor'] { background: `
      + 'color-mix(in srgb, var(--color-rate-quiet) 90%, var(--color-ink)); }');
    expect(css).toContain(`${both}[data-mark='maybe'] { background: `
      + 'color-mix(in srgb, var(--color-rate-mark-maybe) 90%, var(--color-ink)); }');
    expect(css).toContain(`${both}[data-mark='worth-it'] { background: `
      + 'color-mix(in srgb, var(--color-rate-mark-worth) 90%, var(--color-ink)); }');
    expect(css).toContain(`${both}[data-mark='standout'] { background: var(--color-rate-flip-fill); }`);
  });

  it.each(['dark', 'light'])('reads at 4.5:1 on every fill, an aurora night included (%s)', (theme) => {
    const token = (name) => hexToken(name, theme);
    Object.entries(FILLS).forEach(([mark, [fills, share]]) => {
      fills.forEach((name) => {
        const ground = composite(token(name), token('ink'), share);
        expect(contrast(token('bg'), ground), `${mark} ${name}`).toBeGreaterThanOrEqual(4.5);
      });
    });
  });
});
