import { describe, it, expect } from 'vitest';
import { buildEntryView } from '../utils/comingUpFeed.js';

/**
 * Coming up's day chips and card view as whole shapes: a month word moves only for a day that is drawn, the chip and
 * view key order, marks null against empty per entry, and the warning override landing last.
 */
const entry = (over = {}) => ({
  id: 'e', type: 'spring-tide', family: 'coastal', kind: 'FIXED', title: 't',
  startDate: '2026-09-01', endDate: '2026-09-03',
  action: { label: 'l', kind: 'coastal-spots', date: '2026-09-02' }, ...over,
});
const chipsOf = (over, today = '2026-09-01') => buildEntryView(entry(over), today, null, null).dayChips;

describe('a month word only counts days that are drawn', () => {
  it('a skipped past shoulder in the month before does not give the first run day a month word', () => {
    const chips = chipsOf({ dayRanges: [{ date: '2026-08-31', shoulder: true }] });
    expect(chips.map((c) => [c.date, c.monthWord])).toEqual([
      ['2026-09-01', null], ['2026-09-02', null], ['2026-09-03', null],
    ]);
  });

  it('a drawn shoulder in the month before does give the first run day its month word, past a gap day', () => {
    const chips = chipsOf({ dayRanges: [{ date: '2026-08-30', shoulder: true }] }, '2026-08-30');
    expect(chips.map((c) => [c.date, c.monthWord])).toEqual([
      ['2026-08-30', null], ['2026-09-01', 'Sept'], ['2026-09-02', null], ['2026-09-03', null],
    ]);
  });
});

describe('the chip and view shapes', () => {
  it('a chip has its keys in order; marks is null without dayMarks and [] on an unmarked day with them', () => {
    const chips = chipsOf({});
    expect(Object.keys(chips[0])).toEqual(['date', 'dow', 'day', 'monthWord', 'dateLabel', 'today', 'gone', 'peak',
      'marks', 'rangeMetres', 'rangePeak', 'shoulder', 'rangePercentile', 'live']);
    expect(chips.map((c) => c.marks)).toEqual([null, null, null]);
    expect(chipsOf({ dayMarks: [{ date: '2026-09-02', label: 'a', family: 'b' }] }).map((c) => c.marks))
      .toEqual([[], [{ label: 'a', family: 'b' }], []]);
  });

  it('a view has its keys in order', () => {
    expect(Object.keys(buildEntryView(entry(), '2026-09-01', null, null))).toEqual(['id', 'type', 'startDate',
      'endDate', 'dayRanges', 'inNext4Days', 'family', 'isForecast', 'rail', 'title', 'superlative', 'metric',
      'prose', 'detail', 'facts', 'threshold', 'action', 'doorless', 'interactive', 'dayChips', 'rangeAverage', 'rangeScale',
      'doorNoun', 'actionWithheld', 'actionNote', 'tide', 'coincidence', 'joinNote', 'lightRowsWithheld', 'isNew']);
  });

  it('a warning entry overrides every door and chip field, with warning added last', () => {
    const warning = { id: 'w' };
    const view = buildEntryView(entry({
      type: 'weather-warning', warning, startDate: '2026-09-01', endDate: '2026-09-01',
      action: { label: 'l', kind: 'plan', date: '2026-09-01' },
    }), '2026-09-01', '2000-01-01', []);
    expect(view).toMatchObject({
      isNew: false, interactive: false, dayChips: null, rangeScale: null, doorNoun: null, actionWithheld: false,
      actionNote: null,
    });
    expect(Object.keys(view).at(-1)).toBe('warning');
    expect(view.warning).toBe(warning);
  });
});
