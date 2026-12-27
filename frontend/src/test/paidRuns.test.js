import { describe, it, expect, vi } from 'vitest';
import {
  AURORA_FORECAST_RUN, SKY_CHECK_RUN, claimPaidRun, dropRunAnswer, isPaidRunOut, keepRunAnswer, releasePaidRun,
  resetPaidRunsForTests, runSession, subscribePaidRuns,
} from '../utils/paidRuns.js';

describe('paidRuns', () => {
  it('gives a run to one claimant until it is released', () => {
    expect(claimPaidRun('a')).toBe(true);
    expect(claimPaidRun('a')).toBe(false);
    expect(claimPaidRun('b')).toBe(true);

    releasePaidRun('a');

    expect(isPaidRunOut('a')).toBe(false);
    expect(isPaidRunOut('b')).toBe(true);
    expect(claimPaidRun('a')).toBe(true);
  });

  it('tells a listener of each change and of nothing else, until it unsubscribes', () => {
    const listener = vi.fn();
    const stop = subscribePaidRuns(listener);

    claimPaidRun('a');
    claimPaidRun('a');
    releasePaidRun('never-claimed');
    releasePaidRun('a');
    expect(listener).toHaveBeenCalledTimes(2);

    stop();
    claimPaidRun('a');
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('does not let a Sky Eval check block the aurora run, nor the aurora run the check', () => {
    expect(claimPaidRun(SKY_CHECK_RUN)).toBe(true);
    expect(claimPaidRun(AURORA_FORECAST_RUN)).toBe(true);
    releasePaidRun(SKY_CHECK_RUN);

    expect(claimPaidRun(SKY_CHECK_RUN)).toBe(true);
  });

  it('forgets everything on reset', () => {
    claimPaidRun('a');

    resetPaidRunsForTests();

    expect(isPaidRunOut('a')).toBe(false);
  });
});

describe('the run answer', () => {
  it('tells listeners when it is kept and when it is dropped, but not when there was none', () => {
    resetPaidRunsForTests();
    const listener = vi.fn();
    subscribePaidRuns(listener);

    keepRunAnswer('Sent.', runSession());
    dropRunAnswer();
    dropRunAnswer();

    expect(listener).toHaveBeenCalledTimes(2);
  });
});
