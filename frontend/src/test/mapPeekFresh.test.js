import { describe, it, expect, beforeEach, vi } from 'vitest';

/**
 * The peek button's tide word comes from a module-level table, so the module is loaded fresh for each test
 * and each served state is read against it.
 */
let tideSummary;

beforeEach(async () => {
  // Fresh load: a module-level table is static, so only a load during the test exercises it.
  vi.resetModules();
  ({ tideSummary } = await import('../utils/mapPeek.js'));
});

describe('tideSummary — the one-word tide state', () => {
  it('names high, mid and low tide as one word each, and an unknown state as nothing', () => {
    expect(tideSummary({ state: 'HIGH' })).toBe('High');
    expect(tideSummary({ state: 'MID' })).toBe('Mid');
    expect(tideSummary({ state: 'LOW' })).toBe('Low');
    expect(tideSummary({ state: 'SLACK' })).toBeNull();
  });

  it('adds the dimmed count to the word', () => {
    expect(tideSummary({ state: 'LOW' }, 3)).toBe('Low · 3 dim');
  });
});
