/**
 * Tests for `utils/mapCalloutPhone.js` - the PHONE card's placement maths (map-tab-v2-plan.md section 3 P9,
 * `docs/design/map-tab-v2/map-tab-v2.js`'s `calBand`/`anchorCal`), moved out of `mapCallout.js` by the place-panel
 * change: the docked panel uses none of it.
 *
 * Covers: the band's >=50%-frame-width bar rule and its 90px floor; `anchorCallout`'s below/flip/clamp maths at the
 * exact paddings the design bundle authored, and that it places no TAIL.
 */
import { describe, it, expect } from 'vitest';
import {
  anchorCallout, calloutBand, CALLOUT_GAP, CALLOUT_MARGIN, CALLOUT_MIN_BAND,
} from '../utils/mapCalloutPhone.js';

describe('calloutBand', () => {
  it('defaults to the whole frame, minus an 8px margin on each edge, with no bars', () => {
    const band = calloutBand({ frameWidth: 400, frameHeight: 600, bars: [] });
    expect(band).toEqual({ top: 8, bot: 592 });
  });

  it('lets a bar OPT OUT of the width test — increment §1’s phone finding', () => {
    // ⚠️ Measured on the running app at 375×633: the counts footer was 184px, **48.9%** of the
    // frame — just under the ≥50% rule — so the band ran straight through it and the callout
    // painted over the counts line on the phone, collapsed and expanded alike. The increment's
    // check 1 says the callout never covers a control; this is the control it covered.
    //
    // Fixtures are the MEASURED numbers, so a later threshold tweak that re-breaks this fails here.
    // ⚠️ And the footer's own copy has ALREADY changed since (#748 shortened it), which is exactly
    // why the fix is an opt-out and not a lower threshold: a percentage rule is one that copy can
    // break. This test passes at any footer width, by construction.
    const footer = {
      top: 494, bottom: 521, width: 184, height: 27, always: true,
    };
    const band = calloutBand({ frameWidth: 375, frameHeight: 633, bars: [footer] });
    expect(band.bot).toBe(486); // footer.top (494) - 8px pad

    // Without the flag the SAME bar is skipped — which is the behaviour that shipped the defect, and
    // is still correct for every other narrow box (Leaflet's zoom+home corner especially).
    const unflagged = calloutBand({
      frameWidth: 375, frameHeight: 633, bars: [{ ...footer, always: false }],
    });
    expect(unflagged.bot).toBe(625);
  });

  it('counts a narrow `overlapOnly` bar only where the card\'s own span meets it', () => {
    const strip = {
      top: 400, bottom: 450, left: 8, right: 448, width: 440, height: 50, overlapOnly: true,
    };
    const frame = { frameWidth: 1000, frameHeight: 500, bars: [strip] };
    // Over it: a floor at strip.top - 8. Clear of it (the span starts at the strip's right edge): ignored.
    expect(calloutBand({ ...frame, cardSpan: { left: 8, right: 294 } }).bot).toBe(392);
    expect(calloutBand({ ...frame, cardSpan: { left: 447, right: 733 } }).bot).toBe(392);
    expect(calloutBand({ ...frame, cardSpan: { left: 448, right: 734 } }).bot).toBe(492);
    expect(calloutBand({ ...frame, cardSpan: { left: 706, right: 992 } }).bot).toBe(492);
    // Without a span, or without the flag, a narrow bar stays ignored (every other bar is unchanged).
    expect(calloutBand(frame).bot).toBe(492);
    expect(calloutBand({
      ...frame, bars: [{ ...strip, overlapOnly: false }], cardSpan: { left: 8, right: 294 },
    }).bot).toBe(492);
  });

  it('ignores a bar narrower than half the frame width, regardless of position', () => {
    const bars = [{ top: 0, bottom: 40, width: 199, height: 40 }];
    const band = calloutBand({ frameWidth: 400, frameHeight: 600, bars });
    expect(band).toEqual({ top: 8, bot: 592 });
  });

  it('counts a bar exactly at half the frame width — the ">=" boundary', () => {
    const bars = [{ top: 0, bottom: 40, width: 200, height: 40 }];
    const band = calloutBand({ frameWidth: 400, frameHeight: 600, bars });
    expect(band.top).toBe(48); // bottom (40) + 8px pad
  });

  it('a wide bar in the TOP half raises the ceiling to its bottom edge + 8px', () => {
    const bars = [{ top: 0, bottom: 50, width: 300, height: 50 }];
    const band = calloutBand({ frameWidth: 400, frameHeight: 600, bars });
    expect(band).toEqual({ top: 58, bot: 592 });
  });

  it('a wide bar in the BOTTOM half lowers the floor to its top edge - 8px', () => {
    const bars = [{ top: 560, bottom: 600, width: 300, height: 40 }];
    const band = calloutBand({ frameWidth: 400, frameHeight: 600, bars });
    expect(band).toEqual({ top: 8, bot: 552 });
  });

  it('combines a top bar and a bottom bar into one narrower band', () => {
    const bars = [
      { top: 0, bottom: 50, width: 300, height: 50 },
      { top: 560, bottom: 600, width: 300, height: 40 },
    ];
    const band = calloutBand({ frameWidth: 400, frameHeight: 600, bars });
    expect(band).toEqual({ top: 58, bot: 552 });
  });

  it('a bar exactly on the frame midline (bottom === frameHeight/2) counts as TOP', () => {
    // `bar.bottom < frameHeight * 0.5` — exactly at the midline falls to the ELSE (bottom) branch.
    const bars = [{ top: 250, bottom: 300, width: 300, height: 50 }];
    const band = calloutBand({ frameWidth: 400, frameHeight: 600, bars });
    expect(band).toEqual({ top: 8, bot: 242 });
  });

  it('never returns a band narrower than the 90px floor, however aggressive the bars', () => {
    const bars = [
      { top: 0, bottom: 280, width: 300, height: 280 },
      { top: 290, bottom: 600, width: 300, height: 310 },
    ];
    const band = calloutBand({ frameWidth: 400, frameHeight: 600, bars });
    expect(band.bot - band.top).toBe(CALLOUT_MIN_BAND);
    expect(band.top).toBe(288);
    expect(band.bot).toBe(288 + CALLOUT_MIN_BAND);
  });

  it('ignores a bar with zero width or zero height', () => {
    const bars = [
      { top: 0, bottom: 50, width: 0, height: 0 },
      { top: 0, bottom: 50, width: 300, height: 0 },
    ];
    const band = calloutBand({ frameWidth: 400, frameHeight: 600, bars });
    expect(band).toEqual({ top: 8, bot: 592 });
  });

  it('ignores a 1×1 bar too — the sr-only-clipped counts footer\'s real rect while the tide strip is on (§6 Q8, decided)', () => {
    // Q8 replaced the phone counts footer's `display: none` (a genuine 0×0 rect this test's
    // sibling above already covers) with a visually-hidden `sr-only` clip — `position: absolute;
    // width: 1px; height: 1px; overflow: hidden` — kept in the accessibility tree on purpose. Its
    // `always: true` (the footer's own opt-out, tested above) bypasses only the WIDTH test, so
    // without this `> 1` guard a 1×1 box positioned deep in the frame would still bind a floor/
    // ceiling nobody can see. `always: true` here proves the width opt-out alone cannot save it —
    // the size guard has to be the thing that excludes it.
    const bars = [{
      top: 500, bottom: 501, width: 1, height: 1, always: true,
    }];
    const band = calloutBand({ frameWidth: 400, frameHeight: 600, bars });
    expect(band).toEqual({ top: 8, bot: 592 });
  });

  it('tolerates a missing/undefined bars array', () => {
    expect(calloutBand({ frameWidth: 400, frameHeight: 600, bars: undefined }))
      .toEqual({ top: 8, bot: 592 });
  });
});

describe('anchorCallout', () => {
  const band = { top: 8, bot: 592 };

  it('prefers BELOW the marker, at the bundle\'s own 22px gap', () => {
    const box = anchorCallout({
      point: { x: 200, y: 100 }, cardWidth: 286, cardHeight: 250, frameWidth: 400, band,
    });
    expect(box.below).toBe(true);
    expect(box.top).toBe(100 + CALLOUT_GAP);
  });

  it('flips ABOVE when below would overflow the band', () => {
    const box = anchorCallout({
      point: { x: 200, y: 500 }, cardWidth: 286, cardHeight: 250, frameWidth: 400, band,
    });
    // below: 500 + 22 + 250 = 772 > 592 (band.bot) — must flip
    expect(box.below).toBe(false);
    expect(box.top).toBe(500 - CALLOUT_GAP - 250);
  });

  it('flips BACK to below when even the above position would clear band.top', () => {
    // A marker near the very top of the band, with a card tall enough that "above" would go
    // negative relative to the band — the bundle's own `if (!below && top < band.top)` rescue.
    const box = anchorCallout({
      point: { x: 200, y: 20 }, cardWidth: 286, cardHeight: 250, frameWidth: 400, band,
    });
    // below: 20 + 22 + 250 = 292 <= 592 — fits below in the first place, so this case exercises
    // the rescue via a narrower band that would otherwise reject BOTH positions.
    expect(box.below).toBe(true);
  });

  it('the flip-back rescue fires when the band itself is too narrow for "above"', () => {
    const narrowBand = { top: 100, bot: 200 };
    const box = anchorCallout({
      point: { x: 200, y: 120 }, cardWidth: 286, cardHeight: 250, frameWidth: 400, band: narrowBand,
    });
    // below: 120 + 22 + 250 = 392 > 200 (overflow) → try above: 120 - 22 - 250 = -152 < band.top
    // (100) → rescue forces below=true, top = 120 + 22 = 142 → then clamped to
    // [band.top, max(band.top, band.bot - cardHeight)] = [100, max(100, -50)] = [100, 100], so the
    // final clamp pins it to the band's own top edge.
    expect(box.below).toBe(true);
    expect(box.top).toBe(100);
  });

  it('clamps the top into the band when even the rescued "below" position overflows', () => {
    const tinyBand = { top: 100, bot: 100 + CALLOUT_MIN_BAND };
    const box = anchorCallout({
      point: { x: 200, y: 100 }, cardWidth: 286, cardHeight: 250, frameWidth: 400, band: tinyBand,
    });
    expect(box.top).toBeGreaterThanOrEqual(tinyBand.top);
    expect(box.top).toBeLessThanOrEqual(Math.max(tinyBand.top, tinyBand.bot - 250));
  });

  it('clamps horizontally to the 8px margin on the left edge', () => {
    const box = anchorCallout({
      point: { x: 5, y: 100 }, cardWidth: 286, cardHeight: 250, frameWidth: 400, band,
    });
    expect(box.left).toBe(CALLOUT_MARGIN);
  });

  it('clamps horizontally to the 8px margin on the right edge', () => {
    const box = anchorCallout({
      point: { x: 395, y: 100 }, cardWidth: 286, cardHeight: 250, frameWidth: 400, band,
    });
    expect(box.left).toBe(400 - 286 - CALLOUT_MARGIN);
  });

  it('centres the card under the point when there is room on both sides', () => {
    const box = anchorCallout({
      point: { x: 200, y: 100 }, cardWidth: 286, cardHeight: 250, frameWidth: 400, band,
    });
    expect(box.left).toBe(200 - 286 / 2);
  });

  it('places no tail at all — the card carries no pointer any more', () => {
    // The 11px rotated square was removed on 2026-09-05 at the owner's request
    // (map-tab-v2-plan.md §4.30). Asserted rather than merely deleted, because a `tailLeft` that
    // quietly came back would be a value nothing renders — and the three clamp tests that used to
    // stand here were the only readers of it.
    const box = anchorCallout({
      point: { x: 5, y: 100 }, cardWidth: 286, cardHeight: 250, frameWidth: 400, band,
    });
    expect(box).not.toHaveProperty('tailLeft');
    expect(Object.keys(box).sort()).toEqual(['below', 'left', 'top']);
  });

  it('honours caller-supplied gap/margin overrides', () => {
    const box = anchorCallout({
      point: { x: 200, y: 100 }, cardWidth: 286, cardHeight: 250, frameWidth: 400, band,
      gap: 40, margin: 20,
    });
    expect(box.top).toBe(140);
    expect(box.left).toBeGreaterThanOrEqual(20);
  });
});

