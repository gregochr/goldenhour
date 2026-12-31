import { useMemo } from 'react';
import { nightListCard } from '../utils/nightCard.js';

/**
 * The spot list's card for the night on screen ({@code utils/nightCard.js}'s {@code nightListCard}), kept while its
 * inputs do, so an open List is handed a new one only when the night changes.
 *
 * @param {object} args {@code nightListCard}'s
 * @returns {?object} the card, or null for a solar window or a night not scored
 */
export default function useNightListCard({
  row, astroScores, storedAuroraResults, auroraScores, liveAuroraOnScreen, locations, reachMap, reachMeasured,
}) {
  return useMemo(() => nightListCard({
    row, astroScores, storedAuroraResults, auroraScores, liveAuroraOnScreen, locations, reachMap, reachMeasured,
  }), [row, astroScores, storedAuroraResults, auroraScores, liveAuroraOnScreen, locations, reachMap, reachMeasured]);
}
