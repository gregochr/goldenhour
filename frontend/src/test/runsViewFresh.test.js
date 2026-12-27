import { beforeEach, describe, expect, it, vi } from 'vitest';

// The group words and the three clock formatters are built once at import time, so the module is loaded fresh in
// each test: they are only judged by a load that happens while the test runs.
let view;

beforeEach(async () => {
  vi.resetModules();
  view = await import('../utils/runsView.js');
});

describe('runsView tables', () => {
  it('says every group as the chips and the panel meta do, an unknown group as itself and none as nothing', () => {
    expect(['CYCLES', 'BATCHES', 'TIDE', 'BRIEFING', 'AURORA', 'OTHER'].map(view.groupLabel))
      .toEqual(['Cycle', 'Batch', 'Tide', 'Briefing', 'Aurora', 'Other']);
    expect(view.groupLabel('NEW_GROUP')).toBe('NEW_GROUP');
    expect(view.groupLabel(null)).toBe('');
  });

  it('writes an instant on the UK clock to the minute, in summer time too', () => {
    expect(view.formatClockUk('2026-11-02T15:02:00Z')).toBe('15:02');
    expect(view.formatClockUk('2026-07-01T22:05:00Z')).toBe('23:05');
  });

  it('writes an older start as the short weekday, the day and month and the UK clock', () => {
    const now = new Date('2026-11-04T12:00:00Z');
    expect(view.formatRunStarted('2026-10-29T11:02:00Z', now)).toBe('Thu 29 Oct 11:02');
    expect(view.formatRunStarted('2026-11-04T08:00:00Z', now)).toBe('Today 08:00');
    expect(view.formatRunStarted('2026-11-03T19:40:00Z', now)).toBe('Yesterday 19:40');
  });
});
