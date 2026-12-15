/**
 * The pure steps behind `MapTideStrip.jsx` (`components/map/mapTideStripModel.js`): each one with the exact
 * value it returns, one case per branch. Expected values are worked by hand from the design's own mapping
 * (`TY(l) = (26 - 20l) / 32 * 100`), never from the implementation.
 */
import { describe, it, expect } from 'vitest';
import {
  TY, yForAt, clampPct, hasTideCurve, headerMeta, resolveStripProps, stripIsDrawn, teaserIsShown,
  lockedAriaLabel, tideBands, curvePaths, hasNightPositions, isDotPlaceable, nightGeometry,
  sunLabelLeft, extremeLeft, dotPosition, dotLabelPosition, TIDE_KICKER_TEXT,
} from '../components/map/mapTideStripModel.js';

describe('TY and yForAt', () => {
  it('maps HIGH, MID and LOW to the design percentages', () => {
    expect(TY(1)).toBe(18.75);
    expect(TY(0.5)).toBe(50);
    expect(TY(0)).toBe(81.25);
  });

  it('gives the raw SVG y on the 32-high viewBox', () => {
    expect(yForAt(0, 32)).toBe(26);
    expect(yForAt(1, 32)).toBe(6);
  });

  it('scales the same proportion to the tall 92-high viewBox', () => {
    expect(yForAt(0, 92)).toBe(74.75);
    expect(yForAt(1, 92)).toBe(17.25);
  });
});

describe('clampPct', () => {
  it('returns a value inside the range unchanged', () => {
    expect(clampPct(50, 5, 95)).toBe(50);
  });

  it('raises a value below the low bound to it', () => {
    expect(clampPct(2, 5, 95)).toBe(5);
  });

  it('lowers a value above the high bound to it', () => {
    expect(clampPct(99, 5, 95)).toBe(95);
  });
});

describe('hasTideCurve', () => {
  it('is true for two points', () => {
    expect(hasTideCurve({ curve: [0, 1] })).toBe(true);
  });

  it('is false for one point', () => {
    expect(hasTideCurve({ curve: [0] })).toBe(false);
  });

  it('is false for a curve that is not an array', () => {
    expect(hasTideCurve({ curve: 'ab' })).toBe(false);
  });

  it('is false for a missing tide', () => {
    expect(hasTideCurve(null)).toBe(false);
  });
});

describe('headerMeta', () => {
  it('joins height, anomaly and the measuring location with middots', () => {
    expect(headerMeta({
      heightAtWindow: '2.6 m', rangeAnomaly: 'about average', locationName: 'Bamburgh Castle',
    })).toBe('2.6 m · about average · measured at Bamburgh Castle');
  });

  it('skips an absent anomaly', () => {
    expect(headerMeta({ heightAtWindow: '2.6 m', locationName: 'Bamburgh Castle' }))
      .toBe('2.6 m · measured at Bamburgh Castle');
  });

  it('is the attribution alone when no height is served', () => {
    expect(headerMeta({ locationName: 'Bamburgh Castle' })).toBe('measured at Bamburgh Castle');
  });

  it('is empty for no tide', () => {
    expect(headerMeta(undefined)).toBe('');
  });
});

describe('TIDE_KICKER_TEXT', () => {
  it('is the desktop kicker wording', () => {
    expect(TIDE_KICKER_TEXT).toBe('Tide at this light');
  });
});

describe('resolveStripProps', () => {
  it('fills every default for an empty props object', () => {
    expect(resolveStripProps({})).toStrictEqual({
      model: null,
      tide: null,
      activeRow: null,
      sunriseTime: null,
      sunsetTime: null,
      collapsed: false,
      onToggleCollapse: undefined,
      onSelectEv: undefined,
      mapPaneRef: null,
      onHeightChange: undefined,
      locked: false,
      onOpenUpsell: undefined,
      upsellOpen: false,
      upsellId: undefined,
      onTeaserGone: undefined,
    });
  });

  it('keeps a null that was passed, as a destructured default would', () => {
    expect(resolveStripProps({ model: null, collapsed: null, locked: null }))
      .toMatchObject({ model: null, collapsed: null, locked: null });
  });

  it('replaces an explicit undefined with the default', () => {
    expect(resolveStripProps({ collapsed: undefined, sunriseTime: undefined }))
      .toMatchObject({ collapsed: false, sunriseTime: null });
  });

  it('keeps a falsy value that is not undefined', () => {
    expect(resolveStripProps({ upsellOpen: false, sunsetTime: '' }))
      .toMatchObject({ upsellOpen: false, sunsetTime: '' });
  });

  it('passes a served value through', () => {
    const tide = { state: 'HIGH' };
    expect(resolveStripProps({ tide, locked: true, upsellId: 'u1' }))
      .toMatchObject({ tide, locked: true, upsellId: 'u1' });
  });

  it('drops a prop the strip does not take', () => {
    expect(resolveStripProps({ stray: 1 })).not.toHaveProperty('stray');
  });
});

describe('stripIsDrawn', () => {
  it('is true for a visible model and a tide', () => {
    expect(stripIsDrawn({ visible: true }, { state: 'MID' })).toBe(true);
  });

  it('is false when the model is not visible', () => {
    expect(stripIsDrawn({ visible: false }, { state: 'MID' })).toBe(false);
  });

  it('is false with no model', () => {
    expect(stripIsDrawn(null, { state: 'MID' })).toBe(false);
  });

  it('is false with no tide', () => {
    expect(stripIsDrawn({ visible: true }, null)).toBe(false);
  });
});

describe('teaserIsShown', () => {
  it('is true when locked, visible and a tide is served', () => {
    expect(teaserIsShown(true, { visible: true }, { state: 'MID' })).toBe(true);
  });

  it('is false when not locked', () => {
    expect(teaserIsShown(false, { visible: true }, { state: 'MID' })).toBe(false);
  });

  it('is false when the model is not visible', () => {
    expect(teaserIsShown(true, { visible: false }, { state: 'MID' })).toBe(false);
  });

  it('is false with no tide', () => {
    expect(teaserIsShown(true, { visible: true }, null)).toBe(false);
  });

  it('is false with no model', () => {
    expect(teaserIsShown(true, undefined, { state: 'MID' })).toBe(false);
  });
});

describe('lockedAriaLabel', () => {
  it('names the state phrase and the Pro gate', () => {
    expect(lockedAriaLabel({ state: 'MID', direction: 'RISING' }))
      .toBe('Tide at this light: mid tide, rising. Pro');
  });
});

describe('tideBands', () => {
  it('lists HIGH, MID, LOW with their tops and marks only the served state', () => {
    expect(tideBands({ state: 'MID' })).toStrictEqual([
      { band: 'HIGH', label: 'HIGH', hit: 'false', top: '18.75%' },
      { band: 'MID', label: 'MID', hit: 'true', top: '50%' },
      { band: 'LOW', label: 'LOW', hit: 'false', top: '81.25%' },
    ]);
  });

  it('marks HIGH when the state is HIGH', () => {
    expect(tideBands({ state: 'HIGH' }).map((b) => b.hit)).toStrictEqual(['true', 'false', 'false']);
  });

  it('marks LOW when the state is LOW', () => {
    expect(tideBands({ state: 'LOW' }).map((b) => b.hit)).toStrictEqual(['false', 'false', 'true']);
  });

  it('marks none for an unknown state or no tide', () => {
    expect(tideBands({ state: 'SLACK' }).map((b) => b.hit)).toStrictEqual(['false', 'false', 'false']);
    expect(tideBands(null).map((b) => b.hit)).toStrictEqual(['false', 'false', 'false']);
  });
});

describe('curvePaths', () => {
  it('draws the line and the closed area on the 32-high viewBox', () => {
    expect(curvePaths([0, 0.5, 1], 32)).toStrictEqual({
      path: 'M0.0 26.00 L500.0 16.00 L1000.0 6.00',
      areaPath: 'M0.0 26.00 L500.0 16.00 L1000.0 6.00 L1000 32 L0 32 Z',
    });
  });

  it('scales y and the area floor on the tall viewBox', () => {
    expect(curvePaths([0, 0.5, 1], 92)).toStrictEqual({
      path: 'M0.0 74.75 L500.0 46.00 L1000.0 17.25',
      areaPath: 'M0.0 74.75 L500.0 46.00 L1000.0 17.25 L1000 92 L0 92 Z',
    });
  });

  it('spaces x evenly across the samples, to one decimal', () => {
    expect(curvePaths([0, 0, 0, 0], 32).path)
      .toBe('M0.0 26.00 L333.3 26.00 L666.7 26.00 L1000.0 26.00');
  });

  it('is empty for one sample', () => {
    expect(curvePaths([0.5], 32)).toStrictEqual({ path: '', areaPath: '' });
  });

  it('is empty for no samples', () => {
    expect(curvePaths([], 32)).toStrictEqual({ path: '', areaPath: '' });
  });
});

describe('hasNightPositions', () => {
  it('is true when both positions are served', () => {
    expect(hasNightPositions({ sunrisePosition: 0.2, sunsetPosition: 0.7 })).toBe(true);
  });

  it('counts a position of zero as served', () => {
    expect(hasNightPositions({ sunrisePosition: 0, sunsetPosition: 0.7 })).toBe(true);
  });

  it('is false without a sunrise position', () => {
    expect(hasNightPositions({ sunrisePosition: null, sunsetPosition: 0.7 })).toBe(false);
  });

  it('is false without a sunset position', () => {
    expect(hasNightPositions({ sunrisePosition: 0.2 })).toBe(false);
  });

  it('is false without a tide', () => {
    expect(hasNightPositions(undefined)).toBe(false);
  });
});

describe('isDotPlaceable', () => {
  it('is true for a finite position and level', () => {
    expect(isDotPlaceable({ windowPosition: 0.3, windowLevel: 0 })).toBe(true);
  });

  it('is false for a missing level', () => {
    expect(isDotPlaceable({ windowPosition: 0.3 })).toBe(false);
  });

  it('is false for a missing position', () => {
    expect(isDotPlaceable({ windowLevel: 0.3 })).toBe(false);
  });

  it('is false for a position that is not finite', () => {
    expect(isDotPlaceable({ windowPosition: Infinity, windowLevel: 0.3 })).toBe(false);
  });

  it('is false for a numeric string', () => {
    expect(isDotPlaceable({ windowPosition: '0.3', windowLevel: 0.3 })).toBe(false);
  });

  it('is false without a tide', () => {
    expect(isDotPlaceable(null)).toBe(false);
  });
});

describe('nightGeometry', () => {
  it('gives the sunrise and sunset x and the width after sunset, to one decimal', () => {
    expect(nightGeometry({ sunrisePosition: 0.2, sunsetPosition: 0.7 })).toStrictEqual({
      riseX: '200.0',
      setX: '700.0',
      afterSetWidth: '300.0',
    });
  });

  it('rounds a long fraction to one decimal', () => {
    expect(nightGeometry({ sunrisePosition: 0.1234, sunsetPosition: 0.9876 })).toStrictEqual({
      riseX: '123.4',
      setX: '987.6',
      afterSetWidth: '12.4',
    });
  });
});

describe('overlay positions', () => {
  it('states a sun label as a percentage of the width', () => {
    expect(sunLabelLeft(0.25)).toBe('25%');
  });

  it('keeps an extreme label inside 5 to 95 percent', () => {
    expect(extremeLeft(0.02)).toBe('5%');
    expect(extremeLeft(0.5)).toBe('50%');
    expect(extremeLeft(0.99)).toBe('95%');
  });

  it('places the light dot by its served position and level', () => {
    expect(dotPosition({ windowPosition: 0.5, windowLevel: 0 })).toStrictEqual({ left: '50%', top: '81.25%' });
  });

  it('keeps the dot label inside 9 to 91 percent at the same height', () => {
    expect(dotLabelPosition({ windowPosition: 0.02, windowLevel: 1 })).toStrictEqual({ left: '9%', top: '18.75%' });
    expect(dotLabelPosition({ windowPosition: 0.5, windowLevel: 0.5 })).toStrictEqual({ left: '50%', top: '50%' });
    expect(dotLabelPosition({ windowPosition: 0.99, windowLevel: 0 })).toStrictEqual({ left: '91%', top: '81.25%' });
  });
});
