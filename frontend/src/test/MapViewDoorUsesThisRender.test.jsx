/**
 * A door's landing effect calls `jumpToRegion` as it stands in the render the door arrived in (mapview-split-plan.md
 * section 5, step M0). A split that keeps an older render's copy of it (a memo or a ref with stale inputs) compiles,
 * lints and passed every other test, so these two deliver the door in the same render as the thing the jump reads.
 *
 * <p>What breaks if these fail: a door to a region that has only just been served frames nothing; a door to a region
 * that has just left the reader's area leaves the map scoped to the area, with the door's own places filtered out.
 */
import {
  describe, it, expect, beforeEach, afterEach,
} from 'vitest';
import { act, fireEvent, screen } from '@testing-library/react';
import { listeningMap, mapViewState } from './mapViewMocks.jsx';
import { installGlanceHooks } from './mapViewGlanceHarness.jsx';
import { AMBER, heatProp, TODAY } from './mapViewGlanceFixtures.js';
import { VIEW_FRAMED_EVENT, VIEW_TAKEN_EVENT } from '../components/map/camera/cameraGeometry.js';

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

/** A points door's pins: two, since a single one is framed by the area instead (`usePlanDoor` `doorCamera`). */
const twoPins = () => heatProp().spots.slice(0, 2).map((s) => [s.lat, s.lng]);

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
  it.each([
    ['a points door', () => door({ focusPoints: twoPins() })],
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

    await view.again({ heat: heatProp(), planHandoff: door({ focusPoints: twoPins() }) });

    fireEvent.click(screen.getByTestId('wf-filters-chip'));
    expect(screen.getByTestId('wf-filters-scope-all').getAttribute('aria-pressed')).toBe('true');
  });
});

describe('the camera when such a door drops the jump', () => {
  const jumpOutside = () => {
    fireEvent.click(screen.getByTestId('wf-jump-chip'));
    fireEvent.click(screen.getAllByTestId('wf-jump-row')
      .find((r) => r.textContent.includes(outside().regionName)));
  };
  const jumpInside = () => {
    fireEvent.click(screen.getByTestId('wf-jump-chip'));
    fireEvent.click(screen.getAllByTestId('wf-jump-row')
      .find((r) => r.textContent.includes(heatProp().areaSpots[0].regionName)));
  };
  const door = (extra) => ({ source: 'plan', nonce: 3, date: TODAY, eventType: 'SUNSET', ...extra });
  const warningDoor = () => door({ warnFilter: { warningId: AMBER.warningId, regionId: null } });

  /** Jumps, delivers the door, and returns the fits it caused. */
  async function fitsFor(jump, handoff, inView = true) {
    const view = await renderMap({ heat: heatProp(), planHandoff: null });
    jump();
    mapViewState.inView = inView;
    mapViewState.fits.length = 0;
    await view.again({ heat: heatProp(), planHandoff: handoff });
    return mapViewState.fits.map((f) => f.bounds);
  }

  it.each([['outside', jumpOutside], ['inside', jumpInside]])(
    'a points door after a jump %s the area: its pins are the only fit',
    async (_name, jump) => {
      const pins = twoPins();
      const fits = await fitsFor(jump, door({ focusPoints: pins }));
      expect(fits).toEqual([expect.objectContaining({ points: pins })]);
    },
  );

  it('a warning door whose places are in view moves nothing', async () => {
    expect(await fitsFor(jumpOutside, warningDoor())).toEqual([]);
  });

  it('a warning door whose places are elsewhere makes one fit, on them', async () => {
    const fits = await fitsFor(jumpOutside, warningDoor(), false);
    expect(fits).toEqual([expect.objectContaining({ points: expect.any(Array) })]);
    expect(fits[0].points).toHaveLength(AMBER.locationIds.length);
  });
});

describe('the sub-regions segment with a jump standing', () => {
  it('gives the scope row back what the jump widened', async () => {
    const heat = { ...heatProp(), shaped: true, allowedBounds: [[54.4, -3.2], [55.2, -1.4]] };
    await renderMap({ heat, planHandoff: null });
    fireEvent.click(screen.getByTestId('wf-jump-chip'));
    fireEvent.click(screen.getAllByTestId('wf-jump-row')
      .find((r) => r.textContent.includes(outside().regionName)));

    fireEvent.click(screen.getByTestId('wf-filters-chip'));
    fireEvent.click(screen.getByTestId('wf-filters-scope-picks'));

    expect(screen.getByTestId('wf-filters-scope-home').getAttribute('aria-pressed')).toBe('true');
  });
});

describe('drive times landing after a door has framed or kept its places', () => {
  beforeEach(() => {
    mapViewState.liveMap = listeningMap();
    mapViewState.inView = true;
  });
  afterEach(() => { mapViewState.liveMap = null; });

  const door = (extra) => ({ source: 'plan', nonce: 3, date: TODAY, eventType: 'SUNSET', ...extra });
  const warningDoor = () => door({ warnFilter: { warningId: AMBER.warningId, regionId: null } });
  /** The area box the drive times bring, narrower than the one the map was framed on. */
  const LATE = [[54.9, -1.9], [55.6, -1.4]];

  /** Delivers the door, then the drive times; `between` runs after the door. Returns the fits after `between`. */
  async function fitsAfterDriveTimes(handoff, { inView = true, between, ...props } = {}) {
    const view = await renderMap({ heat: heatProp(), planHandoff: null, ...props });
    mapViewState.inView = inView;
    await view.again({ heat: heatProp(), planHandoff: handoff });
    between?.();
    mapViewState.fits.length = 0;
    await view.again({ heat: { ...heatProp(), areaBounds: LATE }, planHandoff: handoff });
    return mapViewState.fits.map((f) => f.bounds);
  }

  it('leaves the camera on a warning door\'s places that were already in view', async () => {
    expect(await fitsAfterDriveTimes(warningDoor())).toEqual([]);
  });

  it('leaves the camera on a points door\'s pins', async () => {
    expect(await fitsAfterDriveTimes(door({ focusPoints: twoPins() }))).toEqual([]);
  });

  it('holds for a second warning door on the same map', async () => {
    const view = await renderMap({ heat: heatProp(), planHandoff: null });
    await view.again({ heat: heatProp(), planHandoff: warningDoor() });
    await view.again({ heat: heatProp(), planHandoff: { ...warningDoor(), nonce: 4 } });
    mapViewState.fits.length = 0;
    await view.again({ heat: { ...heatProp(), areaBounds: LATE }, planHandoff: { ...warningDoor(), nonce: 4 } });
    expect(mapViewState.fits).toEqual([]);
  });

  it('says it framed the view, never that Ask took it', async () => {
    const fire = vi.spyOn(mapViewState.liveMap.map, 'fire');
    await fitsAfterDriveTimes(warningDoor());
    const said = fire.mock.calls.map(([name]) => name);
    expect(said).toContain(VIEW_FRAMED_EVENT);
    expect(said).not.toContain(VIEW_TAKEN_EVENT);
  });

  it('lets go at the next scope press', async () => {
    const press = () => {
      fireEvent.click(screen.getByTestId('wf-filters-chip'));
      fireEvent.click(screen.getByTestId('wf-filters-scope-home'));
    };
    expect(await fitsAfterDriveTimes(warningDoor(), { between: press })).toEqual([LATE]);
  });

  it('holds nothing for a warning in force on no window here', async () => {
    const later = { ...AMBER, validFrom: '2031-01-01T00:00:00Z', validTo: '2031-01-01T23:00:00Z' };
    expect(await fitsAfterDriveTimes(warningDoor(), { warnings: [later] })).toEqual([LATE]);
  });

  it('holds nothing for the reader\'s own "Show on map" on places already in view', async () => {
    const view = await renderMap({ heat: heatProp(), planHandoff: null });
    fireEvent.click(screen.getByTestId('map-warning-chip'));
    await act(async () => { fireEvent.click(screen.getByTestId('map-warning-where-toggle')); });
    mapViewState.fits.length = 0;

    await view.again({ heat: { ...heatProp(), areaBounds: LATE }, planHandoff: null });

    expect(mapViewState.fits.map((f) => f.bounds)).toEqual([LATE]);
  });
});
