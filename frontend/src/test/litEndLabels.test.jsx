/**
 * The place labels (docs/engineering/golden-labels-plan.md; the unchanged values still come from
 * docs/design/lit-end-labels/place-label.css): which style a rating wears, how the states combine, the tokens' values
 * in both themes and the contrast of every name, edge and tide glyph on its plate. The cascade half reads the REAL
 * map.css rules. The file keeps the name of the design it first pinned.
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
import { rampFor } from '../utils/scoreRamp.js';
import { composite, contrast } from './colourContrast.js';
import { hexToken, ISLAND, tokenValue } from './themeCss.js';
import { flattenRules, readCssNoComments, rulesInMedia, sliceRules } from './cssTestKit.js';

const draw = (spot, props = {}, options = undefined) => render(
  <LocationChip
    spot={{ name: 'Bamburgh', id: 1, ...spot }}
    words
    rampHex={() => '#123456'}
    refCallback={() => {}}
    style={{}}
    {...props}
  />,
  options,
);
const label = () => screen.getByTestId('map-label-chip');

afterEach(() => { starred = false; });

describe('a rating picks the label style', () => {
  it.each([[1, 'poor'], [2, 'poor'], [3, 'maybe'], [4, 'worth-it'], [5, 'standout']])('%i wears %s', (rating, mark) => {
    draw({ rating });

    expect(label()).toHaveClass('wf-maplab-chip', 'wf-plabel');
    expect(label()).toHaveAttribute('data-mark', mark);
    // The plate and edge say the word: the name leads, with no mark element.
    expect(label().querySelector('.wf-plabel-mark')).toBeNull();
    expect(label().firstElementChild).toHaveClass('wf-maplab-chip-n');
  });

  it('a past window has no data-mark: the same plate with its ramp swatch and stars', () => {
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

  it.each([true, false])('a ruled-out place wears Poor\'s look, with no mark, star or cause (words %s)', (words) => {
    draw({ rating: null, ruledOut: true }, { words });

    expect(label()).toHaveAttribute('data-mark', 'poor');
    expect(label().querySelector('.wf-plabel-mark')).toBeNull();
    expect(label().firstElementChild).toHaveClass('wf-maplab-chip-n');
    expect(label()).toHaveAccessibleName('Bamburgh, Poor');
    expect(label()).not.toHaveAttribute('data-rating');
    expect(label()).toHaveTextContent(/^Bamburgh\s*$/);
  });
});

describe('combined states', () => {
  it('keeps the order: swatch, topic badges, name, stars, wave, tick, bookmark, rated badge', () => {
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

  it('a tide miss keeps the style and carries data-tide, which only the glyph reads', () => {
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

  it('a hovered Standout keeps its gold plate and page ink, and gets the ring', () => {
    draw({ rating: 5 });
    const plate = getComputedStyle(label()).backgroundColor;
    label().setAttribute('data-hover', '');

    expect(plate).toBe(rgb('rate-flip-fill'));
    expect(getComputedStyle(label()).backgroundColor).toBe(plate);
    expect(getComputedStyle(label()).color).toBe(rgb('bg'));
    expect(getComputedStyle(label()).boxShadow).toBe(`${rgb('bg')} 0px 0px 0px 1px, ${rgb('home')} 0px 0px 0px 2.5px`);
  });

  it.each(['data-hover', 'data-focus'])('a Worth it keeps its tint and edge on %s', (state) => {
    draw({ rating: 4 });
    label().setAttribute(state, '');

    expect(getComputedStyle(label()).backgroundColor).toBe(rgb('rate-tint-worth'));
    expect(getComputedStyle(label()).borderColor).toBe(rgb('rate-mark-worth'));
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
  /** As `draw`, inside the map pane's label layer, which the fade and Ask rules are scoped to. */
  const drawInLayer = (spot, props) => {
    const layer = document.createElement('div');
    layer.className = 'wf-maplab-layer';
    document.body.appendChild(layer);
    draw(spot, props, { container: layer });
  };

  const LOOK = ['backgroundColor', 'borderTopColor', 'borderTopWidth', 'boxShadow', 'color', 'opacity'];
  const look = () => Object.fromEntries(LOOK.map((key) => [key, computed()[key]]));
  const RATINGS = [1, 3, 4, 5, null];

  describe.each([['match'], ['miss']])('a tide %s changes the glyph alone', (tideTier) => {
    it.each(RATINGS)('%s★: plate, edge, ink and strength are those of the label with no tide', (rating) => {
      drawInLayer({ rating });
      const plain = look();
      document.body.innerHTML = '';
      drawInLayer({ rating, tideTier });

      expect(label()).toHaveAttribute('data-tide', tideTier);
      expect(look()).toEqual(plain);
    });
  });

  it.each(RATINGS)('%s★ selected, a suitable tide adds nothing to the ring', (rating) => {
    drawInLayer({ rating, tideTier: 'match' }, { selectedName: 'Bamburgh' });

    expect(computed().boxShadow).toBe(`${rgb('bg')} 0px 0px 0px 1px, ${rgb('home')} 0px 0px 0px 2.5px`);
  });

  const glyph = () => getComputedStyle(label().querySelector('.wf-maplab-chip-tw')).color;

  it.each([
    [4, 'match', 'rate-tide-wave'],
    [4, 'miss', 'rate-tide-off'],
    [5, 'match', 'rate-tide-wave-flip'],
    [5, 'miss', 'rate-tide-off-flip'],
  ])('%i★ with a tide %s draws its glyph in %s', (rating, tideTier, token) => {
    drawInLayer({ rating, tideTier });

    expect(glyph()).toBe(rgb(token));
  });

  it('under Ask\'s fade a Standout keeps the gold and reads .25', () => {
    drawInLayer({ rating: 5, tideTier: 'miss' }, { askActive: true });

    expect(computed().backgroundColor).toBe(rgb('rate-flip-fill'));
    expect(computed().opacity).toBe('0.25');
  });

  it.each([
    [1, 'edge', 'bg'],
    [3, 'rate-mark-maybe', 'bg'],
    [4, 'rate-mark-worth', 'rate-tint-worth'],
    [5, 'bg', 'rate-flip-fill'],
  ])('%i★ has a %s edge', (rating, edge) => {
    draw({ rating });

    expect(computed().borderTopColor).toBe(rgb(edge));
  });

  it.each([1, 3, 4, 5])('%i★ is evenly padded, having no mark element', (rating) => {
    draw({ rating });

    // 0.6em of the 10px name, each side.
    expect([computed().paddingLeft, computed().paddingRight]).toEqual(['6px', '6px']);
  });

  it('the Worth it tint is opaque: a literal in every theme block, mixed with nothing see-through', () => {
    draw({ rating: 4 });

    expect(computed().backgroundColor).toBe(rgb('rate-tint-worth'));
    for (const theme of ['dark', 'light']) expect(hexToken('rate-tint-worth', theme)).toMatch(/^#[0-9A-F]{6}$/);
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

describe('forced colours: the four differ without colour', () => {
  const forced = () => rulesInMedia(readCssNoComments(), 'forced-colors');
  const body = (mark) => forced().filter((r) => r.selector.includes(`.wf-plabel[data-mark='${mark}']`)).map((r) => r.body).join(' ');

  it('Poor is dashed, Maybe thin, Worth it thick and Standout a solid plate', () => {
    expect(body('poor')).toContain('border-style: dashed');
    expect(body('maybe')).toContain('border-width: 0.1em');
    expect(body('worth-it')).toContain('border-width: 0.25em');
    expect(body('standout')).toContain('background: CanvasText !important');
    expect(body('standout')).toContain('color: Canvas !important');
  });

  it('the tide glyph is CanvasText, and Canvas on a Standout, which comes after', () => {
    const rules = forced();
    const glyph = rules.findIndex((r) => r.selector === '.wf-plabel .wf-maplab-chip-tw');
    const standout = rules.findIndex((r) => r.selector.includes(":is(.wf-maplab-chip-n, .wf-maplab-chip-tw)"));

    expect(rules[glyph].body).toContain('color: CanvasText !important');
    expect(rules[standout].body).toContain('color: Canvas !important');
    expect(standout).toBeGreaterThan(glyph);
  });

  it('the small mark differs too: a solid pill, a thick edge, a thin edge and the dash', () => {
    const mark = (name) => forced().filter((r) => r.selector.includes(`.wf-rmark[data-mark='${name}']`)).map((r) => r.body).join(' ');

    expect(mark('standout')).toContain('background: CanvasText');
    expect(mark('poor')).toContain('background: CanvasText');
    expect(mark('worth-it')).toContain('border: 3px solid CanvasText');
    expect(mark('maybe')).toContain('border: 1px solid CanvasText');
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
  const DESIGNED = ['quiet', 'name-poor', 'name-maybe', 'name-worth', 'tide-wave', 'tide-off'];
  /** The values golden-labels-plan.md replaces the design's with, [dark, light]. */
  const PLANNED = {
    'mark-maybe': ['#C4883A', '#A06C12'],
    'mark-worth': ['#FF9F40', '#C24E0E'],
    'tint-worth': ['#654628', '#E6CABB'],
    'flip-fill': ['#FFD27A', '#C43E10'],
    'tide-wave-flip': ['#07505F', '#B5E4F3'],
    'tide-off-flip': ['#566676', '#C5CFD8'],
  };
  const NAMES = [...DESIGNED, ...Object.keys(PLANNED)];

  it.each(['dark', 'light'])('carry the design\'s %s values', (theme) => {
    const design = designValues(theme);
    for (const name of DESIGNED) expect(hexToken(`rate-${name}`, theme), name).toBe(design.get(name));
  });

  it.each([['dark', 0], ['light', 1]])('carry the golden plan\'s %s values', (theme, at) => {
    for (const [name, values] of Object.entries(PLANNED)) expect(hexToken(`rate-${name}`, theme), name).toBe(values[at]);
  });

  it('drop the tide edge, which nothing draws any more', () => {
    expect(readCssNoComments()).not.toContain('rate-tide-edge');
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
  /** The see-through plate over one of the heat field's stops: the page at .84. */
  const seeThrough = (score) => composite(page, rampFor(theme).hex(score), 0.84);
  /** Name ink token and its plate (null for the see-through plate). A ruled-out place reads as a rated Poor. */
  const PLATES = {
    poor: ['rate-name-poor', null],
    maybe: ['rate-name-maybe', null],
    'worth it': ['rate-name-worth', 'rate-tint-worth'],
    standout: ['bg', 'rate-flip-fill'],
    'night rated': ['rate-name-maybe', null],
    'not rated': ['rate-name-poor', null],
    outside: ['rate-name-poor', null],
    'worth it, dimmed by a topic': ['rate-name-worth', 'bg'],
  };

  it.each(Object.entries(PLATES))('%s, over every ramp stop', (_, [ink, plate]) => {
    for (const score of [1, 2, 3, 4, 5]) {
      const ground = plate ? token(plate) : seeThrough(score);
      expect(contrast(token(ink), ground), `${ink} over ${score}★`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('a Maybe edge holds 3:1 on its see-through plate, over every ramp stop', () => {
    for (const score of [1, 2, 3, 4, 5]) {
      expect(contrast(token('rate-mark-maybe'), seeThrough(score)), `${score}★`).toBeGreaterThanOrEqual(3);
    }
  });

  it('a Worth it edge holds 3:1 on its tint', () => {
    expect(contrast(token('rate-mark-worth'), token('rate-tint-worth'))).toBeGreaterThanOrEqual(3);
  });

  it('a faded Standout (35% of the gold on the page) reads its name at 4.5:1 and its wave at 3:1', () => {
    const pale = composite(token('rate-flip-fill'), page, 0.35);

    expect(contrast(token('ink'), pale)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(token('ink-2'), pale)).toBeGreaterThanOrEqual(3);
  });

  it('a faded Worth it (15% of its edge colour on the page) reads its name at 4.5:1', () => {
    expect(contrast(token('ink-2'), composite(token('rate-mark-worth'), page, 0.15))).toBeGreaterThanOrEqual(4.5);
  });

  it.each(['rate-tide-wave', 'rate-tide-off'])('%s holds 3:1 on the see-through plate and the Worth it tint', (wave) => {
    for (const score of [1, 2, 3, 4, 5]) {
      expect(contrast(token(wave), seeThrough(score)), `${score}★`).toBeGreaterThanOrEqual(3);
    }
    expect(contrast(token(wave), token('rate-tint-worth'))).toBeGreaterThanOrEqual(3);
  });

  it.each(['rate-tide-wave-flip', 'rate-tide-off-flip'])('%s holds 3:1 on the full gold', (wave) => {
    expect(contrast(token(wave), token('rate-flip-fill'))).toBeGreaterThanOrEqual(3);
  });
});
