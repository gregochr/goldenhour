/**
 * Further ahead is as tall as its content once its feed has settled; only while the feed is pending does it keep a
 * screen-tall floor, so a jump pressed early has room to scroll. jsdom has no layout, so the rule is read from
 * `index.css` (the device `RatedBadgeCss.test.js` uses); `FurtherAheadSection.test.jsx` pins the attribute per status and
 * the E2E smoke measures the heights.
 */
import { describe, it, expect } from 'vitest';
import { readAppCss } from './appCss.js';

const css = readAppCss().replace(/\/\*[\s\S]*?\*\//g, '');

/** Every `selector { body }` rule whose selector list mentions the section's class. */
const rules = [...css.matchAll(/([^{}]*\.wf-further-ahead[^{}]*)\{([^}]*)\}/g)]
  .map(([, selector, body]) => ({ selector: selector.trim(), body }));

const declarations = (body, property) => [...body.matchAll(new RegExp(`(?:^|;)\\s*${property}\\s*:\\s*([^;}]+)`, 'g'))]
  .map((m) => m[1].trim());

describe('.wf-further-ahead height', () => {
  const floored = rules.filter(({ body }) => declarations(body, 'min-height').length > 0);

  it('keeps the viewport-tall floor on the pending section only', () => {
    expect(floored.map(({ selector }) => selector)).toEqual(['.wf-sec.wf-further-ahead[data-pending]']);
    expect(declarations(floored[0].body, 'min-height')).toEqual([
      'calc(100vh - var(--safe-v) - var(--wf-ahead-top, 0px))',
      'calc(100dvh - var(--safe-v) - var(--wf-ahead-top, 0px))',
    ]);
  });

  it('gives the bare section no floor of any kind', () => {
    const bare = rules.filter(({ selector }) => selector === '.wf-sec.wf-further-ahead');
    expect(bare.length).toBeGreaterThan(0);
    bare.forEach(({ body }) => {
      expect(declarations(body, 'min-height')).toEqual([]);
      expect(declarations(body, 'height')).toEqual([]);
    });
  });

  it('lands the section at the same offset the floor subtracts (scroll-margin-top)', () => {
    const margins = rules.filter(({ selector }) => selector === '.wf-sec.wf-further-ahead')
      .flatMap(({ body }) => declarations(body, 'scroll-margin-top'));
    expect(margins).toContain('calc(var(--safe-t) + var(--wf-ahead-top, 0px))');
  });
});
