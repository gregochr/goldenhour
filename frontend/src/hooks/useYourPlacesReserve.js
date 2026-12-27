import { useEffect, useRef, useState } from 'react';
import { readSwrCache, writeSwrCache } from '../utils/swrCache.js';

/** Where the last drawn height is kept: under the SWR root, so a sign-out sweeps it with the other cached things. */
export const YOUR_PLACES_HEIGHT_KEY = 'yourPlacesHeight';

/** The longest the height is held once This week is drawn: past it, a hung request must not leave a blank gap. */
export const RESERVE_CAP_MS = 2000;

/**
 * The height to hold for Your places (or its hint) while the answers that draw it are still out. It draws only once
 * the reader's settings, favourites and places are in, often after This week's cards on a warm load, and would push them
 * down. What is kept is two numbers about the layout (the window's width and the section's height), nothing about the
 * reader. A first visit, or a different width, holds nothing.
 *
 * <p>The height is saved when the section's size changes once settled, never while it is held, not displayed, or showing
 * the Lite hint's inline upsell (which the next load will not).
 *
 * @param {boolean} settled whether everything that decides what Your places shows has answered; latches for good
 * @param {boolean} drawn whether This week is drawn, from which {@link RESERVE_CAP_MS} is counted
 * @returns {{held: number, ref: {current: ?Element}}} pixels to hold (0 once released), and the ref for the element the
 *        section is drawn in
 */
export default function useYourPlacesReserve(settled, drawn) {
  const [kept] = useState(() => {
    const last = readSwrCache(YOUR_PLACES_HEIGHT_KEY);
    return last && last.w === window.innerWidth && last.h > 0 ? last.h : 0;
  });
  const [answered, setAnswered] = useState(false);
  const [capped, setCapped] = useState(false);
  if (!answered && settled) setAnswered(true);
  const released = answered || capped;
  const ref = useRef(null);

  useEffect(() => {
    if (released || !drawn) return undefined;
    const timer = setTimeout(() => setCapped(true), RESERVE_CAP_MS);
    return () => clearTimeout(timer);
  }, [released, drawn]);

  useEffect(() => {
    const node = ref.current;
    if (!answered || !node || typeof ResizeObserver === 'undefined') return undefined;
    const save = () => {
      // Not displayed (the screen is under Operations) says nothing about the height; nor does an open upsell.
      if (node.getClientRects().length === 0 || node.querySelector('.wf-pro-upsell-door')) return;
      const next = { w: window.innerWidth, h: node.offsetHeight };
      const last = readSwrCache(YOUR_PLACES_HEIGHT_KEY);
      if (last?.w === next.w && last.h === next.h) return;
      writeSwrCache(YOUR_PLACES_HEIGHT_KEY, next);
    };
    const observer = new ResizeObserver(save);
    observer.observe(node);
    return () => observer.disconnect();
  }, [answered]);

  return { held: released ? 0 : kept, ref };
}
