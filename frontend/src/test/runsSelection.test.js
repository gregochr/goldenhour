import { beforeEach, describe, expect, it, vi } from 'vitest';

describe('the Runs tab address', () => {
  let runs;

  beforeEach(async () => {
    // A fresh module per test, so the id check it holds is built while the test runs.
    vi.resetModules();
    runs = await import('../utils/runsSelection.js');
  });

  it.each([
    ['start', ['start'], { type: 'start' }],
    ['a job run', ['job', '12'], { type: 'job', id: 12 }],
    ['a cycle', ['cycle', '7'], { type: 'cycle', id: 7 }],
    ['a batch of a cycle', ['cycle', '7', 'job', '12'], { type: 'batch', cycleId: 7, id: 12 }],
  ])('reads %s', (_what, segments, selection) => {
    expect(runs.parseRunsHash(segments)).toEqual(selection);
  });

  it.each([
    ['the bare tab', []],
    ['start with more after it', ['start', '1']],
    ['another single word', ['stop']],
    ['an id that only ends in digits', ['job', 'x12']],
    ['a job run with no id', ['job']],
    ['an unknown first word before a number', ['task', '7']],
    ['a batch path under another first word', ['run', '7', 'job', '12']],
    ['a batch path whose second word is not job', ['cycle', '7', 'run', '12']],
    ['a batch path with no job-run id', ['cycle', '7', 'job', 'x']],
    ['a batch path with no cycle id', ['cycle', 'x', 'job', '12']],
    ['a batch path under job', ['job', '7', 'job', '12']],
    ['a batch path one segment too long', ['cycle', '7', 'job', '12', '3']],
  ])('names no panel for %s', (_what, segments) => {
    expect(runs.parseRunsHash(segments)).toBeNull();
  });
});

describe('what a selection draws', () => {
  let runs;

  beforeEach(async () => {
    runs = await import('../utils/runsSelection.js');
  });

  it.each([
    ['nothing', null, {
      panelOpen: false, panelLabel: 'Run', selectionKey: null, selectedRowKey: null, focusKey: undefined,
    }],
    ['the start panel', { type: 'start' }, {
      panelOpen: true, panelLabel: 'Start a run', selectionKey: 'start', selectedRowKey: null, focusKey: undefined,
    }],
    ['a job run', { type: 'job', id: 12 }, {
      panelOpen: true, panelLabel: 'Job run 12', selectionKey: 'job-12', selectedRowKey: 'job-12', focusKey: undefined,
    }],
    ['a cycle', { type: 'cycle', id: 7 }, {
      panelOpen: true, panelLabel: 'Cycle #7', selectionKey: 'cycle-7', selectedRowKey: 'cycle-7', focusKey: 'cycle',
    }],
    ['a batch', { type: 'batch', cycleId: 7, id: 12 }, {
      panelOpen: true, panelLabel: 'Job run 12', selectionKey: 'cycle-7', selectedRowKey: 'cycle-7', focusKey: 'batch-12',
    }],
  ])('for %s: its panel, label, row and focus', (_what, selection, drawn) => {
    expect(runs.selectionView(selection)).toMatchObject(drawn);
  });
});
