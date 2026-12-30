/**
 * The place card's rating pill (golden-labels-plan.md §7 #6): in words it takes the label's look, the aurora's colours on
 * an aurora night, solid for Standout only; in stars (a past window) it stays on the score ramp.
 */
import {
  describe, it, expect,
} from 'vitest';
import { render } from '@testing-library/react';
import RatingPill, { RuledOutPill } from '../components/map/place/RatingPill.jsx';
import { contrast } from './colourContrast.js';
import { hexToken } from './themeCss.js';
import { flattenRules, readCssNoComments, rulesInMedia } from './cssTestKit.js';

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

const BOTH = ':is(.wf-callout-verdict-score, .wf-spot-rating)';
/** Each mark's plate, ink and edge (width and token); Standout is solid and has no edge. */
const LOOKS = {
  poor: ['bg', 'rate-name-poor', ['1px', 'edge']],
  maybe: ['bg', 'rate-name-maybe', ['1px', 'rate-mark-maybe']],
  'worth-it': ['rate-tint-worth', 'rate-name-worth', ['1.5px', 'rate-mark-worth']],
  standout: ['rate-flip-fill', 'bg', null],
};
/** The tokens an aurora night swaps in. */
const NIGHT = {
  'rate-mark-maybe': 'aurora-mark-maybe',
  'rate-mark-worth': 'aurora-mark-worth',
  'rate-tint-worth': 'aurora-tint-worth',
  'rate-flip-fill': 'aurora-mark-worth',
};

describe('the pill\'s look in the stylesheet', () => {
  const css = readCssNoComments();
  const flat = (mark) => flattenRules(css).filter((r) => r.selector === `${BOTH}[data-mark='${mark}']`).map((r) => r.body).join(' ').replace(/\s+/g, ' ');

  it.each(Object.entries(LOOKS))('%s: its plate, ink and edge, for the place card\'s pill and the List\'s badge alike', (mark, [plate, ink, edge]) => {
    const body = flat(mark);

    if (plate !== 'bg') expect(body).toContain(`background: var(--color-${plate});`);
    expect(body).toContain(`color: var(--color-${ink});`);
    if (edge) expect(body).toContain(`box-shadow: inset 0 0 0 ${edge[0]} var(--color-${edge[1]});`);
    else expect(body).not.toContain('box-shadow');
  });

  it('puts every mark but Standout on the page colour, so solid means Standout only', () => {
    expect(css).toContain(`${BOTH}[data-mark] { background: var(--color-bg); }`);
    for (const mark of ['poor', 'maybe']) expect(flat(mark)).not.toContain('background: var');
  });

  it('draws the edge without changing the pill\'s size', () => {
    for (const mark of Object.keys(LOOKS)) expect(flat(mark)).not.toMatch(/(^| )(border|padding)/);
  });

  describe.each(['dark', 'light'])('contrast on the card (%s)', (theme) => {
    const token = (name) => hexToken(name, theme);

    it.each(Object.entries(LOOKS))('%s reads at 4.5:1, its edge or fill 3:1 on the card, aurora included', (mark, [plate, ink, edge]) => {
      for (const swap of [(name) => name, (name) => NIGHT[name] ?? name]) {
        expect(contrast(token(ink), token(swap(plate))), `${mark} name`).toBeGreaterThanOrEqual(4.5);
        const outline = token(swap(edge ? edge[1] : plate));
        expect(contrast(outline, token('surface')), `${mark} edge`).toBeGreaterThanOrEqual(3);
      }
    });
  });

  it('tells the four apart in forced colours: dashed, thin, thick and solid', () => {
    const forced = rulesInMedia(css, 'forced-colors');
    const body = (mark) => forced.filter((r) => r.selector === `${BOTH}[data-mark='${mark}']`).map((r) => r.body).join(' ');

    expect(forced.find((r) => r.selector === `${BOTH}[data-mark]`).body).toContain('outline: 1px solid CanvasText');
    expect(body('poor')).toContain('outline-style: dashed');
    expect(body('maybe')).toBe('');
    expect(body('worth-it')).toContain('outline-width: 2.5px');
    expect(body('standout')).toContain('background: CanvasText');
    expect(body('standout')).toContain('color: Canvas;');
  });
});
