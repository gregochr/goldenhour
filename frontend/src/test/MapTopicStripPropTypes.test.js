import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import PropTypes from 'prop-types';

/** The prop-type warnings `props` would draw for `propTypes`, exactly as React would print them. */
function warningsOf(propTypes, props, name) {
  const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
  PropTypes.checkPropTypes(propTypes, props, 'prop', name);
  const messages = spy.mock.calls.map((c) => c[0]);
  spy.mockRestore();
  return messages;
}

// Fresh-load: the propTypes objects are built when a module loads, which a static-mutant run ignores unless the
// load happens inside a test; vi.resetModules() makes each test load the modules afresh.
async function freshStrip() {
  vi.resetModules();
  return (await import('../components/map/MapTopicStrip.jsx')).default;
}

async function warningsFor(props) {
  const Strip = await freshStrip();
  return warningsOf(Strip.propTypes, props, 'MapTopicStrip');
}

const validGrid = (over = {}) => ({
  days: [], columns: [], currentColumn: 0, rows: [], ...over,
});

const validProps = (gridOver = {}, over = {}) => ({
  grid: validGrid(gridOver), currentTypes: [], onToggleType: () => {}, onPick: () => {}, ...over,
});

describe('MapTopicStrip.propTypes', () => {
  beforeEach(() => PropTypes.resetWarningCache());
  afterEach(() => vi.restoreAllMocks());

  it('accepts a served grid with every optional field', async () => {
    const props = validProps({
      days: [{
        date: '2026-12-10', dow: 'Thursday', dayNum: '10', today: true,
      }],
      columns: [{
        index: 0, date: '2026-12-10', eventType: 'SUNRISE', row: {}, interactive: true, current: true,
      }],
      currentSpan: { start: 0, end: 1 },
      hwTicks: [{
        date: '2026-12-10', day: 0, percent: 40, time: '12:40', dow: 'Thu', row: {}, current: false,
      }],
      rows: [{
        type: 'KING_TIDE',
        glyph: 'x',
        colour: '#fff',
        bigSeas: false,
        on: [true],
        bars: [{ start: 0, end: 0 }],
        marks: [{ column: 0, align: 'HW', spoken: 'said' }],
        sub: { dow: 'Tuesday', range: '4.9 m' },
      }],
      currentSolar: true,
      tideDetail: {
        type: 'KING_TIDE',
        sunWord: 'Sunset',
        eventTime: '15:52',
        align: 'HW',
        kindWord: 'High',
        time: '16:10',
        gap: '18 min',
        height: '4.9 m',
        station: 'Whitby',
      },
    }, { variant: 'sheet' });
    expect(await warningsFor(props)).toEqual([]);
  });

  it('requires the grid, the current types and both handlers', async () => {
    expect(await warningsFor({})).toEqual([
      'Warning: Failed prop type: The prop `grid` is marked as required in `MapTopicStrip`, but its value is `undefined`.',
      'Warning: Failed prop type: The prop `currentTypes` is marked as required in `MapTopicStrip`, but its value is `undefined`.',
      'Warning: Failed prop type: The prop `onToggleType` is marked as required in `MapTopicStrip`, but its value is `undefined`.',
      'Warning: Failed prop type: The prop `onPick` is marked as required in `MapTopicStrip`, but its value is `undefined`.',
    ]);
  });

  it('checks the grid is a shape with a numeric currentColumn', async () => {
    expect(await warningsFor(validProps({ currentColumn: 'x' }))).toEqual([
      'Warning: Failed prop type: Invalid prop `grid.currentColumn` of type `string` supplied to `MapTopicStrip`, expected `number`.',
    ]);
  });

  it('checks each day', async () => {
    expect(await warningsFor(validProps({ days: [{ date: 5 }] }))).toEqual([
      'Warning: Failed prop type: Invalid prop `grid.days[0].date` of type `number` supplied to `MapTopicStrip`, expected `string`.',
    ]);
  });

  it('checks each column', async () => {
    expect(await warningsFor(validProps({ columns: [{ index: 'x' }] }))).toEqual([
      'Warning: Failed prop type: Invalid prop `grid.columns[0].index` of type `string` supplied to `MapTopicStrip`, expected `number`.',
    ]);
  });

  it('checks the current span', async () => {
    expect(await warningsFor(validProps({ currentSpan: { start: 'a' } }))).toEqual([
      'Warning: Failed prop type: Invalid prop `grid.currentSpan.start` of type `string` supplied to `MapTopicStrip`, expected `number`.',
    ]);
  });

  it('checks each High-water tick', async () => {
    expect(await warningsFor(validProps({ hwTicks: [{ day: 'x' }] }))).toEqual([
      'Warning: Failed prop type: Invalid prop `grid.hwTicks[0].day` of type `string` supplied to `MapTopicStrip`, expected `number`.',
    ]);
  });

  it('checks each row', async () => {
    expect(await warningsFor(validProps({ rows: [{ type: 5 }] }))).toEqual([
      'Warning: Failed prop type: Invalid prop `grid.rows[0].type` of type `number` supplied to `MapTopicStrip`, expected `string`.',
    ]);
  });

  it('checks each bar of a row', async () => {
    expect(await warningsFor(validProps({ rows: [{ bars: [{ start: 'x' }] }] }))).toEqual([
      'Warning: Failed prop type: Invalid prop `grid.rows[0].bars[0].start` of type `string` supplied to `MapTopicStrip`, expected `number`.',
    ]);
  });

  it('checks each mark of a row', async () => {
    expect(await warningsFor(validProps({ rows: [{ marks: [{ column: 'x' }] }] }))).toEqual([
      'Warning: Failed prop type: Invalid prop `grid.rows[0].marks[0].column` of type `string` supplied to `MapTopicStrip`, expected `number`.',
    ]);
  });

  it('allows a mark to be only high or low water', async () => {
    expect(await warningsFor(validProps({ rows: [{ marks: [{ align: 'MID' }] }] }))).toEqual([
      'Warning: Failed prop type: Invalid prop `grid.rows[0].marks[0].align` of value `MID` supplied to `MapTopicStrip`, expected one of ["HW","LW"].',
    ]);
  });

  it('checks the sub-line of a row', async () => {
    expect(await warningsFor(validProps({ rows: [{ sub: { dow: 5 } }] }))).toEqual([
      'Warning: Failed prop type: Invalid prop `grid.rows[0].sub.dow` of type `number` supplied to `MapTopicStrip`, expected `string`.',
    ]);
  });

  it('checks the tide detail line', async () => {
    expect(await warningsFor(validProps({ tideDetail: { gap: 5 } }))).toEqual([
      'Warning: Failed prop type: Invalid prop `grid.tideDetail.gap` of type `number` supplied to `MapTopicStrip`, expected `string`.',
    ]);
  });

  it('allows the panel and sheet variants only', async () => {
    expect(await warningsFor(validProps({}, { variant: 'dock' }))).toEqual([
      'Warning: Failed prop type: Invalid prop `variant` of value `dock` supplied to `MapTopicStrip`, expected one of ["panel","sheet"].',
    ]);
  });
});

/** The message React prints for a required prop that is missing. */
const missing = (prop, component) => `Warning: Failed prop type: The prop \`${prop}\` is marked as required in \`${component}\`, but its value is \`undefined\`.`;

describe('the strip parts: required props', () => {
  beforeEach(() => PropTypes.resetWarningCache());
  afterEach(() => vi.restoreAllMocks());

  const GRID = {
    ShadeLayer: ['shade', 'rowCount'],
    PastLayers: ['grid', 'rowCount'],
    GridHeads: ['grid', 'currentDay'],
    TopicLabel: ['topicRow', 'view', 'gridRow', 'door', 'onPressLabel'],
    TopicBar: ['grid', 'topicRow', 'bar', 'view', 'gridRow', 'inSheet', 'door', 'onPressBar'],
    TideMarks: ['grid', 'topicRow', 'gridRow'],
    HwTicks: ['hwTicks', 'gridRow', 'onPressTick'],
    TopicRow: ['grid', 'topicRow', 'gridRow', 'ctx', 'on'],
    TopicStripGrid: ['grid', 'gridId', 'inSheet', 'selection', 'door', 'presses'],
    TideDetail: ['detail', 'rowCount'],
  };
  const HEADER = {
    DayBody: ['d'],
    DayGroup: ['d', 'onPressDay'],
    SheetHeader: ['headerRef', 'gridId', 'onToggle'],
    CollapsedDays: ['grid', 'onPressDay'],
    PanelHeader: ['headerRef', 'gridId', 'grid', 'onToggle', 'onPressDay'],
    StripHeader: ['inSheet', 'grid', 'headerRef', 'gridId', 'onToggle', 'onPressDay'],
  };

  Object.entries(GRID).forEach(([name, required]) => {
    it(`${name} requires ${required.join(', ')}`, async () => {
      vi.resetModules();
      const parts = await import('../components/map/MapTopicStripGrid.jsx');
      expect(warningsOf(parts[name].propTypes, {}, name)).toEqual(required.map((prop) => missing(prop, name)));
    });
  });

  Object.entries(HEADER).forEach(([name, required]) => {
    it(`${name} requires ${required.join(', ')}`, async () => {
      vi.resetModules();
      const parts = await import('../components/map/MapTopicStripHeader.jsx');
      expect(warningsOf(parts[name].propTypes, {}, name)).toEqual(required.map((prop) => missing(prop, name)));
    });
  });

  it('ShadeLayer checks the span is numeric', async () => {
    vi.resetModules();
    const { ShadeLayer } = await import('../components/map/MapTopicStripGrid.jsx');
    expect(warningsOf(ShadeLayer.propTypes, { shade: { start: 'x' }, rowCount: 1 }, 'ShadeLayer')).toEqual([
      'Warning: Failed prop type: Invalid prop `shade.start` of type `string` supplied to `ShadeLayer`, expected `number`.',
    ]);
  });

  it('TopicBar checks its bar and shade are numeric', async () => {
    vi.resetModules();
    const { TopicBar } = await import('../components/map/MapTopicStripGrid.jsx');
    const props = {
      grid: {}, topicRow: {}, view: {}, gridRow: 1, inSheet: false, door: {}, onPressBar: () => {},
    };
    expect(warningsOf(TopicBar.propTypes, { ...props, bar: { start: 'x' } }, 'TopicBar')).toEqual([
      'Warning: Failed prop type: Invalid prop `bar.start` of type `string` supplied to `TopicBar`, expected `number`.',
    ]);
    expect(warningsOf(TopicBar.propTypes, { ...props, bar: { start: 1 }, shade: { end: 'y' } }, 'TopicBar')).toEqual([
      'Warning: Failed prop type: Invalid prop `shade.end` of type `string` supplied to `TopicBar`, expected `number`.',
    ]);
  });

  it('TideDetail checks the detail line fields are strings', async () => {
    vi.resetModules();
    const { TideDetail } = await import('../components/map/MapTopicStripGrid.jsx');
    expect(warningsOf(TideDetail.propTypes, { detail: { gap: 5 }, rowCount: 1 }, 'TideDetail')).toEqual([
      'Warning: Failed prop type: Invalid prop `detail.gap` of type `number` supplied to `TideDetail`, expected `string`.',
    ]);
  });
});
