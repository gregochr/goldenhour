import { useCallback, useContext } from 'react';
import useOnScreen from './useOnScreen.js';
import UsersScreenContext from '../components/users/usersScreenContext.js';
import { beginUserWrite, keepUserRefusal } from '../utils/userRefusals.js';

/**
 * Where a refused write is said: beside the form that sent it while that is still on screen; in a toast naming what
 * was refused once the form has gone but the Users screen is up; and otherwise on the next Users screen. A newer try
 * of the same thing silences an older one that answers after its form has gone.
 *
 * @param {(message: string) => void} [onToast] shows a one-line message; without it a form that has gone always
 *   leaves the refusal for the Users screen's notices
 * @returns {(key: string) => (show: (message: string) => void, message: string, toast: string) => void} called as a
 *   write is sent with what is tried; returns what to call if it is refused, with the form's own setter, the message
 *   for it and the message for elsewhere
 */
export default function useLateRefusal(onToast) {
  const here = useOnScreen();
  const onScreen = useContext(UsersScreenContext);
  return useCallback((key) => {
    const token = beginUserWrite(key);
    return (show, message, toast) => {
      if (here()) show(message);
      else if (onToast && onScreen()) onToast(toast);
      else keepUserRefusal(token, toast);
    };
  }, [here, onToast, onScreen]);
}
