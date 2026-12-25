import { useState } from 'react';

/**
 * The state one form keeps for its own Turnstile widget. Each form that sends a token calls this for
 * itself: the failed call spends the token, and no two widgets are mounted together.
 *
 * <p>The setters are React's own, so a caller may name them one by one. {@code reset} is made afresh each
 * render and must never go in a dependency list.
 *
 * @returns {{token: string, setToken: Function, resetKey: number, loadFailed: boolean,
 *            setLoadFailed: Function, reset: Function}} {@code resetKey} keys the widget, so that
 *          {@code reset} (spend the token, draw a new one) follows a failed request; {@code loadFailed}
 *          is not undone by it.
 */
export default function useTurnstileSlot() {
  const [token, setToken] = useState('');
  const [resetKey, setResetKey] = useState(0);
  const [loadFailed, setLoadFailed] = useState(false);

  function reset() {
    setToken('');
    setResetKey((k) => k + 1);
  }

  return {
    token, setToken, resetKey, loadFailed, setLoadFailed, reset,
  };
}
