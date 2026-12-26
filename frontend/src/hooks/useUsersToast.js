import { useCallback, useState } from 'react';

/**
 * The Users screen's one toast line.
 *
 * @returns {{message: string|null, say: (text: string) => void, addRefusal: (text: string) => void,
 *   clear: () => void}} {@code say} replaces what is showing; {@code addRefusal} adds to a refusal already showing, so
 *   that neither is lost
 */
export default function useUsersToast() {
  const [toast, setToast] = useState(null);
  const say = useCallback((text) => setToast({ text, refused: false }), []);
  const addRefusal = useCallback((text) => setToast((shown) => ({
    text: shown?.refused ? `${shown.text} ${text}` : text, refused: true,
  })), []);
  const clear = useCallback(() => setToast(null), []);
  return { message: toast?.text ?? null, say, addRefusal, clear };
}
