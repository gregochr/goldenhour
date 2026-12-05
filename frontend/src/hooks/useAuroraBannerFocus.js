import { useCallback, useLayoutEffect, useRef } from 'react';

/**
 * The aurora banner's focus bookkeeping: the refs to the two buttons that survive a card/strip swap
 * and the focus tracker that remembers which of them held focus.
 *
 * @returns {{focusPendingRef: object, toggleRef: object, dismissRef: object, heldFocusRef: object,
 *   hold: function(string): {onFocus: function, onBlur: function}}} the refs and the tracker
 */
export function useAuroraBannerFocusRefs() {
  const focusPendingRef = useRef(false);
  const toggleRef = useRef(null);
  const dismissRef = useRef(null);
  // Which of the two buttons that survive a swap ('toggle' or 'dismiss') holds focus, kept by their
  // focus/blur handlers; a blur that is only the button leaving the DOM does not clear it.
  const heldFocusRef = useRef(null);
  const hold = useCallback((name) => ({
    onFocus: () => { heldFocusRef.current = name; },
    onBlur: (e) => { if (e.currentTarget.isConnected) heldFocusRef.current = null; },
  }), []);
  return { focusPendingRef, toggleRef, dismissRef, heldFocusRef, hold };
}

/**
 * A swap replaces the whole root, so a focused toggle or dismiss button unmounts and focus falls to
 * the body: it moves to the counterpart button. A reader's press (`focusPendingRef`) always lands on the
 * toggle; an automatic level change restores whichever button held focus, and only if focus was lost.
 *
 * @param {object} refs the refs from {@link useAuroraBannerFocusRefs}
 * @param {boolean} expanded whether the card is showing
 * @param {boolean} rendering whether the banner draws anything
 */
export function useAuroraBannerFocusRestore(
  { focusPendingRef, toggleRef, dismissRef, heldFocusRef }, expanded, rendering,
) {
  useLayoutEffect(() => {
    const lost = !document.activeElement || document.activeElement === document.body;
    if (focusPendingRef.current) {
      focusPendingRef.current = false;
      toggleRef.current?.focus();
    } else if (rendering && lost && heldFocusRef.current) {
      (heldFocusRef.current === 'toggle' ? toggleRef : dismissRef).current?.focus();
    }
    if (!rendering) heldFocusRef.current = null;
  }, [expanded, rendering, focusPendingRef, toggleRef, dismissRef, heldFocusRef]);
}
