import { vi } from 'vitest';

/**
 * The module replacements the {@code SchedulerView} suites share, as factories for their own {@code vi.mock} calls:
 * {@code vi.mock(path, async () => (await import('./schedulerApiMocks.js')).schedulerApiMock())}. Only {@code vi} is
 * imported here: a factory that imports a module reaching a mocked path would deadlock.
 */

/** Every call of {@code api/schedulerApi}. */
export const schedulerApiMock = () => ({
  fetchSchedulerDay: vi.fn(),
  fetchSchedulerJobs: vi.fn(),
  fetchSchedulerSummary: vi.fn(),
  fetchJobDetail: vi.fn(),
  updateJobSchedule: vi.fn(),
  pauseJob: vi.fn(),
  resumeJob: vi.fn(),
  triggerJob: vi.fn(),
  fetchSolarPreview: vi.fn(),
  switchScheduleType: vi.fn(),
  previewSchedule: vi.fn(),
});

/** The sky-rating eval's schedule switch ({@code api/skyRatingEvalApi}). */
export const skyEvalScheduleMock = () => ({
  getSkyRatingEvalSchedule: vi.fn(),
  setSkyRatingEvalScheduled: vi.fn(),
});
