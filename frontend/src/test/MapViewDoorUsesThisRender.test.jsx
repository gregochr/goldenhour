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

describe('a points or warning door after a jump outside the area', () => {
  const jumpTo = (name) => {
    fireEvent.click(screen.getByTestId('wf-jump-chip'));
    fireEvent.click(screen.getAllByTestId('wf-jump-row').find((r) => r.textContent.includes(name)));
  };
  const resetRow = () => {
    fireEvent.click(screen.getByTestId('wf-jump-chip'));
    return screen.getByTestId('wf-jump-reset').textContent;
  };
  /** A door with no region and no place, as a multi-region window or a warning lane sends. */
  const door = (extra) => ({ source: 'plan', nonce: 3, date: TODAY, eventType: 'SUNSET', ...extra });
  const points = () => [[heatProp().spots[0].lat, heatProp().spots[0].lng]];

  it.each([
    ['a points door', () => door({ focusPoints: points() })],
    ['a warning door', () => door({ warnFilter: { warningId: 'w1' } })],
  ])('%s puts the scope back, so the next jump returns to My area', async (_name, make) => {
    const target = outside();
    const view = await renderMap({ heat: heatProp(), planHandoff: null });
    jumpTo(target.regionName);

    await view.again({ heat: heatProp(), planHandoff: make() });

    expect(everywherePressed()).toBe('false');
    jumpTo(target.regionName);
    expect(resetRow()).toContain('Back to My area');
  });

  it('leaves Everywhere to a reader who chose it', async () => {
    const view = await renderMap({ heat: heatProp(), planHandoff: null });
    everywherePressed();
    fireEvent.click(screen.getByTestId('wf-filters-scope-all'));
    jumpTo(outside().regionName);

    await view.again({ heat: heatProp(), planHandoff: door({ focusPoints: points() }) });

    fireEvent.click(screen.getByTestId('wf-filters-chip'));
    expect(screen.getByTestId('wf-filters-scope-all').getAttribute('aria-pressed')).toBe('true');
  });
});
