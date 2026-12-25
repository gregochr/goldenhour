import { describe, it, expect, vi } from 'vitest';
import {
  isWriteOut, resetTravelWrites, subscribeTravelWrites, trackWrite, travelWrites,
} from '../utils/travelWrites.js';
import { deferred } from './travelCalendarHarness.jsx';

describe('the travel writes that are out', () => {
  it('keeps one listed until it answers, whether it succeeds or not', async () => {
    const request = deferred();
    const returned = trackWrite('remove', 3, request.promise);
    expect(returned).toBe(request.promise);
    expect([isWriteOut('remove', 3), isWriteOut('save', 3), isWriteOut('remove', 4)]).toEqual([true, false, false]);
    const [write] = travelWrites().out;
    request.reject(new Error('down'));
    await write.settled;
    expect(isWriteOut('remove', 3)).toBe(false);
  });

  it('says nothing when a write answers after it was forgotten', async () => {
    const request = deferred();
    trackWrite('add', null, request.promise);
    const [write] = travelWrites().out;
    resetTravelWrites();
    const listener = vi.fn();
    const unsubscribe = subscribeTravelWrites(listener);
    request.resolve();
    await write.settled;
    expect(listener).not.toHaveBeenCalled();
    unsubscribe();
  });
});
