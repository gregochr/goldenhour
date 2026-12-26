import { describe, it, expect } from 'vitest';
import { declaredIn, firstRuleBody, readCssNoComments } from './cssTestKit.js';

/**
 * `index.css` — which of the callout's headline lines may wrap (review C4).
 *
 * <p>The card and its verdict row are fixed px; text enlarged on its own (a minimum font size, or
 * Firefox's Zoom Text Only) is not. "Couldn’t load — trying again" at `white-space: nowrap` overran
 * the phone card's 220px row from about 111% and was clipped behind the body's horizontal scroll.
 * The unscored lines carry no pill fill, so they may wrap; the rated pill must not. jsdom lays
 * nothing out, so the rules themselves are asserted against the REAL stylesheet, comments stripped —
 * `mapPanelInkCascade.test.jsx`'s own method — and what they do to a glyph is the browser's to show.
 */

/** The body of the FIRST rule whose selector LIST is exactly `selector`, whitespace collapsed. */
const ruleBody = (selector) => firstRuleBody(readCssNoComments().replace(/\s+/g, ' '), selector);

describe('the callout verdict row — which headline lines may wrap', () => {
  it('lets the unscored lines wrap, so enlarged text wraps rather than being clipped', () => {
    expect(declaredIn(ruleBody('.wf-callout-verdict-score.unscored'), 'white-space')).toBe('normal');
  });

  it('keeps the rated pill on one line — a filled capsule broken in two reads as two badges', () => {
    expect(declaredIn(ruleBody('.wf-callout-verdict-score'), 'white-space')).toBe('nowrap');
  });
});
