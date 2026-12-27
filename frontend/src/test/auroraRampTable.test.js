import { describe, it, expect, beforeEach, vi } from 'vitest';

// Loaded afresh in each test so the module-level stop table, bloom and ramp object are evaluated during a test.
let AURORA_STOPS;
let AURORA_BLOOM;
let AURORA_RAMP;
let auroraRampRgb;
let auroraRampHex;

beforeEach(async () => {
  vi.resetModules();
  ({ AURORA_STOPS, AURORA_BLOOM, AURORA_RAMP, auroraRampRgb, auroraRampHex } = await import('../utils/auroraRamp.js'));
});

describe('auroraRamp — the stops and the bloom', () => {
  it('holds the five stops, lowest score first, brightened for Fell F4c', () => {
    expect(AURORA_STOPS).toEqual([
      [1, [58, 70, 112]],
      [2, [36, 94, 128]],
      [3, [20, 150, 138]],
      [4, [35, 227, 178]],
      [5, [194, 255, 236]],
    ]);
  });

  it('asks the kernel for the mint glow from 4 at strength 153, in two passes', () => {
    expect(AURORA_BLOOM).toEqual({
      rgb: [60, 240, 190], from: 4, a: 153, passes: [{ blur: 30, alpha: 1 }, { blur: 6, alpha: 0.35 }],
    });
  });

  it('hands consumers one object: rgb for the canvas, hex for markers, the gradient for the key', () => {
    expect(Object.keys(AURORA_RAMP)).toEqual(['rgb', 'hex', 'gradientCss']);
    expect(AURORA_RAMP.rgb(3)).toEqual([20, 150, 138]);
    expect(AURORA_RAMP.hex(3)).toBe('#14968A');
    expect(AURORA_RAMP.gradientCss()).toBe('linear-gradient(90deg,#3A4670,#245E80 25%,#14968A 50%,#23E3B2 75%,#C2FFEC)');
  });

  it('draws a score between two stops as the blend of them, in each of the four spans', () => {
    expect(auroraRampRgb(1.5)).toEqual([47, 82, 120]);
    expect(auroraRampRgb(2.5)).toEqual([28, 122, 133]);
    expect(auroraRampRgb(3.5)).toEqual([28, 189, 158]);
    expect(auroraRampRgb(4.5)).toEqual([115, 241, 207]);
    expect(auroraRampRgb(4.25)).toEqual([75, 234, 193]);
  });

  it('spells the ends of the ramp as upper-case hex', () => {
    expect(auroraRampHex(1)).toBe('#3A4670');
    expect(auroraRampHex(5)).toBe('#C2FFEC');
  });
});
