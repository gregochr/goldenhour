import { beforeEach, describe, expect, it, vi } from 'vitest';

// The views, filters, types and measures are built once at import time, so the module is loaded fresh in each test:
// they are only judged by a load that happens while the test runs.
let query;

beforeEach(async () => {
  vi.resetModules();
  query = await import('../utils/runsQuery.js');
});

describe('runsQuery tables', () => {
  it('has the four views in tab order and the filter chips with attention last', () => {
    expect(query.RUNS_VIEWS).toStrictEqual(['day', 'cost', 'timing', 'weather']);
    expect(query.DAY_FILTERS).toStrictEqual([
      'all', 'cycles', 'ask_ready', 'briefing', 'sky_eval', 'other', 'attention',
    ]);
  });

  it('knows the seven display types and the two timing measures', () => {
    expect(query.RUN_TYPES).toStrictEqual([
      'OVERNIGHT', 'AFTERNOON', 'EVENING', 'ASK_READY', 'BRIEFING', 'SKY_EVAL', 'OTHER',
    ]);
    expect(query.TIMING_MEASURES).toStrictEqual(['cycle', 'ready']);
  });

  it('reads and sorts a type list by those tables', () => {
    expect(query.parseTypeSet('sky_eval, overnight,bogus')).toEqual(['OVERNIGHT', 'SKY_EVAL']);
    expect(query.toggleType(null, 'EVENING')).toBe('EVENING');
  });
});
