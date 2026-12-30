import { describe, it, expect, vi } from 'vitest';
import { dateTimeFormat, formatDate } from '../utils/intlFormat.js';
import { formatInstantUk } from '../utils/conversions.js';

// Every option set the converted call sites pass, with the toLocale* method each used before.
const DATE = 'toLocaleDateString';
const TIME = 'toLocaleTimeString';
const BOTH = 'toLocaleString';
const LONDON = 'Europe/London';
const CASES = [
  [DATE, { day: 'numeric', timeZone: 'UTC' }],
  [DATE, { month: 'short', timeZone: 'UTC' }],
  [DATE, { weekday: 'short', timeZone: 'UTC' }],
  [DATE, { weekday: 'long', timeZone: 'UTC' }],
  [DATE, { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }],
  [DATE, { day: 'numeric', month: 'long', timeZone: 'UTC' }],
  [TIME, { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: LONDON }],
  [TIME, { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' }],
];
// The sets formatInstantUk receives (the zone is added by it).
const INSTANT_CASES = [
  { hour: '2-digit', minute: '2-digit' },
  { hour: '2-digit', minute: '2-digit', hour12: false },
  { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' },
  { hour: '2-digit', hourCycle: 'h23' },
  { hour: '2-digit', hour12: false },
  { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false },
  { weekday: 'short' },
  { day: 'numeric', month: 'short' },
  { day: '2-digit', month: 'short' },
  { month: 'short', day: 'numeric' },
  { day: 'numeric', month: 'short', year: 'numeric' },
  { year: 'numeric', month: 'short', day: 'numeric' },
  { day: '2-digit', month: '2-digit', year: 'numeric' },
  { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit', timeZoneName: 'short' },
  // Naming no field: toLocaleString fills them all in, so the helper must not use the constructor.
  {},
  { hour12: false },
  { timeZoneName: 'short' },
];

/** Clock-change nights both ways, midnights, year ends, a leap day and every 37.5 hours of 2026 and 2027. */
const INSTANTS = [
  '2026-03-29T00:59:59Z', '2026-03-29T01:00:00Z', '2026-10-25T00:59:59Z', '2026-10-25T01:00:00Z',
  '2026-06-30T23:00:00Z', '2026-06-30T23:30:00Z', '2026-12-31T23:59:59Z', '2027-01-01T00:00:00Z',
  '2028-02-29T12:00:00Z', '1999-12-31T12:00:00Z',
].map((iso) => new Date(iso));
for (let t = Date.UTC(2026, 0, 1); t < Date.UTC(2028, 0, 1); t += 37.5 * 3600000) INSTANTS.push(new Date(t));

describe('formatDate', () => {
  it.each(CASES)('matches %s for %o on every instant', (method, options) => {
    const got = INSTANTS.map((d) => formatDate(d, 'en-GB', options));
    expect(got).toEqual(INSTANTS.map((d) => d[method]('en-GB', options)));
  });

  it.each(CASES)('says Invalid Date where %s did for %o', (method, options) => {
    const invalid = new Date('nonsense');
    expect(invalid[method]('en-GB', options)).toBe('Invalid Date');
    expect(formatDate(invalid, 'en-GB', options)).toBe('Invalid Date');
  });

  it.each(INSTANT_CASES)('formatInstantUk matches toLocaleString for %o', (options) => {
    const got = INSTANTS.map((d) => formatInstantUk(d, options));
    expect(got).toEqual(INSTANTS.map((d) => d[BOTH]('en-GB', { ...options, timeZone: LONDON })));
  });

  it('builds one formatter per locale and option content, not per object', () => {
    const first = dateTimeFormat('en-GB', { weekday: 'long', timeZone: 'UTC' });
    expect(dateTimeFormat('en-GB', { weekday: 'long', timeZone: 'UTC' })).toBe(first);
    expect(dateTimeFormat('en-US', { weekday: 'long', timeZone: 'UTC' })).not.toBe(first);
    expect(dateTimeFormat('en-GB', { weekday: 'long', timeZone: LONDON })).not.toBe(first);
  });

  it('empties the memo rather than growing past its ceiling', () => {
    const first = dateTimeFormat('en-GB', { day: 'numeric', timeZone: 'UTC' });
    const spy = vi.spyOn(Map.prototype, 'clear');
    for (let i = 0; i < 70; i += 1) dateTimeFormat(`en-GB-x-a${i}`, { day: 'numeric' });
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
    expect(dateTimeFormat('en-GB', { day: 'numeric', timeZone: 'UTC' })).not.toBe(first);
  });
});
