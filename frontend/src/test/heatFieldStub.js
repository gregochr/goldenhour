import { vi } from 'vitest';

/*
 * `utils/heatField.js` with no geography and a flat projection, for a suite that mounts the shell and is not about the
 * canvas. A factory, not a `vi.mock`: the suite keeps the call, so its own mocks are the only ones in force:
 *
 *   vi.mock('../utils/heatField.js', async (importOriginal) => (await import('./heatFieldStub.js')).heatFieldStub(importOriginal));
 */
export const heatFieldStub = async (importOriginal) => ({
  ...await importOriginal(),
  load: vi.fn(() => Promise.resolve({ type: 'FeatureCollection', features: [] })),
  land: vi.fn(() => ({ type: 'FeatureCollection', features: [] })),
  drawGeo: vi.fn(() => ([lng, lat]) => [lng * 10, lat * 10]),
});
