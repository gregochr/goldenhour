import { describe, it, expect } from 'vitest';
import { readCssNoComments } from './cssTestKit.js';

/**
 * A ruled-out place wears the ordinary Poor label and a wholly ruled-out region the ordinary region label
 * (stood-down-is-poor-plan.md §3 C2), so the stylesheets hold no stand-down label, token, hatch or swatch of their own.
 */
describe('the stylesheets after the stand-down labels went', () => {
  it('has no stand-down class, token, hatch swatch or data-mark', () => {
    const css = readCssNoComments();
    expect(css).not.toMatch(/wf-maplab-standdown|wf-maplab-stood/);
    expect(css).not.toMatch(/--color-standdown|wf-legend-swatch-standdown|data-mark='stood'/);
  });
});
