import { describe, it, expect } from 'vitest';
import {
  allFresh, isOpen, openFromMs, planInstants, roundToFive,
} from '../utils/tripPlanTime.js';

const at = (iso) => Date.parse(iso);

describe('planInstants', () => {
  it('opens an hour before the earliest leave-by, and no later than two hours before the event', () => {
    const got = planInstants([
      { eventMs: at('2026-05-10T08:00:00Z'), leaveMs: at('2026-05-10T06:00:00Z') },
      { eventMs: at('2026-05-10T08:05:00Z'), leaveMs: at('2026-05-10T07:00:00Z') },
    ]);
    expect(got).toStrictEqual({
      eventMs: at('2026-05-10T08:00:00Z'),
      nominalMs: at('2026-05-10T05:00:00Z'),
      fallbackMs: at('2026-05-10T05:30:00Z'),
    });
  });

  it('uses two hours before the event when that is earlier than the leave-by rule', () => {
    const got = planInstants([{ eventMs: at('2026-05-10T08:00:00Z'), leaveMs: at('2026-05-10T07:30:00Z') }]);
    expect(got.nominalMs).toBe(at('2026-05-10T06:00:00Z'));
    expect(got.fallbackMs).toBe(at('2026-05-10T07:00:00Z'));
  });

  it('with no drive times opens two hours before and falls back an hour and a half before the event', () => {
    const got = planInstants([{ eventMs: at('2026-05-10T08:00:00Z'), leaveMs: null }]);
    expect(got.nominalMs).toBe(at('2026-05-10T06:00:00Z'));
    expect(got.fallbackMs).toBe(at('2026-05-10T06:30:00Z'));
  });

  it('is null when no event instant is known', () => {
    expect(planInstants([{ eventMs: null, leaveMs: null }])).toBeNull();
    expect(planInstants([])).toBeNull();
  });
});

describe('allFresh and isOpen', () => {
  const instants = { nominalMs: 100, fallbackMs: 200 };
  const update = (...places) => ({ places });
  const fresh = { state: 'RATED', fresh: true };
  const old = { state: 'RATED', fresh: false };

  it('asks every available place to be fresh, ignoring an unavailable one', () => {
    expect(allFresh(update(fresh, { state: 'UNAVAILABLE', fresh: false }))).toBe(true);
    expect(allFresh(update(fresh, old))).toBe(false);
    expect(allFresh(update({ state: 'UNAVAILABLE', fresh: false }))).toBe(false);
    expect(allFresh(null)).toBe(false);
  });

  it('is shut before the nominal time, whatever the update says', () => {
    expect(isOpen(instants, update(fresh), 99)).toBe(false);
  });

  it('opens at the nominal time once everything is fresh, else at the fallback', () => {
    expect(isOpen(instants, update(fresh), 100)).toBe(true);
    expect(isOpen(instants, update(old), 199)).toBe(false);
    expect(isOpen(instants, update(old), 200)).toBe(true);
    expect(isOpen(instants, null, 200)).toBe(true);
    expect(isOpen(null, null, 500)).toBe(false);
  });

  it('says the nominal time while it is to come and then the fallback, to five minutes', () => {
    const times = { nominalMs: at('2026-05-10T05:12:00Z'), fallbackMs: at('2026-05-10T05:43:00Z') };
    expect(openFromMs(times, at('2026-05-10T04:00:00Z'))).toBe(at('2026-05-10T05:10:00Z'));
    expect(openFromMs(times, at('2026-05-10T05:20:00Z'))).toBe(at('2026-05-10T05:45:00Z'));
    expect(roundToFive(at('2026-05-10T05:13:00Z'))).toBe(at('2026-05-10T05:15:00Z'));
  });
});
