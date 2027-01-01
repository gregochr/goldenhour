import { describe, it, expect, vi } from 'vitest';
import {
  SETUP_MINUTES, arrivalTime, journeyFrom, leaveByParts, setupMinutesFor,
} from '../utils/leaveBy.js';

/** A journey with no walk recorded unless one is named. */
const trip = (driveMinutes, walkMinutes = null) => ({ driveMinutes, walkMinutes });
const NO_WALK = { walkMinutes: null };

/**
 * When to leave, on the UK clock.
 *
 * <p>Every instant here is an explicit UTC literal, in the bare shape the backend serialises a
 * {@code LocalDateTime} in — which is what {@code BriefingSlot.solarEventTime} is. The suite runs
 * on UTC (`setup.js`), so a BST fixture is what separates "the UK clock" from "the runner's
 * clock": under GMT the two agree and no assertion here could tell them apart. The bigger
 * separation, a device zone that is neither, is `leaveByAbroad.test.js`.
 */

/** 04:40 BST on 14 August 2026 — the plan's §4.6 sunrise, as its UTC instant. */
const AUGUST_SUNRISE = '2026-08-14T03:40:00';

/** 21:11 BST on 14 August 2026 — an ordinary August sunset, in UTC. */
const AUGUST_SUNSET = '2026-08-14T20:11:00';

/** 08:10 GMT on 14 January 2026 — a winter sunrise, where UK time and UTC agree. */
const JANUARY_SUNRISE = '2026-01-14T08:10:00';

/** The clock time of {@code leaveByParts}, with the usual allowance; null where it answers null. */
const timeOf = (event, minutes) => leaveByParts(event, trip(minutes))?.time ?? null;

describe('leaveByParts\' clock and refusals', () => {
  it('reads the UK clock in winter too, where Britain and the runner agree', () => {
    // The control for the BST rows in `leaveByParts.test.js`: those are about the zone, not the arithmetic.
    expect(timeOf(JANUARY_SUNRISE, 66)).toBe('06:44');
  });

  it('says nothing when the drive time is not a number', () => {
    // The descriptor is joined from a payload rather than computed here, so the type is not
    // guaranteed by construction. `'66'` would otherwise concatenate into a nonsense offset.
    expect(timeOf(AUGUST_SUNSET, '66')).toBeNull();
    expect(timeOf(AUGUST_SUNSET, Infinity)).toBeNull();
  });

  it('says nothing when the slot carries no event time, or one it cannot use', () => {
    expect(timeOf(undefined, 66)).toBeNull();
    expect(timeOf('', 66)).toBeNull();
    expect(timeOf(new Date(NaN), 66)).toBeNull();
  });

  it('accepts a Z-suffixed instant as the same moment as a bare one', () => {
    // Two Java types on the other side serialise the same instant two ways, and this field has
    // been both. `parseUtcInstant` reconciles them; the point here is that neither is shifted.
    expect(timeOf('2026-08-14T20:11:00Z', 66)).toBe('19:45');
    expect(timeOf(AUGUST_SUNSET, 66)).toBe('19:45');
  });
});

describe('arrivalTime', () => {
  it('is the event instant minus the setup buffer, on the UK clock', () => {
    // 21:11 BST sunset, 20 minutes of setup.
    expect(arrivalTime(AUGUST_SUNSET, NO_WALK)).toBe('20:51');
    expect(arrivalTime(JANUARY_SUNRISE, NO_WALK)).toBe('07:50');
    // A 45-minute walk allows 55 minutes.
    expect(arrivalTime(AUGUST_SUNSET, { walkMinutes: 45 })).toBe('20:16');
  });

  it('is the same moment the leave-by reaches after a zero-minute drive', () => {
    expect(arrivalTime(AUGUST_SUNSET, NO_WALK)).toBe(timeOf(AUGUST_SUNSET, 0));
    expect(SETUP_MINUTES).toBe(20);
  });

  it('is null for an absent or unparseable event', () => {
    expect(arrivalTime(null, NO_WALK)).toBeNull();
    expect(arrivalTime('not a time', NO_WALK)).toBeNull();
  });
});

describe('leaveByParts on a freshly loaded module', () => {
  it('prints the departure as a two-digit 24-hour clock, with the minutes padded', async () => {
    // The clock's field set is built when the module is first evaluated, so it is read on a fresh load.
    vi.resetModules();
    const { leaveByParts: fresh } = await import('../utils/leaveBy.js');

    expect(fresh(AUGUST_SUNRISE, trip(66)).time).toBe('03:14');
    expect(fresh(AUGUST_SUNSET, trip(66)).time).toBe('19:45');
  });
});

describe('setupMinutesFor', () => {
  it.each([
    [null, 20], [NaN, 20], [Infinity, 20],
    [0, 20], [9, 20], [10, 20], [11, 21], [45, 55], [180, 190],
  ])('a walk of %s minutes allows %s', (walk, allowance) => {
    expect(setupMinutesFor({ walkMinutes: walk })).toBe(allowance);
  });
});

describe('a caller that leaves the walk out', () => {
  it.each([
    ['leaveByParts', () => leaveByParts(AUGUST_SUNSET, { driveMinutes: 66 })],
    ['arrivalTime', () => arrivalTime(AUGUST_SUNSET, { driveMinutes: 66 })],
    ['setupMinutesFor', () => setupMinutesFor({ driveMinutes: 66 })],
    ['an explicit undefined', () => leaveByParts(AUGUST_SUNSET, { driveMinutes: 66, walkMinutes: undefined })],
    ['no journey at all', () => leaveByParts(AUGUST_SUNSET)],
  ])('%s throws under test, so it cannot slip through', (name, call) => {
    expect(call).toThrow(/walkMinutes is required/);
  });

  it('gets the usual twenty minutes in production rather than no time at all', () => {
    vi.stubEnv('MODE', 'production');
    try {
      expect(leaveByParts(AUGUST_SUNSET, { driveMinutes: 66 }).time).toBe('19:45');
      expect(arrivalTime(AUGUST_SUNSET, undefined)).toBe('20:51');
      expect(leaveByParts(AUGUST_SUNSET)).toBeNull();
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

describe('journeyFrom', () => {
  it.each([
    ['a reach entry with a walk', { driveMinutes: 70, walkMinutes: 45, distanceMiles: 31 }, trip(70, 45)],
    ['an entry with no walk recorded', { driveMinutes: 70 }, trip(70)],
    ['no entry', undefined, trip(null)],
  ])('reads %s', (name, source, journey) => {
    expect(journeyFrom(source)).toStrictEqual(journey);
  });
});
