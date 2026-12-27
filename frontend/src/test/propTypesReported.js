import PropTypes from 'prop-types';
import { vi } from 'vitest';

/**
 * What PropTypes reports for {@code props} against a component's table: the console.error messages, in order.
 *
 * @param {object} Component a component carrying {@code propTypes}
 * @param {object} props the props to check
 * @param {string} label the name the messages use for the component
 * @returns {string[]} the warning messages
 */
export function reported(Component, props, label) {
  const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
  PropTypes.checkPropTypes(Component.propTypes, props, 'prop', label);
  const messages = spy.mock.calls.map((call) => call[0]);
  spy.mockRestore();
  return messages;
}
