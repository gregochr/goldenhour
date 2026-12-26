import focusHandoff from '../../utils/focusHandoff.js';

/**
 * A ref for part of the Operations navigation. A change of width swaps one navigation for another; focus that was in
 * the old one goes to the tab showing in the new one.
 *
 * @param {string} activeTab the tab showing
 */
export default function handNavFocus(activeTab) {
  return focusHandoff((node) => {
    const root = node.parentElement;
    return () => root?.querySelector(`[data-testid="manage-section-select"], [data-testid="manage-tab-${activeTab}"]`);
  });
}
