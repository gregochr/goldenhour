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
async function fresh() {
  vi.resetModules();
  const sheet = await import('../components/map/MapPeekSheet.jsx');
  const parts = await import('../components/map/MapPeekSheetParts.jsx');
  return { sheet, parts };
}

const fn = () => {};

describe('the peek sheet components\' propTypes', () => {
  beforeEach(() => PropTypes.resetWarningCache());
  afterEach(() => vi.restoreAllMocks());

  it('MapPeekSheet accepts each section, a null section and each ask mode', async () => {
    const { sheet } = await fresh();
    const C = sheet.default;
    const base = { onPressWindows: fn, onPressLayers: fn };
    const all = [];
    for (const section of ['win', 'tide', 'lay', null]) all.push(...warningsOf(C.propTypes, { ...base, section }, 'MapPeekSheet'));
    for (const askMode of ['off', 'collapsed', 'expanded', 'minimised', 'section']) {
      all.push(...warningsOf(C.propTypes, { ...base, askMode }, 'MapPeekSheet'));
    }
    all.push(...warningsOf(C.propTypes, { ...base, fallbackFocusRef: { current: null } }, 'MapPeekSheet'));
    expect(all).toEqual([]);
  });

  it('MapPeekSheet names an unknown section', async () => {
    const { sheet } = await fresh();
    expect(warningsOf(sheet.default.propTypes, { onPressWindows: fn, onPressLayers: fn, section: 'zzz' }, 'MapPeekSheet'))
      .toEqual(['Warning: Failed prop type: Invalid prop `section` of value `zzz` supplied to `MapPeekSheet`, expected one of ["win","tide","lay"].']);
  });

  it('MapPeekSheet names an unknown ask mode', async () => {
    const { sheet } = await fresh();
    expect(warningsOf(sheet.default.propTypes, { onPressWindows: fn, onPressLayers: fn, askMode: 'zzz' }, 'MapPeekSheet'))
      .toEqual(['Warning: Failed prop type: Invalid prop `askMode` of value `zzz` supplied to `MapPeekSheet`, expected one of ["off","collapsed","expanded","minimised","section"].']);
  });

  it('MapPeekSheet requires both press handlers', async () => {
    const { sheet } = await fresh();
    expect(warningsOf(sheet.default.propTypes, {}, 'MapPeekSheet')).toEqual([
      'Warning: Failed prop type: The prop `onPressWindows` is marked as required in `MapPeekSheet`, but its value is `undefined`.',
      'Warning: Failed prop type: The prop `onPressLayers` is marked as required in `MapPeekSheet`, but its value is `undefined`.',
    ]);
  });

  it('OtherWindowValue names a row rating that is not a number and a verdict tier that is not a string', async () => {
    const { sheet } = await fresh();
    const C = sheet.OtherWindowValue;
    expect(warningsOf(C.propTypes, { row: { bestRating: 'x' } }, 'OtherWindowValue')).toEqual([
      'Warning: Failed prop type: Invalid prop `row.bestRating` of type `string` supplied to `OtherWindowValue`, expected `number`.',
    ]);
    expect(warningsOf(C.propTypes, { verdict: { tier: 5 } }, 'OtherWindowValue')).toEqual([
      'Warning: Failed prop type: Invalid prop `verdict.tier` of type `number` supplied to `OtherWindowValue`, expected `string`.',
    ]);
  });

  it('OtherWindowValue accepts a served row and verdict', async () => {
    const { sheet } = await fresh();
    const row = {
      label: 'Tonight', dayLabel: 'Tonight', eventType: 'ASTRO', kind: 'astro', bestRating: 3, scored: true,
    };
    expect(warningsOf(sheet.OtherWindowValue.propTypes, { row, verdict: { tier: 'MAYBE' } }, 'OtherWindowValue')).toEqual([]);
  });

  it('MapPeekWindowsSection requires a heading, rows and a select handler', async () => {
    const { sheet } = await fresh();
    expect(warningsOf(sheet.MapPeekWindowsSection.propTypes, {}, 'MapPeekWindowsSection')).toEqual([
      'Warning: Failed prop type: The prop `heading` is marked as required in `MapPeekWindowsSection`, but its value is `undefined`.',
      'Warning: Failed prop type: The prop `rows` is marked as required in `MapPeekWindowsSection`, but its value is `undefined`.',
      'Warning: Failed prop type: The prop `onSelect` is marked as required in `MapPeekWindowsSection`, but its value is `undefined`.',
    ]);
  });

  it('MapPeekWindowsSection names a row without an id, a door without a count and an aurora door without a label', async () => {
    const { sheet } = await fresh();
    const base = { heading: 'h', rows: [], onSelect: fn };
    const C = sheet.MapPeekWindowsSection;
    expect(warningsOf(C.propTypes, { ...base, rows: [{}] }, 'MapPeekWindowsSection')).toEqual([
      'Warning: Failed prop type: The prop `rows[0].id` is marked as required in `MapPeekWindowsSection`, but its value is `undefined`.',
    ]);
    expect(warningsOf(C.propTypes, { ...base, listDoor: { onOpen: fn } }, 'MapPeekWindowsSection')).toEqual([
      'Warning: Failed prop type: The prop `listDoor.count` is marked as required in `MapPeekWindowsSection`, but its value is `undefined`.',
    ]);
    expect(warningsOf(C.propTypes, { ...base, auroraDoor: {} }, 'MapPeekWindowsSection')).toEqual([
      'Warning: Failed prop type: The prop `auroraDoor.label` is marked as required in `MapPeekWindowsSection`, but its value is `undefined`.',
    ]);
  });

  it('MapPeekWindowsSection accepts a served roster with every optional door', async () => {
    const { sheet } = await fresh();
    const props = {
      heading: 'h',
      rows: [{ id: 'a', kind: 'solar', label: 'l', dayLabel: 'd', time: 't', bestRating: 2, scored: true, date: 'x', past: false }],
      onSelect: fn,
      listDoor: { count: 3, onOpen: fn },
      auroraDoor: { label: 'Aurora' },
    };
    expect(warningsOf(sheet.MapPeekWindowsSection.propTypes, props, 'MapPeekWindowsSection')).toEqual([]);
  });

  it.each([
    { name: 'PeekWindowsButton', rest: {}, prop: 'section', value: 5, got: 'number', expected: 'string' },
    { name: 'PeekTideButton', rest: {}, prop: 'section', value: 5, got: 'number', expected: 'string' },
    { name: 'PeekLayersButton', rest: {}, prop: 'section', value: 5, got: 'number', expected: 'string' },
    { name: 'PeekLoadRow', rest: { olderDayLabel: 'Thu 13' }, prop: 'loading', value: 'x', got: 'string', expected: 'boolean' },
    { name: 'PeekPastRow', rest: { row: {}, onSelect: fn }, prop: 'activeId', value: 5, got: 'number', expected: 'string' },
    { name: 'PeekLaterRow', rest: { row: {}, onSelect: fn }, prop: 'shaped', value: 'x', got: 'string', expected: 'boolean' },
    { name: 'PeekLaterCell', rest: { row: {}, shaped: false }, prop: 'night', value: 'x', got: 'string', expected: 'boolean' },
    { name: 'PeekDrilldownRow', rest: {}, prop: 'onOpen', value: 'x', got: 'string', expected: 'function' },
  ])('$name names a wrong-typed $prop', async ({ name, rest, prop, value, got, expected }) => {
    const { parts } = await fresh();
    const props = { loading: false, shaped: false, night: false, onOpen: fn, ...rest, [prop]: value };
    expect(warningsOf(parts[name].propTypes, props, name)).toEqual([
      `Warning: Failed prop type: Invalid prop \`${prop}\` of type \`${got}\` supplied to \`${name}\`, expected \`${expected}\`.`,
    ]);
  });

  it('PeekScopeLine requires its lines and names a printed line that is not a string', async () => {
    const { parts } = await fresh();
    const C = parts.PeekScopeLine;
    expect(warningsOf(C.propTypes, {}, 'PeekScopeLine')).toEqual([
      'Warning: Failed prop type: The prop `lines` is marked as required in `PeekScopeLine`, but its value is `undefined`.',
    ]);
    expect(warningsOf(C.propTypes, { lines: { printed: 5, spoken: 's' } }, 'PeekScopeLine')).toEqual([
      'Warning: Failed prop type: Invalid prop `lines.printed` of type `number` supplied to `PeekScopeLine`, expected `string`.',
    ]);
  });

  it('PeekNoStoredLine requires its line', async () => {
    const { parts } = await fresh();
    expect(warningsOf(parts.PeekNoStoredLine.propTypes, {}, 'PeekNoStoredLine')).toEqual([
      'Warning: Failed prop type: The prop `line` is marked as required in `PeekNoStoredLine`, but its value is `undefined`.',
    ]);
  });

  it('PeekLoadRow requires its day label', async () => {
    const { parts } = await fresh();
    expect(warningsOf(parts.PeekLoadRow.propTypes, { loading: false }, 'PeekLoadRow')).toEqual([
      'Warning: Failed prop type: The prop `olderDayLabel` is marked as required in `PeekLoadRow`, but its value is `undefined`.',
    ]);
  });

  it('PeekPastDay requires a day and its row props, and names rows that are not an array', async () => {
    const { parts } = await fresh();
    const C = parts.PeekPastDay;
    expect(warningsOf(C.propTypes, {}, 'PeekPastDay')).toEqual([
      'Warning: Failed prop type: The prop `day` is marked as required in `PeekPastDay`, but its value is `undefined`.',
      'Warning: Failed prop type: The prop `rowProps` is marked as required in `PeekPastDay`, but its value is `undefined`.',
    ]);
    expect(warningsOf(C.propTypes, { day: { date: 'd', rows: 'x' }, rowProps: {} }, 'PeekPastDay')).toEqual([
      'Warning: Failed prop type: Invalid prop `day.rows` of type `string` supplied to `PeekPastDay`, expected `array`.',
    ]);
  });

  it('PeekLaterCell names a verdict tier that is not a string', async () => {
    const { parts } = await fresh();
    const props = { row: {}, night: false, shaped: false, verdict: { tier: 5 } };
    expect(warningsOf(parts.PeekLaterCell.propTypes, props, 'PeekLaterCell')).toEqual([
      'Warning: Failed prop type: Invalid prop `verdict.tier` of type `number` supplied to `PeekLaterCell`, expected `string`.',
    ]);
  });

  it('PeekListDoorRow requires its door and names a count that is not a number', async () => {
    const { parts } = await fresh();
    const C = parts.PeekListDoorRow;
    expect(warningsOf(C.propTypes, {}, 'PeekListDoorRow')).toEqual([
      'Warning: Failed prop type: The prop `listDoor` is marked as required in `PeekListDoorRow`, but its value is `undefined`.',
    ]);
    expect(warningsOf(C.propTypes, { listDoor: { count: 'x', onOpen: fn } }, 'PeekListDoorRow')).toEqual([
      'Warning: Failed prop type: Invalid prop `listDoor.count` of type `string` supplied to `PeekListDoorRow`, expected `number`.',
    ]);
  });

  it('PeekAuroraDoor requires its door and a label on it', async () => {
    const { parts } = await fresh();
    const C = parts.PeekAuroraDoor;
    expect(warningsOf(C.propTypes, {}, 'PeekAuroraDoor')).toEqual([
      'Warning: Failed prop type: The prop `auroraDoor` is marked as required in `PeekAuroraDoor`, but its value is `undefined`.',
    ]);
    expect(warningsOf(C.propTypes, { auroraDoor: {} }, 'PeekAuroraDoor')).toEqual([
      'Warning: Failed prop type: The prop `auroraDoor.label` is marked as required in `PeekAuroraDoor`, but its value is `undefined`.',
    ]);
  });
});
