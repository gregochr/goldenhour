import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  formatClockPartsUk, formatDayClockUk, formatWeekdayClockUk, ukDayClockParts,
} from '../utils/conversions.js';
import { validityCompact, validityShort, validityText } from '../utils/warnings.js';
import { formatDayUk } from '../utils/skyEval.js';

const REAL = Intl.DateTimeFormat;

/** Stubs {@code Intl.DateTimeFormat} so {@code formatToParts} yields the given parts for every instant. */
function stubParts(partsFor) {
  vi.spyOn(Intl, 'DateTimeFormat').mockImplementation(function stub(...args) {
    const real = new REAL(...args);
    return { formatToParts: (d) => partsFor(real, d), format: (d) => real.format(d) };
  });
}

/** Parts for a real formatter with the literals replaced, so the stub tracks the instant. */
function withLiterals(literal) {
  return (real, d) => {
    const parts = real.formatToParts(d).filter((p) => p.type !== 'literal');
    const out = [];
    parts.forEach((p, i) => {
      if (i > 0) out.push({ type: 'literal', value: literal(parts[i - 1].type, p.type) });
      out.push(p);
    });
    return out;
  };
}

const COMMA = (prev, next) => (next === 'hour' ? ', ' : prev === 'weekday' ? ', ' : ' ');
const AT = (prev, next) => (next === 'hour' ? ' at ' : next === 'minute' ? ':' : ' ');
const FROM = '2026-11-30T09:00:00Z';
const TO = '2026-12-01T23:59:00Z';
const SAME_TO = '2026-11-30T14:00:00Z';

afterEach(() => vi.restoreAllMocks());

describe.each([
  ['the comma form (Node ICU)', COMMA],
  ['the " at " form (newer ICU, iOS Safari)', AT],
])('warning dates under %s', (_name, literal) => {
  it('formats the day and clock the same', () => {
    stubParts(withLiterals(literal));
    expect(formatDayClockUk(FROM)).toBe('Mon 30 Nov, 09:00');
    expect(formatWeekdayClockUk(FROM)).toBe('Mon 09:00');
    expect(formatClockPartsUk(FROM)).toBe('09:00');
    expect(formatDayUk(FROM)).toBe('Mon 30 Nov');
  });

  it('builds compact, short and full validity the same', () => {
    stubParts(withLiterals(literal));
    const warning = { validFrom: FROM, validTo: TO };
    expect(validityCompact(warning)).toBe('Mon 09:00 – Tue 23:59');
    expect(validityShort(warning)).toBe('Mon 30 Nov, 09:00 – Tue 1 Dec, 23:59');
    expect(validityText(warning)).toBe('Valid Mon 30 Nov, 09:00 to Tue 1 Dec, 23:59 (UK time)');
    const same = { validFrom: FROM, validTo: SAME_TO };
    expect(validityCompact(same)).toBe('Mon 09:00–14:00');
    expect(validityShort(same)).toBe('Mon 30 Nov, 09:00–14:00');
  });
});

describe('ukDayClockParts edge cases', () => {
  it('treats an hour of 24 as 00', () => {
    vi.spyOn(Intl, 'DateTimeFormat').mockImplementation(function stub() {
      return {
        formatToParts: () => [
          { type: 'weekday', value: 'Tue' }, { type: 'literal', value: ' ' }, { type: 'day', value: '1' },
          { type: 'month', value: 'Dec' }, { type: 'hour', value: '24' }, { type: 'minute', value: '05' },
        ],
      };
    });
    expect(ukDayClockParts(FROM)).toEqual({
      weekday: 'Tue', day: '1', month: 'Dec', hour: '00', minute: '05',
    });
  });

  it('is null when a field is missing or the instant is unreadable', () => {
    vi.spyOn(Intl, 'DateTimeFormat').mockImplementation(function stub() {
      return { formatToParts: () => [{ type: 'weekday', value: 'Tue' }] };
    });
    expect(ukDayClockParts(FROM)).toBeNull();
    vi.restoreAllMocks();
    expect(ukDayClockParts(null)).toBeNull();
    expect(ukDayClockParts('garbage')).toBeNull();
    expect(formatDayClockUk(null)).toBeNull();
    expect(formatWeekdayClockUk('garbage')).toBeNull();
    expect(formatClockPartsUk(undefined)).toBeNull();
    expect(formatDayUk(null)).toBe('');
  });
});

describe('warning dates on the real Intl', () => {
  it('reads one UK day once', () => {
    expect(validityCompact({ validFrom: FROM, validTo: SAME_TO })).toBe('Mon 09:00–14:00');
    expect(validityShort({ validFrom: FROM, validTo: SAME_TO })).toBe('Mon 30 Nov, 09:00–14:00');
  });

  it('follows the BST to GMT change (clocks go back at 01:00Z on 25 Oct 2026)', () => {
    expect(formatDayClockUk('2026-10-25T00:30:00Z')).toBe('Sun 25 Oct, 01:30');
    expect(formatDayClockUk('2026-10-25T01:30:00Z')).toBe('Sun 25 Oct, 01:30');
    expect(formatDayClockUk('2026-10-25T02:30:00Z')).toBe('Sun 25 Oct, 02:30');
  });

  it('shows UK midnight as 00:00 and lets the UK day decide', () => {
    expect(formatDayClockUk('2026-06-30T23:30:00Z')).toBe('Wed 1 Jul, 00:30');
    expect(formatDayClockUk('2026-06-30T23:00:00Z')).toBe('Wed 1 Jul, 00:00');
    expect(validityCompact({ validFrom: '2026-06-30T22:30:00Z', validTo: '2026-06-30T23:30:00Z' }))
      .toBe('Tue 23:30 – Wed 00:30');
  });
});
