import { useCallback, useEffect, useRef, useState } from 'react';
import { getWarningsStatus } from '../api/warningsAdminApi.js';

/**
 * The warnings status Operations shows, and the way to read it again. Only the answer to the newest request is put
 * on screen: a reply overtaken by a later one (a Refresh sent before a clear, say) is dropped.
 *
 * @param {{current: HTMLElement|null}} rootRef the panel, so that a reload knows whether focus was in it
 * @returns {{status: object|null, error: string|null, load: () => Promise<void>,
 *   heldFocus: {current: boolean}}} {@code heldFocus} says whether the panel had focus when the answer arrived
 */
export default function useWarningsStatus(rootRef) {
  const [status, setStatus] = useState(null);
  const [error, setError] = useState(null);
  const heldFocus = useRef(false);
  const newest = useRef(0);

  const load = useCallback(async () => {
    const mine = ++newest.current;
    // Asked just before the answer is put in place: the reader may have moved since the press.
    const holdFocus = () => { heldFocus.current = rootRef.current?.contains(document.activeElement) === true; };
    try {
      const next = await getWarningsStatus();
      if (mine !== newest.current) return;
      holdFocus();
      setStatus(next);
      setError(null);
    } catch {
      if (mine !== newest.current) return;
      holdFocus();
      setError('Failed to load the warnings status');
    }
  }, [rootRef]);

  useEffect(() => {
    const mine = ++newest.current;
    getWarningsStatus()
      .then((next) => { if (mine === newest.current) setStatus(next); })
      .catch(() => { if (mine === newest.current) setError('Failed to load the warnings status'); });
  }, []);

  return { status, error, load, heldFocus };
}
