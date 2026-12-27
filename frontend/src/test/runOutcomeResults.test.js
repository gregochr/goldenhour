import { beforeEach, describe, expect, it, vi } from 'vitest';

// The predicates are arrow functions assigned at import time, so the module is loaded fresh in each test: they are
// only judged by a load that happens while the test runs.
let failedOutright;
let stoppedEarly;
let completedWithFailures;
let needsAttention;

beforeEach(async () => {
  vi.resetModules();
  ({ failedOutright, stoppedEarly, completedWithFailures, needsAttention } = await import('../utils/runOutcome.js'));
});

// The predicates answer a real boolean, not just something truthy: callers pick a header colour from it.
describe('runOutcome answers true or false', () => {
  it('stoppedEarly is true for a kept run that carries a reason, false for a clean one', () => {
    expect(stoppedEarly({ status: 'PARTIAL', reason: 'Open-Meteo is down', completed: 3 })).toBe(true);
    expect(stoppedEarly({ status: 'DONE' })).toBe(false);
  });

  it('completedWithFailures is true for a partial run with failed places and no reason, false otherwise', () => {
    expect(completedWithFailures({ status: 'PARTIAL', failed: 2, completed: 5 })).toBe(true);
    expect(completedWithFailures({ status: 'DONE', failed: 0, completed: 5 })).toBe(false);
  });

  it('needsAttention is true for a failed task and false for a clean run', () => {
    expect(needsAttention({ status: 'DONE', failed: 1 })).toBe(true);
    expect(needsAttention({ status: 'DONE', failed: 0 })).toBe(false);
  });

  it('every predicate is false, not a throw, for no payload at all', () => {
    for (const fn of [failedOutright, stoppedEarly, completedWithFailures, needsAttention]) {
      expect(fn(null)).toBe(false);
      expect(fn(undefined)).toBe(false);
    }
  });
});
