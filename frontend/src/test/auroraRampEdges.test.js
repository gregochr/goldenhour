import { describe, it, expect } from 'vitest';
import { auroraRampRgb } from '../utils/auroraRamp.js';

describe('auroraRamp edges', () => {
  it.each([
    [1, [58, 70, 112]],
    [2, [36, 94, 128]],
    [3, [20, 150, 138]],
    [4, [35, 227, 178]],
    [5, [194, 255, 236]],
  ])('hits stop %s exactly', (score, rgb) => {
    expect(auroraRampRgb(score)).toEqual(rgb);
  });

  it('interpolates halfway between each pair of stops', () => {
    expect(auroraRampRgb(1.5)).toEqual([47, 82, 120]);
    expect(auroraRampRgb(2.5)).toEqual([28, 122, 133]);
    expect(auroraRampRgb(3.5)).toEqual([28, 189, 158]);
    expect(auroraRampRgb(4.5)).toEqual([115, 241, 207]);
  });

  it('clamps outside the range and reads a non-finite score as the bottom stop', () => {
    expect(auroraRampRgb(0)).toEqual([58, 70, 112]);
    expect(auroraRampRgb(9)).toEqual([194, 255, 236]);
    expect(auroraRampRgb(NaN)).toEqual([58, 70, 112]);
    expect(auroraRampRgb(Infinity)).toEqual([58, 70, 112]);
  });
});
