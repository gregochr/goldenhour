import { useEffect, useRef } from 'react';

/**
 * Tells Settings when a dialog is over it, so it can mark itself stacked. Through a ref: the callback is the
 * parent's and must not re-run the effect, which would flap the flag.
 *
 * @param {(stacked: boolean) => void} onStackedChange
 * @param {boolean} overlayOpen
 */
export function useSettingsStacked(onStackedChange, overlayOpen) {
  const stackedRef = useRef(onStackedChange);
  useEffect(() => { stackedRef.current = onStackedChange; }, [onStackedChange]);
  useEffect(() => {
    stackedRef.current(overlayOpen);
    return () => stackedRef.current(false);
  }, [overlayOpen]);
}
