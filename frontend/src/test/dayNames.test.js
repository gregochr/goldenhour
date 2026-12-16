/**
 * `utils/dayNames.js` — the one formatter for a day's name (Fell F5a; docs/design/fell-restyle/DECISIONS.md "Day names").
 * `Yesterday` (past windows only), `Today`, `Tomorrow`, each followed by the date; else `Thu 17`; never the full weekday.
 * The zone pins are in `dayNamesAbroad.test.js` and `dayNamesNewYork.test.js`.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { dayName, eventName, titleDateOf } from '../utils/dayNames.js';
import { setRewind } from '../utils/rewind.js';

const TODAY = '2026-12-16'; // a Wednesday

afterEach(() => setRewind(null));

describe('dayName', () => {
  it.each([
    ['yesterday', '2026-12-15', { word: 'Yesterday', date: 'Tue 15', label: 'Yesterday', spoken: 'Yesterday, Tue 15' }],
    ['today', '2026-12-16', { word: 'Today', date: 'Wed 16', label: 'Today', spoken: 'Today, Wed 16' }],
    ['tomorrow', '2026-12-17', { word: 'Tomorrow', date: 'Thu 17', label: 'Tomorrow', spoken: 'Tomorrow, Thu 17' }],
    ['+2', '2026-12-18', { word: null, date: 'Fri 18', label: 'Fri 18', spoken: 'Fri 18' }],
    ['+6', '2026-12-22', { word: null, date: 'Tue 22', label: 'Tue 22', spoken: 'Tue 22' }],
    ['a past window, two days back', '2026-12-14', { word: null, date: 'Mon 14', label: 'Mon 14', spoken: 'Mon 14' }],
    ['a long way back', '2026-11-02', { word: null, date: 'Mon 2', label: 'Mon 2', spoken: 'Mon 2' }],
  ])('%s', (_name, date, expected) => {
    expect(dayName(date, TODAY)).toMatchObject(expected);
  });

  it('splits the date into the weekday and the day number, for a tile that stacks them', () => {
    expect(dayName('2026-12-18', TODAY)).toMatchObject({ weekday: 'Fri', dayOfMonth: '18' });
    expect(dayName('2026-12-05', TODAY).dayOfMonth).toBe('5');
  });

  it('never prints a full weekday', () => {
    const all = JSON.stringify([-1, 0, 1, 2, 3, 4, 5, 6, 7].map((n) => dayName(`2026-12-${16 + n}`, TODAY)));
    expect(all).not.toMatch(/Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday/);
  });

  it('crosses the year boundary by date, not by hours', () => {
    expect(dayName('2027-01-01', '2026-12-31')).toMatchObject({ word: 'Tomorrow', date: 'Fri 1' });
    expect(dayName('2026-12-31', '2027-01-01')).toMatchObject({ word: 'Yesterday', date: 'Thu 31' });
    expect(dayName('2027-01-02', '2026-12-31').word).toBeNull();
  });

  it('counts the clock-change nights as one day, spring and autumn', () => {
    // UK clocks go forward on 2027-03-28 and back on 2026-10-25: a 23 and a 25 hour day.
    expect(dayName('2027-03-28', '2027-03-27').word).toBe('Tomorrow');
    expect(dayName('2027-03-29', '2027-03-28').word).toBe('Tomorrow');
    expect(dayName('2026-10-26', '2026-10-25').word).toBe('Tomorrow');
    expect(dayName('2026-10-24', '2026-10-25').word).toBe('Yesterday');
    expect(dayName('2026-10-27', '2026-10-25').word).toBeNull();
  });

  it('takes "today" from the app clock when none is given, so a Rewind moves it', () => {
    setRewind('2026-12-16T09:00:00Z');
    expect(dayName('2026-12-17').word).toBe('Tomorrow');
    setRewind('2026-12-20T09:00:00Z');
    expect(dayName('2026-12-17').word).toBeNull();
    expect(dayName('2026-12-20').word).toBe('Today');
  });

  it('reads today on the UK calendar: 00:30 BST on 1 July is already July 1st', () => {
    setRewind('2026-06-30T23:30:00Z');
    expect(dayName('2026-07-01').word).toBe('Today');
    expect(dayName('2026-06-30').word).toBe('Yesterday');
  });

  it('treats a null today as "use the app clock"', () => {
    setRewind('2026-12-16T09:00:00Z');
    expect(dayName('2026-12-16', null).word).toBe('Today');
  });
});

describe('eventName', () => {
  it('names an event on a day: the word or the date, then the lower-case event', () => {
    expect(eventName('2026-12-16', 'sunrise', TODAY)).toBe('Today sunrise');
    expect(eventName('2026-12-17', 'sunrise', TODAY)).toBe('Tomorrow sunrise');
    expect(eventName('2026-12-17', 'SUNSET', TODAY)).toBe('Tomorrow sunset');
    expect(eventName('2026-12-17', 'night', TODAY)).toBe('Tomorrow night');
    expect(eventName('2026-12-18', 'sunset', TODAY)).toBe('Fri 18 sunset');
    expect(eventName('2026-12-15', 'sunrise', TODAY)).toBe('Yesterday sunrise');
  });

  it('follows the app clock when none is given', () => {
    setRewind('2026-12-17T09:00:00Z');
    expect(eventName('2026-12-18', 'sunset')).toBe('Tomorrow sunset');
  });
});

describe('a missing or malformed date', () => {
  it.each([[undefined], [null], [''], ['not-a-date']])('names nothing for %j, and never throws', (bad) => {
    expect(dayName(bad, TODAY)).toEqual({
      word: null, date: '', weekday: '', dayOfMonth: '', label: '', spoken: '',
    });
    expect(eventName(bad, 'sunrise', TODAY)).toBe('sunrise');
  });

  it('falls back to the app clock for a malformed today', () => {
    setRewind('2026-12-16T09:00:00Z');
    expect(dayName('2026-12-17', 'garbage').word).toBe('Tomorrow');
  });
});

describe('titleDateOf', () => {
  // The pre-dawn night through buildMapEvents is covered in mapEvents.test.js.
  it('gives the date a day word leaves unsaid', () => {
    expect(titleDateOf({ date: '2026-12-17' }, TODAY)).toBe('Thu 17');
    expect(titleDateOf({ date: TODAY }, TODAY)).toBe('Wed 16');
    expect(titleDateOf({ date: '2026-12-15', past: true }, TODAY)).toBe('Tue 15');
  });

  it('gives nothing for a title that carries its date, or no window', () => {
    expect(titleDateOf({ date: '2026-12-18' }, TODAY)).toBeNull();
    expect(titleDateOf(null, TODAY)).toBeNull();
  });
});
