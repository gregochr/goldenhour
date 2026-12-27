import { vi } from 'vitest';

/*
 * The two API modules a suite mounting the Plan shell with Ask replaces. Factories, not `vi.mock` calls: the suite keeps
 * the calls, so its own mocks are the only ones in force:
 *
 *   vi.mock('../api/askApi.js', async (importOriginal) => (await import('./askShellApiMocks.js')).askApiMock(importOriginal));
 */

/** An almanac with nothing in it. */
export const almanacApiMock = () => ({
  getAlmanac: vi.fn(() => Promise.resolve({
    builtFor: '2026-10-05', bands: null, counts: null, conditions: [], entries: [],
  })),
  ALMANAC_DAYS: 90,
});

/** The Ask API with its four endpoints as spies, everything else real. */
export const askApiMock = async (importOriginal) => ({
  ...await importOriginal(),
  getReady: vi.fn(),
  ask: vi.fn(),
  getAskSettings: vi.fn(),
  markReadyOpened: vi.fn(() => Promise.resolve()),
});
