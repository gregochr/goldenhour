import { useEffect, useRef } from 'react';

/**
 * Hands focus back to the button that opened the picker once it closes.
 *
 * @param {boolean} expanded whether the picker is open
 * @param {{current: boolean}} returnFocusRef set by whoever closed the picker and wants the focus back
 * @returns {{current: HTMLElement|null}} the ref for the opening button
 */
export function useReturnFocusToOpener(expanded, returnFocusRef) {
  const openerRef = useRef(null);
  useEffect(() => {
    if (!expanded && returnFocusRef.current) {
      returnFocusRef.current = false;
      openerRef.current?.focus();
    }
  }, [expanded, returnFocusRef]);
  return openerRef;
}
