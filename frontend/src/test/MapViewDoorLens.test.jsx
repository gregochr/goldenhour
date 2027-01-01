/**
 * The plan door's filter lens through `MapView` (mapview-split-plan.md, M21): what a door switches on, what lifting it,
 * a later door, "Clear all" and the handoff being withdrawn each put back, and every clause of its words. Every door
 * here has a shape `planMapHandoff` builds; the pairs no producer sends together (a place with a named set outside it)
 * are not invented.
 */
import { describe, it, expect } from 'vitest';
import { act, fireEvent, screen } from '@testing-library/react';
import { mapViewState } from './mapViewMocks.jsx';
import { installGlanceHooks } from './mapViewGlanceHarness.jsx';
import { locations, TODAY, TOMORROW } from './mapViewGlanceFixtures.js';
import { reachLensStub } from './reachLensStub.js';
import {
  night as servedNight, NIGHTS_PENDING, darkSkyBlock, readyNights, switchSequence,
} from './nightFixtures.js';
import { DEFAULT_MIN_STARS } from '../hooks/useMapFilters.js';
import { ANY_TIER_ID } from '../utils/reachLens.js';

const { renderMap } = installGlanceHooks();

const door = (extra = {}) => ({
  source: 'plan', nonce: 1, date: TODAY, eventType: 'SUNSET', region: null, minRating: null, limitMinutes: null,
  locationName: null, ...extra,
});

/** Odd places are coastal, even ones landscape; all dark enough for dark sky except Tynemouth. */
const mixed = () => locations().map((l, i) => ({
  ...l,
  locationType: [i % 2 ? 'SEASCAPE' : 'LANDSCAPE'],
  bortleClass: l.name === 'Tynemouth' ? 6 : 2,
}));
/** All but Tynemouth have no forecast row, so no rating. */
const someUnrated = () => mixed().map((l) => (
  l.name === 'Tynemouth' ? l : { ...l, forecastsByDate: new Map() }
));
/** A reach tier of 45 minutes, measured, so a door carrying it holds. */
const reach = () => ({ reachLens: reachLensStub(45), reachMeasured: true });

const press = (testId) => act(async () => { fireEvent.click(screen.getByTestId(testId)); });
const openFilters = async () => {
  if (!screen.queryByTestId('dark-sky-filter-toggle')) await press('wf-filters-chip');
};
const note = () => screen.queryByTestId('wf-filters-door-lens-text')?.textContent ?? null;
const hasClass = (testId, name) => screen.getByTestId(testId).className.split(' ').includes(name);
const subjectOn = (type) => hasClass(`location-type-filter-${type}`, 'on');
const darkOn = () => hasClass('dark-sky-filter-toggle', 'on');
const badge = () => Number(screen.queryByTestId('wf-filters-badge')?.textContent ?? 0);
const drawn = () => mapViewState.labelProps.spots.map((s) => s.name).sort();
const card = () => screen.queryByTestId('probe-callout-name')?.textContent ?? null;
const lift = async () => {
  await openFilters();
  await press('wf-filters-door-lens-clear');
  await openFilters();
};
const clearAll = async () => {
  await openFilters();
  await press('clear-all-filters');
  await openFilters();
};

/** A map open with no door, then the given door pressed on it. */
async function open(first, extra = {}) {
  const props = { locations: mixed(), ...extra };
  const view = await renderMap({ ...props, planHandoff: null });
  const again = (planHandoff, more = {}) => view.again({ ...props, ...more, planHandoff });
  if (first) await again(first);
  return { ...view, again };
}

describe('what a door switches on', () => {
  it('a filterAction door narrows to that subject and nothing else', async () => {
    await open(door({ filterAction: 'SEASCAPE' }));

    // Kelso is the other coastal place, outside the reader's area.
    expect(drawn()).toEqual(['Tynemouth']);
    await openFilters();
    expect(subjectOn('SEASCAPE')).toBe(true);
    expect(subjectOn('LANDSCAPE')).toBe(false);
    expect(darkOn()).toBe(false);
    expect(note()).toBe('Coastal spots');
  });

  it('a darkSky door switches dark sky on and leaves the subjects alone', async () => {
    await open(door({ darkSky: true }));

    await openFilters();
    expect(darkOn()).toBe(true);
    expect(subjectOn('LANDSCAPE')).toBe(false);
    expect(note()).toBe('Dark-sky spots');
  });

  it('adds one to the Filters badge for the named places, on top of the filters themselves', async () => {
    const view = await open(door({ filterAction: 'SEASCAPE' }));
    const filtersOnly = badge();

    await view.again(door({ nonce: 2, filterAction: 'SEASCAPE', focusNames: ['Tynemouth'] }));

    expect(badge()).toBe(filtersOnly + 1);
  });
});

describe('the words for the places a door names', () => {
  it('says one spot in the singular', async () => {
    await open(door({ focusNames: ['Bamburgh'] }));

    await openFilters();

    expect(note()).toBe('Showing 1 spot');
    expect(drawn()).toEqual(['Bamburgh']);
  });

  it('says several in the plural', async () => {
    await open(door({ focusNames: ['Bamburgh', 'Tynemouth'] }));

    await openFilters();

    expect(note()).toBe('Showing 2 spots');
    expect(drawn()).toEqual(['Bamburgh', 'Tynemouth']);
  });

  it('counts the places drawn, not the names, when a filter holds one back', async () => {
    await open(door({ focusNames: ['Bamburgh', 'Tynemouth'] }));
    await openFilters();

    await press('location-type-filter-SEASCAPE');

    expect(note()).toBe('Showing 1 spot');
  });

  it('says the one named spot is hidden by the reader\'s filters', async () => {
    await open(door({ focusNames: ['Bamburgh'] }));
    await openFilters();

    await press('location-type-filter-SEASCAPE');

    expect(note()).toBe('The named spot is hidden by your filters');
  });

  it('says the one named spot is not rated for the day', async () => {
    await open(door({ focusNames: ['Kelso'] }), { locations: someUnrated() });
    await openFilters();

    await press('location-type-filter-LANDSCAPE');

    expect(note()).toBe('The named spot is not rated for this day');
  });

  it('says none of the several named spots passes the reader\'s filters', async () => {
    await open(door({ focusNames: ['Bamburgh', 'Wastwater'] }));
    await openFilters();

    await press('location-type-filter-SEASCAPE');

    expect(note()).toBe('None of the 2 named spots passes your filters');
  });

  it('says none of the several named spots is rated for the day', async () => {
    await open(door({ focusNames: ['Wastwater', 'Bamburgh'] }), { locations: someUnrated() });
    await openFilters();

    await press('location-type-filter-SEASCAPE');

    expect(note()).toBe('None of the 2 named spots is rated for this day');
  });

  it('counts a place rated among unrated ones as a filter hiding them', async () => {
    await open(door({ focusNames: ['Kelso', 'Tynemouth'] }), { locations: someUnrated() });
    await openFilters();

    await press('location-type-filter-LANDSCAPE');

    expect(note()).toBe('None of the 2 named spots passes your filters');
  });
});

describe('the words for what a door carried', () => {
  const carried = () => door({ minRating: 4, limitMinutes: 45, region: 'The Lakes', darkSky: true });

  it('lists the floor, the reach tier and the region, then the lens', async () => {
    await open(carried(), reach());

    await openFilters();

    expect(note()).toMatch(/^Carrying Worth it · within .+ · The Lakes · dark-sky spots$/);
  });

  it('drops the floor once the reader moves it, and keeps it when they put it back', async () => {
    await open(door({ minRating: 4 }));
    await openFilters();
    expect(note()).toBe('Carrying Worth it');

    await press('star-filter-3');
    expect(note()).toBeNull();

    await press('star-filter-4');
    expect(note()).toBe('Carrying Worth it');
  });

  it('drops the tier once the reader moves it', async () => {
    const view = await open(door({ limitMinutes: 45 }), reach());
    await openFilters();
    expect(note()).toContain('within');

    await view.again(door({ limitMinutes: 45 }), { ...reach(), reachLens: reachLensStub(null) });

    expect(note()).toBeNull();
  });

  it('drops the region once the reader leaves it', async () => {
    await open(door({ region: 'The Lakes', minRating: 1 }));
    await openFilters();
    expect(note()).toContain('The Lakes');

    await press('wf-filters-scope-home');

    expect(note() ?? '').not.toContain('The Lakes');
  });
});

describe('what lifting the lens puts back', () => {
  it('puts the floor back to the default, the tier to Any and the scope to the reader\'s area', async () => {
    const lens = reachLensStub(45);
    mapViewState.tierPicked = lens.selectTier;
    const view = await open(door({ minRating: 4, limitMinutes: 45, region: 'The Borders' }), { ...reach(), reachLens: lens });
    await openFilters();
    expect(hasClass('wf-filters-scope-home', 'on')).toBe(false);

    await lift();

    expect(hasClass(`star-filter-${DEFAULT_MIN_STARS}`, 'on')).toBe(true);
    expect(hasClass('star-filter-4', 'on')).toBe(false);
    expect(hasClass('wf-filters-scope-home', 'on')).toBe(true);
    expect(mapViewState.tierPicked).toHaveBeenLastCalledWith(ANY_TIER_ID);
    // The stand-in lens does not move on its own, so hand the map the tier it was told.
    await view.again(door({ minRating: 4, limitMinutes: 45, region: 'The Borders' }), {
      ...reach(), reachLens: reachLensStub(null),
    });
    expect(note()).toBeNull();
  });

  it('takes the named places off', async () => {
    await open(door({ focusNames: ['Bamburgh'] }));

    await lift();

    expect(drawn().length).toBeGreaterThan(1);
    expect(note()).toBeNull();
    expect(badge()).toBe(0);
  });

  it('brings back the subject the reader had before a subject door', async () => {
    const view = await open(null);
    await openFilters();
    await press('location-type-filter-LANDSCAPE');

    await view.again(door({ filterAction: 'SEASCAPE' }));
    await openFilters();
    expect(subjectOn('LANDSCAPE')).toBe(false);
    await lift();

    expect(subjectOn('LANDSCAPE')).toBe(true);
    expect(subjectOn('SEASCAPE')).toBe(false);
  });

  it('keeps the dark sky the reader had before a dark door', async () => {
    const view = await open(null);
    await openFilters();
    await press('dark-sky-filter-toggle');

    await view.again(door({ darkSky: true }));
    await lift();

    expect(darkOn()).toBe(true);
  });

  it('switches off the dark sky the door switched on', async () => {
    await open(door({ darkSky: true }));

    await lift();

    expect(darkOn()).toBe(false);
  });

  it('does not put back a subject the reader took off under the door', async () => {
    const view = await open(null);
    await openFilters();
    await press('location-type-filter-LANDSCAPE');
    await view.again(door({ filterAction: 'SEASCAPE', minRating: 3 }));
    await openFilters();

    await press('location-type-filter-SEASCAPE');
    await lift();

    expect(subjectOn('SEASCAPE')).toBe(false);
    expect(subjectOn('LANDSCAPE')).toBe(true);
  });

  it('does not put back a dark sky the reader switched off under a door', async () => {
    const view = await open(null);
    await openFilters();
    await press('dark-sky-filter-toggle');
    await view.again(door({ darkSky: true, minRating: 3 }));
    await openFilters();

    await press('dark-sky-filter-toggle');
    await lift();

    expect(darkOn()).toBe(false);
  });
});

describe('a second door while the first stands', () => {
  it('undoes the first door\'s subject before applying its own dark sky', async () => {
    const view = await open(door({ filterAction: 'SEASCAPE' }));

    await view.again(door({ nonce: 2, darkSky: true }));
    await openFilters();

    expect(subjectOn('SEASCAPE')).toBe(false);
    expect(darkOn()).toBe(true);
  });

  it('a plain door after a lens leaves the reader\'s own filters', async () => {
    const view = await open(null);
    await openFilters();
    await press('location-type-filter-LANDSCAPE');
    await view.again(door({ filterAction: 'SEASCAPE', darkSky: true }));

    await view.again(door({ nonce: 2 }));
    await openFilters();

    expect(subjectOn('LANDSCAPE')).toBe(true);
    expect(subjectOn('SEASCAPE')).toBe(false);
    expect(darkOn()).toBe(false);
    expect(note()).toBeNull();
  });

  it('snapshots what the reader had added under the first door', async () => {
    const view = await open(door({ filterAction: 'SEASCAPE' }));
    await openFilters();
    await press('dark-sky-filter-toggle');

    await view.again(door({ nonce: 2, filterAction: 'SEASCAPE' }));
    await lift();

    expect(darkOn()).toBe(true);
    expect(subjectOn('SEASCAPE')).toBe(false);
  });

  it('replaces the places the first one named', async () => {
    const view = await open(door({ focusNames: ['Bamburgh'] }));

    await view.again(door({ nonce: 2, focusNames: ['Tynemouth'] }));

    expect(drawn()).toEqual(['Tynemouth']);
  });

  it('is not applied again by a fresh object with the same nonce', async () => {
    const view = await open(door({ filterAction: 'SEASCAPE' }));
    await openFilters();
    await press('location-type-filter-SEASCAPE');

    await view.again(door({ filterAction: 'SEASCAPE' }));
    await openFilters();

    expect(subjectOn('SEASCAPE')).toBe(false);
  });
});

describe('a lens and the door it came with', () => {
  it('goes when the handoff is withdrawn, filters and places with it', async () => {
    const view = await open(door({ filterAction: 'SEASCAPE', darkSky: true, focusNames: ['Tynemouth'] }));

    await view.again(null);
    await openFilters();

    expect(subjectOn('SEASCAPE')).toBe(false);
    expect(darkOn()).toBe(false);
    expect(drawn().length).toBeGreaterThan(1);
    expect(note()).toBeNull();
  });

  it('gives a reader\'s own filters back when the handoff is withdrawn', async () => {
    const view = await open(null);
    await openFilters();
    await press('location-type-filter-LANDSCAPE');
    await view.again(door({ filterAction: 'SEASCAPE' }));

    await view.again(null);
    await openFilters();

    expect(subjectOn('LANDSCAPE')).toBe(true);
    expect(subjectOn('SEASCAPE')).toBe(false);
  });

  it('goes when a dark sky is all the door switched on', async () => {
    const view = await open(door({ darkSky: true }));

    await view.again(null);
    await openFilters();

    expect(darkOn()).toBe(false);
  });

  it('stays under a press on the map itself', async () => {
    const view = await open(door({ filterAction: 'SEASCAPE', focusNames: ['Tynemouth'] }));

    await view.again({ source: 'map', nonce: 2, date: TODAY, eventType: 'SUNRISE', locationName: null });
    await openFilters();

    expect(subjectOn('SEASCAPE')).toBe(true);
    expect(drawn()).toEqual(['Tynemouth']);
  });

  it('is not rebuilt by the same door after it was lifted', async () => {
    const view = await open(door({ filterAction: 'SEASCAPE' }));
    await lift();

    await view.again(door({ filterAction: 'SEASCAPE' }));
    await openFilters();

    expect(subjectOn('SEASCAPE')).toBe(false);
  });

  it('forgets the lens once lifted, so a later door has nothing of it to restore', async () => {
    const view = await open(door({ filterAction: 'SEASCAPE' }));
    await lift();
    await press('location-type-filter-LANDSCAPE');

    await view.again(door({ nonce: 2, filterAction: 'SEASCAPE' }));
    await lift();

    expect(subjectOn('LANDSCAPE')).toBe(true);
    expect(subjectOn('SEASCAPE')).toBe(false);
  });
});

describe('a place the lens leaves out', () => {
  it('drops the card of a place the next door\'s names do not include', async () => {
    const view = await open(door({ locationName: 'Kelso' }));
    expect(card()).toBe('Kelso');

    await view.again(door({ nonce: 2, focusNames: ['Bamburgh'] }));

    expect(card()).toBeNull();
  });

  it('keeps the card of a place the next door\'s names include', async () => {
    const view = await open(door({ locationName: 'Bamburgh' }));

    await view.again(door({ nonce: 2, focusNames: ['Bamburgh'] }));

    expect(card()).toBe('Bamburgh');
  });

  it('drops a card outside the pins of a door that names no spot', async () => {
    const view = await open(door({ locationName: 'Kelso' }));

    await view.again(door({ nonce: 2, focusPoints: [[55.61, -1.71]] }));

    expect(card()).not.toBe('Kelso');
  });
});

describe('Clear all ends the lens', () => {
  it('takes the places off with everything else', async () => {
    await open(door({ filterAction: 'SEASCAPE', focusNames: ['Tynemouth'] }));

    await clearAll();

    expect(subjectOn('SEASCAPE')).toBe(false);
    expect(drawn().length).toBeGreaterThan(1);
    expect(note()).toBeNull();
  });

  it('leaves nothing of the lens to hand back, even once its words have gone', async () => {
    const view = await open(null);
    await openFilters();
    await press('location-type-filter-LANDSCAPE');
    await view.again(door({ filterAction: 'SEASCAPE' }));
    await openFilters();
    await press('location-type-filter-SEASCAPE');
    expect(note()).toBeNull();
    await press('dark-sky-filter-toggle');

    await clearAll();
    await view.again(door({ nonce: 2 }));
    await openFilters();

    expect(subjectOn('LANDSCAPE')).toBe(false);
  });
});

/** A night door pressed before the nights have arrived; `serve` brings them. */
async function openPendingNight(extra = {}) {
  const view = await open(null, { ...extra, nights: NIGHTS_PENDING });
  const nightDoor = door({ eventType: null, night: { kind: 'astro', date: TODAY }, minRating: DEFAULT_MIN_STARS });
  await view.again(nightDoor, { nights: NIGHTS_PENDING });
  return { serve: () => view.again(nightDoor, { nights: readyNights([servedNight(TODAY)]) }) };
}
const onANight = () => expect(screen.getByTestId('wf-win-pill').textContent).toMatch(/night|astro/i);

describe('a night door still waiting while the reader picks a topic', () => {
  it('still follows its night once the row arrives', async () => {
    const hotTopics = [{
      type: 'DUST', label: 'Dust', date: TODAY, eventType: 'SUNSET', regions: ['North East'], locationNames: ['Bamburgh'],
    }];
    const night = await openPendingNight({ hotTopics });
    expect(screen.getByTestId('wf-win-pill').textContent).toMatch(/sunset/i);

    await press('wf-topic-chip-DUST');
    await night.serve();

    onANight();
  });
});

describe('a window door naming no window of its own', () => {
  it('moves the window straight to the automatic one', async () => {
    const view = await open(door({ eventType: 'SUNRISE' }));
    const seen = [];
    let current = mapViewState.labelProps;
    Object.defineProperty(mapViewState, 'labelProps', {
      configurable: true,
      get: () => current,
      set: (value) => { current = value; seen.push(value.eventLabel); },
    });

    await view.again(door({ nonce: 2, eventType: null, darkSky: true }));

    delete mapViewState.labelProps;
    mapViewState.labelProps = current;
    expect(seen.length).toBeGreaterThan(0);
    expect(new Set(seen.slice(1))).toEqual(new Set([current.eventLabel]));
  });
});

describe('a lens of one kind alone goes with its handoff', () => {
  it('named places and no filter', async () => {
    const view = await open(door({ focusNames: ['Tynemouth'] }));

    await view.again(null);

    expect(drawn().length).toBeGreaterThan(1);
  });

  it('a warning\'s places', async () => {
    const view = await open(door({ warnFilter: { warningId: 'a', regionId: null } }));
    expect(screen.getByTestId('map-warn-lens')).toBeTruthy();

    await view.again(null);

    expect(screen.queryByTestId('map-warn-lens')).toBeNull();
  });

  it('a warning\'s places go with the one Clear too', async () => {
    await open(door({ warnFilter: { warningId: 'a', regionId: null }, minRating: 3 }));
    expect(screen.getByTestId('map-warn-lens')).toBeTruthy();

    await lift();

    expect(screen.queryByTestId('map-warn-lens')).toBeNull();
  });
});

describe('what a lifted or edited lens no longer remembers', () => {
  it('keeps the reader\'s own choice of the door\'s subject, made after the lift, through the next door', async () => {
    const view = await open(door({ filterAction: 'SEASCAPE' }));
    await lift();
    await press('location-type-filter-SEASCAPE');

    await view.again(door({ nonce: 2 }));
    await openFilters();

    expect(subjectOn('SEASCAPE')).toBe(true);
  });

  it('does not bring back a subject the reader had, added under the door and then took off', async () => {
    const view = await open(null);
    await openFilters();
    await press('location-type-filter-LANDSCAPE');
    await view.again(door({ filterAction: 'SEASCAPE' }));
    await openFilters();
    await press('location-type-filter-LANDSCAPE');
    await press('location-type-filter-LANDSCAPE');

    await lift();

    expect(subjectOn('LANDSCAPE')).toBe(false);
  });
});

describe('an area picked in Find over a door\'s named places', () => {
  it('is not described as the door\'s', async () => {
    const view = await open(door({ focusNames: ['Bamburgh'], minRating: 4 }));

    await view.again(door({ focusNames: ['Bamburgh'], minRating: 4 }), {
      findPick: { kind: 'area', ids: [1, 2], name: 'The coast', nonce: 5 },
    });
    await openFilters();

    expect(note()).toBe('Carrying Worth it');
  });
});

describe('a night kept here under a door that names no window', () => {
  it('goes back to the door\'s date when the forecast names no event', async () => {
    const extra = {
      forecastDates: [TODAY],
      autoEventType: null,
      nights: readyNights([servedNight(TODAY), servedNight(TOMORROW)]),
      interests: { nightSkyEvents: true, darkSkyNights: true },
    };
    const view = await open(null, extra);
    await switchSequence('night');
    await press('wf-win-pill');
    await act(async () => {
      fireEvent.click(screen.getAllByTestId('wf-win-row')
        .find((row) => row.getAttribute('data-ev-id') === `night:${TOMORROW}`));
    });
    expect(screen.getByTestId('wf-win-pill').textContent).toMatch(/Tomorrow/);

    await view.again(door({ eventType: null, darkSky: true }));

    expect(screen.getByTestId('wf-win-pill').textContent).not.toMatch(/Tomorrow/);
  });
});

describe('a Find pick that takes off the dark sky the reader set before a door', () => {
  it('is not switched back on when that door is lifted', async () => {
    const view = await open(null);
    await openFilters();
    await press('dark-sky-filter-toggle');
    const d = door({ darkSky: true, minRating: 3 });
    await view.again(d);

    await view.again(d, { findPick: { kind: 'place', id: 2, name: 'Tynemouth', nonce: 1 } });
    await lift();

    expect(darkOn()).toBe(false);
  });
});

describe('Clear drops the door itself, so none of its words stand or come back', () => {
  const subjects = [
    ['dark sky', { darkSky: true }, 'dark-sky-filter-toggle', darkOn],
    ['coastal', { filterAction: 'SEASCAPE' }, 'location-type-filter-SEASCAPE', () => subjectOn('SEASCAPE')],
  ];

  it.each(subjects)('takes the %s words off after the reader switched it off and on by hand', async (_, extra, toggle, on) => {
    await open(door(extra));
    await openFilters();
    await press(toggle);
    await press(toggle);

    await lift();

    expect(note()).toBeNull();
    // What the reader switched on by hand is theirs, and stays.
    expect(on()).toBe(true);
  });

  it('takes off the words for a floor that is the map\'s default', async () => {
    await open(door({ minRating: DEFAULT_MIN_STARS }));
    await openFilters();
    expect(note()).toBe('Carrying Maybe and up');

    await lift();

    expect(note()).toBeNull();
  });

  it.each(subjects)('does not bring the %s words back when the reader switches it on again', async (_, extra, toggle) => {
    await open(door(extra));
    await lift();

    await press(toggle);

    expect(note()).toBeNull();
  });

  it('drops the door on "Clear all" too, when its words had already gone', async () => {
    await open(door({ darkSky: true }));
    await openFilters();
    await press('dark-sky-filter-toggle');
    expect(note()).toBeNull();

    await clearAll();
    await press('dark-sky-filter-toggle');

    expect(note()).toBeNull();
  });

  it('stays dropped when the same door is handed over again, and through a press on the map', async () => {
    const view = await open(door({ minRating: DEFAULT_MIN_STARS }));
    await lift();

    await view.again(door({ minRating: DEFAULT_MIN_STARS }));
    await view.again({ source: 'map', nonce: 2, date: TODAY, eventType: 'SUNRISE', locationName: null });
    await openFilters();

    expect(note()).toBeNull();
  });

  it('gives the next door its own words', async () => {
    const view = await open(door({ darkSky: true }));
    await lift();

    await view.again(door({ nonce: 2, minRating: DEFAULT_MIN_STARS, filterAction: 'SEASCAPE' }));
    await openFilters();

    expect(note()).toBe('Carrying Maybe and up · coastal spots');
  });

  it('leaves the window and the place the door opened', async () => {
    await open(door({ eventType: 'SUNRISE', locationName: 'Tynemouth', minRating: DEFAULT_MIN_STARS }));
    const window = screen.getByTestId('wf-win-pill').textContent;

    await lift();

    expect(screen.getByTestId('wf-win-pill').textContent).toBe(window);
    expect(card()).toBe('Tynemouth');
  });

  it('leaves a night door still waiting for its row to follow it', async () => {
    const night = await openPendingNight();

    await lift();
    await night.serve();

    onANight();
  });
});

/** Nights with no scores yet, which draw every dark-sky place whatever the rating floor. */
const unscoredNights = (blocks = {}) => ({
  nights: readyNights([TODAY, TOMORROW].map((date) => servedNight(date, {
    darkSky: darkSkyBlock({ scored: false }), ...blocks,
  }))),
  interests: { nightSkyEvents: true, darkSkyNights: true },
});
/** Opens the Filters panel on a night too, where the dark-sky toggle `openFilters` looks for is not drawn. */
const openPanel = async () => {
  if (screen.getByTestId('wf-filters-chip').getAttribute('aria-expanded') !== 'true') await press('wf-filters-chip');
};

describe('a night ignores the subject filters a door set', () => {
  it('draws every dark-sky place, counts no subject and words none, then puts the door back in Sun', async () => {
    await open(door({ filterAction: 'SEASCAPE', minRating: 3 }), unscoredNights());
    const sun = { drawn: drawn(), badge: badge() };
    await openPanel();
    expect(note()).toBe('Carrying Maybe and up · coastal spots');

    await switchSequence('night');
    await openPanel();

    expect(drawn().length).toBeGreaterThan(sun.drawn.length);
    expect(drawn()).toEqual(expect.arrayContaining(['Bamburgh']));
    expect(note()).toBe('Carrying Maybe and up');
    expect(badge()).toBe(0);

    await switchSequence('sun');
    await openPanel();

    expect(drawn()).toEqual(sun.drawn);
    expect(badge()).toBe(sun.badge);
    expect(subjectOn('SEASCAPE')).toBe(true);
    expect(note()).toBe('Carrying Maybe and up · coastal spots');
  });

  it('does the same for a door that names a night and carries a type', async () => {
    await open(
      door({
        eventType: null, minRating: 3, filterAction: 'SEASCAPE', night: { date: TODAY, layer: 'ASTRO' },
      }),
      unscoredNights(),
    );
    await openPanel();

    expect(screen.getByTestId('wf-win-pill').textContent).toContain('Tonight');
    expect(drawn()).toEqual(expect.arrayContaining(['Bamburgh']));
    expect(note()).toBe('Carrying Maybe and up');
    expect(badge()).toBe(0);

    await switchSequence('sun');
    await openPanel();

    expect(subjectOn('SEASCAPE')).toBe(true);
    expect(note()).toBe('Carrying Maybe and up · coastal spots');
  });

  it.each([
    ['floor', { minRating: 3 }, 'star-filter-4', 'star-filter-3'],
    ['drive tier', { limitMinutes: 45 }, 'drive-time-filter-90', 'drive-time-filter-45'],
  ])('drops a door whose %s the reader moved, so a night "Clear all" cannot bring its words back', async (
    _, extra, moved, doorsOwn,
  ) => {
    const props = { ...unscoredNights(), ...reach() };
    const view = await open(null, props);
    await openFilters();
    await press('location-type-filter-LANDSCAPE');
    await view.again(door(extra), props);
    await switchSequence('night');
    await openPanel();
    await press(moved);

    await press('clear-all-filters');
    await openPanel();

    expect(note()).toBeNull();
    // Nor does choosing the door's own value again: the door is gone, not merely unworded.
    await press(doorsOwn);
    await openPanel();
    expect(note()).toBeNull();

    await switchSequence('sun');
    await openPanel();

    expect(note()).toBeNull();
    expect(subjectOn('LANDSCAPE')).toBe(true);
  });

  it('keeps the reader\'s own type and takes the door\'s on a night "Clear all" when no words are showing', async () => {
    const view = await open(null, unscoredNights());
    await openFilters();
    await press('location-type-filter-LANDSCAPE');
    await view.again(door({ filterAction: 'SEASCAPE' }), unscoredNights());
    await switchSequence('night');
    await openPanel();
    await press('star-filter-4');

    await press('clear-all-filters');
    await switchSequence('sun');
    await openPanel();

    expect(subjectOn('LANDSCAPE')).toBe(true);
    expect(subjectOn('SEASCAPE')).toBe(false);
    expect(note()).toBeNull();
  });

  it('takes off only the door\'s own type when a night "Clear all" lifts a door that still narrows', async () => {
    const view = await open(null, unscoredNights());
    await openPanel();
    await press('location-type-filter-LANDSCAPE');
    await view.again(door({ filterAction: 'SEASCAPE', region: 'North East', focusNames: ['Bamburgh'] }), unscoredNights());
    await switchSequence('night');
    await openPanel();
    expect(note()).not.toBeNull();

    await press('clear-all-filters');
    await switchSequence('sun');
    await openPanel();

    expect(subjectOn('LANDSCAPE')).toBe(true);
    expect(subjectOn('SEASCAPE')).toBe(false);
    expect(note()).toBeNull();
  });

  it('turns off the reader\'s own dark-sky filter on a night "Clear all" that lifts a door', async () => {
    const view = await open(null, unscoredNights());
    await openFilters();
    await press('dark-sky-filter-toggle');
    await view.again(door({ filterAction: 'SEASCAPE', focusNames: ['Bamburgh'] }), unscoredNights());
    await switchSequence('night');
    await openPanel();

    await press('clear-all-filters');
    await switchSequence('sun');
    await openPanel();

    expect(darkOn()).toBe(false);
  });

  it('takes both the door\'s dark-sky filter and its type on a night "Clear all"', async () => {
    await open(door({ darkSky: true, filterAction: 'SEASCAPE' }), unscoredNights());
    await switchSequence('night');
    await openPanel();
    expect(badge()).toBe(1);

    await press('clear-all-filters');
    await switchSequence('sun');
    await openPanel();

    expect(darkOn()).toBe(false);
    expect(subjectOn('SEASCAPE')).toBe(false);
    expect(note()).toBeNull();
  });
});

describe('what else a night "Clear all" takes of a door, and what it leaves', () => {
  const clearOnANight = async () => {
    await switchSequence('night');
    await openPanel();
    // A floor of the reader's own gives the night something to clear.
    await press('star-filter-4');
    await press('clear-all-filters');
    await openPanel();
  };

  it('takes down the region the door jumped to, with the scope that jump widened', async () => {
    await open(door({ region: 'The Borders', minRating: 4 }), unscoredNights());
    await openFilters();
    expect(hasClass('wf-filters-scope-home', 'on')).toBe(false);

    await clearOnANight();

    expect(hasClass('wf-filters-scope-home', 'on')).toBe(true);
  });

  it('leaves a scope the reader chose', async () => {
    await open(door({ minRating: 4 }), unscoredNights());
    await openFilters();
    await press('wf-filters-scope-all');

    await clearOnANight();

    expect(hasClass('wf-filters-scope-home', 'on')).toBe(false);
  });

  it('leaves an area the reader picked in Find over the door', async () => {
    const d = door({ minRating: 4 });
    const view = await open(d, unscoredNights());
    await view.again(d, {
      ...unscoredNights(), findPick: { kind: 'area', ids: [1, 2], name: 'The coast', nonce: 5 },
    });

    await clearOnANight();

    expect(drawn()).toEqual(['Bamburgh']);
  });
});

describe('a Find pick on a night', () => {
  it('leaves the stored subjects as they were, and says nothing of them', async () => {
    const view = await open(null, unscoredNights());
    await openPanel();
    await press('location-type-filter-LANDSCAPE');
    await switchSequence('night');

    await view.again(null, { findPick: { kind: 'place', id: 2, name: 'Tynemouth', nonce: 1 } });

    expect(screen.queryByTestId('map-find-note')?.textContent ?? '').not.toContain('place-type');
    await switchSequence('sun');
    await openPanel();
    expect(subjectOn('LANDSCAPE')).toBe(true);
    expect(subjectOn('SEASCAPE')).toBe(false);
  });
});
