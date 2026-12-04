import { describe, it, expect, beforeEach, vi } from 'vitest';

/**
 * The two Intl option sets the Data tabs' date spellings are built from. The module is loaded fresh in each test
 * because the option objects are built once, at import.
 */

// A fixed "now" (31 Oct 2026, noon UK), so no test reads the wall clock.
const NOW = new Date('2026-10-31T12:00:00Z');

let formatDataDate;
let formatDataDateTime;
let formatPlainDate;

beforeEach(async () => {
  vi.resetModules();
  ({ formatDataDate, formatDataDateTime, formatPlainDate } = await import('../utils/dataDates.js'));
});

describe('the date spellings', () => {
  it('spells a past day as day, short month and year, with no time', () => {
    expect(formatDataDate('2026-10-02T07:14:00', NOW)).toBe('2 Oct 2026');
    expect(formatPlainDate('2026-10-02T07:14:00')).toBe('2 Oct 2026');
  });

  it('adds the UK clock time, 24-hour and zero-padded, to a past day and to today', () => {
    expect(formatDataDateTime('2026-10-02T07:14:00', NOW)).toBe('2 Oct 2026, 08:14');
    expect(formatDataDateTime('2026-10-02T23:05:00', NOW)).toBe('3 Oct 2026, 00:05');
    expect(formatDataDate('2026-10-31T07:05:00', NOW)).toBe('Today, 07:05');
    expect(formatDataDateTime('2026-10-31T21:48:00', NOW)).toBe('Today, 21:48');
  });
});
