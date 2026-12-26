import { useCallback, useContext } from 'react';
import useOnScreen from './useOnScreen.js';
import UsersScreenContext, { RefusalToastContext } from '../components/users/usersScreenContext.js';
import { beginUserWrite, isNewestUserWrite, keepUserRefusal } from '../utils/userRefusals.js';

/**
 * Where a refused write is said: beside the form that sent it while that is still on screen; in a toast naming what
 * was refused once the form has gone but the Users screen is up; and otherwise on the next Users screen. An older try's
 * answer is not said once its form has gone ({@code utils/refusalStore.js} has the numbering rule).
 *
 * @param {(message: string) => void} [onToast] shows a one-line message; without it a form that has gone always
 *   leaves the refusal for the Users screen's notices
 * @returns {(key: string) => (show: (message: string) => void, message: string, toast: string, about: string) => void} called as a
 *   write is sent with what is tried; returns what to call if it is refused, with the form's own setter, the message
 *   for it, the message for elsewhere and what it is about (for its notice's Dismiss)
 */
export default function useLateRefusal(onToast) {
  const here = useOnScreen();
  const onScreen = useContext(UsersScreenContext);
  const addRefusal = useContext(RefusalToastContext);
  return useCallback((key) => {
    const token = beginUserWrite(key);
    return (show, message, toast, about) => {
      if (here()) show(message);
      else if (!onToast || !onScreen()) keepUserRefusal(token, toast, about);
      else if (isNewestUserWrite(token)) (addRefusal ?? onToast)(toast);
    };
  }, [here, onToast, onScreen, addRefusal]);
}
