/**
 * The pure view-model behind a warning's "Where, in PhotoCast" section (weather-warnings-plan.md section 16.3).
 *
 * <p>What breaks if these fail: region rows are re-sorted or mis-pluralised, an older payload grows an empty list, the
 * Includes sentence names places the warning does not cover or breaks its grammar, or the collapsed Map row's second
 * line and spoken count drift from the served regions.
 */
import { describe, it, expect } from 'vitest';
import {
  areaNames, includesParts, includesSegments, regionRows, regionsSpoken, regionsSummary, segmentsText,
} from '../utils/warningWhere.js';
import { favouritesValue } from './favouritesKit.jsx';

const REGIONS = [
  { id: 1, name: 'Northumberland', placeCount: 14 },
  { id: 2, name: 'Tyne & Wear', placeCount: 1 },
  { id: 3, name: 'Durham', placeCount: 3 },
];
const LOCATIONS = [
  { id: 1, name: 'Tynemouth' },
  { id: 2, name: 'Angel of the North' },
  { id: 3, name: "St. Mary's Lighthouse" },
  { id: 4, name: 'Bamburgh' },
  { id: 5, name: 'Seaham' },
  { id: 6, name: 'Elsewhere' },
];
const WARNING = { locationIds: [1, 2, 3, 4, 5], regions: REGIONS };
const sentence = (args) => segmentsText(includesSegments(includesParts({ warning: WARNING, locations: LOCATIONS, ...args })));

describe('regionRows', () => {
  it('keeps the served order and pluralises the count', () => {
    expect(regionRows({ regions: REGIONS })).toEqual([
      { key: '1', id: 1, name: 'Northumberland', count: '14 places' },
      { key: '2', id: 2, name: 'Tyne & Wear', count: '1 place' },
      { key: '3', id: 3, name: 'Durham', count: '3 places' },
    ]);
  });

  it('is null for an older payload and empty for a warning with no PhotoCast region', () => {
    expect(regionRows({})).toBeNull();
    expect(regionRows(null)).toBeNull();
    expect(regionRows({ regions: [] })).toEqual([]);
  });

  it('prints the name without a count when the count is not a number', () => {
    expect(regionRows({ regions: [{ id: 1, name: 'Lakes' }, { id: 2, name: 'Dales', placeCount: Number.NaN }] }))
      .toEqual([{ key: '1', id: 1, name: 'Lakes', count: null }, { key: '2', id: 2, name: 'Dales', count: null }]);
  });

  it('skips a region with no name and keys on the name when there is no id', () => {
    expect(regionRows({ regions: [null, { name: ' ', placeCount: 1 }, { name: 'Lakes', placeCount: 2 }] }))
      .toEqual([{ key: 'Lakes', id: null, name: 'Lakes', count: '2 places' }]);
  });
});

describe('areaNames', () => {
  it('prefers the served names, falls back to the codes and omits when both are empty', () => {
    expect(areaNames({ affectedAreaNames: ['North East England'], affectedAreas: ['NE'] })).toEqual(['North East England']);
    expect(areaNames({ affectedAreaNames: [], affectedAreas: ['NE', 'YH'] })).toEqual(['NE', 'YH']);
    expect(areaNames({ affectedAreas: ['NE'] })).toEqual(['NE']);
    expect(areaNames({ affectedAreaNames: [], affectedAreas: [] })).toEqual([]);
    expect(areaNames({})).toEqual([]);
    expect(areaNames(null)).toEqual([]);
  });
});

describe('includes', () => {
  it('names the open place alone', () => {
    expect(sentence({ openPlaceId: 1 })).toBe('Includes Tynemouth (open now).');
  });

  it('names the open place and the reader\'s places, never repeating the open place', () => {
    const favourites = favouritesValue({ places: [1, 2, 3, 6] });
    expect(sentence({ openPlaceId: 1, favourites }))
      .toBe("Includes Tynemouth (open now) and your places Angel of the North, St. Mary's Lighthouse.");
  });

  it('says "your place" for one and lists two with a comma', () => {
    expect(sentence({ favourites: favouritesValue({ places: [2] }) })).toBe('Includes your place Angel of the North.');
    expect(sentence({ favourites: favouritesValue({ places: [2, 3] }) }))
      .toBe("Includes your places Angel of the North, St. Mary's Lighthouse.");
  });

  it('names three, and caps longer lists with "and N more"', () => {
    expect(sentence({ favourites: favouritesValue({ places: [1, 2, 4] }) }))
      .toBe('Includes your places Angel of the North, Bamburgh, Tynemouth.');
    expect(sentence({ favourites: favouritesValue({ places: [1, 2, 3, 4, 5] }) }))
      .toBe("Includes your places Angel of the North, Bamburgh, Seaham and 2 more.");
  });

  it('sets the names, and only the names, in the stronger weight', () => {
    const parts = includesParts({
      warning: WARNING, locations: LOCATIONS, openPlaceId: 1, favourites: favouritesValue({ places: [2, 3, 4, 5] }),
    });
    const strong = includesSegments(parts).filter((s) => s.strong).map((s) => s.text);
    expect(strong).toEqual(['Tynemouth', 'Angel of the North', 'Bamburgh', 'Seaham']);
  });

  it('adds bookmarked areas whose members meet the warning', () => {
    const favourites = favouritesValue({
      places: [2],
      areas: [9, 10],
      bookmarkedAreas: [
        { id: 9, name: 'Northumberland coast', locationIds: [4, 6] },
        { id: 10, name: 'The Lakes', locationIds: [6] },
      ],
    });
    expect(sentence({ openPlaceId: 1, favourites }))
      .toBe('Includes Tynemouth (open now), your place Angel of the North and your area Northumberland coast.');
    expect(sentence({
      openPlaceId: 1, favourites: favouritesValue({ places: [2, 3], areas: [9], bookmarkedAreas: favourites.bookmarkedAreas }),
    })).toBe("Includes Tynemouth (open now), your places Angel of the North, St. Mary's Lighthouse and your area Northumberland coast.");
    expect(sentence({ favourites: favouritesValue({ areas: [9], bookmarkedAreas: favourites.bookmarkedAreas }) }))
      .toBe('Includes your area Northumberland coast.');
  });

  it('is empty when nothing matches, the place is not covered, or a Lite reader\'s favourites are locked', () => {
    expect(sentence({})).toBe('');
    expect(sentence({ openPlaceId: 6 })).toBe('');
    expect(sentence({ favourites: favouritesValue({ places: [6] }) })).toBe('');
    expect(sentence({ favourites: favouritesValue({ status: 'locked', places: [2] }) })).toBe('');
    expect(sentence({ favourites: favouritesValue({ status: 'loading', places: [2] }) })).toBe('');
  });

  it('cannot name a place the roster does not carry, and tolerates missing data', () => {
    expect(sentence({ openPlaceId: 1, locations: [] })).toBe('');
    expect(includesParts({ warning: null })).toEqual({ open: null, places: [], areas: [] });
    expect(includesParts({ warning: WARNING, locations: null, openPlaceId: 1 }).open).toBeNull();
  });
});

describe('the collapsed Map row\'s second line', () => {
  it('names the first two regions and counts the rest', () => {
    expect(regionsSummary({ regions: REGIONS })).toBe('Northumberland, Tyne & Wear +1');
    expect(regionsSummary({ regions: REGIONS.slice(0, 2) })).toBe('Northumberland, Tyne & Wear');
    expect(regionsSummary({ regions: REGIONS.slice(0, 1) })).toBe('Northumberland');
  });

  it('speaks the visible names for a screen reader (label in name), then how many more', () => {
    expect(regionsSpoken({ regions: REGIONS })).toBe(', covers Northumberland, Tyne & Wear and 1 more PhotoCast region');
    expect(regionsSpoken({ regions: [...REGIONS, { id: 4, name: 'Dales', placeCount: 1 }] }))
      .toBe(', covers Northumberland, Tyne & Wear and 2 more PhotoCast regions');
    expect(regionsSpoken({ regions: REGIONS.slice(0, 2) })).toBe(', covers Northumberland and Tyne & Wear');
    expect(regionsSpoken({ regions: REGIONS.slice(0, 1) })).toBe(', covers Northumberland');
  });

  it('is absent with no regions or no list', () => {
    expect(regionsSummary({ regions: [] })).toBeNull();
    expect(regionsSummary({})).toBeNull();
    expect(regionsSpoken({ regions: [] })).toBeNull();
    expect(regionsSpoken({})).toBeNull();
  });
});
