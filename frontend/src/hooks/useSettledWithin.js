import { useEffect, useState } from 'react';

/**
 * True once {@code settled} has been true, or once {@code capMs} has passed without it, and true from then on: a later
 * {@code settled: false} does not take it back. For work that should wait for an answer, but not for long.
 *
 * @param {boolean} settled whether the awaited thing has answered or failed
 * @param {number} capMs the longest to wait, from mount
 * @returns {boolean} whether to go ahead
 */
export default function useSettledWithin(settled, capMs) {
  const [latched, setLatched] = useState(false);
  if (!latched && settled) setLatched(true);
  const done = latched || settled;

  useEffect(() => {
    if (done) return undefined;
    const timer = setTimeout(() => setLatched(true), capMs);
    return () => clearTimeout(timer);
  }, [done, capMs]);

  return done;
}
