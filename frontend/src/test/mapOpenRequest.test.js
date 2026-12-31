import { describe, it, expect } from 'vitest';
import {
  decorateDoor, doorFromRequest, focusPlaceName, mapRouteOfOpen, withDefaults,
} from '../utils/mapOpenRequest.js';

const DATE = '2026-10-05';
const WIN = { date: DATE, eventType: 'SUNSET' };
const ROSTER = [{ id: 11, name: 'Whitby' }, { id: 12, name: 'Saltburn' }];

describe('withDefaults', () => {
  it('fills all eight fields for an empty request', () => {
    expect(withDefaults({})).toEqual({
      win: null, focus: null, from: null, trigger: null, loadTime: false, note: null, frame: null,
      noBestBet: false,
    });
  });

  it('renames window to win and passes every given value through', () => {
    const from = { id: 'el' };
    expect(withDefaults({
      window: WIN, focus: { kind: 'aurora' }, from, trigger: { kind: 'event' }, loadTime: true, note: 'n', frame: 'f', noBestBet: true,
    })).toEqual({
      win: WIN, focus: { kind: 'aurora' }, from, trigger: { kind: 'event' }, loadTime: true, note: 'n', frame: 'f', noBestBet: true,
    });
  });

  it('defaults an undefined value but keeps an explicit null, and a false loadTime stays false', () => {
    const got = withDefaults({
      window: undefined, focus: null, loadTime: undefined, note: undefined,
    });
    expect(got.win).toBeNull();
    expect(got.focus).toBeNull();
    expect(got.loadTime).toBe(false);
    expect(withDefaults({ loadTime: null }).loadTime).toBeNull();
  });

  it('always has all eight own keys', () => {
    expect(Object.keys(withDefaults({}))).toEqual(['win', 'focus', 'from', 'trigger', 'loadTime', 'note', 'frame', 'noBestBet']);
  });
});

describe('focusPlaceName', () => {
  it('is the focus\'s own name when it has one, ignoring the roster', () => {
    expect(focusPlaceName({ kind: 'location', id: 11, name: 'Whitby Abbey' }, ROSTER)).toBe('Whitby Abbey');
  });

  it('is the roster\'s name for the id when the focus has none', () => {
    expect(focusPlaceName({ kind: 'location', id: 12 }, ROSTER)).toBe('Saltburn');
  });

  it('is null for an id the roster does not hold', () => {
    expect(focusPlaceName({ kind: 'location', id: 99 }, ROSTER)).toBeNull();
  });

  it('is null for a roster that is not an array', () => {
    expect(focusPlaceName({ kind: 'location', id: 11 }, null)).toBeNull();
    expect(focusPlaceName({ kind: 'location', id: 11 }, undefined)).toBeNull();
    expect(focusPlaceName({ kind: 'location', id: 11 }, { find: () => ({ name: 'x' }) })).toBeNull();
  });

  it('tolerates holes in the roster', () => {
    expect(focusPlaceName({ kind: 'location', id: 12 }, [null, undefined, ROSTER[1]])).toBe('Saltburn');
  });

  it('is null for any other focus, even one that carries a name', () => {
    expect(focusPlaceName({ kind: 'region', name: 'Moors' }, ROSTER)).toBeNull();
    expect(focusPlaceName(null, ROSTER)).toBeNull();
    expect(focusPlaceName(undefined, ROSTER)).toBeNull();
  });
});

describe('doorFromRequest', () => {
  const door = (request, locations = ROSTER) => doorFromRequest({
    win: null, focus: null, trigger: null, ...request,
  }, locations);

  it('returns the trigger itself when there is one, whatever the window and focus say', () => {
    const trigger = { kind: 'location', locationName: 'Whitby', date: DATE };
    expect(door({ trigger, win: WIN, focus: { kind: 'aurora' } })).toBe(trigger);
  });

  it('returns the trigger when there is no window date, and null when there is neither', () => {
    const trigger = { kind: 'event' };
    expect(door({ trigger })).toBe(trigger);
    expect(door({ win: { eventType: 'SUNSET' }, trigger })).toBe(trigger);
    expect(door({ win: { eventType: 'SUNSET' }, focus: { kind: 'aurora' } })).toBeNull();
    expect(door({})).toBeNull();
  });

  it('⚠️ a location focus with no window is a place door on the map\'s own window', () => {
    expect(door({ focus: { kind: 'location', id: 12, name: 'Saltburn' } })).toEqual(expect.objectContaining({
      kind: 'location', locationName: 'Saltburn', keepWindow: true, date: undefined, eventType: undefined,
    }));
    expect(door({ win: { eventType: 'SUNSET' }, focus: { kind: 'location', id: 12 } })).toMatchObject({
      locationName: 'Saltburn', keepWindow: true,
    });
  });

  it('a names focus is a plain door with its spots', () => {
    expect(door({ win: WIN, focus: { kind: 'names', focusNames: ['A', 'B'] } })).toEqual({
      date: DATE, targetType: 'SUNSET', region: null, locationName: null, focusNames: ['A', 'B'],
    });
  });

  it('an aurora focus is the aurora door', () => {
    expect(door({ win: WIN, focus: { kind: 'aurora' } })).toEqual({ kind: 'aurora', date: DATE });
  });

  it('a warning focus is the warning door with its region', () => {
    expect(door({ win: WIN, focus: { kind: 'warning', warningId: 'w', regionId: 4 } })).toEqual({
      kind: 'warning', date: DATE, eventType: 'SUNSET', warningId: 'w', regionId: 4,
    });
  });

  it('a warning focus with no region has a null region', () => {
    expect(door({ win: WIN, focus: { kind: 'warning', warningId: 'w' } }).regionId).toBeNull();
  });

  it('an astro focus is the astro door', () => {
    expect(door({ win: WIN, focus: { kind: 'astro' } })).toEqual({ kind: 'astro', date: DATE });
  });

  it('a region focus is the region door named for the focus', () => {
    expect(door({ win: WIN, focus: { kind: 'region', name: 'Moors' } })).toEqual({
      kind: 'region',
      region: 'Moors',
      date: DATE,
      eventType: 'SUNSET',
      locationNames: null,
      label: null,
      filterAction: null,
    });
  });

  it('a location focus with a place is the location door', () => {
    expect(door({ win: WIN, focus: { kind: 'location', id: 12 } })).toEqual({
      kind: 'location', locationName: 'Saltburn', date: DATE, eventType: 'SUNSET',
    });
  });

  it('a location focus with no place is the event door', () => {
    const event = {
      kind: 'event', date: DATE, eventType: 'SUNSET',
    };
    expect(door({ win: WIN, focus: { kind: 'location', id: 99 } })).toEqual(event);
    expect(door({ win: WIN, focus: { kind: 'location', id: 11 } }, null)).toEqual(event);
  });

  it('no focus, or a focus of an unknown kind, is the event door', () => {
    const event = {
      kind: 'event', date: DATE, eventType: 'SUNSET',
    };
    expect(door({ win: WIN })).toEqual(event);
    expect(door({ win: WIN, focus: { kind: 'mystery', name: 'Whitby' } })).toEqual(event);
  });

  it('a kind named like an inherited property is the event door, not that property', () => {
    expect(door({ win: WIN, focus: { kind: 'toString' } }).kind).toBe('event');
    expect(door({ win: WIN, focus: { kind: 'constructor' } }).kind).toBe('event');
    expect(door({ win: WIN, focus: { kind: '__proto__' } }).kind).toBe('event');
  });

  it('a kind that is not a string is never coerced into an arm', () => {
    const event = {
      kind: 'event', date: DATE, eventType: 'SUNSET',
    };
    expect(door({ win: WIN, focus: { kind: ['names'] } })).toEqual(event);
    expect(door({ win: WIN, focus: { kind: ['region'] } })).toEqual(event);
    expect(door({ win: WIN, focus: { kind: Object('region') } })).toEqual(event);
    expect(door({ win: WIN, focus: { kind: { toString: () => 'warning' } } })).toEqual(event);
    expect(door({ win: WIN, focus: { kind: Symbol('aurora') } })).toEqual(event);
  });

  it('every door has exactly its own keys, in order, with none left undefined', () => {
    const keys = (focus) => Object.keys(door({ win: WIN, focus }));
    expect(keys({ kind: 'names', focusNames: ['A'] })).toEqual([
      'date', 'targetType', 'region', 'locationName', 'focusNames',
    ]);
    expect(keys({ kind: 'aurora' })).toEqual(['kind', 'date']);
    expect(keys({ kind: 'astro' })).toEqual(['kind', 'date']);
    expect(keys({ kind: 'warning', warningId: 'w' })).toEqual([
      'kind', 'date', 'eventType', 'warningId', 'regionId',
    ]);
    expect(keys({ kind: 'region', name: 'Moors' })).toEqual([
      'kind', 'region', 'date', 'eventType', 'locationNames', 'label', 'filterAction',
    ]);
    expect(keys({ kind: 'location', id: 11 })).toEqual(['kind', 'locationName', 'date', 'eventType']);
    expect(keys(null)).toEqual(['kind', 'date', 'eventType']);
  });

  it('a kind is matched exactly, with no case folding', () => {
    expect(door({ win: WIN, focus: { kind: 'Aurora' } }).kind).toBe('event');
  });
});

describe('decorateDoor', () => {
  const keys = new Set(['k']);

  it('adds the outlier keys, and a frame when there is one', () => {
    expect(decorateDoor({ kind: 'event' }, keys, 'home-and-place')).toEqual({
      kind: 'event', outlierKeys: keys, frame: 'home-and-place',
    });
  });

  it('adds no frame key at all without a frame', () => {
    const got = decorateDoor({ kind: 'event' }, keys, null);
    expect(Object.keys(got)).toEqual(['kind', 'outlierKeys']);
    expect(Object.keys(decorateDoor({ kind: 'event' }, keys, ''))).toEqual(['kind', 'outlierKeys']);
  });

  it('marks a door that must open no best bet, and adds no key otherwise', () => {
    expect(decorateDoor({ kind: 'event' }, keys, 'f', true)).toEqual({
      kind: 'event', outlierKeys: keys, frame: 'f', noBestBet: true,
    });
    expect(Object.keys(decorateDoor({ kind: 'event' }, keys, 'f', false))).toEqual(['kind', 'outlierKeys', 'frame']);
  });

  it('returns a new object and never touches the one it was given', () => {
    const given = { kind: 'event' };
    const got = decorateDoor(given, keys, 'f');
    expect(got).not.toBe(given);
    expect(given).toEqual({ kind: 'event' });
  });

  it('lets the outlier keys and frame override what the door already carried', () => {
    expect(decorateDoor({ outlierKeys: 'old', frame: 'old' }, keys, 'new')).toEqual({
      outlierKeys: keys, frame: 'new',
    });
  });

  it('returns a missing door as it came', () => {
    expect(decorateDoor(null, keys, 'f')).toBeNull();
    expect(decorateDoor(undefined, keys, 'f')).toBeUndefined();
  });
});

describe('mapRouteOfOpen', () => {
  const route = (request, door, locations = ROSTER) => mapRouteOfOpen({ win: null, focus: null, ...request }, door, locations);

  it('uses the focus\'s id when it has one, even for a place the roster does not hold', () => {
    expect(route({ focus: { kind: 'location', id: 99, name: 'Elsewhere' } }, null).routePlaceId).toBe(99);
  });

  it('keeps an id of zero, which is not missing', () => {
    expect(route({ focus: { kind: 'location', id: 0, name: 'Whitby' } }, null).routePlaceId).toBe(0);
  });

  it('finds the focus\'s name in the roster when it has no id', () => {
    expect(route({ focus: { kind: 'location', name: 'Saltburn' } }, null).routePlaceId).toBe(12);
    expect(route({ focus: { kind: 'location', id: null, name: 'Saltburn' } }, null).routePlaceId).toBe(12);
  });

  it('is null for a name the roster does not hold, or a roster that is not an array', () => {
    expect(route({ focus: { kind: 'location', name: 'Nowhere' } }, null).routePlaceId).toBeNull();
    expect(route({ focus: { kind: 'location', name: 'Whitby' } }, null, null).routePlaceId).toBeNull();
  });

  it('is null for a location focus with neither id nor name', () => {
    expect(route({ focus: { kind: 'location' } }, { kind: 'location', locationName: 'Whitby' }).routePlaceId).toBeNull();
  });

  it('takes the place from a location door when the focus is not a location', () => {
    expect(route({}, { kind: 'location', locationName: 'Whitby' }).routePlaceId).toBe(11);
    expect(route({ focus: { kind: 'region', name: 'Saltburn' } }, { kind: 'location', locationName: 'Whitby' })
      .routePlaceId).toBe(11);
  });

  it('has no place for a door that is not about one', () => {
    expect(route({}, { kind: 'event', locationName: 'Whitby' }).routePlaceId).toBeNull();
    expect(route({}, null).routePlaceId).toBeNull();
    expect(route({}, { kind: 'location', locationName: '' }).routePlaceId).toBeNull();
  });

  it('tolerates holes in the roster when it looks a name up', () => {
    expect(route({ focus: { kind: 'location', name: 'Saltburn' } }, null, [null, undefined, ROSTER[1]]).routePlaceId)
      .toBe(12);
  });

  it('is null when the roster holds the place without an id', () => {
    expect(route({}, { kind: 'location', locationName: 'Whitby' }, [{ name: 'Whitby' }]).routePlaceId).toBeNull();
  });

  it('takes the event type from the window first', () => {
    expect(route({ win: { eventType: 'SUNRISE' } }, { kind: 'aurora', eventType: 'X', targetType: 'Y' })
      .routeEventType).toBe('SUNRISE');
  });

  it('then from the night the door stands for', () => {
    expect(route({}, { kind: 'aurora', eventType: 'X' }).routeEventType).toBe('AURORA');
    expect(route({ win: {} }, { kind: 'astro', targetType: 'Y' }).routeEventType).toBe('ASTRO');
  });

  it('then from the door\'s eventType, then its targetType', () => {
    expect(route({}, { kind: 'event', eventType: 'SUNSET', targetType: 'SUNRISE' }).routeEventType).toBe('SUNSET');
    expect(route({}, { kind: 'x', targetType: 'SUNRISE' }).routeEventType).toBe('SUNRISE');
  });

  it('is null with nothing to go on', () => {
    expect(route({}, null).routeEventType).toBeNull();
    expect(route({}, { kind: 'event' }).routeEventType).toBeNull();
  });

  it('returns exactly the two fields', () => {
    expect(Object.keys(route({}, null))).toEqual(['routePlaceId', 'routeEventType']);
  });
});
