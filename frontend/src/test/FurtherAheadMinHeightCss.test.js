/**
 * Further ahead is never shorter than the screen it is scrolled to the top of. jsdom has no layout, so the rule is read from
 * `index.css` (the device `RatedBadgeCss.test.js` uses). The seeded E2E almanac holds fewer rows on some dates, and a short
 * section left the page too short for the "Further ahead" jump to rest the heading at the top (the smoke failed from
 * 2026-12-05): the min-height is what makes that independent of the feed's length.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const css = readFileSync(resolve(process.cwd(), 'src/index.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

const ruleBodies = css.match(/\.wf-sec\.wf-further-ahead\s*\{[^}]*\}/g) ?? [];

describe('.wf-sec.wf-further-ahead min-height', () => {
  it('has a viewport-tall floor that subtracts the same offset the jump scrolls to', () => {
    const minHeights = ruleBodies.flatMap((rule) => [...rule.matchAll(/min-height\s*:\s*([^;}]+)/g)].map((m) => m[1].trim()));
    expect(minHeights).toContain('calc(100vh - var(--safe-v) - var(--wf-ahead-top, 0px))');
    expect(minHeights.at(-1)).toBe('calc(100dvh - var(--safe-v) - var(--wf-ahead-top, 0px))');
  });

  it('lands the section at the same offset the floor subtracts (scroll-margin-top)', () => {
    const margins = ruleBodies.flatMap((rule) => [...rule.matchAll(/scroll-margin-top\s*:\s*([^;}]+)/g)].map((m) => m[1].trim()));
    expect(margins).toContain('calc(var(--safe-t) + var(--wf-ahead-top, 0px))');
  });
});
