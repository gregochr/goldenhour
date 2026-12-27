import { describe, it, expect, vi } from 'vitest';
import { STEPS, SUB_REGIONS_KICKER } from '../utils/registerSteps.js';

describe('registerSteps', () => {
  it('names every step by its own key', () => {
    expect(Object.keys(STEPS)).toEqual([
      'REGISTER', 'CHECK_EMAIL', 'VERIFY', 'SET_PASSWORD', 'HOME', 'SUB_REGIONS', 'SUCCESS', 'WAITLIST',
    ]);
    Object.entries(STEPS).forEach(([key, value]) => expect(value).toBe(key));
  });

  it('counts the sub-region step as the fifth of six', () => {
    expect(SUB_REGIONS_KICKER).toBe('Step 5 of 6');
  });
});

describe('the sub-region kicker as loaded by the module', () => {
  it('counts the step as the fifth of six', async () => {
    // A fresh import, so the line is built while the test runs.
    vi.resetModules();
    const fresh = await import('../utils/registerSteps.js');
    expect(fresh.SUB_REGIONS_KICKER).toBe('Step 5 of 6');
  });
});
