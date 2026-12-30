import { beforeEach, describe, expect, it, vi } from 'vitest';

describe('the four sections of an access note', () => {
  let note;

  beforeEach(async () => {
    // A fresh module per test, so the table is built while the test runs.
    vi.resetModules();
    note = await import('../utils/locationNote.js');
  });

  it('asks for them in order, each under its own heading', () => {
    expect(note.NOTE_SECTIONS.map(({ field, label }) => [field, label])).toEqual([
      ['beforeText', 'Before you set off'],
      ['parkingText', 'Parking'],
      ['otherHoursText', 'Outside those hours'],
      ['tideText', 'Tide'],
    ]);
  });

  it('heads the card signpost with the "before you set off" heading', () => {
    expect(note.noteSignpost({ beforeText: 'Gate shuts at dusk' })).toBe('Before you set off');
  });
});
