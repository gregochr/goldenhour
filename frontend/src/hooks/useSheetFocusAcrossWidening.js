import { useEffect, useLayoutEffect, useRef } from 'react';

/** What a widened window draws in place of each part of the phone sheet. */
const WIDENED_TARGETS = {
  tide: 'map-tide-button', win: 'wf-win-pill', lay: 'wf-filters-chip', ask: 'ask-field',
};

/** Which of those a focused node in the sheet stands for: Ask's part, else the open section, else its own button. */
function widenedKey(node, section) {
  if (node.closest('.wf-map-peek-ask')) return 'ask';
  return section ?? node.getAttribute('data-testid')?.match(/^wf-map-peek-btn-(win|tide|ask|lay)$/)?.[1];
}

/**
 * A window widening past the phone takes the whole sheet away. Focus in the sheet goes on to the wider window's own
 * control for what it was on (else the pane). The microtask waits for that control to mount.
 *
 * @param {?string} section the open peek section
 * @param {{current: ?HTMLElement}} mapPaneRef the fallback
 */
export function useSheetFocusAcrossWidening(section, mapPaneRef) {
  const sectionRef = useRef(section);
  useEffect(() => { sectionRef.current = section; });
  useLayoutEffect(() => () => {
    const node = document.activeElement;
    if (!node?.closest?.('[data-testid="wf-map-peek"]')) return;
    const testId = WIDENED_TARGETS[widenedKey(node, sectionRef.current)];
    queueMicrotask(() => {
      if (document.activeElement && document.activeElement !== document.body) return;
      (document.querySelector(`[data-testid="${testId}"]`) ?? mapPaneRef.current)?.focus({ preventScroll: true });
    });
  }, [mapPaneRef]);
}
