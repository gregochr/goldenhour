/** The season derivation and the location forms' season fields (place-highlights-plan.md section 4). */
import { describe, it, expect } from 'vitest';
import {
  filtersInForce, matchesSubject, seasonKey, seasonsOn,
} from '../utils/seasons.js';
import {
  newSeasonPayload, savedSeasonBaselines, seasonPayload, storedSeasonFields,
} from '../utils/seasonFields.js';
import { deleteRefused, formError, reportThisYear, seasonBody } from '../utils/seasonAdmin.js';
import { findPickRelaxation } from '../utils/mapDoorPlans.js';

/** Invented: nothing in the client knows this code. */
const BELLS = { code: 'BELLDAYS', windows: [{ start: '2026-04-10', end: '2026-04-20' }] };
const LEAVES = { code: 'LEAFTIME', windows: [{ start: '2026-10-01', end: '2026-10-31' }] };

describe('seasonsOn', () => {
  it.each([
    ['the day before', '2026-04-09', []],
    ['the first day', '2026-04-10', ['BELLDAYS']],
    ['the last day', '2026-04-20', ['BELLDAYS']],
    ['the day after', '2026-04-21', []],
    ['no date', null, []],
  ])('on %s', (_name, date, codes) => {
    expect(seasonsOn([BELLS, LEAVES], null, date).map((s) => s.code)).toEqual(codes);
  });

  it('keeps only the codes asked for, and ignores a code nothing serves', () => {
    expect(seasonsOn([BELLS], ['NOPE'], '2026-04-15')).toEqual([]);
    expect(seasonsOn([BELLS], new Set(['BELLDAYS']), '2026-04-15')).toEqual([BELLS]);
  });
});

describe('the subject filters', () => {
  const key = seasonKey('BELLDAYS');

  it('drops a season that is not on, and hands back the same set when nothing is dropped', () => {
    const chosen = new Set(['LANDSCAPE', key]);
    expect(filtersInForce(chosen, [BELLS])).toBe(chosen);
    expect([...filtersInForce(chosen, [])]).toEqual(['LANDSCAPE']);
  });

  it.each([
    ['its type', { locationType: ['LANDSCAPE'] }, true],
    ['its season', { locationType: ['WOODLAND'], seasons: [{ code: 'BELLDAYS' }] }, true],
    ['neither', { locationType: ['WOODLAND'], seasons: [{ code: 'LEAFTIME' }] }, false],
    ['no fields at all', {}, false],
  ])('matches a place by %s', (_name, location, expected) => {
    expect(matchesSubject(location, new Set(['LANDSCAPE', key]))).toBe(expected);
  });

  it('reveals a pick hidden by a season filter only if it lacks the season', () => {
    const ctx = {
      rating: 4, minStars: 3, activeTypeFilters: new Set([key]), darkSkyFilter: false,
      passesDrive: () => true, heatArea: false, heat: null,
    };
    const loc = { id: 1, locationType: ['WOODLAND'] };
    expect(findPickRelaxation({ ...loc, seasons: [{ code: 'BELLDAYS' }] }, ctx).relaxed).toEqual([]);
    expect(findPickRelaxation(loc, ctx).typesToAdd).toEqual(['WOODLAND']);
  });
});

describe('what the location forms send', () => {
  const stored = storedSeasonFields({ seasons: [{ code: 'B', note: 'Lane end' }], knownFor: 'Mist' });

  it('sends nothing for an untouched edit', () => {
    expect(seasonPayload(stored)).toEqual({});
  });

  it('sends the whole tick list by code with blank notes as none, and a cleared Known for as blank', () => {
    const edited = {
      ...stored, seasons: [{ code: 'B', note: '' }, { code: 'A', note: ' Top field ' }], knownFor: '  ',
    };
    expect(seasonPayload(edited)).toEqual({
      seasons: [{ code: 'A', note: 'Top field' }, { code: 'B', note: null }], knownFor: '',
    });
  });

  it('sends an empty list when the last tick goes', () => {
    expect(seasonPayload({ ...stored, seasons: [] })).toEqual({ seasons: [] });
  });

  it('adds only what was filled in', () => {
    expect(newSeasonPayload({ seasons: [], knownFor: '' })).toEqual({});
    expect(newSeasonPayload({ seasons: [{ code: 'A', note: '' }], knownFor: ' Mist ' }))
      .toEqual({ seasons: [{ code: 'A', note: null }], knownFor: 'Mist' });
  });
});

describe('the admin season form rules', () => {
  const values = {
    label: ' Bell days ', icon: 'bell', startDay: '04-10', endDay: '04-20', outOn: '', overOn: '', enabled: true,
  };

  it('wants a name and dates in order', () => {
    expect(formError(values)).toBe('');
    expect(formError({ ...values, label: '  ' })).toBe('Give the season a name.');
    expect(formError({ ...values, startDay: '05-01' })).toContain('cannot run over New Year');
  });

  it('trims the name and sends unset reports as null', () => {
    expect(seasonBody(values)).toEqual({ ...values, label: 'Bell days', outOn: null, overOn: null });
  });

  it('counts the places in a refused delete', () => {
    expect(deleteRefused('Bell days', 1)).toContain('1 place has it');
    expect(deleteRefused('Bell days', 3)).toContain('3 places have it');
  });

  it('keeps only a report from this year', () => {
    expect(reportThisYear('2026-04-01', '2026-06-01')).toBe('2026-04-01');
    expect(reportThisYear('2025-04-01', '2026-06-01')).toBeNull();
  });
});

describe('a location with nothing stored', () => {
  it('starts empty and sends nothing', () => {
    const empty = storedSeasonFields({});
    expect(empty).toMatchObject({ seasons: [], knownFor: '' });
    expect(seasonPayload(empty)).toEqual({});
    expect(seasonPayload({})).toEqual({});
    expect(newSeasonPayload({})).toEqual({});
    expect(savedSeasonBaselines({})).toEqual({ seasonsBaseline: [], knownForBaseline: '' });
  });

  it('holds a stored tick with no note as blank, and sends it as none', () => {
    const stored = storedSeasonFields({ seasons: [{ code: 'A', note: null }] });
    expect(stored.seasons).toEqual([{ code: 'A', note: '' }]);
    expect(seasonPayload({ ...stored, seasons: [{ code: 'A' }, { code: 'B' }] })).toEqual({
      seasons: [{ code: 'A', note: null }, { code: 'B', note: null }],
    });
  });
});
