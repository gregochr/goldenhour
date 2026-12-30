import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { progressSitsInPanel, runsListFacts } from '../utils/runsViewFacts.js';

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-27T12:00:00Z'));
});
afterEach(() => vi.useRealTimers());

const view = (data) => ({ data, updatedAt: null, error: null });

describe('runsListFacts', () => {
  it('names the day tab after the day the server showed, not today', () => {
    const facts = runsListFacts(
      { view: 'day' },
      { day: view({ date: '2026-12-20', isToday: false }), cost: view(), timing: view(), weather: view() },
      null,
    );
    expect(facts.dayWord).toContain('20');
    expect(facts.dayWord).not.toBe('Today');
  });
});

describe('progressSitsInPanel', () => {
  const panel = (over) => progressSitsInPanel({
    isSplit: false, jobId: 4, activeRunId: 4, job: { error: null, notFound: false }, ...over,
  });

  it('moves the progress into the panel open on the followed run', () => {
    expect(panel()).toBe(true);
  });

  it('keeps it on the list when no job panel is open and no run is followed', () => {
    expect(panel({ jobId: null, activeRunId: null })).toBe(false);
  });
});
