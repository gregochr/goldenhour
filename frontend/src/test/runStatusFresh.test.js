import { beforeEach, describe, expect, it, vi } from 'vitest';

// The vocabularies are module-level tables, so the module is loaded fresh in each test: a table built once at import
// time is only judged by a load that happens while the test runs.
let status;

beforeEach(async () => {
  vi.resetModules();
  status = await import('../utils/runStatus.js');
});

describe('runStatus tables', () => {
  it('words, tones and halos for every served run status, with only Running haloed and only Scheduled hollow', () => {
    expect(status.runStatusView('RUNNING')).toStrictEqual({ label: 'Running', tone: 'tide', halo: true });
    expect(status.runStatusView('DONE')).toStrictEqual({ label: 'Done', tone: 'go', halo: false });
    expect(status.runStatusView('DEGRADED')).toStrictEqual({ label: 'Degraded', tone: 'amber', halo: false });
    expect(status.runStatusView('PARTIAL')).toStrictEqual({ label: 'Partial', tone: 'amber', halo: false });
    expect(status.runStatusView('FAILED')).toStrictEqual({ label: 'Failed', tone: 'coral', halo: false });
    expect(status.runStatusView('SCHEDULED')).toStrictEqual({
      label: 'Scheduled', tone: 'off', halo: false, hollow: true,
    });
  });

  it('words, tones and halos for every batch status, with only Submitted haloed', () => {
    expect(status.batchStatusView('SUBMITTED')).toStrictEqual({ label: 'Submitted', tone: 'tide', halo: true });
    expect(status.batchStatusView('COMPLETED')).toStrictEqual({ label: 'Completed', tone: 'go', halo: false });
    expect(status.batchStatusView('FAILED')).toStrictEqual({ label: 'Failed', tone: 'coral', halo: false });
    expect(status.batchStatusView('EXPIRED')).toStrictEqual({ label: 'Expired', tone: 'coral', halo: false });
    expect(status.batchStatusView('CANCELLED')).toStrictEqual({ label: 'Cancelled', tone: 'off', halo: false });
  });

  it('keeps the Need attention set to Degraded, Partial and Failed', () => {
    expect(['DEGRADED', 'PARTIAL', 'FAILED'].map(status.needsAttentionStatus)).toEqual([true, true, true]);
    expect(['RUNNING', 'DONE', 'SCHEDULED', null].map(status.needsAttentionStatus))
      .toEqual([false, false, false, false]);
  });

  it('colours a note by its tone: info tide, warning amber, error coral, anything else the quiet ink', () => {
    expect(status.noteToneClass('INFO')).toBe('text-tide');
    expect(status.noteToneClass('WARN')).toBe('text-verdict-marginal');
    expect(status.noteToneClass('ERROR')).toBe('text-plex-coral');
    expect(status.noteToneClass('OTHER')).toBe('text-plex-text-secondary');
  });

  it('reads a pipeline run that COMPLETED as Done and the rest as the list says', () => {
    expect(status.cycleStatusView('COMPLETED')).toStrictEqual(status.runStatusView('DONE'));
    expect(status.cycleStatusView('FAILED')).toStrictEqual(status.runStatusView('FAILED'));
  });
});
