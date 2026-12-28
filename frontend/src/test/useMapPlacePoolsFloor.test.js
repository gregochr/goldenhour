/** A tide fact spares a coastal place the rating floor at Any and Maybe and up, and not at Worth it (R11). */
import { describe, it, expect } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useMapPlacePools } from '../hooks/useMapPlacePools.js';

const coast = { id: 1, name: 'Coast', regionName: 'North East', locationType: ['SEASCAPE'] };
const unrated = { id: 2, name: 'Unrated coast', regionName: 'North East', locationType: ['SEASCAPE'] };
const inland = { id: 3, name: 'Inland', regionName: 'North East', locationType: ['LANDSCAPE'] };
const RATINGS = new Map([['Coast', 2], ['Inland', 4]]);

const pools = (minStars) => renderHook(() => useMapPlacePools({
  activeTypeFilters: new Set(),
  locations: [coast, unrated, inland],
  eventType: 'SUNSET',
  isStandDownLocation: () => false,
  getRatingForLocation: (loc) => RATINGS.get(loc.name) ?? null,
  getTideOnLightForLocation: (loc) => (loc.locationType[0] === 'SEASCAPE' ? { tideState: 'MID' } : null),
  focusLensNames: null,
  activeStates: null,
  showStandDown: false,
  anySolarRowServed: true,
  solarWindowOnScreen: () => true,
  showUnrated: false,
  minStars,
  effectiveDriveTimeFilter: 0,
  driveMinutesFor: () => null,
  darkSkyFilter: false,
  isAstroMode: false,
  isAuroraMode: false,
  selectedLocationName: null,
  heatOffered: false,
  heatArea: false,
  heat: null,
  heatWindow: null,
})).result.current;

describe('the floor and a coastal place’s tide', () => {
  it.each([1, 3])('draws both coastal places at a floor of %s, whatever their rating', (floor) => {
    expect(pools(floor).visibleLocations.map((l) => l.name)).toEqual(['Coast', 'Unrated coast', 'Inland']);
  });

  it('makes a coastal place earn Worth it on its rating', () => {
    expect(pools(4).visibleLocations.map((l) => l.name)).toEqual(['Inland']);
  });

  it('offers the unknown toggle for a hidden unrated coastal place only under Worth it', () => {
    expect([pools(3).hasUnrated, pools(4).hasUnrated]).toEqual([false, true]);
  });
});
