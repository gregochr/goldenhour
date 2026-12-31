/**
 * The plan door's behaviour that no other suite holds (mapview-split-plan.md, M21): what a lens keeps of the reader's
 * own filters, what the door's note goes on saying, and the window a place door with none of its own leaves the map on.
 */
import { describe, it, expect, vi } from 'vitest';
import { act, fireEvent, screen } from '@testing-library/react';
import { peekRestingHeight } from '../utils/askPeek.js';
import { mapViewState } from './mapViewMocks.jsx';
import { installGlanceHooks } from './mapViewGlanceHarness.jsx';
import { heatProp, locations, TODAY } from './mapViewGlanceFixtures.js';
import { night as servedNight, NIGHTS_PENDING, readyNights } from './nightFixtures.js';

const { renderMap } = installGlanceHooks();

const door = (extra = {}) => ({
  source: 'plan', nonce: 1, date: TODAY, eventType: 'SUNSET', region: null, minRating: null, limitMinutes: null,
  locationName: null, ...extra,
});

/** Every other place is on the coast, and all of them are dark enough for the dark-sky filter. */
const mixed = () => locations().map((l, i) => ({
  ...l, locationType: [i % 2 ? 'SEASCAPE' : 'LANDSCAPE'], bortleClass: 2,
}));

const press = (testId) => act(async () => { fireEvent.click(screen.getByTestId(testId)); });
const openFilters = () => press('wf-filters-chip');
const note = () => screen.queryByTestId('wf-filters-door-lens-text')?.textContent ?? null;
const subjectOn = (type) => screen.getByTestId(`location-type-filter-${type}`).className.split(' ').includes('on');
const darkOn = () => screen.getByTestId('dark-sky-filter-toggle').className.split(' ').includes('on');
const liftLens = async () => {
  await press('wf-filters-door-lens-clear');
  if (!screen.queryByTestId('dark-sky-filter-toggle')) await openFilters();
};
const windowName = () => screen.getByTestId('wf-win-pill').textContent;

describe('what lifting a door\'s lens keeps of the reader\'s own filters', () => {
  const coastal = () => door({ filterAction: 'SEASCAPE', eventType: 'SUNSET' });

  async function underDoor(lensDoor) {
    const view = await renderMap({ locations: mixed(), planHandoff: null });
    await view.again({ locations: mixed(), planHandoff: lensDoor });
    await openFilters();
    return view;
  }

  it('keeps a subject the reader added under it', async () => {
    await underDoor(coastal());
    await press('location-type-filter-LANDSCAPE');

    await liftLens();

    expect(subjectOn('LANDSCAPE')).toBe(true);
    expect(subjectOn('SEASCAPE')).toBe(false);
  });

  it('keeps the door\'s own subject when the reader switched it off and then on again', async () => {
    await underDoor(coastal());
    await press('location-type-filter-SEASCAPE');
    await press('location-type-filter-SEASCAPE');

    await liftLens();

    expect(subjectOn('SEASCAPE')).toBe(true);
  });

  it('keeps dark sky when the reader switched it on under a door that did not', async () => {
    await underDoor(coastal());
    await press('dark-sky-filter-toggle');

    await liftLens();

    expect(darkOn()).toBe(true);
  });

  it('keeps the door\'s own dark sky when the reader switched it off and then on again', async () => {
    await underDoor(door({ darkSky: true }));
    await press('dark-sky-filter-toggle');
    await press('dark-sky-filter-toggle');

    await liftLens();

    expect(darkOn()).toBe(true);
  });
});

describe('what the door\'s note goes on saying', () => {
  it('drops the dark-sky words once the reader switches it off', async () => {
    const view = await renderMap({ locations: mixed(), planHandoff: null });
    await view.again({ locations: mixed(), planHandoff: door({ darkSky: true, minRating: 3 }) });
    await openFilters();
    expect(note()).toContain('dark-sky spots');

    await press('dark-sky-filter-toggle');

    expect(note()).not.toContain('dark-sky spots');
  });

  it('counts a region the door jumped to as one more on the Filters badge', async () => {
    const badge = () => Number(screen.queryByTestId('wf-filters-badge')?.textContent ?? 0);
    const view = await renderMap({ planHandoff: door({ minRating: 1 }) });
    const without = badge();

    await view.again({ planHandoff: door({ nonce: 2, region: 'The Lakes', minRating: 1 }) });

    expect(badge()).toBe(without + 1);
    await openFilters();
    expect(note()).toContain('The Lakes');
  });

  it('is not rewritten by a window pressed on the map itself', async () => {
    const view = await renderMap({ planHandoff: door({ minRating: 4 }) });

    await view.again({
      planHandoff: { source: 'map', nonce: 2, date: TODAY, eventType: 'SUNRISE', locationName: null },
    });
    await openFilters();

    expect(note()).toContain('Worth it');
  });

  it('goes when the handoff is withdrawn', async () => {
    const view = await renderMap({ planHandoff: door({ minRating: 4 }) });

    await view.again({ planHandoff: null });
    await openFilters();

    expect(note()).toBeNull();
  });
});

describe('a place door with no window of its own', () => {
  const keep = (nonce) => ({ source: 'plan', nonce, locationName: 'Kelso', keepWindow: true });
  const passed = { date: TODAY, targetType: 'SUNRISE', earliestEventTime: `${TODAY}T08:24:00` };
  /** A forecast whose sunrise today is over: the briefing no longer serves it. */
  const afterSunrise = () => {
    const heat = heatProp();
    return { ...heat, windows: heat.windows.filter((w) => w.targetType !== 'SUNRISE') };
  };
  const overProps = () => ({ heat: afterSunrise(), pastSolarWindows: [passed], onSelectDate: vi.fn() });

  it('leaves a sunrise that has passed today', async () => {
    const props = overProps();
    const view = await renderMap({ ...props, planHandoff: door({ eventType: 'SUNRISE' }) });
    expect(windowName()).toMatch(/sunrise/i);

    await view.again({ ...props, planHandoff: keep(2) });

    expect(windowName()).toMatch(/sunset/i);
  });

  it('does not let the window it chose be put back by the load-time one', async () => {
    // The page was opened before sunrise, so auto-selection still says sunrise, and a door has since locked it.
    const props = { ...overProps(), autoEventType: 'SUNRISE' };
    const view = await renderMap({ ...props, planHandoff: door({ eventType: 'SUNRISE' }) });

    await view.again({ ...props, planHandoff: keep(2) });

    expect(windowName()).toMatch(/sunset/i);
  });

  it('leaves an older day the reader loaded, which the briefing lists no past window for', async () => {
    const onSelectDate = vi.fn();
    const older = '2026-01-10';
    const props = { date: older, forecastDates: [older, TODAY], onSelectDate };
    const view = await renderMap({ ...props, planHandoff: null });

    await view.again({ ...props, planHandoff: keep(2) });

    expect(onSelectDate).toHaveBeenCalledWith(TODAY);
  });

  it('leaves the window free to follow the forecast when it chose the automatic one', async () => {
    const props = overProps();
    const view = await renderMap({ ...props, planHandoff: door({ eventType: 'SUNRISE' }) });
    await view.again({ ...props, planHandoff: keep(2) });
    expect(windowName()).toMatch(/sunset/i);

    await view.again({ ...props, autoEventType: 'SUNRISE', planHandoff: keep(2) });

    expect(windowName()).toMatch(/sunrise/i);
  });
});

describe('a window door on the phone', () => {
  it('keeps its best place clear of the place sheet', async () => {
    mapViewState.isMobile = true;
    const height = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(700);
    const view = await renderMap({ homeCoords: { lat: 55, lon: -1.6 }, planHandoff: null });
    mapViewState.fits.length = 0;

    await view.again({
      homeCoords: { lat: 55, lon: -1.6 },
      planHandoff: door({ locationName: 'Kelso', frame: 'home-and-place' }),
    });

    // More than the 150 px floor: the sheet standing over the frame is counted.
    expect(mapViewState.fits.at(-1).options.paddingBottomRight[1]).toBeGreaterThan(150);
    height.mockRestore();
  });

  it('keeps it clear of the sheet already up, at the height that sheet measured', async () => {
    mapViewState.isMobile = true;
    const height = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(700);
    const homeCoords = { lat: 55, lon: -1.6 };
    const view = await renderMap({ homeCoords, planHandoff: door({ locationName: 'Kelso' }) });
    await act(async () => { mapViewState.onSheetHeight(100); });
    mapViewState.fits.length = 0;

    await view.again({
      homeCoords,
      planHandoff: door({ nonce: 2, locationName: 'Kelso', frame: 'home-and-place' }),
    });

    // The peek bar, the sheet's own 100 px and the 24 px margin: not the 385 px cap an unmeasured sheet is given.
    expect(mapViewState.fits.at(-1).options.paddingBottomRight[1]).toBe(peekRestingHeight() + 100 + 24);
    height.mockRestore();
  });
});

describe('a door naming a place the map may not show', () => {
  it('opens no card for a place that is switched off', async () => {
    const off = () => locations().map((l) => (l.name === 'Kelso' ? { ...l, enabled: false } : l));
    const view = await renderMap({ locations: off(), planHandoff: null });

    await view.again({ locations: off(), planHandoff: door({ locationName: 'Kelso' }) });

    expect(screen.queryByTestId('probe-callout-name')).toBeNull();
  });
});

describe('a door arriving on top of something else', () => {
  it('opens a place that arrives in the same commit as the door', async () => {
    const without = locations().filter((l) => l.name !== 'Kelso');
    const view = await renderMap({ locations: without, planHandoff: null });

    await view.again({ locations: locations(), planHandoff: door({ locationName: 'Kelso' }) });

    expect(screen.getByTestId('probe-callout-name').textContent).toBe('Kelso');
  });

  it('keeps a night still waiting for its row from taking the map after a later door', async () => {
    const night = door({ eventType: 'ASTRO', night: { layer: 'ASTRO', date: TODAY } });
    const view = await renderMap({ planHandoff: night, nights: NIGHTS_PENDING });
    const later = door({ nonce: 2, eventType: 'SUNRISE' });

    await view.again({ planHandoff: later, nights: NIGHTS_PENDING });
    await view.again({ planHandoff: later, nights: readyNights([servedNight(TODAY)]) });

    expect(windowName()).toMatch(/sunrise/i);
  });

  it('replaces the area picked in Find with the places the door names', async () => {
    const pick = {
      kind: 'area', ids: [1, 2], name: 'The coast', nonce: 5,
    };
    const view = await renderMap({ planHandoff: null });
    await view.again({ findPick: pick });

    await view.again({ findPick: pick, planHandoff: door({ focusNames: ['Kelso'] }) });
    await openFilters();

    expect(note()).toBe('Showing 1 spot');
  });
});

describe('what a door lands, held after it has landed', () => {
  const card = () => screen.getByTestId('probe-callout-name').textContent;

  it('leaves the place picked in Find standing when the roster is refreshed', async () => {
    const view = await renderMap({ planHandoff: door({ locationName: 'Kelso' }) });
    const tynemouth = locations().find((l) => l.name === 'Tynemouth');
    const findPick = { kind: 'location', id: tynemouth.id, name: 'Tynemouth', nonce: 1 };
    await view.again({ planHandoff: door({ locationName: 'Kelso' }), findPick });
    expect(card()).toBe('Tynemouth');

    await view.again({ planHandoff: door({ locationName: 'Kelso' }), findPick, locations: locations() });

    expect(card()).toBe('Tynemouth');
  });

  it('opens the place a night door names', async () => {
    const view = await renderMap({ planHandoff: null });

    await view.again({
      planHandoff: door({ eventType: null, night: { layer: 'ASTRO', date: TODAY }, locationName: 'Kelso' }),
    });

    expect(card()).toBe('Kelso');
  });

  it('leaves the window free to follow the forecast after a door that names no window', async () => {
    const view = await renderMap({ planHandoff: door({ eventType: 'SUNRISE' }) });
    // Coming up's coastal and dark-sky doors carry a date and no window.
    await view.again({ planHandoff: door({ nonce: 2, eventType: null }) });
    expect(windowName()).toMatch(/sunset/i);

    await view.again({ planHandoff: door({ nonce: 2, eventType: null }), autoEventType: 'SUNRISE' });

    expect(windowName()).toMatch(/sunrise/i);
  });
});
