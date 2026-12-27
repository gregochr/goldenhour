import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import readInTime, { READ_LIMIT_MS } from '../utils/readInTime.js';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('readInTime', () => {
  it.each([
    ['true when the list was read', () => true, true],
    ['true when the read says nothing', () => undefined, true],
    ['false when the read says it failed', () => false, false],
    ['false when the read throws', () => { throw new Error('boom'); }, false],
    ['false when the read rejects', () => Promise.reject(new Error('boom')), false],
  ])('answers %s', async (_what, read, expected) => {
    await expect(readInTime(read)).resolves.toBe(expected);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('lets go after the limit', async () => {
    const answer = readInTime(() => new Promise(() => {}));
    await vi.advanceTimersByTimeAsync(READ_LIMIT_MS);
    await expect(answer).resolves.toBe(false);
  });
});
