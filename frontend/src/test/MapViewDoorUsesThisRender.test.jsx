/**
 * A door's landing effect calls `jumpToRegion` as it stands in the render the door arrived in (mapview-split-plan.md
 * section 5, step M0). A split that keeps an older render's copy of it (a memo or a ref with stale inputs) compiles,
 * lints and passed every other test, so these two deliver the door in the same render as the thing the jump reads.
 *
 * <p>What breaks if these fail: a door to a region that has only just been served frames nothing; a door to a region
 * that has just left the reader's area leaves the map scoped to the area, with the door's own places filtered out.
 */
import { describe, it, expect } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import { mapViewState } from './mapViewMocks.jsx';
import { installGlanceHooks } from './mapViewGlanceHarness.jsx';
import { heatProp, TODAY } from './mapViewGlanceFixtures.js';

const { renderMap } = installGlanceHooks();

/** A region outside the reader's area, taken from the shared fixtures: the one spot `areaSpots` leaves out. */
const outside = () => {
  const heat = heatProp();
  const inArea = new Set(heat.areaSpots.map((s) => s.regionName));
  return heat.spots.find((s) => !inArea.has(s.regionName));
};

const regionDoor = (region) => ({
  source: 'plan', nonce: 2, date: TODAY, eventType: 'SUNSET', region, minRating: null, limitMinutes: null,
  locationName: null,
});

const everywherePressed = () => {
  fireEvent.click(screen.getByTestId('wf-filters-chip'));
  return screen.getByTestId('wf-filters-scope-all').getAttribute('aria-pressed');
};

/** Whether the last fit the camera made holds the spot. */
const lastFitHolds = (spot) => {
  const [[south, west], [north, east]] = mapViewState.fits.at(-1).bounds;
  return spot.lat >= south && spot.lat <= north && spot.lng >= west && spot.lng <= east;
};

describe('a region door reads the render it arrived in', () => {
  it('frames a region whose places arrive with it', async () => {
    const target = outside();
    const without = { ...heatProp(), spots: heatProp().areaSpots };
    const view = await renderMap({ heat: without, planHandoff: null });
    mapViewState.fits.length = 0;

    await view.again({ heat: heatProp(), planHandoff: regionDoor(target.regionName) });

    expect(mapViewState.fits.length).toBeGreaterThan(0);
    expect(lastFitHolds(target)).toBe(true);
    expect(everywherePressed()).toBe('true');
  });

  it('widens the scope for a region that left the reader\'s area as the door arrived', async () => {
    const target = outside();
    const allInArea = { ...heatProp(), areaSpots: heatProp().spots };
    const view = await renderMap({ heat: allInArea, planHandoff: null });

    await view.again({ heat: heatProp(), planHandoff: regionDoor(target.regionName) });

    expect(everywherePressed()).toBe('true');
  });
});
