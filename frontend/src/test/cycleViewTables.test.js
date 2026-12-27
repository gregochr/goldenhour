import { describe, it, expect, beforeEach, vi } from 'vitest';

/**
 * The cycle panel's name tables: the long phase labels, the short names the strip uses, the phase order they set and
 * the wording a deep-linked cycle gets by type. The module is loaded fresh in each test because the tables are built
 * once, at import.
 */

let PHASE_LABEL;
let PHASE_SHORT;
let phaseRows;
let cycleName;

beforeEach(async () => {
  vi.resetModules();
  ({ PHASE_LABEL, PHASE_SHORT, phaseRows, cycleName } = await import('../utils/cycleView.js'));
});

describe('the phase names', () => {
  it('says every phase as the panel does, in the order a cycle runs them', () => {
    expect(PHASE_LABEL).toEqual({
      STABILITY_RECLASSIFY: 'Re-classify (cost-gate)',
      FORECAST_BATCH_SUBMIT: 'Submit batches',
      FORECAST_BATCH_WAIT: 'Wait for completion',
      RETRY_FAILED: 'Retry failed requests',
      BRIEFING: 'Briefing (gloss)',
    });
    expect(Object.keys(PHASE_LABEL)).toEqual([
      'STABILITY_RECLASSIFY', 'FORECAST_BATCH_SUBMIT', 'FORECAST_BATCH_WAIT', 'RETRY_FAILED', 'BRIEFING',
    ]);
  });

  it('gives every phase the short name the strip and "Runs after" use', () => {
    expect(PHASE_SHORT).toEqual({
      STABILITY_RECLASSIFY: 'Re-classify',
      FORECAST_BATCH_SUBMIT: 'Submit',
      FORECAST_BATCH_WAIT: 'Wait',
      RETRY_FAILED: 'Retry',
      BRIEFING: 'Briefing',
    });
  });

  it('lists the phases a running cycle has not reached yet in the order the labels set', () => {
    const rows = phaseRows({ run: { status: 'RUNNING', cycleType: 'INTRADAY' }, phases: [] });
    expect(rows.map((row) => row.phase)).toEqual(Object.keys(PHASE_LABEL));
  });
});

describe('the names of a deep-linked cycle', () => {
  it('names each cycle type with the wording the list serves', () => {
    expect(cycleName({ id: 7, cycleType: 'NIGHTLY' })).toBe('Overnight cycle');
    expect(cycleName({ id: 7, cycleType: 'INTRADAY' })).toBe('Afternoon refresh');
    expect(cycleName({ id: 7, cycleType: 'EVENING' })).toBe('Evening refresh');
  });
});
