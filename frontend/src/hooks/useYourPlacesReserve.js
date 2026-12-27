import { useEffect, useState } from 'react';
import { readSwrCache, writeSwrCache } from '../utils/swrCache.js';

/** Where the last drawn height is kept: under the SWR root, so a sign-out sweeps it with the other cached things. */
export const YOUR_PLACES_HEIGHT_KEY = 'yourPlacesHeight';

const SECTION = '[data-testid="your-places"], [data-testid="your-places-hint"]';

/**
 * The height to hold for Your places (or its hint) while the answers that draw it are still out. It draws only once
 * the reader's settings and favourites are in, often after This week's cards on a warm load, and would push them down.
 * What is kept is two numbers about the layout (the window's width and the section's height), nothing about the
 * reader. A first visit, or a different width, holds nothing.
 *
 * @param {boolean} settled whether everything that decides what Your places shows has answered; latches for good
 * @returns {number} pixels to hold, 0 once settled or with nothing remembered
 */
export default function useYourPlacesReserve(settled) {
  const [held] = useState(() => {
    const kept = readSwrCache(YOUR_PLACES_HEIGHT_KEY);
    return kept && kept.w === window.innerWidth && kept.h > 0 ? kept.h : 0;
  });
  const [done, setDone] = useState(false);
  if (!done && settled) setDone(true);

  useEffect(() => {
    if (!done) return;
    const node = document.querySelector(SECTION);
    const h = node ? node.offsetHeight : 0;
    // Drawn but not displayed (the screen is under Operations) says nothing about its height: keep what is held.
    if (node && h === 0) return;
    const kept = readSwrCache(YOUR_PLACES_HEIGHT_KEY);
    if (kept?.h === h && kept.w === window.innerWidth) return;
    writeSwrCache(YOUR_PLACES_HEIGHT_KEY, { w: window.innerWidth, h });
  });

  return done ? 0 : held;
}
