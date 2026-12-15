import { describe, it, expect } from 'vitest';
import {
  UNCOVERED_NAMES_SHOWN, isSubRegion, hasSubRegionArea, buildLocationNames, sortLocationsByName,
  filterLocationsByName, coverageLine, uncoveredNoun, uncoveredNames, uncoveredMore, showEmptyLine, kindLabel,
  aliasesLabel, placesLabel, deleteQuestion, aliasesFieldLabel, readonlyMemberName, memberLabel, toggleMemberId,
  failureFor, failureIsFor,
} from '../components/areasSectionModel.js';

const uncoveredList = (n) => Array.from({ length: n }, (_, i) => ({ name: `Loc${i}`, regionName: `Reg${i}` }));

describe('areasSectionModel', () => {
  describe('isSubRegion and hasSubRegionArea', () => {
    it('is true only for the SUB_REGION kind', () => {
      expect(isSubRegion({ kind: 'SUB_REGION' })).toBe(true);
      expect(isSubRegion({ kind: 'NAMED' })).toBe(false);
      expect(isSubRegion({})).toBe(false);
    });

    it('is true when any area is a sub-region', () => {
      expect(hasSubRegionArea([{ kind: 'NAMED' }, { kind: 'SUB_REGION' }])).toBe(true);
    });

    it('is false for no areas or only named ones', () => {
      expect(hasSubRegionArea([])).toBe(false);
      expect(hasSubRegionArea([{ kind: 'NAMED' }, {}])).toBe(false);
    });
  });

  describe('location lists', () => {
    const locations = [{ id: 1, name: 'Bamburgh' }, { id: 2, name: 'Alnmouth' }, { id: 3, name: 'Craster' }];

    it('maps location id to name', () => {
      expect([...buildLocationNames(locations)]).toEqual([[1, 'Bamburgh'], [2, 'Alnmouth'], [3, 'Craster']]);
    });

    it('sorts by name into a new array and leaves the input alone', () => {
      expect(sortLocationsByName(locations).map((l) => l.id)).toEqual([2, 1, 3]);
      expect(locations.map((l) => l.id)).toEqual([1, 2, 3]);
    });

    it('returns every row for a blank filter', () => {
      expect(filterLocationsByName(locations, '')).toBe(locations);
      expect(filterLocationsByName(locations, '   ')).toBe(locations);
    });

    it('keeps the rows containing the trimmed filter, ignoring case', () => {
      expect(filterLocationsByName(locations, '  MOUTH ').map((l) => l.id)).toEqual([2]);
    });

    it('returns no rows when nothing matches', () => {
      expect(filterLocationsByName(locations, 'zzz')).toEqual([]);
    });
  });

  describe('coverageLine', () => {
    it('lists uncovered locations when there are some', () => {
      expect(coverageLine(uncoveredList(1), false)).toBe('listed');
      expect(coverageLine(uncoveredList(1), true)).toBe('listed');
    });

    it('says all covered only when none are uncovered and a sub-region exists', () => {
      expect(coverageLine([], true)).toBe('allCovered');
    });

    it('shows nothing when none are uncovered and no sub-region exists', () => {
      expect(coverageLine([], false)).toBe('none');
    });

    it('shows nothing while the read is pending or failed', () => {
      expect(coverageLine(null, true)).toBe('none');
      expect(coverageLine(null, false)).toBe('none');
    });
  });

  describe('the uncovered line', () => {
    it('shows twelve names', () => {
      expect(UNCOVERED_NAMES_SHOWN).toBe(12);
    });

    it('uses the singular verb for one location and the plural otherwise', () => {
      expect(uncoveredNoun(1)).toBe('location has');
      expect(uncoveredNoun(2)).toBe('locations have');
    });

    it('names each location with its region, comma-separated', () => {
      expect(uncoveredNames(uncoveredList(2))).toBe('Loc0 (Reg0), Loc1 (Reg1)');
    });

    it('stops naming at twelve', () => {
      const names = uncoveredNames(uncoveredList(13));
      expect(names.endsWith('Loc11 (Reg11)')).toBe(true);
      expect(names.split(', ')).toHaveLength(12);
    });

    it('adds no tail at exactly twelve', () => {
      expect(uncoveredMore(12)).toBe('');
    });

    it('counts the unnamed ones past twelve', () => {
      expect(uncoveredMore(13)).toBe(', and 1 more');
      expect(uncoveredMore(20)).toBe(', and 8 more');
    });
  });

  describe('showEmptyLine', () => {
    const base = { loading: false, loadError: '', areas: [], creating: false };

    it('shows once loaded with no areas, no error and no create form', () => {
      expect(showEmptyLine(base)).toBe(true);
    });

    it.each([
      ['loading', { loading: true }],
      ['a load error', { loadError: 'Could not load areas.' }],
      ['an area', { areas: [{ id: 1 }] }],
      ['the create form open', { creating: true }],
    ])('is hidden with %s', (_name, patch) => {
      expect(showEmptyLine({ ...base, ...patch })).toBe(false);
    });
  });

  describe('labels', () => {
    it('describes a named area', () => {
      expect(kindLabel({ kind: 'NAMED' })).toBe('Named area');
    });

    it('describes a sub-region with its region', () => {
      expect(kindLabel({ kind: 'SUB_REGION', regionName: 'Northumberland' })).toBe('Sub-region of Northumberland');
    });

    it('falls back to "its region" for a sub-region with no region name', () => {
      expect(kindLabel({ kind: 'SUB_REGION', regionName: null })).toBe('Sub-region of its region');
      expect(kindLabel({ kind: 'SUB_REGION' })).toBe('Sub-region of its region');
    });

    it('keeps an empty region name rather than falling back', () => {
      expect(kindLabel({ kind: 'SUB_REGION', regionName: '' })).toBe('Sub-region of ');
    });

    it('lists other names', () => {
      expect(aliasesLabel({ aliases: ['Roman Wall', 'Hadrian Wall'] })).toBe('Also: Roman Wall, Hadrian Wall');
    });

    it('says there are no other names for an empty list', () => {
      expect(aliasesLabel({ aliases: [] })).toBe('No other names');
    });

    it('counts places in the singular and plural', () => {
      expect(placesLabel({ locationIds: [4] })).toBe('1 place');
      expect(placesLabel({ locationIds: [] })).toBe('0 places');
      expect(placesLabel({ locationIds: [4, 5] })).toBe('2 places');
    });

    it('asks for a named area delete saying the places stay', () => {
      expect(deleteQuestion({ kind: 'NAMED', name: 'Wall' })).toBe('Delete Wall? Its places stay; only the area goes.');
    });

    it('asks for a sub-region delete saying it must be empty', () => {
      expect(deleteQuestion({ kind: 'SUB_REGION', name: 'North' }))
        .toBe('Delete North? Only a sub-region with no locations can be deleted.');
    });

    it('labels the other-names field for each kind', () => {
      expect(aliasesFieldLabel(true)).toBe('Also known as (comma-separated, one word or more each)');
      expect(aliasesFieldLabel(false)).toBe('Also known as (comma-separated, each at least two words)');
    });

    it('names a read-only member from the map, else by id', () => {
      const names = new Map([[1, 'Bamburgh']]);
      expect(readonlyMemberName(names, 1)).toBe('Bamburgh');
      expect(readonlyMemberName(names, 9)).toBe('Location 9');
    });

    it('keeps an empty-string name rather than falling back to the id', () => {
      expect(readonlyMemberName(new Map([[1, '']]), 1)).toBe('');
    });

    it('marks only an explicitly disabled location', () => {
      expect(memberLabel({ name: 'A', enabled: false })).toBe('A (disabled)');
      expect(memberLabel({ name: 'A', enabled: true })).toBe('A');
      expect(memberLabel({ name: 'A' })).toBe('A');
    });
  });

  describe('toggleMemberId', () => {
    it('adds a missing id without changing the input', () => {
      const prev = new Set([1]);
      expect([...toggleMemberId(prev, 2)]).toEqual([1, 2]);
      expect([...prev]).toEqual([1]);
    });

    it('removes a present id without changing the input', () => {
      const prev = new Set([1, 2]);
      expect([...toggleMemberId(prev, 1)]).toEqual([2]);
      expect([...prev]).toEqual([1, 2]);
    });
  });

  describe('failures', () => {
    it('keeps the server text and the form key', () => {
      expect(failureFor('edit-3', { response: { data: { error: 'Clash with X' } } }, 'Failed.'))
        .toEqual({ key: 'edit-3', message: 'Clash with X' });
    });

    it('falls back when the server sent no text', () => {
      expect(failureFor('new', new Error('Network Error'), 'Failed to create the area.'))
        .toEqual({ key: 'new', message: 'Failed to create the area.' });
    });

    it('belongs only to the form with the same key', () => {
      expect(failureIsFor({ key: 'new', message: 'x' }, 'new')).toBe(true);
      expect(failureIsFor({ key: 'edit-1', message: 'x' }, 'new')).toBe(false);
      expect(failureIsFor(null, 'new')).toBe(false);
    });
  });
});
