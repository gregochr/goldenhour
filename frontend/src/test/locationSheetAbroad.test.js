/**
 * The departure's DAY word (`utils/locationSheet.departureWithDay`), read on a device east of the UK.
 *
 * <p>⚠️ Pinned to `Pacific/Auckland`, and the direction is the whole point. The day word is keyed at **noon UTC** so that
 * no offset can drag it onto the neighbouring day — but noon UTC is only safe up to ±12 hours, and Auckland is UTC+12 in
 * August. So a `toLocaleDateString` that lost its explicit `timeZone: 'UTC'` returns the FOLLOWING day here, and the
 * word, which exists precisely to stop a reader setting an alarm for the wrong night after a four-hour drive, would be
 * wrong. The suite's own pin (UTC) and `leaveByAbroad.test.js`'s (`America/New_York`) give identical answers at noon,
 * so do not harmonise this file with either.
 */
process.env.TZ = 'Pacific/Auckland';

import { describe, it, expect } from 'vitest';
import { departureWithDay, shortDow } from '../utils/locationSheet.js';

/** A journey with no walk recorded unless one is named. */
const trip = (driveMinutes, walkMinutes = null) => ({ driveMinutes, walkMinutes });

describe('the zone fixture itself', () => {
  it('really is pinned east of the UK by more than twelve hours, or nothing below proves anything', () => {
    // ⚠️ Asserted outright, and it has to be: every function under test names `Europe/London` or
    // `UTC` explicitly, so all of them return the SAME strings under this pin as under the suite's
    // default. Every assertion in this file would pass with the pin gone, and the file would decay
    // into a duplicate without ever failing. Same form of guard as `jobRunSlotDatesAbroad`.
    expect(Intl.DateTimeFormat().resolvedOptions().timeZone).toBe('Pacific/Auckland');
    // And the offset is what does the work: noon UTC on the 14th is already the 15th here, which is
    // the exact state that makes a zone-less `toLocaleDateString` answer the wrong day.
    expect(new Date('2026-08-14T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric' })).toBe('15');
  });
});

describe('the day words on a device abroad', () => {
  it('names a weekday on the UK calendar, not the device\'s', () => {
    expect(shortDow('2026-08-14')).toBe('Fri');
  });

  it('⚠️ names the DEPARTURE\'s day on the UK calendar', () => {
    // 05:38 BST sunrise − 5h30 − 20 min = 23:48 on Friday the 14th. Read on this device's calendar the same date renders
    // as Saturday, so the card would tell a reader to leave "Sat 23:48" for a Saturday sunrise.
    const leave = departureWithDay('2026-08-15T04:38:00', trip(330));
    expect(leave).toMatchObject({ time: '23:48', date: '2026-08-14', dayWord: 'Fri' });
    // The device's own answer for the same date, which is what a lost `timeZone` would print.
    expect(new Date('2026-08-14T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'short' })).toBe('Sat');
  });

  it('marks nothing for a departure that stays on the event\'s UK day', () => {
    expect(departureWithDay('2026-08-15T04:38:00', trip(66))).toMatchObject({ time: '04:12', dayWord: null });
  });
});
