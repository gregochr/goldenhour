import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { FURTHER_AHEAD_HEADING_ID } from '../utils/screenSections.js';

/** What says the reader has moved on by themselves since the jump. */
const READER_MOVED = ['wheel', 'touchstart', 'pointerdown', 'keydown'];

/**
 * A "Further ahead ↓" press while This week is still to be drawn. The press itself ends the hiding, so it is answered
 * at once; and when the cards then land above, the reader is put back at Further ahead, unless they have done anything
 * since, or focus has left its heading (a dialog, the map or Operations is open). It scrolls and never moves focus.
 *
 * @param {('waiting'|'slow'|'drawn')} phase {@code useThisWeekDrawn}'s
 * @returns {{asked: boolean, ask: function(): void}} whether such a press was made, and the press
 */
export default function useEarlyFurtherAhead(phase) {
  const [asked, setAsked] = useState(false);
  const realign = useRef(false);

  const ask = useCallback(() => {
    if (phase === 'drawn') return;
    realign.current = true;
    setAsked(true);
  }, [phase]);

  useEffect(() => {
    if (!asked) return undefined;
    const moved = () => { realign.current = false; };
    const options = { capture: true, passive: true };
    READER_MOVED.forEach((type) => window.addEventListener(type, moved, options));
    return () => READER_MOVED.forEach((type) => window.removeEventListener(type, moved, options));
  }, [asked]);

  useLayoutEffect(() => {
    if (phase !== 'drawn' || !realign.current) return;
    realign.current = false;
    const heading = document.getElementById(FURTHER_AHEAD_HEADING_ID);
    if (!heading || document.activeElement !== heading || document.querySelector('[aria-modal="true"]')) return;
    (heading.closest('section') ?? heading).scrollIntoView?.({ block: 'start' });
  }, [phase]);

  return { asked, ask };
}
