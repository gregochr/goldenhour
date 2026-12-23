import { describe, it, expect } from 'vitest';
import {
  buildEclipseIndex, buildScoreIndex, buildSlotIndex, buildTideAlignmentIndex,
  lookupForWindow, slotsOf, warningInputsFor, windowsOf,
} from '../utils/locationSheet.js';

/**
 * Edge behaviour of the per-place index joins (`utils/locationSheet.js`): malformed payload members (null days, summaries,
 * slots, rows, badges), first-wins collisions in the tide join,
 * the warning inputs of a place with no stored forecast. Companion to locationSheet.test.js; each case pins an answer
 * the join gives to input the happy-path tests never send.
 */

const TAIL = '2026-08-19|SUNSET';

const day = (summary, date = '2026-08-19') => ({ date, eventSummaries: [summary] });
const sunset = (o = {}) => ({ targetType: 'SUNSET', ...o });
const scoreRow = (o = {}) => ({
  locationId: 1, locationName: 'Bamburgh', date: '2026-08-19', targetType: 'SUNSET', rating: 3, ...o,
});

describe('slotsOf', () => {
  it('answers an empty list for a missing summary, an empty one and one with empty lists', () => {
    expect(slotsOf(null)).toEqual([]);
    expect(slotsOf(undefined)).toEqual([]);
    expect(slotsOf({})).toEqual([]);
    expect(slotsOf({ regions: [], unregioned: [] })).toEqual([]);
    expect(slotsOf({ regions: [] })).toEqual([]);
  });

  it('gives a region with no slot list, or a null region, no slots', () => {
    expect(slotsOf({ regions: [null, {}] })).toEqual([]);
  });

  it('lists regioned slots with their region first, then unregioned ones with a null region', () => {
    const region = { confidence: 'high', slots: [{ locationId: 1 }] };
    expect(slotsOf({ regions: [region], unregioned: [{ locationId: 2 }] })).toEqual([
      { slot: { locationId: 1 }, region },
      { slot: { locationId: 2 }, region: null },
    ]);
  });
});

describe('windowsOf', () => {
  it('skips null days, dateless days and null or targetless summaries', () => {
    const good = sunset();
    const windows = windowsOf([
      null,
      { eventSummaries: [sunset()] },
      { date: '2026-08-19' },
      { date: '2026-08-19', eventSummaries: [null, { regions: [] }, good] },
    ]);
    expect(windows).toEqual([{ date: '2026-08-19', summary: good, tail: TAIL }]);
  });

  it('answers an empty list for a payload that is not an array', () => {
    expect(windowsOf(null)).toEqual([]);
    expect(windowsOf({ date: '2026-08-19' })).toEqual([]);
  });
});

describe('buildSlotIndex', () => {
  it('indexes only a slot that has a solar event time, and tolerates a null slot', () => {
    const idx = buildSlotIndex([day(sunset({
      regions: [{ confidence: 'high', slots: [null, { locationId: 1, locationName: 'A' }] }],
      unregioned: [null, { locationId: 2, locationName: 'B', solarEventTime: '2026-08-19T19:41:00' }],
    }))]);
    expect([...idx.byId.keys()]).toEqual([`2|${TAIL}`]);
    expect(idx.byId.get(`2|${TAIL}`)).toEqual({
      eventTime: '2026-08-19T19:41:00', confidence: null, displayVerdict: null,
      sky: null, precipitationMm: null, precipitationProbabilityPercent: null,
      temperatureCelsius: null, apparentTemperatureCelsius: null,
      windSpeedMs: null, windDirectionDegrees: null,
    });
  });
});

describe('buildEclipseIndex', () => {
  it('skips a null slot and a slot with no eclipse, keeping the served object verbatim', () => {
    const eclipse = { phase: 'TOTAL' };
    const idx = buildEclipseIndex([day(sunset({
      unregioned: [null, { locationId: 1, locationName: 'A' }, { locationId: 2, locationName: 'B', eclipse }],
    }))]);
    expect([...idx.byId.keys()]).toEqual([`2|${TAIL}`]);
    expect(idx.byId.get(`2|${TAIL}`)).toBe(eclipse);
  });
});

describe('buildTideAlignmentIndex', () => {
  const fact = (o = {}) => ({ locationId: 1, locationName: 'A', tideState: 'HIGH', ...o });
  const withFacts = (facts, slots = {}) => [day(sunset({ window: { tideFacts: facts }, ...slots }))];

  it('is empty for a window with no window object, no facts or an empty fact list', () => {
    expect(buildTideAlignmentIndex([day(sunset())]).byId.size).toBe(0);
    expect(buildTideAlignmentIndex([day(sunset({ window: {} }))]).byId.size).toBe(0);
    expect(buildTideAlignmentIndex(withFacts([])).byId.size).toBe(0);
  });

  it('skips a null fact and a fact with no tide state', () => {
    const idx = buildTideAlignmentIndex(withFacts([null, fact({ locationId: 2, tideState: null }), fact()]));
    expect([...idx.byId.keys()]).toEqual([`1|${TAIL}`]);
  });

  it('joins the sky rating from the first slot for an id, ignoring null slots and later duplicates', () => {
    const idx = buildTideAlignmentIndex(withFacts([fact()], {
      unregioned: [
        null,
        { locationId: 1, locationName: 'First', skyRating: 5 },
        { locationId: 1, locationName: 'Second', skyRating: 2 },
      ],
    }));
    expect(idx.byId.get(`1|${TAIL}`).skyRating).toBe(5);
  });

  it('joins by name when the fact has no id, the first slot with that name winning', () => {
    const idx = buildTideAlignmentIndex(withFacts([fact({ locationId: null, locationName: 'Shared' })], {
      unregioned: [
        { locationId: null, locationName: null, skyRating: 1 },
        { locationId: 7, locationName: 'Shared', skyRating: 4 },
        { locationId: 8, locationName: 'Shared', skyRating: 2 },
      ],
    }));
    expect(idx.byName.get(`Shared|${TAIL}`).skyRating).toBe(4);
  });

  it('reads no sky rating when the only slot with that id has none', () => {
    const idx = buildTideAlignmentIndex(withFacts([fact()], {
      unregioned: [{ locationId: 1, locationName: 'A' }],
    }));
    expect(idx.byId.get(`1|${TAIL}`).skyRating).toBeNull();
  });
});

describe('buildScoreIndex', () => {
  it('skips a null row, a dateless row and a targetless row', () => {
    const idx = buildScoreIndex([
      null,
      scoreRow({ locationId: 2, date: null }),
      scoreRow({ locationId: 3, targetType: undefined }),
      scoreRow({ locationId: 4 }),
    ]);
    expect([...idx.byId.keys()]).toEqual([`4|${TAIL}`]);
  });

  it('trims a summary, and reads a blank one as none', () => {
    const idx = buildScoreIndex([
      scoreRow({ locationId: 1, summary: '  Clear to the west.  ' }),
      scoreRow({ locationId: 2, summary: '   ' }),
    ]);
    expect(idx.byId.get(`1|${TAIL}`).summary).toBe('Clear to the west.');
    expect(idx.byId.get(`2|${TAIL}`).summary).toBeNull();
  });
});

describe('lookupForWindow', () => {
  it('never treats a null id as a key: it falls through to the name', () => {
    const byId = new Map([[`null|${TAIL}`, { who: 'id' }]]);
    const byName = new Map([[`Bamburgh|${TAIL}`, { who: 'name' }]]);
    expect(lookupForWindow({ byId, byName }, null, 'Bamburgh', '2026-08-19', 'SUNSET')).toEqual({ who: 'name' });
    expect(lookupForWindow({ byId, byName }, null, '', '2026-08-19', 'SUNSET')).toBeNull();
  });
});

describe('warningInputsFor: a place whose stored forecast cannot be read', () => {
  const EVENT = { date: '2026-08-19', eventType: 'SUNSET' };

  it('has no stored row when the place carries no forecast map', () => {
    const place = { id: 1, name: 'Bamburgh', forecastsByDate: {} };

    expect(warningInputsFor(place, EVENT, null, null)).toEqual({ row: null, eventIso: null });
  });

  it('has no stored row for a day the place has no forecast on, and reads the event instant from its score row', () => {
    const place = { id: 1, name: 'Bamburgh', forecastsByDate: new Map() };
    const scoreIndex = buildScoreIndex([scoreRow({ goldenHourEnd: '2026-08-19T19:40:00' })]);

    expect(warningInputsFor(place, EVENT, null, scoreIndex).row).toBeNull();
    expect(warningInputsFor(place, EVENT, null, scoreIndex).eventIso).toBe('2026-08-19T19:40:00');
  });
});

