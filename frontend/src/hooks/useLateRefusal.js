import { useCallback, useEffect, useRef } from 'react';

/**
 * Where a refused write is said: beside the form that sent it while that is still on screen, and in a toast naming
 * what was refused once it has gone.
 *
 * @param {(message: string) => void} onToast shows a one-line message
 * @returns {(show: (message: string) => void, message: string, toast: string) => void} takes the form's own setter,
 *   the message for it, and the message for the toast
 */
export default function useLateRefusal(onToast) {
  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return () => { here.current = false; };
  }, []);
  return useCallback((show, message, toast) => {
    if (here.current) show(message);
    else onToast(toast);
  }, [onToast]);
}
