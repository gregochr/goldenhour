import { describe, it, expect } from 'vitest';
import {
  DIM_AT_OR_BELOW, dimOf, driveTextOf, forecastRowOf, headMetaOf, hideStateOf, horizonWordOf, modalLabelOf,
  noWhyTextOf, placeSubRegionOf, rowFactsOf, rowWarningsOf, scanRowsOf, seedKeyOf, showsNoWhy, stateTextOf,
  toggledKeys, withDefaults, withKeyOpen,
} from '../components/locationFourDaySheetModel.js';
import { buildEclipseIndex, buildTideAlignmentIndex } from '../utils/locationSheet.js';
import { warning } from './warningsFixture.js';

/**
 * The location sheet's view-model steps (`components/locationFourDaySheetModel.js`), one case per branch.
 *
 * <p><b>What breaks if these fail:</b> the sheet opens the wrong row on arrival, counts the wrong days in the tide
 * block's wording, prints a drive with no origin, paints a hide as a rated place, dims the row it leads with, offers an
 * away day as a "next fit", or says "Nothing written" to a reader who is locked out of the written why.
 */

const row = (over = {}) => ({
  key: '2026-08-14:SUNSET', date: '2026-08-14', targetType: 'SUNSET', dow: 'Fri', time: '20:37', away: false,
  rating: null, ...over,
});

describe('withDefaults', () => {
  const FILLED = {
    scoreIndex: null,
    slotIndex: null,
    scoresKnown: false,
    reachById: null,
    scopeRegionNames: null,
    origin: null,
    originLabel: null,
    todayStr: '',
    planFrom: null,
    onPlanFrom: null,
    escapeEnabled: true,
    location: null,
    focusWindowKey: null,
    regionGlossIndex: null,
    tideAlignmentIndex: null,
    eclipseIndex: null,
    restoreFocusFallback: null,
    isPro: false,
    scoresLocked: false,
    outsidePicks: false,
    onOpenSubRegions: null,
  };

  it('fills every defaulted prop the caller left out', () => {
    expect(withDefaults({})).toStrictEqual(FILLED);
  });

  it('fills a prop passed as undefined exactly like an absent one', () => {
    const props = {};
    Object.keys(FILLED).forEach((key) => { props[key] = undefined; });
    expect(withDefaults(props)).toStrictEqual(FILLED);
  });

  it('keeps a null as null, the way a destructuring default does', () => {
    const props = {
      scoresKnown: null, escapeEnabled: null, todayStr: null, isPro: null, scoresLocked: null, outsidePicks: null,
    };
    expect(withDefaults(props)).toStrictEqual({
      ...FILLED, scoresKnown: null, escapeEnabled: null, todayStr: null, isPro: null, scoresLocked: null,
      outsidePicks: null,
    });
  });

  it('keeps every value the caller passed', () => {
    const given = {
      scoreIndex: { a: 1 }, slotIndex: { b: 2 }, scoresKnown: true, reachById: new Map(), scopeRegionNames: ['North'],
      origin: { name: 'Keswick' }, originLabel: 'Keswick', todayStr: '2026-08-14', planFrom: { name: 'North' },
      onPlanFrom: () => {}, escapeEnabled: false, location: { id: 7 }, focusWindowKey: 'k', regionGlossIndex: new Map(),
      tideAlignmentIndex: { c: 3 }, eclipseIndex: { d: 4 }, restoreFocusFallback: () => {}, isPro: true,
      scoresLocked: true, outsidePicks: true, onOpenSubRegions: () => {},
    };
    const filled = withDefaults(given);
    Object.keys(given).forEach((key) => { expect(filled[key]).toBe(given[key]); });
  });

  it('passes the props with no default through untouched, and never mutates its input', () => {
    const spot = { id: 7 };
    const windows = [];
    const onClose = () => {};
    const props = { spot, windows, onClose };
    const filled = withDefaults(props);
    expect(filled.spot).toBe(spot);
    expect(filled.windows).toBe(windows);
    expect(filled.onClose).toBe(onClose);
    expect(filled.onShowOnMap).toBeUndefined();
    expect(props).toStrictEqual({ spot, windows, onClose });
    expect(filled).not.toBe(props);
  });
});

describe('seedKeyOf', () => {
  const rows = [row({ key: 'a', rating: null }), row({ key: 'b', rating: 3 }), row({ key: 'c', rating: 5 })];

  it('opens the window the reader arrived on before anything else', () => {
    expect(seedKeyOf({ focusKey: 'c', bestKey: 'b', rows }, false, true)).toBe('c');
  });

  it('opens the best window when there is no arrival window', () => {
    expect(seedKeyOf({ focusKey: null, bestKey: 'b', rows }, false, true)).toBe('b');
  });

  it('opens the first rated row when there is no best (fewer than two rated windows)', () => {
    expect(seedKeyOf({ focusKey: null, bestKey: null, rows }, false, true)).toBe('b');
  });

  it('counts a zero rating as rated, since it is not null', () => {
    const zero = [row({ key: 'a', rating: null }), row({ key: 'z', rating: 0 })];
    expect(seedKeyOf({ focusKey: null, bestKey: null, rows: zero }, false, true)).toBe('z');
  });

  it('is null when nothing is rated and nothing is focused', () => {
    expect(seedKeyOf({ focusKey: null, bestKey: null, rows: [row({ key: 'a' })] }, false, true)).toBeNull();
  });

  it('is null for a sheet with no rows', () => {
    expect(seedKeyOf({ focusKey: null, bestKey: null, rows: [] }, false, false)).toBeNull();
  });

  it('outside the sub-regions: still opens the arrival window first', () => {
    expect(seedKeyOf({ focusKey: 'c', bestKey: 'b', rows }, true, false)).toBe('c');
  });

  it('outside the sub-regions: opens the first row once the scores have loaded', () => {
    expect(seedKeyOf({ focusKey: null, bestKey: 'b', rows }, true, true)).toBe('a');
  });

  it('outside the sub-regions: opens nothing while the scores are still loading', () => {
    expect(seedKeyOf({ focusKey: null, bestKey: 'b', rows }, true, false)).toBeNull();
  });

  it('outside the sub-regions with no rows: nothing to open even once the scores have loaded', () => {
    expect(seedKeyOf({ focusKey: null, bestKey: null, rows: [] }, true, true)).toBeNull();
  });
});

describe('toggledKeys and withKeyOpen', () => {
  it('toggledKeys opens a closed row', () => {
    expect([...toggledKeys(new Set(['a']), 'b')]).toStrictEqual(['a', 'b']);
  });

  it('toggledKeys closes an open row', () => {
    expect([...toggledKeys(new Set(['a', 'b']), 'a')]).toStrictEqual(['b']);
  });

  it('toggledKeys returns a new set and leaves the old one as it was', () => {
    const before = new Set(['a']);
    const after = toggledKeys(before, 'a');
    expect(after).not.toBe(before);
    expect([...before]).toStrictEqual(['a']);
    expect([...after]).toStrictEqual([]);
  });

  it('withKeyOpen adds a closed row', () => {
    expect([...withKeyOpen(new Set(['a']), 'b')]).toStrictEqual(['a', 'b']);
  });

  it('withKeyOpen never closes a row that is already open', () => {
    expect([...withKeyOpen(new Set(['a', 'b']), 'a')]).toStrictEqual(['a', 'b']);
  });

  it('withKeyOpen returns a new set and leaves the old one as it was', () => {
    const before = new Set(['a']);
    const after = withKeyOpen(before, 'b');
    expect(after).not.toBe(before);
    expect([...before]).toStrictEqual(['a']);
  });
});

describe('scanRowsOf', () => {
  it('reshapes a live row into the solar-row shape the tide scan expects', () => {
    expect(scanRowsOf([row()])).toStrictEqual([{
      kind: 'solar', date: '2026-08-14', eventType: 'SUNSET', key: '2026-08-14:SUNSET', dayLabel: 'Fri', time: '20:37',
    }]);
  });

  it('gives an away row a kind the scan skips, and keeps the rest of the row', () => {
    expect(scanRowsOf([row({ key: 'x', away: true, time: null })])).toStrictEqual([{
      kind: 'away', date: '2026-08-14', eventType: 'SUNSET', key: 'x', dayLabel: 'Fri', time: null,
    }]);
  });

  it('keeps the rows in order, and gives nothing for no rows', () => {
    expect(scanRowsOf([row({ key: 'p' }), row({ key: 'q' })]).map((r) => r.key)).toStrictEqual(['p', 'q']);
    expect(scanRowsOf([])).toStrictEqual([]);
  });
});

describe('horizonWordOf', () => {
  it('says "0 days" for no rows', () => {
    expect(horizonWordOf([])).toBe('0 days');
  });

  it('says "1 day" (singular) for one date, however many windows it holds', () => {
    expect(horizonWordOf([row({ key: 'a' }), row({ key: 'b' })])).toBe('1 day');
  });

  it('counts distinct dates, not rows', () => {
    const rows = [row({ date: '2026-08-14' }), row({ date: '2026-08-15' }), row({ date: '2026-08-15' }),
      row({ date: '2026-08-16' })];
    expect(horizonWordOf(rows)).toBe('3 days');
  });
});

describe('driveTextOf', () => {
  it('names the drive point when the minutes are measured to one', () => {
    expect(driveTextOf('1h 20min', 'Glenridding')).toBe('1h 20min to Glenridding');
  });

  it('prints the bare duration with no drive point', () => {
    expect(driveTextOf('1h 20min', null)).toBe('1h 20min');
    expect(driveTextOf('1h 20min', '')).toBe('1h 20min');
  });

  it('passes a missing duration through as it came', () => {
    expect(driveTextOf(null, 'Glenridding')).toBeNull();
    expect(driveTextOf('', 'Glenridding')).toBe('');
    expect(driveTextOf(undefined, undefined)).toBeUndefined();
  });
});

describe('placeSubRegionOf', () => {
  it('prefers the roster record', () => {
    expect(placeSubRegionOf({ subRegionName: 'A' }, { subRegionName: 'B' })).toBe('A');
  });

  it('falls back to the heat spot when the record names none', () => {
    expect(placeSubRegionOf({ subRegionName: null }, { subRegionName: 'B' })).toBe('B');
    expect(placeSubRegionOf(null, { subRegionName: 'B' })).toBe('B');
  });

  it('keeps an empty string the record served (it is not nullish)', () => {
    expect(placeSubRegionOf({ subRegionName: '' }, { subRegionName: 'B' })).toBe('');
  });

  it('is null when neither names one, whatever is missing', () => {
    expect(placeSubRegionOf({}, {})).toBeNull();
    expect(placeSubRegionOf(null, null)).toBeNull();
    expect(placeSubRegionOf(undefined, undefined)).toBeNull();
  });
});

describe('headMetaOf', () => {
  const sheet = { regionName: 'Northumberland' };

  it('names the region and the drive from the base the lens bar names', () => {
    expect(headMetaOf(sheet, false, 'Sub', '1h 6min', 'Newcastle'))
      .toStrictEqual(['Northumberland', '1h 6min from Newcastle']);
  });

  it('adds the sub-region only for a place outside the picks', () => {
    expect(headMetaOf(sheet, true, 'Sub', '1h 6min', 'Newcastle'))
      .toStrictEqual(['Northumberland', 'Sub', '1h 6min from Newcastle']);
  });

  it('prints the drive bare when there is no origin label', () => {
    expect(headMetaOf(sheet, false, null, '1h 6min', null)).toStrictEqual(['Northumberland', '1h 6min']);
    expect(headMetaOf(sheet, false, null, '1h 6min', '')).toStrictEqual(['Northumberland', '1h 6min']);
  });

  it('drops every part that is empty', () => {
    expect(headMetaOf({ regionName: null }, true, null, null, 'Newcastle')).toStrictEqual([]);
    expect(headMetaOf({ regionName: '' }, true, '', '', null)).toStrictEqual([]);
  });

  it('drops the origin label when there is no drive to measure from it', () => {
    expect(headMetaOf(sheet, false, null, null, 'Newcastle')).toStrictEqual(['Northumberland']);
  });
});

describe('hideStateOf', () => {
  it('a wildlife-only roster record is a hide, and shows the hourly body', () => {
    expect(hideStateOf({ locationType: ['WILDLIFE'] }, {}, [row({ rating: 4 })]))
      .toStrictEqual({ isHide: true, hidePending: false, hourlyBody: true });
  });

  it('a sky place with its record shows the window rows', () => {
    expect(hideStateOf({ locationType: ['LANDSCAPE'] }, { skySubject: false }, [row()]))
      .toStrictEqual({ isHide: false, hidePending: false, hourlyBody: false });
  });

  it('no record, a spot flagged as no sky subject and no rated row is a hide still loading', () => {
    expect(hideStateOf(null, { skySubject: false }, [row(), row({ key: 'b' })]))
      .toStrictEqual({ isHide: false, hidePending: true, hourlyBody: true });
  });

  it('no record and no rows at all is also pending when the spot says it is no sky subject', () => {
    expect(hideStateOf(undefined, { skySubject: false }, []))
      .toStrictEqual({ isHide: false, hidePending: true, hourlyBody: true });
  });

  it('a rated row ends the pending state', () => {
    expect(hideStateOf(null, { skySubject: false }, [row(), row({ key: 'b', rating: 2 })]))
      .toStrictEqual({ isHide: false, hidePending: false, hourlyBody: false });
  });

  it('a spot that is a sky subject, or says nothing, is never pending', () => {
    expect(hideStateOf(null, { skySubject: true }, [row()]).hidePending).toBe(false);
    expect(hideStateOf(null, {}, [row()]).hidePending).toBe(false);
    expect(hideStateOf(null, null, [row()]).hidePending).toBe(false);
  });
});

describe('modalLabelOf', () => {
  it('counts the windows it renders, plural', () => {
    expect(modalLabelOf(false, 'Bamburgh', 4)).toBe('Bamburgh — the next 4 windows');
  });

  it('says "window" for exactly one', () => {
    expect(modalLabelOf(false, 'Bamburgh', 1)).toBe('Bamburgh — the next 1 window');
  });

  it('says "0 windows" for none', () => {
    expect(modalLabelOf(false, 'Bamburgh', 0)).toBe('Bamburgh — the next 0 windows');
  });

  it('names what a hide shows instead of counting windows', () => {
    expect(modalLabelOf(true, 'Hide', 6)).toBe('Hide — hourly comfort forecast');
  });
});

describe('forecastRowOf', () => {
  const sunrise = { id: 1 };
  const sunset = { id: 2 };
  const location = { forecastsByDate: new Map([['2026-08-14', { sunrise, sunset }]]) };

  it('reads the row off the per-date map by the lower-cased event type', () => {
    expect(forecastRowOf(location, row({ targetType: 'SUNRISE' }))).toBe(sunrise);
    expect(forecastRowOf(location, row({ targetType: 'SUNSET' }))).toBe(sunset);
  });

  it('is null for a date the map does not hold', () => {
    expect(forecastRowOf(location, row({ date: '2026-08-20' }))).toBeNull();
  });

  it('is null when the date holds no row for that event', () => {
    const only = { forecastsByDate: new Map([['2026-08-14', { sunrise }]]) };
    expect(forecastRowOf(only, row({ targetType: 'SUNSET' }))).toBeNull();
  });

  it('is null with no record, or a record with no map', () => {
    expect(forecastRowOf(null, row())).toBeNull();
    expect(forecastRowOf(undefined, row())).toBeNull();
    expect(forecastRowOf({}, row())).toBeNull();
  });
});

describe('rowWarningsOf', () => {
  const rows = [
    row({ key: 'a', eventInstant: '2026-08-14T19:41:00' }),
    row({ key: 'b', date: '2026-08-20', eventInstant: '2026-08-20T19:41:00' }),
  ];
  const wind = warning({ validFrom: '2026-08-14T12:00:00Z', validTo: '2026-08-15T12:00:00Z', locationIds: [7] });

  it('is one empty list per row while the feed is off', () => {
    expect(rowWarningsOf({ enabled: false, warnings: [wind] }, rows, null, { id: 7 })).toStrictEqual([[], []]);
  });

  it('matches each row against the served list at that row\'s own event instant', () => {
    expect(rowWarningsOf({ enabled: true, warnings: [wind] }, rows, null, { id: 7 })).toStrictEqual([[wind], []]);
  });

  it('prefers the stored forecast row\'s own solar event time over the slot instant', () => {
    const location = {
      id: 7,
      forecastsByDate: new Map([['2026-08-20', { sunset: { solarEventTime: '2026-08-14T19:41:00' } }]]),
    };
    expect(rowWarningsOf({ enabled: true, warnings: [wind] }, rows, location, { id: 7 })).toStrictEqual([[wind], [wind]]);
  });

  it('takes the place id from the roster record when the heat spot has none', () => {
    expect(rowWarningsOf({ enabled: true, warnings: [wind] }, rows, { id: 7 }, {})).toStrictEqual([[wind], []]);
  });

  it('matches nothing for a place with no id at all', () => {
    expect(rowWarningsOf({ enabled: true, warnings: [wind] }, rows, null, null)).toStrictEqual([[], []]);
  });

  it('matches nothing when the served list holds no warnings', () => {
    expect(rowWarningsOf({ enabled: true, warnings: [] }, rows, null, { id: 7 })).toStrictEqual([[], []]);
  });
});

describe('rowFactsOf', () => {
  const day = (date, type, tideAligned) => ({
    date,
    eventSummaries: [{
      targetType: type,
      regions: [{ regionName: 'X', slots: [{ locationId: 7, locationName: 'Bamburgh', skyRating: 3 }] }],
      window: {
        tideFacts: [{
          locationId: 7, locationName: 'Bamburgh', tideState: 'HIGH', tideAligned, tideFitPhrase: `fit ${date}`,
        }],
      },
    }],
  });
  const tideIndex = buildTideAlignmentIndex([
    day('2026-08-14', 'SUNSET', false),
    day('2026-08-15', 'SUNRISE', true),
  ]);
  const eclipse = { moonAltAtMax: 7 };
  const eclipseIndex = buildEclipseIndex([{
    date: '2026-08-14',
    eventSummaries: [{
      targetType: 'SUNSET',
      regions: [{ regionName: 'X', slots: [{ locationId: 7, locationName: 'Bamburgh', eclipse }] }],
    }],
  }]);
  const forecast = { id: 5 };
  const location = { id: 7, forecastsByDate: new Map([['2026-08-14', { sunset: forecast }]]) };
  const spot = { id: 7, name: 'Bamburgh' };
  const rows = [
    row({ key: '2026-08-14:SUNSET' }),
    row({ key: '2026-08-15:SUNRISE', date: '2026-08-15', targetType: 'SUNRISE', dow: 'Sat', time: '05:38' }),
  ];
  const tide = { index: tideIndex, scanRows: scanRowsOf(rows) };

  it('reads this row\'s tide fact, eclipse sight and forecast row from the served joins', () => {
    const facts = rowFactsOf(rows[1], 1, { spot, location }, tide, eclipseIndex);
    expect(facts.tideFact.aligned).toBe(true);
    expect(facts.tideFact.fitPhrase).toBe('fit 2026-08-15');
    expect(facts.eclipseSight).toBeNull();
    expect(facts.forecastRow).toBeNull();
    expect(facts.nextFitRow).toBe(-1);
  });

  it('reads the eclipse sight and the forecast row of a window that has them', () => {
    const facts = rowFactsOf(rows[0], 0, { spot, location }, tide, eclipseIndex);
    expect(facts.eclipseSight).toBe(eclipse);
    expect(facts.forecastRow).toBe(forecast);
  });

  it('scans for the next aligned row on a served miss, and returns that scan row', () => {
    const facts = rowFactsOf(rows[0], 0, { spot, location }, tide, eclipseIndex);
    expect(facts.tideFact.aligned).toBe(false);
    expect(facts.nextFitRow).toStrictEqual({
      kind: 'solar', date: '2026-08-15', eventType: 'SUNRISE', key: '2026-08-15:SUNRISE', dayLabel: 'Sat', time: '05:38',
    });
  });

  it('does not scan on an aligned fact, even when a later row is aligned too', () => {
    expect(rowFactsOf(rows[1], 1, { spot, location }, tide, eclipseIndex).nextFitRow).toBe(-1);
    const bothAligned = {
      index: buildTideAlignmentIndex([day('2026-08-14', 'SUNSET', true), day('2026-08-15', 'SUNRISE', true)]),
      scanRows: scanRowsOf(rows),
    };
    expect(rowFactsOf(rows[0], 0, { spot, location }, bothAligned, eclipseIndex).nextFitRow).toBe(-1);
  });

  it('does not scan when the tide fact says nothing about alignment (null is unknown, not a miss)', () => {
    const unknown = {
      index: buildTideAlignmentIndex([day('2026-08-14', 'SUNSET', null), day('2026-08-15', 'SUNRISE', true)]),
      scanRows: scanRowsOf(rows),
    };
    expect(rowFactsOf(rows[0], 0, { spot, location }, unknown, eclipseIndex).nextFitRow).toBe(-1);
  });

  it('finds no next fit when no later row is aligned', () => {
    const missOnly = { index: buildTideAlignmentIndex([day('2026-08-14', 'SUNSET', false)]), scanRows: scanRowsOf(rows) };
    expect(rowFactsOf(rows[0], 0, { spot, location }, missOnly, null).nextFitRow).toBe(-1);
  });

  it('an away day has no tide fact, no eclipse sight and no forecast row, and scans for nothing', () => {
    const away = row({ away: true });
    expect(rowFactsOf(away, 0, { spot, location }, tide, eclipseIndex))
      .toStrictEqual({ tideFact: null, nextFitRow: -1, eclipseSight: null, forecastRow: null });
  });

  it('with no indexes and no record every fact is null', () => {
    expect(rowFactsOf(rows[0], 0, { spot: null, location: null }, { index: null, scanRows: [] }, null))
      .toStrictEqual({ tideFact: null, nextFitRow: -1, eclipseSight: null, forecastRow: null });
  });

  it('joins by name when the heat spot has no id', () => {
    const facts = rowFactsOf(rows[0], 0, { spot: { name: 'Bamburgh' }, location }, tide, eclipseIndex);
    expect(facts.tideFact.aligned).toBe(false);
    expect(facts.eclipseSight).toBe(eclipse);
  });
});

describe('dimOf', () => {
  it('names the dim threshold as two stars', () => {
    expect(DIM_AT_OR_BELOW).toBe(2);
  });

  it('dims a rated row at the threshold that is not the row the sheet leads with', () => {
    expect(dimOf(row({ rating: 2 }), 'other')).toBe('true');
    expect(dimOf(row({ rating: 1 }), 'other')).toBe('true');
    expect(dimOf(row({ rating: 0 }), 'other')).toBe('true');
  });

  it('does not dim a row above the threshold', () => {
    expect(dimOf(row({ rating: 3 }), 'other')).toBeUndefined();
  });

  it('never dims the best row, however poor', () => {
    expect(dimOf(row({ key: 'best', rating: 1 }), 'best')).toBeUndefined();
  });

  it('never dims an unrated row (unknown is not poor)', () => {
    expect(dimOf(row({ rating: null }), 'other')).toBeUndefined();
    expect(dimOf(row({ rating: undefined }), 'other')).toBeUndefined();
  });

  it('dims a poor row when the sheet has no best row', () => {
    expect(dimOf(row({ rating: 2 }), null)).toBe('true');
  });
});

describe('stateTextOf', () => {
  it('an away day says its own state label', () => {
    expect(stateTextOf({ away: true, stateLabel: 'Not forecast', scoresKnown: true, unratedWord: 'Not rated' }))
      .toBe('Not forecast');
  });

  it('a forecast window says its served unrated word once the ratings have arrived', () => {
    expect(stateTextOf({ away: false, stateLabel: 'x', scoresKnown: true, unratedWord: 'Stood down' }))
      .toBe('Stood down');
  });

  it('says "Loading ratings…" while the ratings request is in flight', () => {
    expect(stateTextOf({ away: false, stateLabel: 'x', scoresKnown: false, unratedWord: 'Stood down' }))
      .toBe('Loading ratings…');
  });
});

describe('showsNoWhy', () => {
  it('says "nothing written" to an open reader of a forecast window', () => {
    expect(showsNoWhy({ away: false, scoresKnown: true }, false, false)).toBe(true);
  });

  it('says nothing to a locked reader of a forecast window once the ratings are in', () => {
    expect(showsNoWhy({ away: false, scoresKnown: true }, true, false)).toBe(false);
  });

  it('still says something to a locked reader while the ratings are loading', () => {
    expect(showsNoWhy({ away: false, scoresKnown: false }, true, false)).toBe(true);
  });

  it('still says something about an away day to a locked reader', () => {
    expect(showsNoWhy({ away: true, scoresKnown: true }, true, false)).toBe(true);
  });

  it('says nothing about a forecast window of a place outside the sub-regions', () => {
    expect(showsNoWhy({ away: false, scoresKnown: false }, false, true)).toBe(false);
  });

  it('still says something about an away day of a place outside the sub-regions', () => {
    expect(showsNoWhy({ away: true, scoresKnown: false }, false, true)).toBe(true);
  });
});

describe('noWhyTextOf', () => {
  it('an away day says nobody forecast it, impersonally', () => {
    expect(noWhyTextOf({ away: true, scoresKnown: true })).toBe('Nothing was forecast for this day — away.');
  });

  it('a forecast window says nothing is written once the ratings are in', () => {
    expect(noWhyTextOf({ away: false, scoresKnown: true })).toBe('Nothing written about this one yet.');
  });

  it('says the ratings are still loading until then', () => {
    expect(noWhyTextOf({ away: false, scoresKnown: false })).toBe('Ratings are still loading.');
  });
});
