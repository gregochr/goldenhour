import { useCallback, useState } from 'react';

/**
 * The Users screen's one toast line, for confirmations. A refusal is never said here: it goes to the screen's notices
 * ({@code hooks/useLateRefusal.js}), which stay until dismissed or the same write is tried again.
 *
 * @returns {{message: string|null, say: (text: string) => void, clear: () => void}} {@code say} replaces what is showing
 */
export default function useUsersToast() {
  const [message, setMessage] = useState(null);
  const say = useCallback((text) => setMessage(text), []);
  const clear = useCallback(() => setMessage(null), []);
  return { message, say, clear };
}
