import {
  describe, it, expect, vi, afterEach,
} from 'vitest';
import {
  DOOR_DISABLED_SUFFIX, TOPIC_STRIP_OPEN_SHEET_KEY, arrowArea, barArea, barLight, barSpan, barView, dayHeadArea,
  deadBarName, detailArea, hwArea, hwTicksFor, labelAriaDisabled, labelArea, labelNameFor, labelView,
  lockedBarName, markArea, movedMessage, needsCustomRows, openBarName, pastArea, pastColumns,
  readOpenPreference, resolveOpen, resolveStripProps, doorFor, shadeArea, shadeSpan, spanWords, subLineText, tideAlignAttr,
  tideGapText, tideHeightText, tideKindText, tideMidKindText, tideSunText, trackRowsFor,
  writeOpenPreference,
} from '../components/map/mapTopicStripModel.js';

const DAYS = [
  { date: '2026-12-10', dow: 'Thursday', dayNum: '10' },
  { date: '2026-12-11', dow: 'Friday', dayNum: '11' },
  { date: '2026-12-12', dow: 'Saturday', dayNum: '12' },
  { date: '2026-12-13', dow: 'Sunday', dayNum: '13' },
];

/** Eight columns: sunrise on even indexes, sunset on odd; only the listed ones can be opened. */
function makeGrid(extra = {}, interactive = [1, 2, 3, 4, 5, 6, 7]) {
  return {
    days: DAYS,
    columns: Array.from({ length: 8 }, (_, c) => ({
      index: c,
      eventType: c % 2 === 0 ? 'SUNRISE' : 'SUNSET',
      row: { id: c },
      interactive: interactive.includes(c),
    })),
    currentColumn: 3,
    rows: [],
    ...extra,
  };
}

const ON_FROM_COLUMN_FIVE = [false, false, false, false, false, true, true, false];

describe('readOpenPreference and writeOpenPreference', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
  });

  it('reads a stored 1 as true', () => {
    window.localStorage.setItem('k', '1');
    expect(readOpenPreference('k')).toBe(true);
  });

  it('reads a stored 0 as false', () => {
    window.localStorage.setItem('k', '0');
    expect(readOpenPreference('k')).toBe(false);
  });

  it('reads nothing stored as null', () => {
    expect(readOpenPreference('k')).toBeNull();
  });

  it('reads an unrecognised stored value as null', () => {
    window.localStorage.setItem('k', 'yes');
    expect(readOpenPreference('k')).toBeNull();
  });

  it('reads null when storage throws', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    expect(readOpenPreference('k')).toBeNull();
  });

  it('writes true as 1', () => {
    writeOpenPreference('k', true);
    expect(window.localStorage.getItem('k')).toBe('1');
  });

  it('writes false as 0', () => {
    writeOpenPreference('k', false);
    expect(window.localStorage.getItem('k')).toBe('0');
  });

  it('swallows a storage failure when writing', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('full'); });
    expect(() => writeOpenPreference('k', true)).not.toThrow();
  });
});

describe('the strip constants (fresh-load: module-level values are ignored by static-mutant runs)', () => {
  it('keeps the sheet storage key and the disabled-door suffix', async () => {
    vi.resetModules();
    const fresh = await import('../components/map/mapTopicStripModel.js');
    expect(fresh.TOPIC_STRIP_OPEN_SHEET_KEY).toBe('mapTopicStripOpenSheet');
    expect(fresh.DOOR_DISABLED_SUFFIX).toBe(', no coastal spot in view');
    expect(fresh.resolveStripProps({}).lockedTopicTypes).toEqual([]);
    expect(TOPIC_STRIP_OPEN_SHEET_KEY).toBe('mapTopicStripOpenSheet');
    expect(DOOR_DISABLED_SUFFIX).toBe(', no coastal spot in view');
  });

  it('sizes the rows on a fresh load: panel 24 and 36, sheet 32 and 44, sub-line 32', async () => {
    vi.resetModules();
    const fresh = await import('../components/map/mapTopicStripModel.js');
    const grid = makeGrid({
      rows: [{ type: 'BIG_SEAS', bigSeas: true }, { type: 'X', sub: { dow: 'Tuesday' } }, { type: 'Y' }],
    });
    expect(fresh.trackRowsFor(grid, { seasRowIndex: 0, tickCount: 1, inSheet: false })).toBe('auto auto 36px 32px 24px');
    expect(fresh.trackRowsFor(grid, { seasRowIndex: 0, tickCount: 1, inSheet: true })).toBe('auto auto 44px 32px 32px');
  });
});

describe('resolveOpen', () => {
  const base = {
    inSheet: false, pref: null, openByDefault: false, controlled: false, openProp: undefined, localOpen: false, held: false,
  };

  it('opens the sheet from its stored preference', () => {
    expect(resolveOpen({ ...base, inSheet: true, pref: true })).toEqual({ isHeld: false, open: true });
  });

  it('keeps the sheet closed when its stored preference is false, even with openByDefault', () => {
    expect(resolveOpen({
      ...base, inSheet: true, pref: false, openByDefault: true,
    })).toEqual({ isHeld: false, open: false });
  });

  it('opens the sheet by default when no preference is stored and openByDefault is set', () => {
    expect(resolveOpen({
      ...base, inSheet: true, pref: null, openByDefault: true,
    })).toEqual({ isHeld: false, open: true });
  });

  it('starts the sheet closed with no preference and no openByDefault', () => {
    expect(resolveOpen({ ...base, inSheet: true })).toEqual({ isHeld: false, open: false });
  });

  it('ignores held on the sheet', () => {
    expect(resolveOpen({
      ...base, inSheet: true, pref: true, held: true,
    })).toEqual({ isHeld: false, open: true });
  });

  it('takes the owner open state on a controlled panel', () => {
    expect(resolveOpen({
      ...base, controlled: true, openProp: true, localOpen: false,
    })).toEqual({ isHeld: false, open: true });
  });

  it('takes a closed owner state over the local flag on a controlled panel', () => {
    expect(resolveOpen({
      ...base, controlled: true, openProp: false, localOpen: true,
    })).toEqual({ isHeld: false, open: false });
  });

  it('takes the local flag on an uncontrolled panel', () => {
    expect(resolveOpen({ ...base, localOpen: true })).toEqual({ isHeld: false, open: true });
  });

  it('draws a held panel closed and says it is held', () => {
    expect(resolveOpen({
      ...base, controlled: true, openProp: true, held: true,
    })).toEqual({ isHeld: true, open: false });
  });

  it('does not hold a panel when held is false', () => {
    expect(resolveOpen({ ...base, localOpen: true, held: false })).toEqual({ isHeld: false, open: true });
  });
});

describe('spanWords and movedMessage', () => {
  const grid = makeGrid();

  it('names a one-column bar by its single window', () => {
    expect(spanWords(grid, { start: 3, end: 3 })).toBe('Friday sunset');
  });

  it('names a multi-column bar from its first window to its last', () => {
    expect(spanWords(grid, { start: 2, end: 5 })).toBe('Friday sunrise to Saturday sunset');
  });

  it('says which topic was selected and where the window moved', () => {
    expect(movedMessage(grid, { name: 'King tide' }, 6)).toBe('King tide selected; window moved to Sunday sunrise');
  });
});

describe('shadeSpan and hwTicksFor', () => {
  it('uses the served currentSpan when there is one', () => {
    expect(shadeSpan(makeGrid({ currentSpan: { start: 2, end: 3 } }))).toEqual({ start: 2, end: 3 });
  });

  it('falls back to the single current column when the grid has no currentSpan', () => {
    expect(shadeSpan(makeGrid({ currentColumn: 4 }))).toEqual({ start: 4, end: 4 });
  });

  it('falls back to the single current column when currentSpan is null', () => {
    expect(shadeSpan(makeGrid({ currentColumn: 0, currentSpan: null }))).toEqual({ start: 0, end: 0 });
  });

  it('is null when the window is outside the strip and there is no span', () => {
    expect(shadeSpan(makeGrid({ currentColumn: -1 }))).toBeNull();
  });

  it('returns the served ticks when the Big seas row exists', () => {
    const ticks = [{ date: '2026-12-11' }];
    expect(hwTicksFor(makeGrid({ hwTicks: ticks }), 0)).toBe(ticks);
  });

  it('returns no ticks when there is no Big seas row', () => {
    expect(hwTicksFor(makeGrid({ hwTicks: [{ date: '2026-12-11' }] }), -1)).toEqual([]);
  });

  it('returns no ticks when the grid has no hwTicks array', () => {
    expect(hwTicksFor(makeGrid(), 0)).toEqual([]);
    expect(hwTicksFor(makeGrid({ hwTicks: null }), 0)).toEqual([]);
  });

  it('treats the first row index (zero) as a Big seas row', () => {
    expect(hwTicksFor(makeGrid({ hwTicks: [{ date: 'd' }] }), 0)).toEqual([{ date: 'd' }]);
  });
});

describe('trackRowsFor and needsCustomRows', () => {
  const rows = [{ type: 'KING_TIDE', sub: { dow: 'Tuesday' } }, { type: 'BIG_SEAS', bigSeas: true }, { type: 'AURORA' }];

  it('sizes a panel: 24px rows, 32px for a sub-line row', () => {
    expect(trackRowsFor(makeGrid({ rows }), { seasRowIndex: 1, tickCount: 0, inSheet: false }))
      .toBe('auto auto 32px 24px 24px');
  });

  it('makes the panel Big seas row 36px while a tick is drawn', () => {
    expect(trackRowsFor(makeGrid({ rows }), { seasRowIndex: 1, tickCount: 2, inSheet: false }))
      .toBe('auto auto 32px 36px 24px');
  });

  it('makes the sheet rows 32px and its Big seas row 44px while a tick is drawn', () => {
    expect(trackRowsFor(makeGrid({ rows }), { seasRowIndex: 1, tickCount: 1, inSheet: true }))
      .toBe('auto auto 32px 44px 32px');
  });

  it('does not enlarge a Big seas row when no tick is drawn', () => {
    expect(trackRowsFor(makeGrid({ rows }), { seasRowIndex: 1, tickCount: 0, inSheet: true }))
      .toBe('auto auto 32px 32px 32px');
  });

  it('enlarges only the row at the Big seas index', () => {
    expect(trackRowsFor(makeGrid({ rows }), { seasRowIndex: 2, tickCount: 3, inSheet: false }))
      .toBe('auto auto 32px 24px 36px');
  });

  it('adds an auto track for the tide detail line', () => {
    expect(trackRowsFor(makeGrid({ rows: [{ type: 'A' }], tideDetail: { type: 'KING_TIDE' } }), {
      seasRowIndex: -1, tickCount: 0, inSheet: false,
    })).toBe('auto auto 24px auto');
  });

  it('adds no detail track when tideDetail is null', () => {
    expect(trackRowsFor(makeGrid({ rows: [{ type: 'A' }], tideDetail: null }), {
      seasRowIndex: -1, tickCount: 0, inSheet: false,
    })).toBe('auto auto 24px');
  });

  it('needs custom rows when a tick is drawn', () => {
    expect(needsCustomRows(makeGrid({ rows: [{ type: 'A' }] }), 1)).toBe(true);
  });

  it('needs custom rows when a row carries a sub-line', () => {
    expect(needsCustomRows(makeGrid({ rows }), 0)).toBe(true);
  });

  it('needs custom rows when there is a tide detail line', () => {
    expect(needsCustomRows(makeGrid({ rows: [{ type: 'A' }], tideDetail: { type: 'K' } }), 0)).toBe(true);
  });

  it('needs no custom rows with no tick, sub-line or detail', () => {
    expect(needsCustomRows(makeGrid({ rows: [{ type: 'A' }] }), 0)).toBe(false);
    expect(needsCustomRows(makeGrid({ rows: [{ type: 'A' }], tideDetail: null }), 0)).toBe(false);
  });
});

describe('subLineText', () => {
  it('shows the day and the range on the panel', () => {
    expect(subLineText({ dow: 'Tuesday', range: '4.9 m' }, false)).toBe('peak Tue · 4.9 m');
  });

  it('shows the day only on the sheet', () => {
    expect(subLineText({ dow: 'Tuesday', range: '4.9 m' }, true)).toBe('peak Tue');
  });

  it('shows the day only when there is no range', () => {
    expect(subLineText({ dow: 'Wednesday' }, false)).toBe('peak Wed');
    expect(subLineText({ dow: 'Wednesday', range: '' }, false)).toBe('peak Wed');
  });
});

describe('labelNameFor', () => {
  const row = { name: 'King tide', on: ON_FROM_COLUMN_FIVE };
  const grid = makeGrid();

  it('says show on the map when the topic is on the current window', () => {
    expect(labelNameFor(grid, row, {
      onHere: true, rowLocked: false, doorDisabled: false, subText: null,
    })).toBe('King tide: show on the map');
  });

  it('says where the first openable window is', () => {
    expect(labelNameFor(grid, row, {
      onHere: false, rowLocked: false, doorDisabled: false, subText: null,
    })).toBe('King tide: jump to Saturday sunset');
  });

  it('skips a window with no EV row to open', () => {
    const noFive = makeGrid({}, [6]);
    expect(labelNameFor(noFive, row, {
      onHere: false, rowLocked: false, doorDisabled: false, subText: null,
    })).toBe('King tide: jump to Sunday sunrise');
  });

  it('ignores a flagged window the grid has no column for', () => {
    const shortGrid = makeGrid();
    shortGrid.columns.length = 2;
    expect(labelNameFor(shortGrid, row, {
      onHere: false, rowLocked: false, doorDisabled: false, subText: null,
    })).toBe('King tide: no window to open');
  });

  it('says there is no window to open when none can be opened', () => {
    expect(labelNameFor(makeGrid({}, []), row, {
      onHere: false, rowLocked: false, doorDisabled: false, subText: null,
    })).toBe('King tide: no window to open');
  });

  it('calls a locked row a Pro map view', () => {
    expect(labelNameFor(grid, row, {
      onHere: true, rowLocked: true, doorDisabled: false, subText: null,
    })).toBe('King tide, a Pro map view');
  });

  it('adds the no-coastal-spot suffix to a locked row with a disabled door', () => {
    expect(labelNameFor(grid, row, {
      onHere: false, rowLocked: true, doorDisabled: true, subText: null,
    })).toBe('King tide, a Pro map view, no coastal spot in view');
  });

  it('puts the sub-line after the row name, before the colon', () => {
    expect(labelNameFor(grid, row, {
      onHere: true, rowLocked: false, doorDisabled: false, subText: 'peak Tue · 4.9 m',
    })).toBe('King tide, peak Tue · 4.9 m: show on the map');
  });

  it('leaves a locked name untouched by a sub-line (there is no colon to follow)', () => {
    expect(labelNameFor(grid, row, {
      onHere: false, rowLocked: true, doorDisabled: false, subText: 'peak Tue',
    })).toBe('King tide, a Pro map view');
  });
});

describe('labelAriaDisabled', () => {
  it('disables a locked door only when it has nothing to open', () => {
    expect(labelAriaDisabled(true, true, { toggle: true })).toBe('true');
    expect(labelAriaDisabled(true, false, null)).toBeUndefined();
  });

  it('disables an ordinary row with no jump', () => {
    expect(labelAriaDisabled(false, false, null)).toBe('true');
  });

  it('leaves an ordinary row with a jump enabled', () => {
    expect(labelAriaDisabled(false, true, { toggle: false, column: 5 })).toBeUndefined();
  });
});

describe('labelView', () => {
  const grid = makeGrid();
  const ctx = {
    lockedTopicTypes: [],
    selectedType: 'KING_TIDE',
    currentTypes: ['KING_TIDE'],
    door: { disabled: false },
    inSheet: false,
    hwTicks: [],
  };
  const king = {
    type: 'KING_TIDE', name: 'King tide', on: ON_FROM_COLUMN_FIVE, sub: { dow: 'Tuesday', range: '4.9 m' },
  };

  it('describes a selected, current tide row with a sub-line', () => {
    expect(labelView(grid, king, ctx)).toEqual({
      rowLocked: false,
      isSelected: true,
      onHere: true,
      tall: false,
      sub: { dow: 'Tuesday', range: '4.9 m' },
      subText: 'peak Tue · 4.9 m',
      labelName: 'King tide, peak Tue · 4.9 m: show on the map',
      ariaDisabled: undefined,
    });
  });

  it('is not selected when another type is selected', () => {
    expect(labelView(grid, king, { ...ctx, selectedType: 'AURORA' }).isSelected).toBe(false);
  });

  it('is not current when the type is not a chip on the window on screen', () => {
    const view = labelView(grid, king, { ...ctx, currentTypes: [] });
    expect(view.onHere).toBe(false);
    expect(view.labelName).toBe('King tide, peak Tue · 4.9 m: jump to Saturday sunset');
    expect(view.ariaDisabled).toBeUndefined();
  });

  it('disables a row with no window to open', () => {
    const view = labelView(makeGrid({}, []), { type: 'AURORA', name: 'Aurora', on: ON_FROM_COLUMN_FIVE }, {
      ...ctx, currentTypes: [], selectedType: null,
    });
    expect(view.ariaDisabled).toBe('true');
    expect(view.labelName).toBe('Aurora: no window to open');
  });

  it('shows a locked row as a Pro door: never selected, no sub-line, disabled with no coastal spot', () => {
    const view = labelView(grid, king, {
      ...ctx, lockedTopicTypes: ['KING_TIDE'], door: { disabled: true },
    });
    expect(view).toEqual({
      rowLocked: true,
      isSelected: false,
      onHere: true,
      tall: false,
      sub: null,
      subText: null,
      labelName: 'King tide, a Pro map view, no coastal spot in view',
      ariaDisabled: 'true',
    });
  });

  it('shows a locked row with a usable door as enabled', () => {
    const view = labelView(grid, king, { ...ctx, lockedTopicTypes: ['KING_TIDE'] });
    expect(view.ariaDisabled).toBeUndefined();
    expect(view.labelName).toBe('King tide, a Pro map view');
  });

  it('gives a row without a sub no sub-line', () => {
    const view = labelView(grid, { type: 'AURORA', name: 'Aurora', on: ON_FROM_COLUMN_FIVE }, ctx);
    expect(view.sub).toBeNull();
    expect(view.subText).toBeNull();
  });

  it('shortens the sheet sub-line to the day', () => {
    expect(labelView(grid, king, { ...ctx, inSheet: true }).subText).toBe('peak Tue');
  });

  it('makes the Big seas row tall only while a tick is drawn', () => {
    const seas = { type: 'BIG_SEAS', name: 'Big seas', bigSeas: true, on: ON_FROM_COLUMN_FIVE };
    expect(labelView(grid, seas, { ...ctx, hwTicks: [{ date: 'd' }] }).tall).toBe(true);
    expect(labelView(grid, seas, { ...ctx, hwTicks: [] }).tall).toBe(false);
    expect(labelView(grid, { ...seas, bigSeas: undefined }, { ...ctx, hwTicks: [{ date: 'd' }] }).tall).toBe(false);
  });
});

describe('bar names and views', () => {
  const grid = makeGrid({ currentColumn: 3 });
  const row = { type: 'KING_TIDE', name: 'King tide', on: ON_FROM_COLUMN_FIVE };

  it('barSpan is the windows alone with no marks in the bar', () => {
    expect(barSpan(grid, row, { start: 5, end: 6 })).toBe('Saturday sunset to Sunday sunrise');
  });

  it('barSpan appends the served tide-at-the-light words for marks inside the bar', () => {
    const marked = {
      ...row,
      marks: [
        { column: 5, align: 'HW', spoken: 'high water on the light Saturday sunset' },
        { column: 6, align: 'LW', spoken: 'low water on the light Sunday sunrise' },
        { column: 7, align: 'HW', spoken: 'outside the bar' },
      ],
    };
    expect(barSpan(grid, marked, { start: 5, end: 6 })).toBe(
      'Saturday sunset to Sunday sunrise, high water on the light Saturday sunset; low water on the light Sunday sunrise',
    );
  });

  it('lockedBarName calls the bar a Pro map view', () => {
    expect(lockedBarName(row, 'Friday sunset', false)).toBe('King tide, Friday sunset, a Pro map view');
  });

  it('lockedBarName adds the suffix when the door has nothing to open', () => {
    expect(lockedBarName(row, 'Friday sunset', true)).toBe('King tide, Friday sunset, a Pro map view, no coastal spot in view');
  });

  it('deadBarName says there is no window to open', () => {
    expect(deadBarName(row, 'Friday sunset')).toBe('King tide, Friday sunset, no window to open');
  });

  it('openBarName says where the bar opens', () => {
    expect(openBarName(grid, row, 'Saturday sunset', { stay: false, column: 5 }, false))
      .toBe('King tide, Saturday sunset, opens Saturday sunset');
  });

  it('openBarName says current window for a bar that stays', () => {
    expect(openBarName(grid, row, 'Friday sunset', { stay: true, column: 3 }, false))
      .toBe('King tide, Friday sunset, current window');
  });

  it('openBarName adds selected for a staying bar on a selected row', () => {
    expect(openBarName(grid, row, 'Friday sunset', { stay: true, column: 3 }, true))
      .toBe('King tide, Friday sunset, current window, selected');
  });

  it('openBarName does not say selected for a moving bar on a selected row', () => {
    expect(openBarName(grid, row, 'Sunday sunrise', { stay: false, column: 6 }, true))
      .toBe('King tide, Sunday sunrise, opens Sunday sunrise');
  });

  it('barView covers the shade when the topic is on the current window', () => {
    expect(barView(grid, row, { start: 2, end: 4 }, { shade: { start: 3, end: 3 }, onHere: true })).toEqual({
      covers: true,
      target: { stay: true, column: 3 },
      span: 'Friday sunrise to Saturday sunrise',
    });
  });

  it('barView does not cover when the topic is not on the current window', () => {
    const view = barView(grid, row, { start: 3, end: 3 }, { shade: { start: 3, end: 3 }, onHere: false });
    expect(view.covers).toBe(false);
    expect(view.target).toEqual({ stay: false, column: 3 });
    expect(view.span).toBe('Friday sunset');
  });

  it('barView does not cover a bar before the shade', () => {
    expect(barView(grid, row, { start: 0, end: 1 }, { shade: { start: 3, end: 3 }, onHere: true }).covers).toBe(false);
  });

  it('barView does not cover a bar after the shade', () => {
    expect(barView(grid, row, { start: 5, end: 6 }, { shade: { start: 3, end: 4 }, onHere: true }).covers).toBe(false);
  });

  it('barView covers a bar that starts on the last shaded column and one that ends on the first', () => {
    expect(barView(grid, row, { start: 4, end: 6 }, { shade: { start: 3, end: 4 }, onHere: true }).covers).toBe(true);
    expect(barView(grid, row, { start: 1, end: 3 }, { shade: { start: 3, end: 4 }, onHere: true }).covers).toBe(true);
  });

  it('barView covers nothing when there is no shade', () => {
    expect(barView(makeGrid({ currentColumn: -1 }), row, { start: 5, end: 5 }, { shade: null, onHere: true }).covers).toBe(false);
  });

  it('barView has no target for a bar with no openable window', () => {
    expect(barView(makeGrid({ currentColumn: -1 }, []), row, { start: 5, end: 5 }, { shade: null, onHere: false }).target)
      .toBeNull();
  });
});

describe('barLight', () => {
  const grid = makeGrid({ currentColumn: 3 });

  it('is undefined on the sheet', () => {
    expect(barLight(grid, { start: 2, end: 3 }, true)).toBeUndefined();
  });

  it('is window for a panel bar on the selected window', () => {
    expect(barLight(grid, { start: 2, end: 3 }, false)).toBe('window');
  });

  it('is other for a panel bar on the same day but not the selected window', () => {
    expect(barLight(grid, { start: 2, end: 2 }, false)).toBe('other');
  });

  it('is undefined for a bar on another day', () => {
    expect(barLight(grid, { start: 6, end: 7 }, false)).toBeUndefined();
  });

  it('is undefined when no window is selected in the strip', () => {
    expect(barLight(makeGrid({ currentColumn: -1 }), { start: 2, end: 3 }, false)).toBeUndefined();
  });
});

describe('pastColumns', () => {
  it('keeps the columns that have a row but cannot be pressed, in order', () => {
    const grid = makeGrid();
    grid.columns[0].interactive = false;
    grid.columns[2].interactive = false;
    grid.columns[2].row = null;
    grid.columns[4].interactive = undefined;
    expect(pastColumns(grid).map((c) => c.index)).toEqual([0, 4]);
  });

  it('keeps nothing when every column with a row is pressable', () => {
    expect(pastColumns(makeGrid({}, [0, 1, 2, 3, 4, 5, 6, 7]))).toEqual([]);
  });

  it('treats an undefined row as no row', () => {
    const grid = makeGrid({}, []);
    grid.columns.forEach((c) => { c.row = undefined; });
    expect(pastColumns(grid)).toEqual([]);
  });
});

describe('grid areas', () => {
  it('places the shade over its columns and every row', () => {
    expect(shadeArea({ start: 2, end: 3 }, 4)).toBe('1 / 4 / 7 / 6');
  });

  it('places a past column over every row', () => {
    expect(pastArea(1, 4)).toBe('1 / 3 / 7 / 4');
  });

  it('places a day head over its two columns', () => {
    expect(dayHeadArea(0)).toBe('1 / 2 / 2 / 4');
    expect(dayHeadArea(3)).toBe('1 / 8 / 2 / 10');
  });

  it('places an arrow in the second header row', () => {
    expect(arrowArea(0)).toBe('2 / 2');
    expect(arrowArea(7)).toBe('2 / 9');
  });

  it('places a label in the first column', () => {
    expect(labelArea(5)).toBe('5 / 1');
  });

  it('places a bar from its first to its last column', () => {
    expect(barArea(4, { start: 1, end: 3 })).toBe('4 / 3 / 5 / 6');
  });

  it('places a mark in its row and column', () => {
    expect(markArea(4, 3)).toBe('4 / 5');
  });

  it('places a High-water tick over its day', () => {
    expect(hwArea(4, { day: 0 })).toBe('4 / 2 / 5 / 4');
    expect(hwArea(4, { day: 2 })).toBe('4 / 6 / 5 / 8');
  });

  it('places the tide detail line under the last row, full width', () => {
    expect(detailArea(4)).toBe('7 / 1 / 8 / -1');
  });
});

describe('tide detail text', () => {
  it('sun text carries the event time when served', () => {
    expect(tideSunText({ sunWord: 'Sunrise', eventTime: '06:12' })).toBe('Sunrise 06:12');
  });

  it('sun text is the word alone without an event time', () => {
    expect(tideSunText({ sunWord: 'Sunset' })).toBe('Sunset');
    expect(tideSunText({ sunWord: 'Sunset', eventTime: '' })).toBe('Sunset');
  });

  it('kind text carries the time when served', () => {
    expect(tideKindText({ kindWord: 'High', time: '06:40' })).toBe('High water 06:40');
  });

  it('kind text is the kind alone without a time', () => {
    expect(tideKindText({ kindWord: 'Low' })).toBe('Low water');
    expect(tideKindText({ kindWord: 'Low', time: '' })).toBe('Low water');
  });

  it('mid kind text names the nearest water when a time is served', () => {
    expect(tideMidKindText({ kindWord: 'High', time: '06:40' })).toBe(' · High water 06:40');
  });

  it('mid kind text is empty without a time', () => {
    expect(tideMidKindText({ kindWord: 'High' })).toBe('');
    expect(tideMidKindText({ kindWord: 'High', time: '' })).toBe('');
  });

  it('gap text is comma-led when served and empty otherwise', () => {
    expect(tideGapText({ gap: '28 min after' })).toBe(', 28 min after');
    expect(tideGapText({})).toBe('');
    expect(tideGapText({ gap: '' })).toBe('');
  });

  it('height text is dot-led when served and empty otherwise', () => {
    expect(tideHeightText({ height: '4.9 m' })).toBe(' · 4.9 m');
    expect(tideHeightText({})).toBe('');
    expect(tideHeightText({ height: '' })).toBe('');
  });

  it('align attribute is the served alignment, else mid', () => {
    expect(tideAlignAttr({ align: 'HW' })).toBe('HW');
    expect(tideAlignAttr({ align: 'LW' })).toBe('LW');
    expect(tideAlignAttr({ align: null })).toBe('mid');
    expect(tideAlignAttr({})).toBe('mid');
  });
});

describe('resolveStripProps', () => {
  const required = { grid: { rows: [] }, currentTypes: [], onToggleType: () => {}, onPick: () => {} };

  it('fills every defaulted prop when none is given', () => {
    const p = resolveStripProps(required);
    expect(p.selectedType).toBeNull();
    expect(p.held).toBe(false);
    expect(p.heldReason).toBe('');
    expect(p.fallbackFocus).toBeNull();
    expect(p.variant).toBe('panel');
    expect(p.openByDefault).toBe(false);
    expect(p.lockedTopicTypes).toEqual([]);
    expect(p.upsellOpen).toBe(false);
    expect(p.doorPopup).toBe(true);
    expect(p.doorDisabled).toBe(false);
  });

  it('leaves the props that have no default undefined', () => {
    const p = resolveStripProps(required);
    ['open', 'onOpenChange', 'onJumpToDay', 'onOpenHeld', 'onCloseYielded', 'onSelectHw', 'onHeightChange', 'upsellId']
      .forEach((key) => expect(p[key]).toBeUndefined());
  });

  it('replaces an explicit undefined with the default, as a default parameter does', () => {
    const p = resolveStripProps({ ...required, variant: undefined, doorPopup: undefined, heldReason: undefined });
    expect(p.variant).toBe('panel');
    expect(p.doorPopup).toBe(true);
    expect(p.heldReason).toBe('');
  });

  it('keeps a null, a false and an empty string the caller passed', () => {
    const p = resolveStripProps({
      ...required, selectedType: null, doorPopup: false, heldReason: '', fallbackFocus: null, held: true,
    });
    expect(p.selectedType).toBeNull();
    expect(p.doorPopup).toBe(false);
    expect(p.heldReason).toBe('');
    expect(p.fallbackFocus).toBeNull();
    expect(p.held).toBe(true);
  });

  it('passes the given values through', () => {
    const fallback = () => {};
    const p = resolveStripProps({
      ...required, variant: 'sheet', lockedTopicTypes: ['KING_TIDE'], upsellId: 'u1', fallbackFocus: fallback, open: true,
    });
    expect(p.variant).toBe('sheet');
    expect(p.lockedTopicTypes).toEqual(['KING_TIDE']);
    expect(p.upsellId).toBe('u1');
    expect(p.fallbackFocus).toBe(fallback);
    expect(p.open).toBe(true);
    expect(p.grid).toBe(required.grid);
  });

  it('shares one default locked-types list across calls, so a bare render keeps a stable identity', () => {
    expect(resolveStripProps(required).lockedTopicTypes).toBe(resolveStripProps(required).lockedTopicTypes);
  });

  it('does not change the props it was given', () => {
    const given = { ...required };
    resolveStripProps(given);
    expect(given).toEqual(required);
  });
});

describe('doorFor', () => {
  it('collects the locked door facts under their short names', () => {
    expect(doorFor({
      doorPopup: false, doorDisabled: true, upsellOpen: true, upsellId: 'u1', selectedType: 'X',
    })).toEqual({
      popup: false, disabled: true, upsellOpen: true, upsellId: 'u1',
    });
  });
});
