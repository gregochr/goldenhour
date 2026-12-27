import { useEffect, useState } from 'react';
import { THIS_WEEK_HEADING_ID } from '../utils/screenSections.js';

/**
 * The one-time "Your places" hint's state (screen-spec.md D8): whether it takes the row's place now, and its ✕.
 * Its state lives in the caller, which is why this is a hook and not part of the hint it shows.
 *
 * <p>The hint takes the row's place for a reader with nothing saved, and only while the server says it is still due.
 * A Lite reader (the list is {@code locked}) sees the same line with the Pro pill; a Pro reader sees it only once the
 * list has landed empty, never while it loads or after it failed. Dismissed, or the first save made in this session,
 * it never comes back, even if the reader later removes everything.
 *
 * @param {object} args
 * @param {object} args.favourites {@code useFavourites}' value
 * @param {boolean} args.hintDue whether the hint is still due
 * @param {?function(): void} args.onDismissHint records the dismissal
 * @param {?function(): void} args.onSettleHint tells the page the first save landed while the hint was due
 * @returns {{locked: boolean, nothingStarred: boolean, hintShown: boolean, dismissHint: function(): void}}
 */
export default function useHintLatch({
  favourites, hintDue, onDismissHint, onSettleHint,
}) {
  const ready = favourites.status === 'ready';
  // Empty only when the SERVED list holds nothing: places and areas both zero, whatever has or has not resolved yet.
  const nothingStarred = favourites.placeIds.size === 0 && favourites.areaIds.size === 0;
  // The hint's own session state: hidden at once by its ✕, and latched off by the first save made while it was due, so
  // removing every bookmark afterwards does not bring it back (the server stamps the same flag on that first save).
  const [hintGone, setHintGone] = useState(false);
  const [everSaved, setEverSaved] = useState(false);
  const watchingDates = (favourites.dates?.length ?? 0) > 0;
  const savedNow = ready && (!nothingStarred || watchingDates);
  // Latched while rendering (React's own "adjust state when a prop changes" pattern), so the very commit that shows the
  // first save already has the hint gone.
  if (savedNow && !everSaved) setEverSaved(true);
  // The first save while the hint was due: tell the page, so its own flag drops (the server stamped it too).
  useEffect(() => {
    if (everSaved && hintDue) onSettleHint?.();
  }, [everSaved, hintDue, onSettleHint]);
  /** ✕: hides the hint at once, writes the flag, and puts focus on the This week heading (the button unmounts). */
  const dismissHint = () => {
    setHintGone(true);
    onDismissHint?.();
    document.getElementById(THIS_WEEK_HEADING_ID)?.focus({ preventScroll: true });
  };

  const locked = favourites.status === 'locked';
  const nothingSaved = nothingStarred && !watchingDates;
  const hintShown = hintDue && !hintGone && !everSaved && (locked || (ready && nothingSaved));
  return {
    locked, nothingStarred, hintShown, dismissHint,
  };
}
