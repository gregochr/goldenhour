import { describe, it, expect, vi } from 'vitest';
import {
  SETUP_MINUTES, arrivalTime, leaveByParts, setupMinutesFor,
} from '../utils/leaveBy.js';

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
const timeOf = (event, drive) => leaveByParts(event, drive, SETUP_MINUTES)?.time ?? null;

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
    expect(arrivalTime(AUGUST_SUNSET, SETUP_MINUTES)).toBe('20:51');
    expect(arrivalTime(JANUARY_SUNRISE, SETUP_MINUTES)).toBe('07:50');
    expect(arrivalTime(AUGUST_SUNSET, 0)).toBe('21:11');
    expect(arrivalTime(AUGUST_SUNSET, 5)).toBe('21:06');
  });

  it('is the same moment the leave-by reaches after a zero-minute drive', () => {
    expect(arrivalTime(AUGUST_SUNSET, SETUP_MINUTES)).toBe(timeOf(AUGUST_SUNSET, 0));
    expect(SETUP_MINUTES).toBe(20);
  });

  it('is null for an absent or unparseable event', () => {
    expect(arrivalTime(null, SETUP_MINUTES)).toBeNull();
    expect(arrivalTime('not a time', SETUP_MINUTES)).toBeNull();
  });
});

describe('leaveByParts on a freshly loaded module', () => {
  it('prints the departure as a two-digit 24-hour clock, with the minutes padded', async () => {
    // The clock's field set is built when the module is first evaluated, so it is read on a fresh load.
    vi.resetModules();
    const { leaveByParts: fresh } = await import('../utils/leaveBy.js');

    expect(fresh(AUGUST_SUNRISE, 66, SETUP_MINUTES).time).toBe('03:14');
    expect(fresh(AUGUST_SUNSET, 66, SETUP_MINUTES).time).toBe('19:45');
  });
});

describe('setupMinutesFor', () => {
  it.each([
    [null, 20], [undefined, 20], [NaN, 20], [Infinity, 20],
    [0, 20], [9, 20], [10, 20], [11, 21], [45, 55], [180, 190],
  ])('a walk of %s minutes allows %s', (walk, allowance) => {
    expect(setupMinutesFor(walk)).toBe(allowance);
  });
});

describe('a caller that leaves the allowance out', () => {
  it.each([
    ['leaveByParts', () => leaveByParts(AUGUST_SUNSET, 66)],
    ['arrivalTime', () => arrivalTime(AUGUST_SUNSET)],
  ])('%s throws under test, so it cannot slip through', (name, call) => {
    expect(call).toThrow(/setupMinutes is required/);
  });

  it('gets the usual twenty minutes in production rather than no time at all', () => {
    vi.stubEnv('MODE', 'production');
    try {
      expect(leaveByParts(AUGUST_SUNSET, 66).time).toBe('19:45');
      expect(arrivalTime(AUGUST_SUNSET, undefined)).toBe('20:51');
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
