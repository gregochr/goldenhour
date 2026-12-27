import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readRunsQuery, writeRunsQuery } from '../utils/runsQuery.js';

const NOW = new Date('2026-11-04T12:00:00Z');

beforeEach(() => {
  window.history.replaceState(null, '', '#manage/runs');
});

afterEach(() => {
  window.history.replaceState(null, '', '#');
});

describe('the Runs address keeps a type list readable', () => {
  it('writes the commas of a type list literally when it is the only key', () => {
    writeRunsQuery({ type: 'OVERNIGHT,EVENING' });
    expect(window.location.hash).toBe('#manage/runs?type=OVERNIGHT,EVENING');
  });

  it('writes them literally after another key too', () => {
    writeRunsQuery({ view: 'cost', type: 'OVERNIGHT,EVENING' });
    expect(window.location.hash).toBe('#manage/runs?view=cost&type=OVERNIGHT,EVENING');
  });

  it('leaves a comma in another key encoded', () => {
    writeRunsQuery({ view: 'cost', filter: 'a,b' });
    expect(window.location.hash).toBe('#manage/runs?view=cost&filter=a%2Cb');
  });
});

describe('a range in the address', () => {
  it('reads a whole number of days and the word all', () => {
    window.history.replaceState(null, '', '#manage/runs?view=cost&range=30');
    expect(readRunsQuery(NOW).range).toBe(30);
    window.history.replaceState(null, '', '#manage/runs?view=cost&range=ALL');
    expect(readRunsQuery(NOW).range).toBe('all');
  });

  it('reads a range with letters beside the digits as none, rather than as the digits', () => {
    window.history.replaceState(null, '', '#manage/runs?view=cost&range=30d');
    expect(readRunsQuery(NOW).range).toBeNull();
    window.history.replaceState(null, '', '#manage/runs?view=cost&range=d30');
    expect(readRunsQuery(NOW).range).toBeNull();
  });
});
