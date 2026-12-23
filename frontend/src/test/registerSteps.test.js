import { describe, it, expect } from 'vitest';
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
