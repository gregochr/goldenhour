/**
 * Which credit line prints and when a warning was issued (weather-warnings-plan.md sections 18.4 and 18.5).
 *
 * <p>What breaks if these fail: the credit bar prints an older warning's year, a payload without per-warning lines loses
 * the response's, or a popover prints an Issued line for an instant it does not have.
 */
import { describe, it, expect } from 'vitest';
import { creditFor, issuedLines } from '../utils/warningCredit.js';

const line = (year) => `Met Office Weather Warnings © Crown Copyright ${year}`;

describe('creditFor', () => {
  it('prints the latest year, then the latest issue instant within a year, whatever the order', () => {
    const older = { attribution: line(2027), issuedAt: '2027-01-01T08:00:00Z' };
    const newer = { attribution: `${line(2027)} `, issuedAt: '2027-01-02T08:00:00Z' };
    expect(creditFor([older, newer], 'served')).toBe(newer.attribution);
    expect(creditFor([newer, older], 'served')).toBe(newer.attribution);
    expect(creditFor([{ attribution: line(2026), issuedAt: '2027-03-01T00:00:00Z' }, older], 'served')).toBe(line(2027));
  });

  it('ranks by the change instant when there is no issue instant, and survives neither, or no year', () => {
    const changed = { attribution: 'b 2027', modifiedAt: '2027-01-02T00:00:00Z' };
    expect(creditFor([{ attribution: 'a 2027' }, changed], 'served')).toBe('b 2027');
    expect(creditFor([{ attribution: 'no year' }], 'served')).toBe('no year');
  });

  it.each([['nothing', undefined], ['none', []], ['none with a line', [{}, { attribution: '' }, null]]])(
    'falls back to the response\'s line with %s',
    (_n, warnings) => {
      expect(creditFor(warnings, 'served')).toBe('served');
    },
  );
});

describe('issuedLines', () => {
  const issuedAt = '2026-12-31T10:12:00Z';

  it('prints when it was issued, and updated only when it says so', () => {
    const both = { issuedAt, modifiedAt: '2027-01-01T09:00:00Z' };
    expect(issuedLines(both)).toEqual(['Issued Thu 31 Dec, 10:12 (UK time)']);
    expect(issuedLines({ ...both, updated: true }))
      .toEqual(['Issued Thu 31 Dec, 10:12 (UK time)', 'Updated Fri 1 Jan, 09:00 (UK time)']);
  });

  it('prints nothing for an instant it does not have or cannot read', () => {
    expect(issuedLines(undefined)).toEqual([]);
    expect(issuedLines({ issuedAt: 'nonsense', updated: true })).toEqual([]);
  });
});
