import { beforeEach, describe, expect, it, vi } from 'vitest';

// The stacking order, the fallback words and the CI suite tables are built once at import time, so the module is
// loaded fresh in each test: they are only judged by a load that happens while the test runs.
let cost;

beforeEach(async () => {
  vi.resetModules();
  cost = await import('../utils/runsCost.js');
});

describe('runsCost tables', () => {
  it('stacks the daily bars bottom to top in the legend order', () => {
    expect(cost.COST_ORDER).toStrictEqual([
      'ASK_READY', 'SKY_EVAL', 'OVERNIGHT', 'AFTERNOON', 'EVENING', 'BRIEFING', 'OTHER',
    ]);
  });

  it('words each type from its own table when the server did not label it, and an unknown type as itself', () => {
    expect(cost.COST_ORDER.map((type) => cost.costTypeLabel(type))).toEqual([
      'Ask ready answers', 'Sky eval', 'Overnight cycle', 'Afternoon refresh', 'Evening refresh',
      'Daily briefing', 'Other',
    ]);
    expect(cost.costTypeLabel('MYSTERY')).toBe('MYSTERY');
  });

  it('prefers the served label over its own words, except for Other', () => {
    expect(cost.costTypeLabel('SKY_EVAL', [{ type: 'SKY_EVAL', label: 'Sky rating' }])).toBe('Sky rating');
    expect(cost.costTypeLabel('OTHER', [{ type: 'OTHER', label: 'Misc' }])).toBe('Other');
  });

  it('keeps the CI suites in stack order, each with a hatched swatch in its own colour', () => {
    expect(cost.TEST_SUITES).toStrictEqual(['SKY', 'ASK', 'SMOKE']);
    expect(Object.keys(cost.TEST_SWATCH)).toEqual(['SKY', 'ASK', 'SMOKE']);
    expect(cost.TEST_SWATCH.SKY).toBe(
      'border border-test-sky bg-[repeating-linear-gradient(135deg,var(--color-test-sky)_0_3px,transparent_3px_6px)]',
    );
    expect(cost.TEST_SWATCH.ASK).toContain('border-test-ask');
    expect(cost.TEST_SWATCH.SMOKE).toContain('border-test-smoke');
  });
});
