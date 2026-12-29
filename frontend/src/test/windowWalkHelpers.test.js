import { describe, it, expect } from 'vitest';
import { buildScoreIndex, indexByWindow, windowsOf as fromLocationSheet } from '../utils/locationSheet.js';
import { windowsOf as fromWindowKeys } from '../utils/windowKeys.js';
import { buildWindowTideIndex, nextAlignedRow } from '../utils/mapTideFit.js';
import { buildRegionGlossIndex } from '../utils/regionGloss.js';
import { buildRegionBestIndex } from '../utils/regionsJump.js';
import { standDownRegions } from '../utils/mapStandDown.js';
import { buildThinCounts } from '../utils/mapThinSample.js';
import { routeWindowStatus } from '../utils/mapRoute.js';

// The helpers that walk the briefing's windows, pinned whole: which key shape each writes (`date|TYPE` or
// `date:TYPE`), which entry wins a repeated key, and the order of what comes back.

const DATE = '2026-11-02';

/** Two days, one repeated (date, type), so both document order and the repeated-key rule show. */
function briefing(first, second, third) {
  return [
    { date: DATE, eventSummaries: [{ targetType: 'SUNSET', ...first }, { targetType: 'SUNRISE', ...second }] },
    { date: DATE, eventSummaries: [{ targetType: 'SUNSET', ...third }] },
  ];
}

describe('indexByWindow: the pipe-form keys, first entry winning in each map', () => {
  const entries = [
    { locationId: 7, locationName: 'Bamburgh', value: 'first' },
    { locationId: 8, locationName: 'Bamburgh', value: 'same name' },
    { locationId: 7, locationName: 'Craster', value: 'same id' },
    { locationId: 0, locationName: '', value: 'id zero, blank name' },
    { locationId: null, locationName: 'Alnmouth', value: 'name only' },
  ];

  it('keys id and name separately', () => {
    const days = [{ date: DATE, eventSummaries: [{ targetType: 'SUNSET' }] }];
    const { byId, byName } = indexByWindow(days, () => entries);
    expect([...byId]).toEqual([
      ['7|2026-11-02|SUNSET', 'first'],
      ['8|2026-11-02|SUNSET', 'same name'],
      ['0|2026-11-02|SUNSET', 'id zero, blank name'],
    ]);
    expect([...byName]).toEqual([
      ['Bamburgh|2026-11-02|SUNSET', 'first'],
      ['Craster|2026-11-02|SUNSET', 'same id'],
      ['Alnmouth|2026-11-02|SUNSET', 'name only'],
    ]);
  });
});

describe('buildWindowTideIndex: the colon-form keys, a later window replacing an earlier one', () => {
  it('keys each window with a tide, and the last of a repeated window wins', () => {
    const summary = (name) => ({ window: { tide: { locationName: name }, eventTime: `${DATE}T16:00:00` } });
    const index = buildWindowTideIndex(
      briefing(summary('A'), summary('B'), summary('C')),
      (iso) => `at ${iso}`,
    );
    const fact = (name) => ({ tide: { locationName: name }, eventTime: `${DATE}T16:00:00`, time: `at ${DATE}T16:00:00` });
    expect([...index]).toEqual([
      ['2026-11-02:SUNSET', fact('C')],
      ['2026-11-02:SUNRISE', fact('B')],
    ]);
  });

  it('turns an empty formatted time and a missing event time into null', () => {
    const index = buildWindowTideIndex(briefing({ window: { tide: {} } }, {
      window: { tide: {}, eventTime: `${DATE}T07:00:00` },
    }, {}), () => '');
    expect([...index]).toEqual([
      ['2026-11-02:SUNSET', { tide: {}, eventTime: null, time: null }],
      ['2026-11-02:SUNRISE', { tide: {}, eventTime: `${DATE}T07:00:00`, time: null }],
    ]);
  });
});

describe('nextAlignedRow: how the place is looked up', () => {
  const rows = [
    { kind: 'solar', date: '2026-11-01', eventType: 'SUNSET' },
    { kind: 'solar', date: DATE, eventType: 'SUNSET' },
  ];
  const byId = (id, fact) => ({ byId: new Map([[`${id}|${DATE}|SUNSET`, fact]]), byName: new Map() });
  const byName = (name, fact) => ({ byId: new Map(), byName: new Map([[`${name}|${DATE}|SUNSET`, fact]]) });
  const aligned = { aligned: true, good: true, state: 'HIGH' };

  it('keeps an id of 0 rather than falling back to the name', () => {
    expect(nextAlignedRow(rows, byId(0, aligned), { id: 0, name: 'x' }, 0)).toBe(rows[1]);
  });

  it('takes a key with only a name, or only an id', () => {
    expect(nextAlignedRow(rows, byName('Craster', aligned), { name: 'Craster' }, 0)).toBe(rows[1]);
    expect(nextAlignedRow(rows, byId(5, aligned), { id: 5 }, 0)).toBe(rows[1]);
  });

  it('refuses a fact that is not aligned, even in the wanted water', () => {
    const idx = byId(5, { aligned: false, good: false, state: 'HIGH' });
    expect(nextAlignedRow(rows, idx, { id: 5 }, 0, 'HIGH')).toBe(-1);
  });

  it('with no want accepts an aligned fact in any water', () => {
    expect(nextAlignedRow(rows, byId(5, { aligned: true, good: true }), { id: 5 }, 0, null)).toBe(rows[1]);
  });
});

describe('the region indexes: date|TYPE|region, the first entry winning', () => {
  const region = (regionName, extra) => ({ regions: [{ regionName, ...extra }] });

  it('writes every gloss under the pipe-form key', () => {
    const days = briefing(
      region('North', { glossHeadline: 'first' }),
      region('North', { glossDetail: 'sunrise' }),
      region('North', { glossHeadline: 'later' }),
    );
    expect([...buildRegionGlossIndex(days)]).toEqual([
      ['2026-11-02|SUNSET|North', { headline: 'first', detail: null }],
      ['2026-11-02|SUNRISE|North', { headline: null, detail: 'sunrise' }],
    ]);
  });

  it('writes every best rating under the pipe-form key', () => {
    const days = briefing(
      region('North', { bestRating: 4 }),
      region('North', { bestRating: 1 }),
      region('North', { bestRating: 5 }),
    );
    expect([...buildRegionBestIndex(days)]).toEqual([
      ['2026-11-02|SUNSET|North', 4],
      ['2026-11-02|SUNRISE|North', 1],
    ]);
  });
});

describe('standDownRegions: which regions are labelled, in the order first seen', () => {
  const stood = [
    { rid: 'South', reason: 'HIGH_CLOUD' },
    { rid: 'North', reason: 'RAIN' },
    { rid: null, reason: 'RAIN' },
    { rid: 'South', reason: 'HIGH_CLOUD' },
    { rid: 'East', reason: 'RAIN' },
  ];
  const index = new Map([
    ['2026-11-02|SUNSET|South', { meanRating: Number.NaN }],
    ['2026-11-02|SUNSET|North', { meanRating: 0 }],
  ]);
  const run = (served, regionVerdictIndex) => standDownRegions({
    stood, spots: [], states: new Map(), served, regionVerdictIndex, date: DATE, targetType: 'SUNSET',
  });

  it('drops a served region with a finite mean, zero included, but not one with a mean that is not a number', () => {
    expect(run(true, index).map((r) => r.rid)).toEqual(['South', 'East']);
    expect(run(true, index)[0].points).toEqual([stood[0], stood[3]]);
    expect(run(true, null).map((r) => r.rid)).toEqual(['South', 'North', 'East']);
  });

  it('ignores the served means for a past window', () => {
    expect(run(false, index).map((r) => r.rid)).toEqual(['South', 'North', 'East']);
  });
});

describe('buildThinCounts: which rows are counted', () => {
  const pool = [1, 2, 3, 4, 5, 6].map((id) => ({ id, name: `p${id}`, skySubject: true }));
  const states = new Map([['#1', 'rated'], ['#2', 'rated']]);
  const row = (id, extra) => ({
    id, kind: 'solar', date: DATE, eventType: 'SUNSET', ...extra,
  });
  const run = (events, key) => [...buildThinCounts({
    events,
    verdicts: new Map(events.map((e) => [e.id, { tier: 'WORTH_IT' }])),
    windowStates: new Map([[key, { states }]]),
    scopePool: pool,
  })];

  it('counts a solar row with no served flag, and skips a false one, a past one and a night', () => {
    const events = [
      row('no flag'), row('served', { served: true }), row('unserved', { served: false }),
      row('past', { past: 1 }), row('night', { kind: 'astro' }),
    ];
    expect(run(events, `${DATE}:SUNSET`)).toEqual([['no flag', 2], ['served', 2]]);
  });

  it('reads the window states by the colon-form key only', () => {
    expect(run([row('a')], `${DATE}|SUNSET`)).toEqual([]);
  });
});

describe('routeWindowStatus: the missing card', () => {
  const todayStr = '2026-11-24';
  const status = (date, eventType, windowKeys) => routeWindowStatus(
    { date, eventType }, { todayStr, windowKeys },
  );

  it('calls today\'s solar window past only when its colon-form key is missing', () => {
    expect(status(todayStr, 'SUNRISE', new Set([`${todayStr}:SUNRISE`]))).toBe('ok');
    expect(status(todayStr, 'SUNRISE', new Set([`${todayStr}|SUNRISE`]))).toBe('past');
    expect(status(todayStr, 'SUNSET', new Set())).toBe('past');
  });

  it('says nothing about a night, a later day or an unknown card list', () => {
    expect(status(todayStr, 'ASTRO', new Set())).toBe('ok');
    expect(status(todayStr, 'AURORA', new Set())).toBe('ok');
    expect(status('2026-11-25', 'SUNSET', new Set())).toBe('ok');
    expect(status(todayStr, 'SUNSET', null)).toBe('ok');
  });
});

describe('windowsOf', () => {
  it('is one function, held by windowKeys and still exported from locationSheet', () => {
    expect(fromLocationSheet).toBe(fromWindowKeys);
  });
});

describe('buildScoreIndex: the whole entry, under both pipe-form keys', () => {
  it('carries the model and the stamp it was served with', () => {
    const { byId, byName } = buildScoreIndex([{
      date: DATE, targetType: 'SUNSET', locationId: 7, locationName: 'Bamburgh', rating: 4,
      evaluatedAt: `${DATE}T03:00:00`, evaluationModel: 'SONNET',
    }]);
    const entry = {
      rating: 4, displayVerdict: null, triageReason: null, summary: null, fierySky: null, goldenHour: null,
      evaluatedAt: `${DATE}T03:00:00`, evaluationModel: 'SONNET',
      goldenHourStart: null, goldenHourEnd: null, blueHourStart: null, blueHourEnd: null,
    };
    expect([...byId]).toEqual([['7|2026-11-02|SUNSET', entry]]);
    expect([...byName]).toEqual([['Bamburgh|2026-11-02|SUNSET', entry]]);
  });
});
