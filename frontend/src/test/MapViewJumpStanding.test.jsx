/**
 * `MapView` tells the heat camera when a jump is standing. The camera cannot be watched doing it here: the mocked map
 * draws its children at once, so the controller is up before any door applies, unlike react-leaflet's.
 */
import { describe, it, expect, vi } from 'vitest';
import { mapViewState } from './mapViewMocks.jsx';
import { installGlanceHooks } from './mapViewGlanceHarness.jsx';
import { heatProp, TODAY } from './mapViewGlanceFixtures.js';

const seen = vi.hoisted(() => ({ heatBounds: null }));
vi.mock('../components/map/camera/HeatBoundsController.jsx', () => ({
  default: (props) => { seen.heatBounds = props; return null; },
}));

const { renderMap } = installGlanceHooks();

describe('MapView: the heat camera is told of a standing jump', () => {
  it('not before a jump, and while a region door\'s jump stands', async () => {
    mapViewState.fits.length = 0;
    const view = await renderMap({ heat: heatProp(), planHandoff: null });
    expect(seen.heatBounds.jumpStanding).toBe(false);

    await view.again({
      heat: heatProp(),
      planHandoff: {
        source: 'plan', nonce: 1, date: TODAY, eventType: 'SUNSET', region: heatProp().spots[0].regionName,
      },
    });

    expect(seen.heatBounds.jumpStanding).toBe(true);
  });

  it.each([
    ['a points door', { focusPoints: [[54.6, -3.1]] }],
    ['a warning door', { warnFilter: { warningId: 'a', regionId: null } }],
  ])('%s with no jump standing asks the camera to keep nothing', async (_name, extra) => {
    const view = await renderMap({ heat: heatProp(), planHandoff: null });

    await view.again({
      heat: heatProp(),
      planHandoff: { source: 'plan', nonce: 1, date: TODAY, eventType: 'SUNSET', ...extra },
    });

    expect(seen.heatBounds.keepViewMark).toBe(0);
  });
});
