/**
 * The heat strip suites' shared `heatField` stub: the real module with its network and canvas edges replaced, so a card
 * renders without fetching the vendored topology. A `vi.mock` factory must stay in each file (it is hoisted), so a
 * suite calls this from inside its own factory: `vi.mock('../utils/heatField.js', async (importOriginal) =>
 * (await import('./heatStripMocks.js')).stubHeatField(await importOriginal()))`.
 *
 * @param {object} actual the real `heatField` module
 * @returns {object} the module with `load`, `land` and `drawGeo` stubbed
 */
import { vi } from 'vitest';

export function stubHeatField(actual) {
  return {
    ...actual,
    load: vi.fn(() => Promise.resolve({ type: 'FeatureCollection', features: [] })),
    land: vi.fn(() => ({ type: 'FeatureCollection', features: [] })),
    drawGeo: vi.fn(() => null),
  };
}
