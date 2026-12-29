import { describe, it, expect } from 'vitest';
import { flattenRules, readCssNoComments, rulesInMedia, topLevelBlocks } from './cssTestKit.js';

/**
 * The ruled-out label's styling, asserted against the real stylesheets. jsdom lays nothing out, so what this pins is
 * the MECHANISM: a ruled-out region label takes the ordinary label ink and two lines, and a ruled-out place wears the
 * ordinary Poor label, with no tokens, hatch or swatch of its own (stood-down-is-poor-plan.md §3 C1).
 */

const readCss = () => readCssNoComments();

/** Declarations of the last rule whose selector list holds `selector`, optionally inside a media query. */
function ruleFor(selector, mediaNeedle = null) {
  const scope = mediaNeedle ? rulesInMedia(readCss(), mediaNeedle) : flattenRules(readCss());
  const hits = scope.filter((b) => b.selector.split(',').map((s) => s.trim()).includes(selector));
  return hits.length ? hits.at(-1).body : null;
}

describe('the stand-down label (big-seas plan F3)', () => {
  it('is the prototype\'s .sdl: the text shadow, 1.2 line height, 2px gap, an 8.5px cause line', () => {
    const label = ruleFor('.wf-maplab-region.wf-maplab-standdown');
    expect(label).toContain('text-shadow: 0 1px 3px color-mix(in srgb, var(--color-halo) 95%, transparent), 0 0 9px color-mix(in srgb, var(--color-halo) 85%, transparent)');
    expect(label).toMatch(/line-height:\s*1\.2/);
    expect(label).toMatch(/gap:\s*2px/);
    expect(ruleFor('.wf-maplab-standdown-cause')).toMatch(/font-size:\s*10px/);
  });

  it('phone: the 90px clip releases the box and truncates only the NAME, never the cause line', () => {
    const box = ruleFor(".wf-maplab-standdown[data-tiny='true']");
    expect(box).toMatch(/max-width:\s*none/);
    expect(box).toMatch(/overflow:\s*visible/);
    const name = ruleFor(".wf-maplab-standdown[data-tiny='true'] .wf-maplab-standdown-name");
    expect(name).toMatch(/max-width:\s*90px/);
    expect(name).toMatch(/overflow:\s*hidden/);
    expect(name).toMatch(/text-overflow:\s*ellipsis/);
    expect(name).toMatch(/display:\s*block/);
  });

  it('the release comes after the generic tiny clip, at the same specificity, so it wins', () => {
    const css = readCss();
    expect(css.indexOf(".wf-maplab-standdown[data-tiny='true'] {"))
      .toBeGreaterThan(css.indexOf(".wf-maplab-region[data-tiny='true'] {"));
  });
});

describe('the ruled-out place label (stood-down-is-poor-plan.md)', () => {
  it('has no stand-down tokens, hatch swatch or data-mark of its own', () => {
    const css = readCss();
    expect(css).not.toMatch(/--color-standdown|wf-legend-swatch-standdown|data-mark='stood'/);
    expect(ruleFor('.wf-maplab-stood-w')).not.toMatch(/color:/);
  });

  it('never quietens the label with opacity (opacity is how the map DIMS a chip)', () => {
    const rules = topLevelBlocks(readCss()).filter((b) => b.selector.includes('wf-maplab-stood'));
    expect(rules.length).toBeGreaterThan(0);
    for (const rule of rules) expect(rule.body).not.toMatch(/opacity/);
  });

  it('the phone\'s tiny frame clips the name to 9em (90px at a 16px root) with an ellipsis', () => {
    const tiny = ruleFor('.wf-maplab-stood[data-tiny=\'true\'] .wf-maplab-chip-n');
    expect(tiny).toContain('max-width: 9em');
    expect(tiny).toContain('text-overflow: ellipsis');
  });
});
