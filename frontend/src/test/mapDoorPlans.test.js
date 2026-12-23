/**
 * Exact-value tests for the decisions inside MapView's door, Find, topic-door and warning-lens effects
 * (`utils/mapDoorPlans.js`). One case per branch; every expected value is written out by hand.
 */
import { describe, it, expect, vi } from 'vitest';
import {
  bestBetArrival, doorFocusNames, doorOpensPlace, doorLensPlan, doorLensScope, doorPlaceFraming, findPickLocation, findPickRelaxation,
  selectionAfterDoorLens, topicDoorStep, warnFitFrame, warnFitPool,
} from '../utils/mapDoorPlans.js';
import { windowKey } from '../utils/windowKeys.js';

// ── The door's lens ───────────────────────────────────────────────────────────────────────────────────────────

describe('doorLensPlan', () => {
  const base = { types: new Set(['COASTAL']), dark: false };

  it('keeps the base filters and records an inactive lens for a plain door', () => {
    const plan = doorLensPlan({}, base);
    expect(plan.types).toBe(base.types);
    expect(plan.dark).toBe(false);
    expect(plan.applied).toEqual({ active: false, before: base, doorTypes: new Set(), doorDark: false });
    expect(plan.applied.before).toBe(base);
  });

  it('sets the subject filter to the door\'s action alone and records it as the door\'s', () => {
    const plan = doorLensPlan({ filterAction: 'WATERFALL' }, base);
    expect(plan.types).toEqual(new Set(['WATERFALL']));
    expect(plan.dark).toBe(false);
    expect(plan.applied).toEqual({
      active: true, before: base, doorTypes: new Set(['WATERFALL']), doorDark: false,
    });
  });

  it('gives the live filter and the record their own Set instances', () => {
    const plan = doorLensPlan({ filterAction: 'WATERFALL' }, base);
    expect(plan.types).not.toBe(plan.applied.doorTypes);
  });

  it('turns dark sky on for a dark-sky door and records it', () => {
    const plan = doorLensPlan({ darkSky: true }, base);
    expect(plan.dark).toBe(true);
    expect(plan.types).toBe(base.types);
    expect(plan.applied).toEqual({ active: true, before: base, doorTypes: new Set(), doorDark: true });
  });

  it('keeps the base dark-sky value when the door does not ask', () => {
    const own = { types: new Set(), dark: true };
    const plan = doorLensPlan({}, own);
    expect(plan.dark).toBe(true);
    expect(plan.types).toBe(own.types);
    expect(plan.applied).toEqual({ active: false, before: own, doorTypes: new Set(), doorDark: false });
    expect(plan.applied.before).toBe(own);
  });

  it('treats a dark-sky value that is not exactly true as not asked', () => {
    const plan = doorLensPlan({ darkSky: 'yes' }, base);
    expect(plan.dark).toBe(false);
    expect(plan.applied).toEqual({ active: false, before: base, doorTypes: new Set(), doorDark: false });
    expect(plan.applied.before).toBe(base);
  });

  it('records both lenses of a door that asks for both', () => {
    const plan = doorLensPlan({ filterAction: 'COASTAL', darkSky: true }, base);
    expect(plan.dark).toBe(true);
    expect(plan.types).toEqual(new Set(['COASTAL']));
    expect(plan.applied).toEqual({
      active: true, before: base, doorTypes: new Set(['COASTAL']), doorDark: true,
    });
    expect(plan.applied.before).toBe(base);
  });
});

describe('doorFocusNames', () => {
  it('returns the named spots as a set', () => {
    expect(doorFocusNames({ focusNames: ['A', 'B'] })).toEqual(new Set(['A', 'B']));
  });

  it('returns null for an empty list', () => {
    expect(doorFocusNames({ focusNames: [] })).toBeNull();
  });

  it('returns null when the door names none', () => {
    expect(doorFocusNames({})).toBeNull();
  });
});

describe('doorLensScope', () => {
  it('names the spots when the door carries names', () => {
    expect(doorLensScope({ focusNames: ['A'], focusPoints: [[1, 2]] })).toEqual({
      lensNames: new Set(['A']), lensPoints: null,
    });
  });

  it('names the pins when the door carries points and no names', () => {
    expect(doorLensScope({ focusPoints: [[1, 2]] })).toEqual({ lensNames: null, lensPoints: [[1, 2]] });
  });

  it('names neither for a door with an empty points list', () => {
    expect(doorLensScope({ focusPoints: [] })).toEqual({ lensNames: null, lensPoints: null });
  });

  it('names neither for a plain door', () => {
    expect(doorLensScope({})).toEqual({ lensNames: null, lensPoints: null });
  });
});

describe('selectionAfterDoorLens', () => {
  const locations = [{ name: 'A', lat: 1, lon: 2 }, { name: 'B', lat: 3, lon: 4 }];

  it('keeps no selection as no selection', () => {
    expect(selectionAfterDoorLens(null, { lensNames: new Set(['A']), lensPoints: null }, locations)).toBeNull();
  });

  it('keeps an undefined selection as it was', () => {
    expect(selectionAfterDoorLens(undefined, { lensNames: new Set(['A']), lensPoints: null }, locations)).toBeUndefined();
  });

  it('keeps a selection that is inside a spot-set lens', () => {
    expect(selectionAfterDoorLens('A', { lensNames: new Set(['A']), lensPoints: null }, locations)).toBe('A');
  });

  it('clears a selection outside a spot-set lens', () => {
    expect(selectionAfterDoorLens('B', { lensNames: new Set(['A']), lensPoints: null }, locations)).toBeNull();
  });

  it('keeps a selection whose coordinates are one of the lens pins', () => {
    expect(selectionAfterDoorLens('B', { lensNames: null, lensPoints: [[3, 4]] }, locations)).toBe('B');
  });

  it('clears a selection whose coordinates are not among the lens pins', () => {
    expect(selectionAfterDoorLens('B', { lensNames: null, lensPoints: [[1, 2]] }, locations)).toBeNull();
  });

  it('clears a selection whose latitude matches a pin but whose longitude does not', () => {
    expect(selectionAfterDoorLens('B', { lensNames: null, lensPoints: [[3, 9]] }, locations)).toBeNull();
  });

  it('clears a selection the roster no longer holds when the lens is a set of pins', () => {
    expect(selectionAfterDoorLens('Gone', { lensNames: null, lensPoints: [[3, 4]] }, locations)).toBeNull();
  });
});

// ── The door's place ──────────────────────────────────────────────────────────────────────────────────────────

describe('doorPlaceFraming', () => {
  const heat = { spots: [{ regionName: 'North East' }, null] };
  const homeCoords = { lat: 54.9, lon: -1.6 };

  it('flies to the place for a plain door', () => {
    expect(doorPlaceFraming({}, { heat, origin: null, homeCoords })).toBe('fly');
  });

  it('frames the home and the place for a window door with a home', () => {
    expect(doorPlaceFraming({ frame: 'home-and-place' }, { heat, origin: null, homeCoords })).toBe('fit');
  });

  it('flies to the place for a window door when an away origin is set', () => {
    const door = { frame: 'home-and-place' };
    expect(doorPlaceFraming(door, { heat, origin: { lat: 1, lon: 2 }, homeCoords })).toBe('fly');
  });

  it('flies to the place for a window door with no home coordinate', () => {
    expect(doorPlaceFraming({ frame: 'home-and-place' }, { heat, origin: null, homeCoords: null })).toBe('fly');
  });

  it('flies to the place for a window door whose home has no latitude', () => {
    const home = { lat: null, lon: -1.6 };
    expect(doorPlaceFraming({ frame: 'home-and-place' }, { heat, origin: null, homeCoords: home })).toBe('fly');
  });

  it('flies to the place for a window door whose home has no longitude', () => {
    const home = { lat: 54.9, lon: null };
    expect(doorPlaceFraming({ frame: 'home-and-place' }, { heat, origin: null, homeCoords: home })).toBe('fly');
  });

  it('leaves the camera to the region jump for a region door the catalogue holds spots for', () => {
    expect(doorPlaceFraming({ region: 'North East' }, { heat, origin: null, homeCoords })).toBe('none');
  });

  it('flies to the place for a region door the catalogue holds no spots for', () => {
    expect(doorPlaceFraming({ region: 'Cumbria' }, { heat, origin: null, homeCoords })).toBe('fly');
  });

  it('flies to the place for a region door when there is no heat roster', () => {
    expect(doorPlaceFraming({ region: 'North East' }, { heat: null, origin: null, homeCoords })).toBe('fly');
  });

  it('flies to the place for a region door when the roster has no spots', () => {
    expect(doorPlaceFraming({ region: 'North East' }, { heat: {}, origin: null, homeCoords })).toBe('fly');
  });

  it('ignores the region for a map-sourced handoff', () => {
    const door = { region: 'North East', source: 'map' };
    expect(doorPlaceFraming(door, { heat, origin: null, homeCoords })).toBe('fly');
  });

  it('lets a region door that framed the region win over a home-and-place frame', () => {
    const door = { region: 'North East', frame: 'home-and-place' };
    expect(doorPlaceFraming(door, { heat, origin: null, homeCoords })).toBe('none');
  });

  it('frames the home and the place for a map-sourced window door whose region would otherwise hold the camera', () => {
    const door = { region: 'North East', frame: 'home-and-place', source: 'map' };
    expect(doorPlaceFraming(door, { heat, origin: null, homeCoords })).toBe('fit');
  });
});

// ── A Find pick ───────────────────────────────────────────────────────────────────────────────────────────────

describe('findPickLocation', () => {
  const locations = [
    { id: 1, name: 'A', lat: 1, lon: 2 },
    { id: 2, name: 'B', lat: 3, lon: 4 },
    { id: 3, name: 'C', lat: null, lon: 4 },
    { id: 4, name: 'D', lat: 3, lon: undefined },
  ];

  it('finds the place by id first', () => {
    expect(findPickLocation({ id: 2, name: 'A' }, locations)).toBe(locations[1]);
  });

  it('falls back to the name when the pick has no id', () => {
    expect(findPickLocation({ name: 'A' }, locations)).toBe(locations[0]);
  });

  it('falls back to the name when no place has the id', () => {
    expect(findPickLocation({ id: 99, name: 'B' }, locations)).toBe(locations[1]);
  });

  it('returns null when the catalogue holds neither', () => {
    expect(findPickLocation({ id: 99, name: 'Zed' }, locations)).toBeNull();
  });

  it('returns null for a place with no latitude', () => {
    expect(findPickLocation({ id: 3, name: 'C' }, locations)).toBeNull();
  });

  it('returns null for a place with no longitude', () => {
    expect(findPickLocation({ id: 4, name: 'D' }, locations)).toBeNull();
  });
});

describe('findPickRelaxation', () => {
  const loc = { id: 5, name: 'Craster', regionName: 'North East', locationType: ['COASTAL'] };

  function ctx(overrides = {}) {
    return {
      rating: 4,
      minStars: 3,
      activeTypeFilters: new Set(),
      darkSkyFilter: false,
      effectiveDriveTimeFilter: 0,
      driveMinutesFor: vi.fn(() => 20),
      heatArea: false,
      heat: null,
      ...overrides,
    };
  }

  it('relaxes nothing for a place the reader\'s filters already show', () => {
    expect(findPickRelaxation(loc, ctx())).toEqual({
      floorTo: null, typesToAdd: [], toggleDark: false, driveRelaxed: false, outsideArea: false, relaxed: [],
    });
  });

  it('lowers the star floor to the place\'s own rating and says which floor', () => {
    const plan = findPickRelaxation(loc, ctx({ rating: 2, minStars: 4 }));
    expect(plan.floorTo).toBe(2);
    expect(plan.relaxed).toEqual(['the 4★ floor']);
  });

  it('lowers the floor to a rating of zero', () => {
    const plan = findPickRelaxation(loc, ctx({ rating: 0, minStars: 3 }));
    expect(plan.floorTo).toBe(0);
  });

  it('does not touch the floor for a place with no rating', () => {
    expect(findPickRelaxation(loc, ctx({ rating: null, minStars: 5 })).floorTo).toBeNull();
  });

  it('does not touch the floor for a place rated at the floor', () => {
    expect(findPickRelaxation(loc, ctx({ rating: 3, minStars: 3 })).floorTo).toBeNull();
  });

  it('adds the place\'s first type to a subject filter that would hide it', () => {
    const plan = findPickRelaxation(
      { ...loc, locationType: ['COASTAL', 'LANDSCAPE'] }, ctx({ activeTypeFilters: new Set(['WATERFALL']) }),
    );
    expect(plan.typesToAdd).toEqual(['COASTAL']);
    expect(plan.relaxed).toEqual(['the place-type filter']);
  });

  it('leaves a subject filter that already includes one of the place\'s types', () => {
    const plan = findPickRelaxation(loc, ctx({ activeTypeFilters: new Set(['COASTAL']) }));
    expect(plan.typesToAdd).toEqual([]);
  });

  it('leaves a subject filter alone for a place with no types', () => {
    const plan = findPickRelaxation({ ...loc, locationType: undefined }, ctx({ activeTypeFilters: new Set(['COASTAL']) }));
    expect(plan.typesToAdd).toEqual([]);
  });

  it('leaves an empty subject filter alone', () => {
    expect(findPickRelaxation(loc, ctx({ activeTypeFilters: new Set() })).typesToAdd).toEqual([]);
  });

  it('toggles dark sky off for a place that is not dark', () => {
    const plan = findPickRelaxation({ ...loc, bortleClass: 6 }, ctx({ darkSkyFilter: true }));
    expect(plan.toggleDark).toBe(true);
    expect(plan.relaxed).toEqual(['dark sky']);
  });

  it('leaves dark sky on for a dark place', () => {
    expect(findPickRelaxation({ ...loc, bortleClass: 2 }, ctx({ darkSkyFilter: true })).toggleDark).toBe(false);
  });

  it('leaves dark sky alone when the filter is off', () => {
    expect(findPickRelaxation({ ...loc, bortleClass: 6 }, ctx({ darkSkyFilter: false })).toggleDark).toBe(false);
  });

  it('relaxes the drive-time filter for a place beyond the tier', () => {
    const plan = findPickRelaxation(loc, ctx({ effectiveDriveTimeFilter: 30, driveMinutesFor: () => 45 }));
    expect(plan.driveRelaxed).toBe(true);
    expect(plan.relaxed).toEqual(['the drive-time filter']);
  });

  it('relaxes the drive-time filter for a place with no drive time', () => {
    expect(findPickRelaxation(loc, ctx({ effectiveDriveTimeFilter: 30, driveMinutesFor: () => null })).driveRelaxed)
      .toBe(true);
  });

  it('keeps the drive-time filter for a place inside the tier, and for one exactly at it', () => {
    expect(findPickRelaxation(loc, ctx({ effectiveDriveTimeFilter: 30, driveMinutesFor: () => 30 })).driveRelaxed)
      .toBe(false);
  });

  it('asks for the drive time of the place by id, only when a tier is set', () => {
    const driveMinutesFor = vi.fn(() => 10);
    findPickRelaxation(loc, ctx({ effectiveDriveTimeFilter: 30, driveMinutesFor }));
    expect(driveMinutesFor).toHaveBeenCalledWith(5);
    const unused = vi.fn(() => 10);
    findPickRelaxation(loc, ctx({ effectiveDriveTimeFilter: 0, driveMinutesFor: unused }));
    expect(unused).not.toHaveBeenCalled();
  });

  const heatOutside = {
    enabled: true,
    areaSpots: [{ regionName: 'Cumbria' }, null],
    spots: [{ regionName: 'Cumbria' }, { regionName: 'North East' }],
  };

  it('relaxes the My area scope for a place outside the area the map is framed to', () => {
    const plan = findPickRelaxation(loc, ctx({ heatArea: true, heat: heatOutside }));
    expect(plan.outsideArea).toBe(true);
    expect(plan.relaxed).toEqual(['the My area scope']);
  });

  it('does not relax the scope when the map is not framed to the area', () => {
    expect(findPickRelaxation(loc, ctx({ heatArea: false, heat: heatOutside })).outsideArea).toBe(false);
  });

  it('does not relax the scope when the heat field is not enabled', () => {
    expect(findPickRelaxation(loc, ctx({ heatArea: true, heat: { ...heatOutside, enabled: false } })).outsideArea)
      .toBe(false);
  });

  it('does not relax the scope when there is no heat roster', () => {
    expect(findPickRelaxation(loc, ctx({ heatArea: true, heat: null })).outsideArea).toBe(false);
  });

  it('does not relax the scope for a place with no region', () => {
    expect(findPickRelaxation({ ...loc, regionName: '' }, ctx({ heatArea: true, heat: heatOutside })).outsideArea)
      .toBe(false);
  });

  it('does not relax the scope for a place inside the area', () => {
    const heat = { ...heatOutside, areaSpots: [{ regionName: 'North East' }] };
    expect(findPickRelaxation(loc, ctx({ heatArea: true, heat })).outsideArea).toBe(false);
  });

  it('does not relax the scope for a region the catalogue holds no spots for', () => {
    const heat = { enabled: true, areaSpots: [], spots: [{ regionName: 'Cumbria' }] };
    expect(findPickRelaxation(loc, ctx({ heatArea: true, heat })).outsideArea).toBe(false);
  });

  it('treats a roster with no area spots and no spots as inside', () => {
    expect(findPickRelaxation(loc, ctx({ heatArea: true, heat: { enabled: true } })).outsideArea).toBe(false);
  });

  it('lists every clause in the order it is told to the reader', () => {
    const plan = findPickRelaxation(
      { ...loc, bortleClass: 7, locationType: ['COASTAL'] },
      ctx({
        rating: 1,
        minStars: 3,
        activeTypeFilters: new Set(['WATERFALL']),
        darkSkyFilter: true,
        effectiveDriveTimeFilter: 30,
        driveMinutesFor: () => 90,
        heatArea: true,
        heat: heatOutside,
      }),
    );
    expect(plan.relaxed).toEqual([
      'the 3★ floor', 'the place-type filter', 'dark sky', 'the drive-time filter', 'the My area scope',
    ]);
  });
});

// ── A topic door ──────────────────────────────────────────────────────────────────────────────────────────────

describe('topicDoorStep', () => {
  const NONE = [];
  const door = { source: 'plan', topicType: 'SPRING_TIDE', nonce: 7, eventType: 'SUNSET', date: '2026-03-05' };

  function step(overrides = {}) {
    return topicDoorStep({
      planHandoff: door,
      appliedNonce: 0,
      eventType: 'SUNSET',
      activeMapEvent: { eventType: 'SUNSET', date: '2026-03-05' },
      mapEventCount: 3,
      hotTopics: [{ type: 'SPRING_TIDE' }],
      noHotTopics: NONE,
      topicRosterCount: 2,
      ...overrides,
    });
  }

  it('skips when there is no handoff', () => {
    expect(step({ planHandoff: null })).toBe('skip');
  });

  it('skips a handoff that did not come from the Plan', () => {
    expect(step({ planHandoff: { ...door, source: 'map' } })).toBe('skip');
  });

  it('skips a Plan door that names no topic', () => {
    expect(step({ planHandoff: { ...door, topicType: null } })).toBe('skip');
  });

  it('skips a door whose nonce is already spent', () => {
    expect(step({ appliedNonce: 7 })).toBe('skip');
  });

  it('waits while the map\'s event is not yet the door\'s event', () => {
    expect(step({ eventType: 'SUNRISE' })).toBe('skip');
  });

  it('spends the door when rows are loaded and the active window is a different date', () => {
    expect(step({ activeMapEvent: { eventType: 'SUNSET', date: '2026-03-06' } })).toBe('spend');
  });

  it('spends the door when rows are loaded and the active window is a different event', () => {
    expect(step({ activeMapEvent: { eventType: 'SUNRISE', date: '2026-03-05' } })).toBe('spend');
  });

  it('spends the door when there is no active window but rows exist', () => {
    expect(step({ activeMapEvent: null, mapEventCount: 2 })).toBe('spend');
  });

  it('waits when there is no active window and no rows yet', () => {
    expect(step({ activeMapEvent: null, mapEventCount: 0 })).toBe('skip');
  });

  it('spends the door when a window is showing even with a row count of zero', () => {
    expect(step({ activeMapEvent: { eventType: 'SUNSET', date: '2026-03-06' }, mapEventCount: 0 })).toBe('spend');
  });

  it('waits for the topic data when the list is not an array', () => {
    expect(step({ hotTopics: undefined })).toBe('skip');
  });

  it('waits for the topic data when the list is the shared empty default', () => {
    expect(step({ hotTopics: NONE })).toBe('skip');
  });

  it('waits for the topic data when the roster is empty', () => {
    expect(step({ topicRosterCount: 0 })).toBe('skip');
  });

  it('decides once the window has landed and the topic data is served', () => {
    expect(step()).toBe('decide');
  });

  it('decides on an empty but non-default list when the roster has places', () => {
    expect(step({ hotTopics: [] })).toBe('decide');
  });
});

// ── The warning lens's camera ─────────────────────────────────────────────────────────────────────────────────

describe('warnFitPool', () => {
  const inside = { name: 'In', lat: 55, lon: -1.5 };
  const outside = { name: 'Out', lat: 56, lon: -2 };
  const flat = { name: 'Flat', lat: null, lon: -2 };
  const noLon = { name: 'NoLon', lat: 55, lon: undefined };

  function ctx(overrides = {}) {
    return {
      warnCoverage: { names: new Set(['In', 'Out', 'Flat', 'NoLon']) },
      warnApplies: true,
      selectedLoc: null,
      panelRegion: null,
      jumpFitOverride: null,
      visibleLocations: [inside, outside],
      locations: [inside, outside, flat, noLon],
      bounds: null,
      ...overrides,
    };
  }

  it('returns null when there is no coverage', () => {
    expect(warnFitPool(ctx({ warnCoverage: null }))).toBeNull();
  });

  it('returns null when the warning does not apply to the window', () => {
    expect(warnFitPool(ctx({ warnApplies: false }))).toBeNull();
  });

  it('returns null when the open place is itself covered', () => {
    expect(warnFitPool(ctx({ selectedLoc: { name: 'In' } }))).toBeNull();
  });

  it('frames the places when the open place is not covered', () => {
    expect(warnFitPool(ctx({ selectedLoc: { name: 'Elsewhere' } }))).toEqual([inside, outside]);
  });

  it('returns null when a region panel holds the camera', () => {
    expect(warnFitPool(ctx({ panelRegion: 'North East' }))).toBeNull();
  });

  it('returns null when a region jump holds the camera', () => {
    expect(warnFitPool(ctx({ jumpFitOverride: { points: [] } }))).toBeNull();
  });

  it('frames the covered places the filters leave drawn', () => {
    expect(warnFitPool(ctx({ visibleLocations: [outside] }))).toEqual([outside]);
  });

  it('frames every covered located place when the filters leave none drawn', () => {
    expect(warnFitPool(ctx({ visibleLocations: [] }))).toEqual([inside, outside]);
  });

  it('drops covered places with no latitude or no longitude', () => {
    expect(warnFitPool(ctx({ visibleLocations: [flat, noLon] }))).toEqual([inside, outside]);
  });

  it('returns null when nothing covered is located', () => {
    expect(warnFitPool(ctx({ locations: [flat, noLon], visibleLocations: [] }))).toBeNull();
  });

  it('excludes drawn places the warning does not cover', () => {
    const c = ctx({ warnCoverage: { names: new Set(['Out']) }, visibleLocations: [inside, outside] });
    expect(warnFitPool(c)).toEqual([outside]);
  });

  it('returns null when a covered place is already in view', () => {
    const contains = vi.fn(([lat]) => lat === 55);
    expect(warnFitPool(ctx({ bounds: { contains } }))).toBeNull();
    expect(contains).toHaveBeenCalledWith([55, -1.5]);
  });

  it('frames the places when none is in view', () => {
    expect(warnFitPool(ctx({ bounds: { contains: () => false } }))).toEqual([inside, outside]);
  });

  it('frames the places when the viewport cannot say what it contains', () => {
    expect(warnFitPool(ctx({ bounds: {} }))).toEqual([inside, outside]);
  });
});

describe('warnFitFrame', () => {
  const pool = [{ lat: 55, lon: -1.5 }, { lat: 56, lon: -2 }];

  it('frames a desktop with 60px sides, the chrome height and a 60px bottom', () => {
    expect(warnFitFrame(pool, false, 120, 300, 13)).toEqual({
      points: [[55, -1.5], [56, -2]],
      maxZoom: 13,
      paddingTopLeft: [60, 136],
      paddingBottomRight: [60, 60],
    });
  });

  it('frames a phone with 24px sides and the peek sheet\'s height at the bottom', () => {
    expect(warnFitFrame(pool, true, 120, 300, 13)).toEqual({
      points: [[55, -1.5], [56, -2]],
      maxZoom: 13,
      paddingTopLeft: [24, 136],
      paddingBottomRight: [24, 316],
    });
  });

  it('assumes a 40px chrome when it is not mounted', () => {
    expect(warnFitFrame(pool, false, undefined, undefined, 13).paddingTopLeft).toEqual([60, 56]);
  });

  it('never lets the phone\'s bottom inset fall under the resting peek height', () => {
    expect(warnFitFrame(pool, true, 10, 20, 13).paddingBottomRight).toEqual([24, 90]);
  });

  it('assumes the resting peek height when the peek sheet is not mounted', () => {
    expect(warnFitFrame(pool, true, 10, undefined, 13).paddingBottomRight).toEqual([24, 90]);
  });
});

describe('mapDoorPlans — edges the first cases leave open', () => {
  const craster = { id: 5, name: 'Craster', regionName: 'North East', locationType: ['COASTAL'] };

  function relax(loc, overrides) {
    return findPickRelaxation(loc, {
      rating: 4,
      minStars: 3,
      activeTypeFilters: new Set(),
      darkSkyFilter: false,
      effectiveDriveTimeFilter: 0,
      driveMinutesFor: () => 1,
      heatArea: false,
      heat: null,
      ...overrides,
    });
  }

  it('clears a selection whose longitude matches a pin but whose latitude does not', () => {
    const locations = [{ name: 'B', lat: 3, lon: 4 }];
    expect(selectionAfterDoorLens('B', { lensNames: null, lensPoints: [[9, 4]] }, locations)).toBeNull();
  });

  it('keeps a selection when only the second of two pins matches its coordinates', () => {
    const locations = [{ name: 'B', lat: 3, lon: 4 }];
    expect(selectionAfterDoorLens('B', { lensNames: null, lensPoints: [[1, 2], [3, 4]] }, locations)).toBe('B');
  });

  it('finds a place by name when the pick has no id, even if some catalogue row has no id either', () => {
    const locations = [{ name: 'X', lat: 1, lon: 2 }, { id: 1, name: 'Y', lat: 3, lon: 4 }];
    expect(findPickLocation({ name: 'Y' }, locations)).toBe(locations[1]);
  });

  it('counts a place as inside the area when one of several area spots shares its region', () => {
    const heat = {
      enabled: true,
      areaSpots: [{ regionName: 'North East' }, { regionName: 'Cumbria' }],
      spots: [{ regionName: 'North East' }, { regionName: 'Cumbria' }],
    };
    expect(relax(craster, { heatArea: true, heat }).outsideArea).toBe(false);
  });

  it('survives a null entry among the heat spots when deciding whether the region is held', () => {
    const heat = { enabled: true, areaSpots: [{ regionName: 'Cumbria' }], spots: [null, { regionName: 'North East' }] };
    expect(relax(craster, { heatArea: true, heat }).outsideArea).toBe(true);
  });

  it('leaves a subject filter alone when only one of a place\'s several types is in it', () => {
    const plan = relax({ ...craster, locationType: ['LANDSCAPE', 'COASTAL'] }, { activeTypeFilters: new Set(['COASTAL']) });
    expect(plan.typesToAdd).toEqual([]);
    expect(plan.relaxed).toEqual([]);
  });
});

// ── The best bet on arrival ───────────────────────────────────────────────────────────────────────────────────

describe('bestBetArrival', () => {
  const door = { date: '2026-06-15', eventType: 'SUNSET' };
  const event = {
    kind: 'solar', date: '2026-06-15', eventType: 'SUNSET',
  };
  const locations = [
    { id: 1, name: 'Bamburgh' },
    { id: 2, name: 'Cat Bells' },
    { id: 3, name: 'Closed', enabled: false },
  ];
  const cards = (pick) => new Map([['2026-06-15:SUNSET', { pick }]]);
  const arrive = (over = {}) => bestBetArrival({
    door, selectedName: null, activeMapEvent: event, windowCardsByKey: cards({ locationId: 2, locationName: 'x' }),
    locations, ...over,
  });

  it('opens the served pick\'s place, by id first', () => {
    expect(arrive()).toMatchObject({ wait: false, name: 'Cat Bells', landed: true });
  });

  it('falls back to the pick\'s name when it carries no id', () => {
    expect(arrive({ windowCardsByKey: cards({ locationName: 'Bamburgh' }) })).toMatchObject({ wait: false, name: 'Bamburgh' });
  });

  it.each([
    ['a pick with neither id nor name', { kind: 'best' }],
    ['a pick whose place is not on the roster', { locationName: 'Gone' }],
    ['a pick whose place is switched off', { locationId: 3 }],
    ['no pick', null],
  ])('opens nothing, and is spent, for %s', (_name, pick) => {
    expect(arrive({ windowCardsByKey: cards(pick) })).toMatchObject({ wait: false, name: null });
  });

  it.each([
    ['a place', { locationName: 'Bamburgh' }],
    ['a region', { region: 'North East' }],
    ['a night', { night: { kind: 'astro', date: '2026-06-15' } }],
    ['a warning', { warnFilter: { warningId: 'a' } }],
    ['a topic', { topicType: 'INVERSION' }],
    ['a filter', { filterAction: 'SEASCAPE' }],
    ['dark sky', { darkSky: true }],
    ['a spot set', { focusNames: ['Bamburgh'] }],
  ])('is spent at once for a door that names %s', (_name, extra) => {
    expect(arrive({ door: { ...door, ...extra } })).toMatchObject({ wait: false, name: null });
  });

  it('treats a bare point set (the multi-region window door\'s fit) as a plain door', () => {
    expect(arrive({ door: { ...door, focusPoints: [[55, -1]] } }).wait).toBe(false);
  });

  it('is spent once the door\'s window has landed and then moved on, and waits while it never landed', () => {
    const away = { activeMapEvent: { ...event, eventType: 'SUNRISE' } };
    expect(arrive({ ...away, wasLanded: true })).toMatchObject({ wait: false, name: null });
    expect(arrive(away)).toMatchObject({ wait: true });
    expect(arrive({ windowCardsByKey: new Map() })).toMatchObject({ wait: true, landed: true });
  });

  it('is spent when a place is already selected', () => {
    expect(arrive({ selectedName: 'Bamburgh' })).toMatchObject({ wait: false, name: null });
  });

  it.each([
    ['no active window', { activeMapEvent: null }],
    ['a night window', { activeMapEvent: { ...event, kind: 'astro' } }],
    ['a past window', { activeMapEvent: { ...event, past: true } }],
    ['a filler window', { activeMapEvent: { ...event, served: false } }],
    ['another day', { activeMapEvent: { ...event, date: '2026-06-16' } }],
    ['another event', { activeMapEvent: { ...event, eventType: 'SUNRISE' } }],
    ['no cards at all', { windowCardsByKey: null }],
    ['no card for the window', { windowCardsByKey: new Map() }],
  ])('waits for the door\'s own window and card: %s', (_name, over) => {
    expect(arrive(over)).toMatchObject({ wait: true, name: null });
  });
});

describe('doorOpensPlace', () => {
  const door = { date: '2026-10-22', eventType: 'SUNSET' };
  const locations = [{ id: 1, name: 'Bamburgh' }, { id: 2, name: 'Shut', enabled: false }];
  const cards = (pick) => new Map([[windowKey(door.date, door.eventType), { pick }]]);
  const opens = (over, pick = { locationId: 1 }, selectedName = null) => doorOpensPlace(
    { ...door, ...over }, { windowCardsByKey: cards(pick), locations, selectedName },
  );

  it('is true for a plain door whose card picks an enabled place', () => {
    expect(opens({})).toBe(true);
  });

  it('is false for a plain door with no pick, or a pick that is not enabled', () => {
    expect(opens({}, null)).toBe(false);
    expect(opens({}, { locationId: 2 })).toBe(false);
  });

  it('is false while a place is already selected: no best bet opens over it', () => {
    expect(opens({}, { locationId: 1 }, 'Bamburgh')).toBe(false);
  });

  it('is false for a door with a subject of its own, its own place included', () => {
    expect(opens({ region: 'The Lakes' })).toBe(false);
    expect(opens({ locationName: 'Bamburgh' })).toBe(false);
  });
});
