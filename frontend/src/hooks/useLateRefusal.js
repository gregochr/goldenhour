import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import UsersScreenContext from '../components/users/usersScreenContext.js';
import { keepUserRefusal, userRefusalSession } from '../utils/userRefusals.js';

/**
 * Where a refused write is said: beside the form that sent it while that is still on screen; in a toast naming what
 * was refused once the form has gone but the Users screen is up; and otherwise on the next Users screen.
 *
 * @param {(message: string) => void} [onToast] shows a one-line message; without it a form that has gone always
 *   leaves the refusal for the Users screen's notices
 * @returns {(show: (message: string) => void, message: string, toast: string, key: string) => void} takes the form's
 *   own setter, the message for it, the message for elsewhere and what was tried ({@code dropUserRefusal}'s key)
 */
export default function useLateRefusal(onToast) {
  const here = useRef(true);
  const onScreen = useContext(UsersScreenContext);
  const [sentIn] = useState(userRefusalSession);
  useEffect(() => {
    here.current = true;
    return () => { here.current = false; };
  }, []);
  return useCallback((show, message, toast, key) => {
    if (here.current) show(message);
    else if (onToast && onScreen()) onToast(toast);
    else keepUserRefusal(key, toast, sentIn);
  }, [onToast, onScreen, sentIn]);
}
