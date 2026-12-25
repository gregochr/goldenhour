import { describe, it, expect } from 'vitest';
import { scopeItems } from '../utils/jobRunPanel.js';
import { fireTip, rowTip } from '../utils/schedulerDayOverlays.js';
import { compareWarnings } from '../utils/warnings.js';

/** Order pins for the Operations panel rows, the scheduler tooltips' fields and the warnings' last tie-break. */

describe('scopeItems — every row, in order', () => {
  it('lists them as the panel draws them', () => {
    const { items } = scopeItems({
      status: 'RUNNING',
      batch: { status: 'SUBMITTED', anthropicBatchId: 'msgbatch_1' },
      run: {
        runType: 'BATCH_NEAR_TERM',
        batchSummary: { locationCount: 2, regionCount: 1, eventTypes: ['SUNSET'], evaluationModel: 'SONNET' },
        minTargetDate: '2026-10-31',
        maxTargetDate: '2026-10-31',
        succeeded: 1,
        locationsProcessed: 2,
        completedAt: '2026-10-31T05:00:00',
        appVersion: '1.0',
        notes: 'n',
      },
    });

    expect(items.map((i) => i.testId)).toEqual([
      'job-run-locations', 'job-run-dates', 'job-run-model', 'job-run-batch-status', 'job-run-batch-id',
      'job-run-progress', 'job-run-completed', 'job-run-app-version', 'job-run-notes',
    ]);
  });
});

describe('tooltip fields, in order', () => {
  const row = { name: 'Job', alias: null, paused: false, fires: [], wouldBe: [] };
  const fire = { at: '2026-11-03T01:00:00Z', status: 'MISSED' };
  const watchdog = { text: 'Window', event: 'Sunrise' };

  it.each([
    ['fireTip', () => fireTip(row, fire, watchdog), ['name', 'status', 'time', 'duration', 'note', 'alias']],
    ['rowTip', () => rowTip(row, [watchdog]), ['name', 'status', 'time', 'duration', 'note', 'alias']],
  ])('%s ends with the watchdog window and then its event', (_name, make, lead) => {
    const tip = make();

    expect(Object.keys(tip)).toEqual([...lead, 'watchdog', 'watchdogEvent']);
    expect([tip.watchdog, tip.watchdogEvent]).toEqual(['Window', 'Sunrise']);
  });
});

describe('compareWarnings — the last tie-break', () => {
  it('orders by id, a missing one first', () => {
    const sorted = [{ warningId: 'b' }, { warningId: 'a' }, {}].sort(compareWarnings);

    expect(sorted.map((w) => w.warningId)).toEqual([undefined, 'a', 'b']);
  });
});
