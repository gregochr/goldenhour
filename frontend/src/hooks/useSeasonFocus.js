/** A form, a confirmation or a deleted row takes the pressed button with it: focus goes back to it, or to Add. */
import { useEffect, useState } from 'react';

/**
 * @param {{current: ?HTMLElement}} rootRef the panel
 * @param {boolean} open a form or confirmation is up
 * @param {*} changed re-runs the wait once the list has been read again
 * @returns {(testId: string) => void} asks for focus on a control by its test id once nothing is open
 */
export default function useSeasonFocus(rootRef, open, changed) {
  const [returnTo, setReturnTo] = useState(null);
  useEffect(() => {
    if (!returnTo || open) return;
    const root = rootRef.current;
    (root?.querySelector(`[data-testid="${returnTo}"]`) ?? root?.querySelector('[data-testid="season-add"]'))?.focus();
  }, [returnTo, open, changed, rootRef]);
  return setReturnTo;
}
