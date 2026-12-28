/**
 * night-words-plan.md N2: a night's mark is coloured by its own kind's ramp, and every mark has a fill or a rim at 3:1
 * or better on the surfaces it is drawn on. The aurora ramp's pale end is near-white, so on the light theme the rim is
 * what carries the shape.
 */
import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import VerdictMark from '../components/map/VerdictMark.jsx';
import { rampForKind } from '../utils/kindRamp.js';
import { RAMPS } from '../utils/scoreRamp.js';
import { AURORA_RAMP } from '../utils/auroraRamp.js';
import { contrast } from './colourContrast.js';
import { hexToken } from './themeCss.js';
import { readCssNoComments } from './cssTestKit.js';

const css = readCssNoComments();
const THEMES = ['dark', 'light'];
const KINDS = ['SUNSET', 'ASTRO', 'AURORA'];
const RATINGS = [1, 2, 3, 4, 5];
const GROUNDS = ['surface', 'chip'];

/** The declarations of the rule whose selector list is exactly {@code selector}. */
function declarations(selector) {
  const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .filter((m) => m[1].split(',').map((s) => s.trim()).includes(selector));
  return rules.map((m) => m[2]).join(';');
}

describe('rampForKind', () => {
  it.each(THEMES)('gives an aurora night its own ramp and every other window the %s score ramp', (theme) => {
    expect(rampForKind('AURORA', theme)).toBe(AURORA_RAMP);
    ['SUNRISE', 'SUNSET', 'ASTRO', undefined].forEach((kind) => expect(rampForKind(kind, theme)).toBe(RAMPS[theme]));
  });
});

describe('a mark’s rim', () => {
  it('is the mark-rim token on every solid shape and under the half disc, and the muted ink on Poor', () => {
    expect(declarations('.wf-rmark-solid')).toContain('stroke: var(--color-mark-rim)');
    expect(declarations('.wf-rmark-under')).toContain('stroke: var(--color-mark-rim)');
    expect(declarations(".wf-rmark[data-mark='poor'] .wf-rmark-solid")).toContain('stroke: var(--color-ink-2)');
  });

  it.each(RATINGS)('is drawn on the shape of a %s', (rating) => {
    const { container } = render(<VerdictMark rating={rating} color="#123456" eventType="AURORA" />);

    expect(container.querySelector('.wf-rmark-solid, .wf-rmark-under')).not.toBeNull();
  });
});

describe.each(THEMES)('every mark clears 3:1 by fill or rim (%s)', (theme) => {
  it.each(KINDS)('%s', (kind) => {
    RATINGS.forEach((rating) => {
      const fill = rampForKind(kind, theme).hex(rating);
      const rim = hexToken(rating < 3 ? 'ink-2' : 'mark-rim', theme);
      GROUNDS.forEach((ground) => {
        const under = hexToken(ground, theme);
        expect(Math.max(contrast(fill, under), contrast(rim, under)), `${kind} ${rating} on ${ground}`)
          .toBeGreaterThanOrEqual(3);
      });
    });
  });
});

describe('the aurora ramp’s pale end', () => {
  it('does not show on the light theme by its fill alone, which is why the rim is held', () => {
    GROUNDS.forEach((ground) => {
      expect(contrast(AURORA_RAMP.hex(5), hexToken(ground, 'light'))).toBeLessThan(3);
    });
  });
});
