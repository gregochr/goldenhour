/** A form, a confirmation or a deleted row takes the pressed button with it: focus goes back to it, or to Add. */
import { useCallback, useEffect, useRef } from 'react';

/**
 * @param {{current: ?HTMLElement}} rootRef the panel
 * @param {boolean} open a form or confirmation is up
 * @param {*} changed re-runs the wait once the list has been read again
 * @returns {(testId: string) => void} asks for focus on a control by its test id once nothing is open
 */
export default function useSeasonFocus(rootRef, open, changed) {
  // Held in a ref and cleared once used: the list is read again after every write, which must not move focus again.
  const returnTo = useRef(null);
  useEffect(() => {
    if (!returnTo.current || open) return;
    const root = rootRef.current;
    const target = root?.querySelector(`[data-testid="${returnTo.current}"]`)
      ?? root?.querySelector('[data-testid="season-add"]');
    returnTo.current = null;
    target?.focus();
  }, [open, changed, rootRef]);
  return useCallback((testId) => { returnTo.current = testId; }, []);
}
