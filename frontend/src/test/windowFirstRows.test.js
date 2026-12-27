import { describe, it, expect, beforeEach, vi } from 'vitest';

// Loaded afresh in each test: the two tables are built when the module is first evaluated, so a test that only
// reads a once-imported module cannot tell a wrong table from the right one (the pattern of
// windowFirstTopicsEdges.test.js).
let DIRECTION_WORD;
let STATE_WORD;

beforeEach(async () => {
  vi.resetModules();
  ({ DIRECTION_WORD, STATE_WORD } = await import('../utils/windowFirstRows.js'));
});

/**
 * The tide vocabulary the Map's tide strip, the Glance thumbnails and Ask's pick facts share
 * (tide-window-plan.md T5 and T6). Each surface prints these words verbatim, so the exact wording is the contract.
 */
describe('STATE_WORD — what a water level is called', () => {
  it('names the three levels in the words every surface prints', () => {
    expect(STATE_WORD.HIGH).toBe('high water');
    expect(STATE_WORD.MID).toBe('mid tide');
    expect(STATE_WORD.LOW).toBe('low water');
  });

  it('names exactly those three levels and no others', () => {
    expect(Object.keys(STATE_WORD).sort()).toEqual(['HIGH', 'LOW', 'MID']);
  });
});

describe('DIRECTION_WORD — which way the water is going', () => {
  it('names the two directions in the words every surface prints', () => {
    expect(DIRECTION_WORD.RISING).toBe('rising');
    expect(DIRECTION_WORD.FALLING).toBe('falling');
  });

  it('names exactly those two directions and no others', () => {
    expect(Object.keys(DIRECTION_WORD).sort()).toEqual(['FALLING', 'RISING']);
  });
});
