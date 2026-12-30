/**
 * night-words-plan.md N2 over golden-labels-plan.md: an aurora night's marks are the aurora's
 * greens, every other window's the ordinary ones, by one rule that swaps four tokens. Every mark holds 3:1 against its plate or page and every name
 * 4.5:1, in both themes (the night island is the dark values again).
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

vi.mock('../context/FavouritesContext.jsx', () => ({
  useFavourites: () => ({ status: 'ready', isPlaceStarred: () => false }),
}));

import VerdictMark from '../components/shared/VerdictMark.jsx';
import { LocationChip } from '../components/map/MapLabelChips.jsx';
import { AURORA_STOPS, auroraRampHex } from '../utils/auroraRamp.js';
import { composite, contrast } from './colourContrast.js';
import { hexToken, ISLAND } from './themeCss.js';
import { readCssNoComments } from './cssTestKit.js';

const css = readCssNoComments();
const THEMES = ['dark', 'light'];
/** Each swapped rating token and the aurora token it takes: Standout's plate is the aurora Worth it green. */
const SWAPPED = [
  ['mark-maybe', 'mark-maybe'], ['mark-worth', 'mark-worth'], ['tint-worth', 'tint-worth'], ['flip-fill', 'mark-worth'],
];

describe('the aurora set', () => {
  const rule = /\[data-night='aurora'\]\s*\{([^}]*)\}/g;

  it('is one rule that swaps the four mark tokens and nothing else', () => {
    const rules = [...css.matchAll(rule)];
    expect(rules).toHaveLength(1);
    expect(rules[0][1].split(';').map((d) => d.trim()).filter(Boolean)).toEqual(
      SWAPPED.map(([name, aurora]) => `--color-rate-${name}: var(--color-aurora-${aurora})`),
    );
  });

  it('has its dark values again inside the night island', () => {
    SWAPPED.forEach(([, name]) => expect(ISLAND.get(`aurora-${name}`), name).toBe(hexToken(`aurora-${name}`)));
  });
});

describe('who carries it', () => {
  it.each([['AURORA', 'aurora'], ['ASTRO', null], ['SUNSET', null], [undefined, null]])(
    'a small mark on %s: %s', (eventType, night) => {
      render(<VerdictMark rating={4} eventType={eventType} testId="m" />);
      expect(screen.getByTestId('m').getAttribute('data-night')).toBe(night);
    },
  );

  it.each([['AURORA', 'aurora', 'standout'], ['ASTRO', null, 'worth-it'], ['SUNSET', null, 'standout']])(
    'a label on %s: %s, its 5 drawn %s', (eventType, night, mark) => {
      render(
        <LocationChip
          spot={{ name: 'Bamburgh', id: 1, rating: 5 }} words eventType={eventType}
          rampHex={() => '#123456'} refCallback={() => {}} style={{}}
        />,
      );
      const label = screen.getByTestId('map-label-chip');
      expect(label.getAttribute('data-night')).toBe(night);
      expect(label).toHaveAttribute('data-mark', mark);
      expect(label.querySelector('.wf-maplab-chip-r')).toBeNull();
      // A rated label draws no mark element: its plate and edge say the word.
      expect(label.querySelector('.wf-plabel-mark')).toBeNull();
    },
  );
});

describe.each(THEMES)('contrast (%s)', (theme) => {
  const token = (name) => hexToken(name, theme);
  const page = token('bg');
  // The see-through plate is the page at .84 over the aurora field's stops.
  const plates = [page, ...AURORA_STOPS.map(([score]) => composite(page, auroraRampHex(score), 0.84))];

  it.each(['maybe', 'worth'])('the green %s mark holds 3:1 on every plate, the page, a surface and a chip', (word) => {
    const fill = token(`aurora-mark-${word}`);
    [...plates, token('surface'), token('chip')].forEach((ground) => {
      expect(contrast(fill, ground), `${word} on ${ground}`).toBeGreaterThanOrEqual(3);
    });
  });

  it('a Worth it on its aurora tint: the name at 4.5:1, the edge at 3:1', () => {
    const tint = token('aurora-tint-worth');
    expect(contrast(token('rate-name-worth'), tint)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(token('aurora-mark-worth'), tint)).toBeGreaterThanOrEqual(3);
  });

  it('a Standout\'s name reads at 4.5:1 on the aurora green, full and faded', () => {
    const fill = token('aurora-mark-worth');
    expect(contrast(page, fill)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(token('ink'), composite(fill, page, 0.35))).toBeGreaterThanOrEqual(4.5);
  });

  // A night has no tide cue, so no name is drawn at the tide miss's .72.
  it.each(['rate-name-poor', 'rate-name-maybe'])('%s reads at 4.5:1 over the aurora field', (ink) => {
    AURORA_STOPS.forEach(([score]) => {
      const stop = auroraRampHex(score);
      const ground = composite(page, stop, 0.84);
      expect(contrast(token(ink), ground)).toBeGreaterThanOrEqual(4.5);
    });
  });
});
