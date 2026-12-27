import { useCallback } from 'react';
import useOnScreen from './useOnScreen.js';
import { beginUserWrite, keepUserRefusal } from '../utils/userRefusals.js';

/**
 * Where a refused write is said: beside the form that sent it while that is still on screen; otherwise as a notice on
 * the Users screen (this one, or the next), which stays until it is dismissed or the same write is tried again for that
 * user. An older try's answer is not said once its form has gone ({@code utils/refusalStore.js} has the numbering rule).
 *
 * @returns {(key: string) => (show: (message: string) => void, message: string, notice: string, about: string) => void}
 *   called as a write is sent with what is tried; returns what to call if it is refused, with the form's own setter,
 *   the message for it, the message for elsewhere and what it is about (for its notice's Dismiss)
 */
export default function useLateRefusal() {
  const here = useOnScreen();
  return useCallback((key) => {
    const token = beginUserWrite(key);
    return (show, message, notice, about) => {
      if (here()) show(message);
      else keepUserRefusal(token, notice, about);
    };
  }, [here]);
}
