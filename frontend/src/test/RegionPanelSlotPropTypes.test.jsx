import PropTypes from 'prop-types';
import { describe, it, expect, vi, afterEach } from 'vitest';

const BAD = {
  adding: 'x', selected: 'y', mode: 1, toggling: 'z',
  toggleError: { id: 'a', message: 2 },
  onClose: 1, onSetMode: 2, onSaved: 3, onRefresh: 4, onToggle: 5,
};

function reported(Component, props, label) {
  const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
  PropTypes.checkPropTypes(Component.propTypes, props, 'prop', label);
  const messages = spy.mock.calls.map((call) => call[0]);
  spy.mockRestore();
  return messages;
}

describe('RegionPanelSlot prop contract', () => {
  afterEach(() => vi.restoreAllMocks());

  it('reports exactly the wrong and the missing props', async () => {
    // A fresh load: the propTypes table is built when the module is first evaluated (ignoreStatic skips it), so
    // only a module loaded inside the test can see a changed table.
    vi.resetModules();
    const { default: RegionPanelSlot } = await import('../components/regions/RegionPanelSlot.jsx');
    expect(reported(RegionPanelSlot, BAD, 'Slot')).toEqual([
        "Warning: Failed prop type: Invalid prop `adding` of type `string` supplied to `Slot`, expected `boolean`.",
        "Warning: Failed prop type: Invalid prop `selected` of type `string` supplied to `Slot`, expected `object`.",
        "Warning: Failed prop type: Invalid prop `mode` of type `number` supplied to `Slot`, expected `string`.",
        "Warning: Failed prop type: Invalid prop `toggling` of type `string` supplied to `Slot`, expected `boolean`.",
        "Warning: Failed prop type: Invalid prop `toggleError.id` of type `string` supplied to `Slot`, expected `number`.",
        "Warning: Failed prop type: Invalid prop `onClose` of type `number` supplied to `Slot`, expected `function`.",
        "Warning: Failed prop type: Invalid prop `onSetMode` of type `number` supplied to `Slot`, expected `function`.",
        "Warning: Failed prop type: Invalid prop `onSaved` of type `number` supplied to `Slot`, expected `function`.",
        "Warning: Failed prop type: Invalid prop `onRefresh` of type `number` supplied to `Slot`, expected `function`.",
        "Warning: Failed prop type: Invalid prop `onToggle` of type `number` supplied to `Slot`, expected `function`.",
    ]);
    expect(reported(RegionPanelSlot, {}, 'SlotEmpty')).toEqual([
        "Warning: Failed prop type: The prop `adding` is marked as required in `SlotEmpty`, but its value is `undefined`.",
        "Warning: Failed prop type: The prop `mode` is marked as required in `SlotEmpty`, but its value is `undefined`.",
        "Warning: Failed prop type: The prop `toggling` is marked as required in `SlotEmpty`, but its value is `undefined`.",
        "Warning: Failed prop type: The prop `onClose` is marked as required in `SlotEmpty`, but its value is `undefined`.",
        "Warning: Failed prop type: The prop `onSetMode` is marked as required in `SlotEmpty`, but its value is `undefined`.",
        "Warning: Failed prop type: The prop `onSaved` is marked as required in `SlotEmpty`, but its value is `undefined`.",
        "Warning: Failed prop type: The prop `onRefresh` is marked as required in `SlotEmpty`, but its value is `undefined`.",
        "Warning: Failed prop type: The prop `onToggle` is marked as required in `SlotEmpty`, but its value is `undefined`.",
    ]);
  });
});
