/** A tide fact spares a coastal place the rating floor at Any and Maybe and up, and not at Worth it (R11). */
import { describe, it, expect } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useMapPlacePools } from '../hooks/useMapPlacePools.js';

const coast = { id: 1, name: 'Coast', regionName: 'North East', locationType: ['SEASCAPE'] };
const unrated = { id: 2, name: 'Unrated coast', regionName: 'North East', locationType: ['SEASCAPE'] };
const inland = { id: 3, name: 'Inland', regionName: 'North East', locationType: ['LANDSCAPE'] };
const RATINGS = new Map([['Coast', 2], ['Inland', 4]]);

const NONE_RULED_OUT = () => false;
const pools = (minStars, over = {}) => renderHook(() => useMapPlacePools({
  activeTypeFilters: new Set(),
  locations: [coast, unrated, inland],
  eventType: 'SUNSET',
  isRuledOutLocation: NONE_RULED_OUT,
  ruledOutLocations: [],
  getRatingForLocation: (loc) => RATINGS.get(loc.name) ?? null,
  getTideOnLightForLocation: (loc) => (loc.locationType[0] === 'SEASCAPE' ? { tideState: 'MID' } : null),
  focusLensNames: null,
  activeStates: null,
  anySolarRowServed: true,
  solarWindowOnScreen: () => true,
  showUnrated: false,
  minStars,
  passesDrive: () => true,
  darkSkyFilter: false,
  isAstroMode: false,
  isAuroraMode: false,
  selectedLocationName: null,
  heatOffered: false,
  heatArea: false,
  heat: null,
  heatWindow: null,
  ...over,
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

describe('a place the weather ruled out filters as a Poor one', () => {
  const stood = { id: 4, name: 'Stood', regionName: 'North East', locationType: ['LANDSCAPE'] };
  const stoodCoast = { id: 5, name: 'Stood coast', regionName: 'North East', locationType: ['SEASCAPE'] };
  const poor = { id: 6, name: 'Poor rated', regionName: 'North East', locationType: ['LANDSCAPE'] };
  const out = new Set(['Stood', 'Stood coast']);
  const ruled = (minStars, over = {}) => pools(minStars, {
    locations: [inland, stood, stoodCoast, poor],
    isRuledOutLocation: (loc) => out.has(loc.name),
    ruledOutLocations: [stood, stoodCoast],
    getRatingForLocation: (loc) => ({ Inland: 4, 'Poor rated': 2 })[loc.name] ?? null,
    ...over,
  });
  const names = (r) => r.visibleLocations.map((l) => l.name);

  it('shows ruled-out and rated Poor places under Any', () => {
    expect(names(ruled(1))).toEqual(['Inland', 'Stood', 'Stood coast', 'Poor rated']);
    expect(ruled(1).hiddenPoorCount).toBe(0);
  });

  it('hides both under Maybe and up, and counts them together, sparing the coast with a tide fact', () => {
    const r = ruled(3);
    expect(names(r)).toEqual(['Inland', 'Stood coast']);
    expect(r.hiddenPoorCount).toBe(2);
  });

  it('hides the coastal one too under Worth it', () => {
    const r = ruled(4);
    expect(names(r)).toEqual(['Inland']);
    expect(r.hiddenPoorCount).toBe(3);
  });

  it('never counts a ruled-out place as rated, and offers no unknown toggle for it', () => {
    const r = ruled(1);
    expect([r.scopedRatedCount, r.scopedOwnCount, r.hasUnrated]).toEqual([2, 4, false]);
  });

  it('counts a hidden Poor place only when the other filters would have shown it', () => {
    const dark = ruled(3, { darkSkyFilter: true });
    expect(dark.hiddenPoorCount).toBe(0);
  });

  it('puts the hidden Poor places through the drive test the drawn ones take', () => {
    // 'Stood' is beyond the tier: not drawn under Any, so not counted as hidden by the rating under Maybe and up.
    const r = ruled(3, { passesDrive: (id) => id !== stood.id });
    expect([names(r), r.hiddenPoorCount]).toEqual([['Inland', 'Stood coast'], 1]);
  });

  it('hands the region labels every ruled-out place whatever the floor, narrowed by dark sky and a named lens', () => {
    expect(ruled(5).ruledOutPool.map((l) => l.name)).toEqual(['Stood', 'Stood coast']);
    expect(ruled(3, { focusLensNames: new Set(['Stood']) }).ruledOutPool.map((l) => l.name)).toEqual(['Stood']);
    expect(ruled(3, { darkSkyFilter: true }).ruledOutPool).toEqual([]);
  });
});
