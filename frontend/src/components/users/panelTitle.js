import { PANEL_TITLE_ATTR } from '../data/DataSplitLayout.jsx';

/** For {@code focusHandoff}: a control in the reader panel that goes leaves focus on the panel's title. */
export function landOnPanelTitle(node) {
  const panel = node.closest('[data-testid="user-reader-panel"]');
  return () => panel?.querySelector(`[${PANEL_TITLE_ATTR}]`);
}
