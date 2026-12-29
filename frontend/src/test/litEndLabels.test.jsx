/**
 * The "Lit end" place labels (docs/engineering/lit-end-labels-plan.md; values from
 * docs/design/lit-end-labels/place-label.css): which style a rating wears, how the states combine, the tokens' values
 * in both themes and the contrast of every name on its plate. The cascade half reads the REAL map.css rules.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import React from 'react';
import {
  describe, it, expect, vi, beforeAll, afterAll, afterEach,
} from 'vitest';
import { render, screen, within } from '@testing-library/react';

let starred = false;
vi.mock('../context/FavouritesContext.jsx', () => ({
  useFavourites: () => ({ status: 'ready', isPlaceStarred: () => starred }),
}));

import { LocationChip } from '../components/map/MapLabelChips.jsx';
import { StoodLabel } from '../components/map/MapLabelItems.jsx';
import { rampFor } from '../utils/scoreRamp.js';
import { composite, contrast } from './colourContrast.js';
import { hexToken, ISLAND, tokenValue } from './themeCss.js';
import { flattenRules, sliceRules } from './cssTestKit.js';

const draw = (spot, props = {}) => render(
  <LocationChip
    spot={{ name: 'Bamburgh', id: 1, ...spot }}
    words
    rampHex={() => '#123456'}
    refCallback={() => {}}
    style={{}}
    {...props}
  />,
);
const label = () => screen.getByTestId('map-label-chip');

afterEach(() => { starred = false; });

describe('a rating picks the label style', () => {
  it.each([[1, 'poor'], [2, 'poor'], [3, 'maybe'], [4, 'worth-it'], [5, 'standout']])('%i wears %s', (rating, mark) => {
    draw({ rating });

    expect(label()).toHaveClass('wf-maplab-chip', 'wf-plabel');
    expect(label()).toHaveAttribute('data-mark', mark);
    const drawn = label().firstElementChild;
    expect(drawn).toHaveClass('wf-plabel-mark');
    expect(drawn).toHaveAttribute('aria-hidden', 'true');
  });

  it('a night or a past window has no data-mark: the same plate with its ramp swatch and stars', () => {
    draw({ rating: 4 }, { words: false });

    expect(label()).toHaveClass('wf-plabel');
    expect(label()).not.toHaveAttribute('data-mark');
    expect(label().querySelector('.wf-maplab-chip-m')).not.toBeNull();
    expect(label().querySelector('.wf-maplab-chip-r')).toHaveTextContent('4★');
  });

  it.each([true, false])('a place not rated yet is the hollow ring on any window (words %s)', (words) => {
    draw({ rating: null }, { words });

    expect(label()).toHaveAttribute('data-mark', 'unrated');
    expect(within(label()).getByTestId('map-label-chip-unrated')).toHaveClass('wf-plabel-mark');
  });

  it.each([true, false])('a place outside the reader\'s areas is the cross on any window (words %s)', (words) => {
    draw({ rating: 5, gated: true }, { words });

    expect(label()).toHaveAttribute('data-mark', 'outside');
    const cross = within(label()).getByTestId('map-label-chip-outside');
    expect(cross.tagName.toLowerCase()).toBe('svg');
    expect(cross).toHaveClass('wf-plabel-mark');
  });

  it('a stood-down place wears the stood style, the hatched mark and its cause words', () => {
    render(
      <StoodLabel
        place={{ name: 'Tynemouth', reason: 'LOW_VISIBILITY' }}
        refCallback={() => {}}
        style={{}}
        onPress={() => {}}
      />,
    );
    const stood = screen.getByTestId('map-label-stood');

    expect(stood).toHaveClass('wf-plabel', 'wf-maplab-stood');
    expect(stood).toHaveAttribute('data-mark', 'stood');
    expect(stood.firstElementChild).toHaveClass('wf-plabel-mark');
    expect(stood).toHaveTextContent('stood down · visibility');
  });
});

describe('combined states', () => {
  it('keeps the order: mark, topic badges, name, stars, wave, tick, bookmark, rated badge', () => {
    starred = true;
    draw({
      rating: 3, tideTier: 'match', topicMarks: [{ type: 'MIST' }], myRating: 3,
    }, { words: false, planned: true, selectedName: 'Bamburgh' });

    const kinds = [...label().children].map((el) => el.className.baseVal ?? el.className);
    expect(kinds).toEqual([
      'wf-maplab-chip-m', 'wf-topic-badges', 'wf-maplab-chip-n', 'wf-maplab-chip-r', 'wf-maplab-chip-tw',
      'wf-plan-tick', 'wf-fav-mark', 'wf-rated-badge',
    ]);
    expect(label()).toHaveAttribute('data-selected', 'true');
    expect(label()).toHaveAttribute('data-tide', 'match');
  });

  it('a tide miss keeps the style and carries data-tide, so the two read together', () => {
    draw({ rating: 1, tideTier: 'miss' });

    expect(label()).toHaveAttribute('data-mark', 'poor');
    expect(label()).toHaveAttribute('data-tide', 'miss');
  });
});

/** map.css's label rules with each colour token written out: jsdom drops a `var()` colour from the computed style. */
const literalRules = () => sliceRules((selector) => /wf-maplab-chip|wf-plabel/.test(selector))
  .replace(/var\(--color-([a-z0-9-]+)\)/g, (all, name) => tokenValue(name));
const rgb = (name) => {
  const probe = document.createElement('i');
  probe.style.color = hexToken(name);
  return probe.style.color;
};

describe('hover and keyboard focus, on the real rules', () => {
  // jsdom matches neither pseudo-class, so each is rewritten to an attribute of the same specificity.
  let style;
  beforeAll(() => {
    style = document.createElement('style');
    style.textContent = literalRules().replace(/:hover/g, '[data-hover]').replace(/:focus-visible/g, '[data-focus]');
    document.head.appendChild(style);
  });
  afterAll(() => style.remove());

  it('a hovered Standout keeps its flipped plate and ink, and gets the ring', () => {
    draw({ rating: 5 });
    const plate = getComputedStyle(label()).backgroundColor;
    label().setAttribute('data-hover', '');

    expect(plate).toBe(rgb('rate-flip-fill'));
    expect(getComputedStyle(label()).backgroundColor).toBe(plate);
    expect(getComputedStyle(label()).color).toBe(rgb('bg'));
    expect(getComputedStyle(label()).boxShadow).toBe(`${rgb('bg')} 0px 0px 0px 1px, ${rgb('home')} 0px 0px 0px 2.5px`);
  });

  it('the focus outline sits 2px outside the label', () => {
    draw({ rating: 5 });
    label().setAttribute('data-focus', '');

    expect(getComputedStyle(label()).outlineOffset).toBe('2px');
  });
});

describe('a past window the reader rated', () => {
  it('marks the label so map.css pads the end under the corner badge', () => {
    draw({ rating: 3, myRating: 3 }, { words: false });
    expect(label()).toHaveAttribute('data-rated', 'true');
    expect(flattenRules(literalRules()).find((r) => r.selector.includes("[data-rated='true']")).body)
      .toContain('padding-right: 1.5em');
  });

  it('leaves an unrated-by-the-reader label unpadded', () => {
    draw({ rating: 3 }, { words: false });
    expect(label()).not.toHaveAttribute('data-rated');
  });
});

describe('the cascade, on the real rules', () => {
  let style;
  beforeAll(() => {
    style = document.createElement('style');
    style.textContent = literalRules();
    document.head.appendChild(style);
  });
  afterAll(() => style.remove());

  const computed = () => getComputedStyle(label());

  it('a selected label with a suitable tide shows both the teal edge and the ring', () => {
    draw({ rating: 4, tideTier: 'match' }, { selectedName: 'Bamburgh' });

    expect(computed().borderColor).toBe(rgb('rate-tide-edge'));
    // jsdom writes the colours as rgb() and the em spreads in px (0.1em and 0.25em of the 10px name).
    expect(computed().boxShadow).toBe(`${rgb('bg')} 0px 0px 0px 1px, ${rgb('home')} 0px 0px 0px 2.5px`);
  });

  it('unselected, a suitable tide adds its outer line to the teal edge', () => {
    draw({ rating: 4, tideTier: 'match' });

    expect(computed().boxShadow).toBe(`${rgb('rate-tide-edge')} 0px 0px 0px 0.5px`);
  });

  it('a tide miss dims to .72 and gives a Poor name the stronger colour; selected it returns to full strength', () => {
    draw({ rating: 1, tideTier: 'miss' });
    expect(computed().opacity).toBe('0.72');
    expect(computed().color).toBe(rgb('rate-name-maybe'));
  });

  it('full strength again when selected', () => {
    draw({ rating: 1, tideTier: 'miss' }, { selectedName: 'Bamburgh' });

    expect(computed().opacity).toBe('1');
  });

  it.each([
    [1, 'rate-name-poor', '500'],
    [3, 'rate-name-maybe', '500'],
    [4, 'rate-name-worth', '700'],
    [5, 'bg', '700'],
  ])('%i writes its name in %s at weight %s', (rating, colour, weight) => {
    draw({ rating });

    expect(computed().color).toBe(rgb(colour));
    expect(computed().fontWeight).toBe(weight);
  });
});

/** The `--pc-*` values the design's stylesheet writes for one theme, by the app's token name. */
function designValues(theme) {
  const css = readFileSync(resolve(process.cwd(), '../docs/design/lit-end-labels/place-label.css'), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '');
  const opener = theme === 'light' ? '[data-theme="light"] {' : ':root {';
  const from = css.indexOf(opener);
  const body = css.slice(from, css.indexOf('}', from));
  return new Map([...body.matchAll(/--pc-([a-z-]+):\s*(#[0-9A-Fa-f]{6})/g)].map((m) => [m[1], m[2].toUpperCase()]));
}

describe('the rating tokens', () => {
  const NAMES = [
    'quiet', 'name-poor', 'name-maybe', 'name-worth', 'mark-maybe', 'mark-worth', 'flip-fill', 'flip-mark',
    'tide-edge', 'tide-wave', 'tide-wave-flip', 'tide-off', 'tide-off-flip',
  ];

  it.each(['dark', 'light'])('carry the design\'s %s values', (theme) => {
    const design = designValues(theme);
    for (const name of NAMES) expect(hexToken(`rate-${name}`, theme), name).toBe(design.get(name));
  });

  it('are the dark values again inside the night island', () => {
    for (const name of NAMES) expect(ISLAND.get(`rate-${name}`), name).toBe(hexToken(`rate-${name}`));
  });

  it('reuse the page, edge and selected-ring tokens, equal to the design in both themes', () => {
    for (const theme of ['dark', 'light']) {
      const design = designValues(theme);
      expect(hexToken('bg', theme)).toBe(design.get('page'));
      expect(hexToken('edge', theme)).toBe(design.get('edge'));
      expect(hexToken('home', theme)).toBe(design.get('selected'));
      expect(hexToken('bg', theme)).toBe(design.get('flip-ink'));
    }
  });
});

describe.each(['dark', 'light'])('every name reads at 4.5:1 on its plate (%s)', (theme) => {
  const token = (name) => hexToken(name, theme);
  const page = token('bg');
  /**
   * Name ink token, its plate (null for the see-through plate: the page at .84 over the heat field) and the strengths it
   * is drawn at. A tide miss draws the whole label at .72, and gives every quiet name the stronger ink; a stood-down
   * place carries no tide fact.
   */
  const PLATES = {
    poor: ['rate-name-poor', null, [1]],
    'poor, tide miss': ['rate-name-maybe', null, [0.72]],
    maybe: ['rate-name-maybe', null, [1, 0.72]],
    'worth it': ['rate-name-worth', 'bg', [1, 0.72]],
    standout: ['bg', 'rate-flip-fill', [1, 0.72]],
    'night rated': ['rate-name-maybe', null, [1, 0.72]],
    'not rated': ['rate-name-poor', null, [1]],
    'not rated or outside, tide miss': ['rate-name-maybe', null, [0.72]],
    outside: ['rate-name-poor', null, [1]],
    stood: ['rate-name-poor', null, [1]],
  };

  it.each(Object.entries(PLATES))('%s, over every ramp stop', (_, [ink, plate, strengths]) => {
    for (const score of [1, 2, 3, 4, 5]) {
      const stop = rampFor(theme).hex(score);
      const ground = plate ? token(plate) : composite(page, stop, 0.84);
      for (const alpha of strengths) {
        const ratio = contrast(composite(token(ink), stop, alpha), composite(ground, stop, alpha));
        expect(ratio, `${ink} over ${score}★ at ${alpha}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it('a faded Standout (65% of the flip fill) keeps the flip ink on the page', () => {
    const faded = composite(token('rate-flip-fill'), page, 0.65);

    expect(contrast(page, faded)).toBeGreaterThanOrEqual(4.5);
  });
});
