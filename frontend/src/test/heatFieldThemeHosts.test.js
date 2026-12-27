import { describe, it, expect } from 'vitest';
import * as kernel from '../utils/heatFieldKernel.js';
import { rampFor } from '../utils/scoreRamp.js';

/**
 * Fell F4a: the heat kernel has no default ramp and no default bloom colour. A host that forgot the theme's must fail
 * loudly rather than paint dark on a light surface. These call the REAL kernel (the other heat tests go through
 * `heatHost.js`, which supplies the dark theme).
 */
const PTS = [{ lat: 55, lng: -2, rating: 4 }];

describe('the heat kernel refuses a host that did not pass the theme', () => {
  it('throws a TypeError naming opts.ramp when no ramp function is given', () => {
    expect(() => kernel.field(PTS, 10, 10, {})).toThrow(TypeError);
    expect(() => kernel.field(PTS, 10, 10, {})).toThrow('field: opts.ramp is required (rampFor(theme).rgb)');
    expect(() => kernel.field(PTS, 10, 10, { ramp: 'not a function' })).toThrow(TypeError);
  });

  it('throws a TypeError naming opts.bloomRGB when a bloom is asked for without its colour', () => {
    const ramp = rampFor('dark').rgb;
    expect(() => kernel.field(PTS, 10, 10, { ramp, bloom: 1 })).toThrow(TypeError);
    expect(() => kernel.field(PTS, 10, 10, { ramp, bloom: 1 }))
      .toThrow('field: opts.bloomRGB is required with opts.bloom');
  });
});
