import { describe, it, expect, beforeEach, vi } from 'vitest';

/**
 * The travel calendar's date formatters (weekday, day and month, year, month name) are built when the
 * module loads, so the module is loaded fresh for each test and the labels are read as the screen reads them.
 */
let mod;

beforeEach(async () => {
  // Fresh load: module-level formatters are static, so only a load during the test exercises them.
  vi.resetModules();
  mod = await import('../utils/travelDays.js');
});

const NOW = new Date('2026-11-04T12:00:00Z');

describe('travelDays formatters', () => {
  it('writes a day as its short weekday, day and short month, with the year only outside this year', () => {
    expect(mod.formatDay('2026-11-25')).toBe('Wed 25 Nov');
    expect(mod.formatDay('2026-11-25', NOW)).toBe('Wed 25 Nov');
    expect(mod.formatDay('2027-01-04', NOW)).toBe('Mon 4 Jan 2027');
  });

  it('writes a day and month with no weekday, and the year only outside this year', () => {
    expect(mod.formatDayMonth('2026-11-02')).toBe('2 Nov');
    expect(mod.formatDayMonth('2027-01-04', NOW)).toBe('4 Jan 2027');
  });

  it('names a month in full beside its year for the calendar header', () => {
    expect(mod.monthLabel({ year: 2026, month0: 10 })).toEqual({ month: 'November', year: '2026' });
  });

  it('gives each calendar cell the short weekday of its date, Monday first', () => {
    const cells = mod.monthCells({ year: 2026, month0: 10 }, NOW);

    expect(cells).toHaveLength(42);
    expect(cells.slice(0, 7).map((c) => c.weekday)).toEqual(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);
  });
});
