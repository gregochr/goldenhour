import { useState, useEffect } from 'react';

/**
 * The current time for relative "X min ago" labels. Read in an effect, not during render, so the
 * render stays pure (react-hooks/purity), and refreshed every minute so a label stays current.
 *
 * @returns {number|null} milliseconds since the epoch, null before the first effect
 */
export default function useMinuteClock() {
  const [now, setNow] = useState(null);

  useEffect(() => {
    function tick() {
      setNow(Date.now());
    }
    tick();
    const id = setInterval(tick, 60_000);
    return () => clearInterval(id);
  }, []);

  return now;
}
