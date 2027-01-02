import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  compareWarnings, instantMs, joinWords, levelWord, orderWarnings, regionChipText, staleLine, typeWords,
  validityCompact, warningHazardPhrase, warningLabel, warningName, warningsForPlaceAt, warningsForWindow, WARNING_LEVELS, shortWarningName, shortWarningText,
  defaultAttribution,
} from '../utils/warnings.js';
import { warning } from './warningsFixture.js';

describe('warnings utils', () => {
  it('carries the official level colours and the guide\'s ink', () => {
    expect(WARNING_LEVELS.RED).toMatchObject({ hex: '#ca0a37', ink: '#ffffff' });
    expect(WARNING_LEVELS.AMBER).toMatchObject({ hex: '#ff9900', ink: '#000000' });
    expect(WARNING_LEVELS.YELLOW).toMatchObject({ hex: '#ffe923', ink: '#000000' });
  });

  it('prints the level word, sentence case, and never guesses an unknown one', () => {
    expect(levelWord('RED')).toBe('Red');
    expect(levelWord('amber')).toBe('Amber');
    expect(levelWord(' YELLOW ')).toBe('Yellow');
    expect(levelWord('PURPLE_ISH')).toBe('Purple ish');
    expect(levelWord('')).toBeNull();
    expect(levelWord(null)).toBeNull();
    expect(levelWord(4)).toBeNull();
  });

  it('lower-cases types in the order received and keeps unknown ones', () => {
    expect(typeWords(['RAIN', 'EXTREME_HEAT', 'tsunami'])).toEqual(['rain', 'extreme heat', 'tsunami']);
    expect(typeWords(['WIND', '', null, 7])).toEqual(['wind']);
    expect(typeWords(undefined)).toEqual([]);
  });

  it('joins words as prose', () => {
    expect(joinWords([])).toBe('');
    expect(joinWords(['wind'])).toBe('wind');
    expect(joinWords(['wind', 'rain'])).toBe('wind and rain');
    expect(joinWords(['wind', 'rain', 'snow'])).toBe('wind, rain and snow');
  });

  it('builds the label and the accessible name', () => {
    expect(warningLabel(warning())).toBe('Yellow warning of wind');
    expect(warningLabel(warning({ level: 'AMBER', weatherTypes: ['RAIN', 'WIND'] })))
      .toBe('Amber warning of rain and wind');
    expect(warningLabel(warning({ weatherTypes: [] }))).toBe('Yellow warning');
    expect(warningLabel(warning({ level: null }))).toBeNull();
    expect(warningLabel(null)).toBeNull();
    // The lane's words after the level chip (Fell F5d): the level word is the chip's.
    expect(warningHazardPhrase(warning())).toBe('Warning: wind');
    expect(warningHazardPhrase(warning({ weatherTypes: ['RAIN', 'WIND'] }))).toBe('Warning: rain and wind');
    expect(warningHazardPhrase(warning({ weatherTypes: [] }))).toBe('Warning');
    expect(warningHazardPhrase(warning({ level: null }))).toBeNull();
    expect(warningHazardPhrase(null)).toBeNull();
    expect(warningName(warning())).toBe('Yellow warning of wind');
    expect(warningName(warning({ updated: true }))).toBe('Yellow warning of wind, updated');
    expect(warningName(warning({ level: '' }))).toBeNull();
  });

  describe('ordering (style guide: level, impact, likelihood, validFrom)', () => {
    const red = warning({ warningId: 'r', level: 'RED', impact: 1, likelihood: 1 });
    const amber = warning({ warningId: 'a', level: 'AMBER', impact: 4, likelihood: 4 });
    const yellow = warning({ warningId: 'y', level: 'YELLOW', impact: 4, likelihood: 4 });

    it('sorts by level first, whatever the impact', () => {
      expect(orderWarnings([yellow, amber, red]).map((w) => w.warningId)).toEqual(['r', 'a', 'y']);
    });

    it('then by impact, highest first, a missing one last', () => {
      const hi = warning({ warningId: 'hi', impact: 3 });
      const lo = warning({ warningId: 'lo', impact: 1 });
      const none = warning({ warningId: 'none', impact: null });
      expect(orderWarnings([none, lo, hi]).map((w) => w.warningId)).toEqual(['hi', 'lo', 'none']);
    });

    it('then by likelihood, highest first', () => {
      const a = warning({ warningId: 'a', impact: 2, likelihood: 4 });
      const b = warning({ warningId: 'b', impact: 2, likelihood: 2 });
      expect(orderWarnings([b, a]).map((w) => w.warningId)).toEqual(['a', 'b']);
    });

    it('then by validFrom, earliest first, a missing one last, then by id', () => {
      const early = warning({ warningId: 'early', validFrom: '2026-08-14T00:00:00Z' });
      const late = warning({ warningId: 'late', validFrom: '2026-08-15T00:00:00Z' });
      const open = warning({ warningId: 'open', validFrom: null });
      expect(orderWarnings([open, late, early]).map((w) => w.warningId)).toEqual(['early', 'late', 'open']);
      const x = warning({ warningId: 'x' });
      const y = warning({ warningId: 'y' });
      expect(orderWarnings([y, x]).map((w) => w.warningId)).toEqual(['x', 'y']);
      expect(compareWarnings(x, x)).toBe(0);
    });

    it('ranks an unknown level below Yellow and tolerates junk', () => {
      const odd = warning({ warningId: 'odd', level: 'GREEN' });
      expect(orderWarnings([odd, yellow]).map((w) => w.warningId)).toEqual(['y', 'odd']);
      expect(orderWarnings(null)).toEqual([]);
      expect(orderWarnings([null, yellow])).toHaveLength(1);
      expect(compareWarnings(undefined, undefined)).toBe(0);
    });

    it('returns a copy and leaves the input alone', () => {
      const input = [yellow, red];
      orderWarnings(input);
      expect(input[0]).toBe(yellow);
    });
  });

  describe('warningsForPlaceAt', () => {
    const w = warning({ locationIds: [7, 9] });

    it('matches a covered place inside the validity span, bare or Z-suffixed', () => {
      expect(warningsForPlaceAt([w], 7, '2026-08-15T05:38:00')).toHaveLength(1);
      expect(warningsForPlaceAt([w], 7, '2026-08-15T05:38:00Z')).toHaveLength(1);
      expect(warningsForPlaceAt([w], 7, '2026-08-15T05:38:00+00:00')).toHaveLength(1);
    });

    it('is inclusive at both ends of the span', () => {
      expect(warningsForPlaceAt([w], 7, '2026-08-14T12:00:00')).toHaveLength(1);
      expect(warningsForPlaceAt([w], 7, '2026-08-16T12:00:00')).toHaveLength(1);
    });

    it('excludes an uncovered place, an instant outside the span and a warning with no level', () => {
      expect(warningsForPlaceAt([w], 8, '2026-08-15T05:38:00')).toEqual([]);
      expect(warningsForPlaceAt([w], 7, '2026-08-14T11:59:00')).toEqual([]);
      expect(warningsForPlaceAt([w], 7, '2026-08-16T12:01:00')).toEqual([]);
      expect(warningsForPlaceAt([warning({ level: null })], 7, '2026-08-15T05:38:00')).toEqual([]);
    });

    it('is empty for unusable input and for a warning with no locationIds', () => {
      expect(warningsForPlaceAt([w], null, '2026-08-15T05:38:00')).toEqual([]);
      expect(warningsForPlaceAt([w], 7, null)).toEqual([]);
      expect(warningsForPlaceAt([w], 7, 'not a time')).toEqual([]);
      expect(warningsForPlaceAt(null, 7, '2026-08-15T05:38:00')).toEqual([]);
      expect(warningsForPlaceAt([warning({ locationIds: undefined })], 7, '2026-08-15T05:38:00')).toEqual([]);
    });
  });

  describe('warningsForWindow', () => {
    const w = warning({ locationIds: [7] });
    const served = { warnings: [w] };

    it('matches the polled list by place and instant, whatever the stored row says', () => {
      // A row that names nothing (a stale /api/forecast) still gets what the polled list says covers the place.
      expect(warningsForWindow(served, { row: {}, locationId: 7, eventIso: '2026-08-15T05:38:00' })).toHaveLength(1);
      // A row that names the warning does not keep it once the polled list no longer covers the place.
      const withdrawn = { warnings: [warning({ locationIds: [8] })] };
      expect(warningsForWindow(withdrawn, {
        row: { warningIds: [w.warningId] }, locationId: 7, eventIso: '2026-08-15T05:38:00',
      })).toEqual([]);
    });

    it('uses the stored row\'s own solarEventTime when there is one, else the fallback instant', () => {
      const narrow = {
        warnings: [warning({ locationIds: [7], validFrom: '2026-08-15T19:00:00Z', validTo: '2026-08-15T21:00:00Z' })],
      };
      expect(warningsForWindow(narrow, {
        row: { solarEventTime: '2026-08-15T19:39:00' }, locationId: 7, eventIso: '2026-08-15T04:38:00',
      })).toHaveLength(1);
      expect(warningsForWindow(narrow, { row: null, locationId: 7, eventIso: '2026-08-15T04:38:00' })).toEqual([]);
    });

    it('compares ids as numbers (a string id still matches)', () => {
      expect(warningsForWindow(served, { row: null, locationId: '7', eventIso: '2026-08-15T05:38:00' }))
        .toHaveLength(1);
    });

    it('is empty with nothing served or for another place', () => {
      expect(warningsForWindow(null, { row: null, locationId: 7, eventIso: '2026-08-15T05:38:00' })).toEqual([]);
      expect(warningsForWindow({ warnings: [] }, { row: null, locationId: 7, eventIso: null })).toEqual([]);
      expect(warningsForWindow(served, { row: null, locationId: 8, eventIso: '2026-08-15T05:38:00' })).toEqual([]);
    });
  });

  describe('staleLine', () => {
    afterEach(() => { vi.useRealTimers(); });

    it('says how long ago the last check was, in minutes, hours and days', () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2026-08-14T15:00:00Z'));
      expect(staleLine('2026-08-14T14:35:00Z')).toBe('Last checked 25 min ago. These may be out of date.');
      expect(staleLine('2026-08-14T12:05:00Z')).toBe('Last checked 2 h ago. These may be out of date.');
      expect(staleLine('2026-08-11T12:00:00Z')).toBe('Last checked 3 days ago. These may be out of date.');
    });

    it('never reads a check in the future as negative, and admits no check yet', () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2026-08-14T15:00:00Z'));
      expect(staleLine('2026-08-14T15:30:00Z')).toBe('Last checked 0 min ago. These may be out of date.');
      expect(staleLine(null)).toBe('Not checked yet. These may be out of date.');
      expect(staleLine('garbage')).toBe('Not checked yet. These may be out of date.');
    });
  });

  describe('validityCompact', () => {
    it('prints one UK day once: weekday and clock range', () => {
      // 03:00Z and 13:00Z on Fri 14 Aug are 04:00 and 14:00 BST.
      expect(validityCompact({ validFrom: '2026-08-14T03:00:00Z', validTo: '2026-08-14T13:00:00Z' }))
        .toBe('Fri 04:00\u201314:00');
    });

    it('prints both days when the warning crosses a UK midnight', () => {
      expect(validityCompact({ validFrom: '2026-08-14T17:00:00Z', validTo: '2026-08-15T11:00:00Z' }))
        .toBe('Fri 18:00 \u2013 Sat 12:00');
    });

    it('decides the day on the UK date, not the UTC one (23:30Z in summer is already tomorrow)', () => {
      expect(validityCompact({ validFrom: '2026-08-14T22:30:00Z', validTo: '2026-08-14T23:30:00Z' }))
        .toBe('Fri 23:30 \u2013 Sat 00:30');
      expect(validityCompact({ validFrom: '2026-08-14T23:10:00Z', validTo: '2026-08-14T23:50:00Z' }))
        .toBe('Sat 00:10\u201300:50');
    });

    it('follows the clocks across the BST to GMT change (25 Oct 2026)', () => {
      // 00:30Z on 25 Oct is 01:30 BST; 02:30Z is 02:30 GMT, an hour after the clocks went back at 01:00Z.
      expect(validityCompact({ validFrom: '2026-10-24T22:00:00Z', validTo: '2026-10-25T02:30:00Z' }))
        .toBe('Sat 23:00 \u2013 Sun 02:30');
      expect(validityCompact({ validFrom: '2026-10-25T00:30:00Z', validTo: '2026-10-25T02:30:00Z' }))
        .toBe('Sun 01:30\u201302:30');
    });

    it('is null for no warning or an unreadable instant', () => {
      expect(validityCompact(null)).toBeNull();
      expect(validityCompact({ validFrom: null, validTo: '2026-08-14T13:00:00Z' })).toBeNull();
      expect(validityCompact({ validFrom: '2026-08-14T13:00:00Z', validTo: 'garbage' })).toBeNull();
    });
  });
});

describe('shortWarningName (the phone chip\'s spoken name)', () => {
  it('starts with the printed words, names every type and says the level', () => {
    const many = warning({ level: 'AMBER', weatherTypes: ['THUNDERSTORM', 'WIND'] });
    expect(shortWarningName(many)).toBe('Warning: thunderstorm and wind, amber');
    expect(shortWarningName(many).startsWith(shortWarningText(many))).toBe(true);
    expect(shortWarningName(warning({ level: 'RED', weatherTypes: [] }))).toBe('Warning, red');
    expect(shortWarningName(warning({ level: '' }))).toBeNull();
  });
});

describe('regionChipText (the region label chip, plan 17.4 item 3)', () => {
  it('prints "Warning:" and every type, never a level word, never folding them into "+N"', () => {
    expect(regionChipText(warning({ level: 'YELLOW', weatherTypes: ['RAIN'] }))).toBe('Warning: rain');
    expect(regionChipText(warning({ level: 'AMBER', weatherTypes: ['WIND', 'RAIN', 'EXTREME_HEAT'] })))
      .toBe('Warning: wind, rain, extreme heat');
  });

  it('says just "Warning" when there is no type, and prints nothing without a level', () => {
    expect(regionChipText(warning({ level: 'RED', weatherTypes: [] }))).toBe('Warning');
    expect(regionChipText(warning({ level: '' }))).toBeNull();
    expect(regionChipText(null)).toBeNull();
  });

  it('prints the same words whatever the level, the phone chip giving the first type only', () => {
    expect(regionChipText(warning({ level: 'PURPLE', weatherTypes: ['FOG'] }))).toBe('Warning: fog');
    expect(shortWarningText(warning({ level: 'YELLOW', weatherTypes: ['SNOW', 'ICE'] }))).toBe('Warning: snow');
    expect(shortWarningText(warning({ level: 'AMBER', weatherTypes: [] }))).toBe('Warning');
    expect(shortWarningText(warning({ level: '' }))).toBeNull();
  });
});

describe('warnings utils: served text and the style guide\'s order, at their edges', () => {
  afterEach(() => { vi.useRealTimers(); });

  it('prints no level word for a blank level, and trims an unknown one before sentence-casing it', () => {
    expect(levelWord('   ')).toBeNull();
    expect(levelWord('  PURPLE_ISH  ')).toBe('Purple ish');
  });

  it('drops blank types and reads a run of separators as one space', () => {
    expect(typeWords(['   ', 'wind'])).toEqual(['wind']);
    expect(typeWords(['  rain '])).toEqual(['rain']);
    expect(typeWords(['EXTREME__HEAT', 'thunder--storm_-rain'])).toEqual(['extreme heat', 'thunder storm rain']);
  });

  it('gives a warning with no level no accessible name, updated or not', () => {
    expect(warningName(null)).toBeNull();
    expect(warningName(warning({ level: '', updated: true }))).toBeNull();
  });

  it('puts the higher impact first, whichever side it is on', () => {
    const low = warning({ warningId: 'low', impact: 1 });
    const high = warning({ warningId: 'high', impact: 3 });
    expect(compareWarnings(low, high)).toBeGreaterThan(0);
    expect(compareWarnings(high, low)).toBeLessThan(0);
  });

  it('puts the higher likelihood first, ahead of the earlier start', () => {
    const unlikelyEarly = warning({ warningId: 'a', likelihood: 1, validFrom: '2026-08-14T06:00:00Z' });
    const likelyLate = warning({ warningId: 'b', likelihood: 4, validFrom: '2026-08-14T18:00:00Z' });
    expect(compareWarnings(unlikelyEarly, likelyLate)).toBeGreaterThan(0);
    expect(compareWarnings(likelyLate, unlikelyEarly)).toBeLessThan(0);
  });

  it('puts the earlier start first, ahead of the id, and a missing start last', () => {
    const late = warning({ warningId: 'w-a', validFrom: '2026-08-14T18:00:00Z' });
    const early = warning({ warningId: 'w-b', validFrom: '2026-08-14T06:00:00Z' });
    expect(compareWarnings(late, early)).toBeGreaterThan(0);
    expect(compareWarnings(early, late)).toBeLessThan(0);
    const unstarted = warning({ warningId: 'w-0', validFrom: null });
    expect(compareWarnings(unstarted, early)).toBeGreaterThan(0);
    expect(compareWarnings(early, unstarted)).toBeLessThan(0);
  });

  it('breaks a full tie on the id, so the order is total', () => {
    const a = warning({ warningId: 'w-a' });
    const b = warning({ warningId: 'w-b' });
    expect(compareWarnings(a, b)).toBeLessThan(0);
    expect(compareWarnings(b, a)).toBeGreaterThan(0);
    expect(compareWarnings(a, warning({ warningId: 'w-a' }))).toBe(0);
  });

  it('orders a copy of the served list, dropping holes, and leaves the input alone', () => {
    const yellow = warning({ warningId: 'y', level: 'YELLOW' });
    const red = warning({ warningId: 'r', level: 'RED' });
    const amber = warning({ warningId: 'a', level: 'AMBER' });
    const input = [yellow, null, red, amber];
    const out = orderWarnings(input);
    expect(out.map((w) => w.warningId)).toEqual(['r', 'a', 'y']);
    expect(input).toHaveLength(4);
    expect(input[0]).toBe(yellow);
    expect(orderWarnings(null)).toEqual([]);
  });

  it('reads a served instant as UTC unless it names a zone, and anything that is not text as unreadable', () => {
    expect(instantMs('2026-08-14T12:00:00')).toBe(Date.parse('2026-08-14T12:00:00Z'));
    expect(instantMs('2026-08-14T12:00:00Z')).toBe(Date.parse('2026-08-14T12:00:00Z'));
    expect(instantMs('2026-08-14T12:00:00+01:00')).toBe(Date.parse('2026-08-14T11:00:00Z'));
    expect(instantMs('2026-08-14T12:00:00+0100')).toBe(Date.parse('2026-08-14T11:00:00Z'));
    expect(instantMs('')).toBeNaN();
    expect(instantMs(null)).toBeNaN();
    // A bare number is not a served instant: it must not be read as a year.
    expect(instantMs(2026)).toBeNaN();
  });

  it('names no place for a window with no place id, even a place numbered 0, and tolerates holes in the list', () => {
    const atZero = warning({ locationIds: [0] });
    expect(warningsForPlaceAt([atZero], null, '2026-08-15T05:38:00')).toEqual([]);
    expect(warningsForPlaceAt([null, warning({ locationIds: [7] })], 7, '2026-08-15T05:38:00')).toHaveLength(1);
  });

  it('counts the last check in minutes up to the hour, in hours up to two days, then in days', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-08-14T15:00:00Z'));
    expect(staleLine('2026-08-14T14:01:00Z')).toBe('Last checked 59 min ago. These may be out of date.');
    expect(staleLine('2026-08-14T14:00:00Z')).toBe('Last checked 1 h ago. These may be out of date.');
    expect(staleLine('2026-08-12T16:00:00Z')).toBe('Last checked 47 h ago. These may be out of date.');
    expect(staleLine('2026-08-12T15:00:00Z')).toBe('Last checked 2 days ago. These may be out of date.');
  });

  it('prints no validity for an instant that is not served text', () => {
    const asDates = { validFrom: new Date('2026-08-14T03:00:00Z'), validTo: new Date('2026-08-14T13:00:00Z') };
    expect(validityCompact(asDates)).toBeNull();
  });
});

describe('the year in the Met Office credit (weather-warnings-plan.md section 18.4)', () => {
  afterEach(() => { vi.useRealTimers(); });
  const line = (year) => `Met Office Weather Warnings © Crown Copyright ${year}`;

  it('falls back to the UK year at the moment it is read, across New Year', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-31T23:59:59Z'));
    expect(defaultAttribution()).toBe(line(2026));
    vi.setSystemTime(new Date('2027-01-01T00:00:01Z'));
    expect(defaultAttribution()).toBe(line(2027));
  });
});
