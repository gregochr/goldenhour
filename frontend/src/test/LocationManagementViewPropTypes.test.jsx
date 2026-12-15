import PropTypes from 'prop-types';
import { describe, it, expect, vi, afterEach } from 'vitest';

function reported(Component, props, label) {
  const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
  PropTypes.checkPropTypes(Component.propTypes, props, 'prop', label);
  const messages = spy.mock.calls.map((call) => call[0]);
  spy.mockRestore();
  return messages;
}

describe('LocationManagementView prop contract', () => {
  afterEach(() => vi.restoreAllMocks());

  it('reports exactly the wrong and the missing props', async () => {
    // A fresh load: the propTypes table is built when the module is first evaluated (ignoreStatic skips it), so
    // only a module loaded inside the test can see a changed table.
    vi.resetModules();
    const { default: View } = await import('../components/LocationManagementView.jsx');
    expect(reported(View, { onLocationsChanged: 1, onAttentionCountChange: 'x' }, 'View')).toEqual([
      'Warning: Failed prop type: Invalid prop `onLocationsChanged` of type `number` supplied to `View`, expected `function`.',
      'Warning: Failed prop type: Invalid prop `onAttentionCountChange` of type `string` supplied to `View`, expected `function`.',
    ]);
    expect(reported(View, {}, 'ViewEmpty')).toEqual([
      'Warning: Failed prop type: The prop `onLocationsChanged` is marked as required in `ViewEmpty`, but its value is `undefined`.',
    ]);
  });
});
