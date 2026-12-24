import { heatSpotKey } from './heatSpots.js';

/**
 * The card the spot list shows, derived live from its key (`shell-app-split-plan.md` F6).
 *
 * @param {?string} sheetKey the open list's window key
 * @param {Array<object>} windowCards
 * @param {?{spotKeys: Set<string>}} sheetScope the Map's in-scope set
 * @returns {{sheetCard: ?object, sheetCardShown: ?object}} the live card, and the card the list shows: its spots
 *   narrowed to the Map's in-scope set
 */
export default function shellSheetCard(sheetKey, windowCards, sheetScope) {
  const sheetCard = sheetKey == null ? null : windowCards.find((c) => c.key === sheetKey) || null;
  const sheetCardShown = sheetCard != null
    ? {
      ...sheetCard,
      allSpots: (sheetCard.allSpots || []).filter((spot) => sheetScope?.spotKeys?.has(
        heatSpotKey({ id: spot.locationId, name: spot.locationName }),
      ) ?? true),
    }
    : null;
  return { sheetCard, sheetCardShown };
}
