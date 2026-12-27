import { useCallback, useEffect, useRef } from 'react';

/** How long after a door's fit a late change of the chrome's height still re-frames it. */
export const CHROME_REFIT_MS = 10_000;
/** Anything the reader does: a pan or zoom, a chip or place picked, the window stepped, the door's lens cleared. */
const READER_INPUT = ['pointerdown', 'wheel', 'keydown'];

/**
 * One second fit for a door whose frame was measured before the chrome had finished arriving (weather warnings land on
 * their own clock). Armed by the first fit; spent by the first re-fit, by any input from the reader, by a place being
 * selected, or after {@link CHROME_REFIT_MS}. The same input never fits twice, so it cannot loop.
 *
 * @param {object} input
 * @param {number} input.nonce moves when the chrome's height does ({@code useChromeTlHeight})
 * @param {boolean} input.active the map is on screen
 * @param {boolean} input.selected a place is selected
 * @returns {function(function(): void): void} arm it with the re-fit
 */
export default function useChromeRefit({ nonce, active, selected }) {
  const armed = useRef(null);
  const disarm = useCallback(() => {
    if (!armed.current) return;
    READER_INPUT.forEach((type) => document.removeEventListener(type, armed.current.disarm, true));
    armed.current = null;
  }, []);
  const arm = useCallback((refit) => {
    disarm();
    armed.current = { refit, until: Date.now() + CHROME_REFIT_MS, disarm };
    READER_INPUT.forEach((type) => document.addEventListener(type, disarm, true));
  }, [disarm]);
  useEffect(() => disarm, [disarm]);
  useEffect(() => { if (selected || !active) disarm(); }, [selected, active, disarm]);
  useEffect(() => {
    const waiting = armed.current;
    if (!waiting) return;
    if (Date.now() > waiting.until) disarm();
    else if (waiting.refit()) disarm();
  }, [nonce, disarm]);
  return arm;
}
