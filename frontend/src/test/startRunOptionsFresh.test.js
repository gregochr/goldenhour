import { describe, it, expect, beforeEach, vi } from 'vitest';

/**
 * The Start a run panel's option table and its batch test are built when the module loads, so the module is
 * loaded fresh for each test and the panel's copy is read as the panel reads it.
 */
let mod;

beforeEach(async () => {
  // Fresh load: module-level tables are static, so only a load during the test exercises them.
  vi.resetModules();
  mod = await import('../utils/startRunOptions.js');
});

describe('startRunOptions table', () => {
  it('words the Forecast group as the plan has it', () => {
    expect(mod.START_GROUPS[0]).toEqual({
      id: 'forecast',
      label: 'Forecast',
      options: [
        {
          key: 'scheduled-batch', name: 'Scheduled batch', startLabel: 'Start scheduled batch',
          description: 'Same triage and stability gates as the overnight cycle.',
        },
        {
          key: 'jfdi-batch', name: 'JFDI batch', startLabel: 'Start JFDI batch',
          description: 'All locations, T to T+3, sunrise and sunset, no gates.',
        },
        {
          key: 'briefing', name: 'Briefing', startLabel: 'Start briefing',
          description: 'Rebuilds the briefing from current ratings.',
        },
        {
          key: 'aurora-forecast', name: 'Aurora forecast', startLabel: 'Start aurora forecast',
          description: 'Choose the nights to score.',
        },
      ],
    });
  });

  it('words the Data refresh group as the plan has it', () => {
    expect(mod.START_GROUPS[1]).toEqual({
      id: 'data',
      label: 'Data refresh',
      options: [
        { key: 'tide-data', name: 'Tide data', startLabel: 'Start tide data', description: null },
        {
          key: 'tide-history', name: 'Tide history', startLabel: 'Start tide history',
          description: '12 months for seascapes, in 7-day chunks. Skips dates already stored.',
        },
        {
          key: 'light-pollution', name: 'Light pollution', startLabel: 'Start light pollution',
          description: 'Locations without a Bortle rating.',
        },
      ],
    });
    expect(mod.START_GROUPS).toHaveLength(2);
  });

  it('treats the scheduled and JFDI batches as batch options and nothing else', () => {
    expect(mod.isBatchOption('scheduled-batch')).toBe(true);
    expect(mod.isBatchOption('jfdi-batch')).toBe(true);
    expect(mod.isBatchOption('briefing')).toBe(false);
    expect(mod.isBatchOption('tide-data')).toBe(false);
  });
});

describe('a start option read by its key', () => {
  it('is found by key, and words its waiting line with its name', () => {
    expect(mod.startOption('briefing').startLabel).toBe('Start briefing');
    expect(mod.waitingLine('briefing')).toBe('Briefing was sent. Waiting for an answer.');
  });
});
