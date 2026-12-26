import { describe, it, expect, vi } from 'vitest';
import {
  isWriteOut, reportRefusal, resetTravelWrites, subscribeTravelWrites, trackWrite, travelWrites,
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

  it('keeps one refusal for each thing, the latest', () => {
    reportRefusal({ kind: 'save', id: 1, message: 'first' });
    reportRefusal({ kind: 'save', id: 2, message: 'other range' });
    reportRefusal({ kind: 'add', id: null, message: 'an add' });
    reportRefusal({ kind: 'save', id: 1, message: 'second' });
    expect(travelWrites().refusals.map((refusal) => refusal.message)).toEqual(['other range', 'an add', 'second']);
  });
});
