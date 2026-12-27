import { describe, it, expect, vi } from 'vitest';
import {
  clearAddRefusals, isWriteOut, reportRefusal, forgetTravelWrites, subscribeTravelWrites, trackWrite, travelWrites,
} from '../utils/travelWrites.js';
import { deferred } from './travelCalendarHarness.jsx';

describe('the travel writes that are out', () => {
  it('keeps one listed until it answers, whether it succeeds or not', async () => {
    const request = deferred();
    trackWrite('remove', 3, request.promise).catch(() => {});
    expect([isWriteOut('remove', 3), isWriteOut('save', 3), isWriteOut('remove', 4)]).toEqual([true, false, false]);
    const [write] = travelWrites().out;
    request.reject(new Error('down'));
    await write.settled;
    expect(isWriteOut('remove', 3)).toBe(false);
  });

  it.each([
    ['succeeds', (request) => request.resolve('made')],
    ['is refused', (request) => request.reject(new Error('down'))],
  ])('tells the sender nothing when a forgotten write %s', async (_, answer) => {
    const request = deferred();
    const heard = vi.fn();
    trackWrite('save', 1, request.promise).then(heard, heard);
    const [write] = travelWrites().out;
    forgetTravelWrites();
    answer(request);
    await write.settled;
    await Promise.resolve();
    expect(heard).not.toHaveBeenCalled();
  });

  it('hands the sender the answer otherwise', async () => {
    await expect(trackWrite('add', null, Promise.resolve('made'))).resolves.toBe('made');
  });

  it('says nothing when a write answers after it was forgotten', async () => {
    const request = deferred();
    trackWrite('add', null, request.promise);
    const [write] = travelWrites().out;
    forgetTravelWrites();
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

  it('drops the refused adds alone, keeping a refused save', () => {
    reportRefusal({ kind: 'save', id: 1, message: 'a save' });
    reportRefusal({ kind: 'add', id: null, message: 'an add' });
    clearAddRefusals();
    expect(travelWrites().refusals.map((refusal) => refusal.message)).toEqual(['a save']);
  });
});

describe('sending an add', () => {
  const refusal = (endDate) => ({
    kind: 'add', id: null, days: { startDate: '2026-11-04', endDate }, message: endDate,
  });

  it('answers the refusal of the same days only', () => {
    forgetTravelWrites();
    reportRefusal(refusal('2026-11-05'));
    reportRefusal(refusal('2026-11-06'));
    void trackWrite('add', null, new Promise(() => {}), { startDate: '2026-11-04', endDate: '2026-11-05' });
    expect(travelWrites().refusals.map((each) => each.message)).toEqual(['2026-11-06']);
  });
});
