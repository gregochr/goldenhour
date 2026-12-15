import PropTypes from 'prop-types';
import { describe, it, expect, vi, afterEach } from 'vitest';

const BAD = {
  adding: 'x', editing: 'y', selected: 'z', stored: 'w', editor: 1, add: 2, toggle: 3, failureReset: 4,
  unroutable: 5, regions: 'r', subRegions: 's', aliasesFailed: 'a', onSubmit: 1, onClose: 2, onCancelEdit: 3,
};

function reported(Component, props, label) {
  const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
  PropTypes.checkPropTypes(Component.propTypes, props, 'prop', label);
  const messages = spy.mock.calls.map((call) => call[0]);
  spy.mockRestore();
  return messages;
}

const wrong = (name, got, want) => `Warning: Failed prop type: Invalid prop \`${name}\` of type \`${got}\` supplied to \`Slot\`, expected \`${want}\`.`;
const missing = (name) => `Warning: Failed prop type: The prop \`${name}\` is marked as required in \`SlotEmpty\`, but its value is \`undefined\`.`;

describe('LocationPanelSlot prop contract', () => {
  afterEach(() => vi.restoreAllMocks());

  it('reports exactly the wrong and the missing props', async () => {
    // A fresh load: the propTypes table is built when the module is first evaluated (ignoreStatic skips it), so
    // only a module loaded inside the test can see a changed table.
    vi.resetModules();
    const { default: LocationPanelSlot } = await import('../components/locations/LocationPanelSlot.jsx');
    expect(reported(LocationPanelSlot, BAD, 'Slot')).toEqual([
      wrong('adding', 'string', 'boolean'),
      wrong('editing', 'string', 'boolean'),
      wrong('selected', 'string', 'object'),
      wrong('stored', 'string', 'object'),
      wrong('editor', 'number', 'object'),
      wrong('add', 'number', 'object'),
      wrong('toggle', 'number', 'object'),
      wrong('failureReset', 'number', 'object'),
      'Warning: Failed prop type: Invalid prop `unroutable` of type `Number` supplied to `Slot`, expected instance of `Map`.',
      wrong('regions', 'string', 'an array').replace('`an array`', 'an array'),
      wrong('subRegions', 'string', 'an array').replace('`an array`', 'an array'),
      wrong('aliasesFailed', 'string', 'boolean'),
      wrong('onSubmit', 'number', 'function'),
      wrong('onClose', 'number', 'function'),
      wrong('onCancelEdit', 'number', 'function'),
    ]);
    // PropTypes logs each distinct message once, so this second pass reports only the element-level failures.
    expect(reported(LocationPanelSlot, { ...BAD, regions: ['r'], subRegions: [7] }, 'Slot')).toEqual([
      wrong('regions[0]', 'string', 'object'),
      wrong('subRegions[0]', 'number', 'object'),
    ]);
    expect(reported(LocationPanelSlot, {}, 'SlotEmpty')).toEqual([
      missing('adding'), missing('editing'), missing('editor'), missing('add'), missing('toggle'),
      missing('failureReset'), missing('unroutable'), missing('regions'), missing('subRegions'),
      missing('aliasesFailed'), missing('onSubmit'), missing('onClose'), missing('onCancelEdit'),
    ]);
  });
});
