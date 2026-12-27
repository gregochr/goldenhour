import { useCallback, useState } from 'react';
import usePendingSlow from './usePendingSlow.js';

/**
 * Whether This week has been drawn, so the screen below it may be shown (the load-time layout-shift fix).
 * Until then the shell keeps Further ahead out of the way and holds the space, so the cards never push it down.
 *
 * <p>{@code drawn} latches for good: when the heat strip reports its first commit ({@code onStripDrawn}), or when it
 * can never commit (the briefing has settled with no cards, or the forecasts have settled with no places). A later
 * poll never takes the screen back to waiting. Before that the phase is {@code 'waiting'}, turning {@code 'slow'}
 * after {@link usePendingSlow}'s threshold, when Further ahead is shown again (below the fold) rather than hidden
 * for good.
 *
 * @param {object} input
 * @param {boolean} [input.loading] whether the briefing is in flight
 * @param {boolean} input.hasCards whether there are cards for the strip
 * @param {boolean} input.hasSpots whether there are places for the strip
 * @param {boolean} [input.placesPending] whether the places are still being fetched
 * @param {boolean} [input.holding] whether the first drawing is still held ({@code useFirstDrawHold})
 * @returns {{phase: ('waiting'|'slow'|'drawn'), onStripDrawn: function}}
 */
export default function useThisWeekDrawn({
  loading = false, hasCards, hasSpots, placesPending = false, holding = false,
}) {
  const [drawn, setDrawn] = useState(false);
  const never = !loading && !holding && (!hasCards || (!placesPending && !hasSpots));
  if (!drawn && never) setDrawn(true);
  const slow = usePendingSlow(!drawn);
  const onStripDrawn = useCallback(() => setDrawn(true), []);
  let phase = slow ? 'slow' : 'waiting';
  if (drawn) phase = 'drawn';
  return { phase, onStripDrawn };
}
