// Shared set-up for the Scheduler view and day-hook pins. The `vi.mock` calls stay in each test file (they are hoisted
// per file); the factories live here.

import { vi } from 'vitest';
import { act } from '@testing-library/react';

/** Every function of `api/schedulerApi`, as a fresh mock. */
export const schedulerApiMock = () => Object.fromEntries([
  'fetchSchedulerDay', 'fetchSchedulerJobs', 'fetchSchedulerSummary', 'fetchJobDetail', 'fetchSolarPreview',
  'updateJobSchedule', 'pauseJob', 'resumeJob', 'triggerJob', 'switchScheduleType', 'previewSchedule',
].map((name) => [name, vi.fn()]));

/** A promise a test settles when it likes. */
export function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}

/** Lets every pending promise and zero-delay timer run (fake timers). */
export const settle = () => act(async () => { await vi.advanceTimersByTimeAsync(0); });

/** Moves the fake clock on, running the timers that fall due. */
export const elapse = (ms) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

/** Sets what {@code document.visibilityState} reads and announces the change. */
export function setVisibility(state) {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
  act(() => { document.dispatchEvent(new Event('visibilitychange')); });
}

/** Puts {@code document.visibilityState} back to the environment's own. */
export const resetVisibility = () => { delete document.visibilityState; };

/** Moves the address to {@code hash} the way Back, Forward or a pasted link does: a {@code hashchange}. */
export function goToHash(hash) {
  act(() => {
    window.history.replaceState(null, '', hash);
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  });
}
