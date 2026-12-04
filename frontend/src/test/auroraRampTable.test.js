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
  it('holds the five stops, lowest score first, with the contrast-safe teal at three', () => {
    expect(AURORA_STOPS).toEqual([
      [1, [56, 66, 98]],
      [2, [44, 84, 112]],
      [3, [31, 127, 120]],
      [4, [58, 200, 132]],
      [5, [118, 255, 160]],
    ]);
  });

  it('asks the kernel for the glow colour from 3.4 at strength 150', () => {
    expect(AURORA_BLOOM).toEqual({ rgb: [120, 255, 170], from: 3.4, a: 150 });
  });

  it('hands consumers one object: rgb for the canvas, hex for markers, the gradient for the key', () => {
    expect(Object.keys(AURORA_RAMP)).toEqual(['rgb', 'hex', 'gradientCss']);
    expect(AURORA_RAMP.rgb(3)).toEqual([31, 127, 120]);
    expect(AURORA_RAMP.hex(3)).toBe('#1F7F78');
    expect(AURORA_RAMP.gradientCss()).toBe('linear-gradient(90deg,#384262,#2C5470 25%,#1F7F78 50%,#3AC884 75%,#76FFA0)');
  });

  it('draws a score between two stops as the blend of them, in each of the four spans', () => {
    expect(auroraRampRgb(1.5)).toEqual([50, 75, 105]);
    expect(auroraRampRgb(2.5)).toEqual([38, 106, 116]);
    expect(auroraRampRgb(3.5)).toEqual([45, 164, 126]);
    expect(auroraRampRgb(4.5)).toEqual([88, 228, 146]);
    expect(auroraRampRgb(4.25)).toEqual([73, 214, 139]);
  });

  it('spells the ends of the ramp as upper-case hex', () => {
    expect(auroraRampHex(1)).toBe('#384262');
    expect(auroraRampHex(5)).toBe('#76FFA0');
  });
});
