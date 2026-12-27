import { beforeEach, describe, expect, it, vi } from 'vitest';

// The type, range, bin and buffer tables are built once at import time, so the module is loaded fresh in each test:
// they are only judged by a load that happens while the test runs.
let timing;

beforeEach(async () => {
  vi.resetModules();
  timing = await import('../utils/runsTiming.js');
});

describe('runsTiming tables', () => {
  it('has the timed types in the handoff order, with Other left out', () => {
    expect(timing.TIMING_TYPES).toStrictEqual([
      'OVERNIGHT', 'AFTERNOON', 'EVENING', 'ASK_READY', 'BRIEFING', 'SKY_EVAL',
    ]);
  });

  it('offers the Timing and Cost ranges, and the defaults are among them', () => {
    expect(timing.TIMING_RANGES).toStrictEqual([30, 60, 120]);
    expect(timing.COST_RANGES).toStrictEqual([7, 14, 30, 60, 90, 'all']);
    expect(timing.TIMING_RANGES).toContain(timing.DEFAULT_TIMING_RANGE);
    expect(timing.COST_RANGES).toContain(timing.DEFAULT_COST_RANGE);
  });

  it('steps the histogram up through its bin widths, 3 seconds to an hour, and stops at the largest', () => {
    expect(timing.BIN_WIDTHS).toStrictEqual([3, 6, 15, 30, 60, 120, 300, 600, 900, 1200, 1800, 3600]);
    expect(timing.binWidth(0)).toBe(3);
    expect(timing.binWidth(100)).toBe(6);
    expect(timing.binWidth(1e9)).toBe(3600);
  });

  it('picks a readable duration step from its table, and the last one for a very long axis', () => {
    expect(timing.durationTickStep(100)).toBe(30);
    expect(timing.durationTickStep(3000)).toBe(600);
    expect(timing.durationTickStep(1e9)).toBe(14_400);
  });

  it('offers the planner buffers from the longest to none', () => {
    expect(timing.PLANNER_BUFFERS).toStrictEqual([60, 30, 15, 0]);
  });
});
