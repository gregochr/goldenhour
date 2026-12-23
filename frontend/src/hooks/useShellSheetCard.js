import { heatSpotKey } from '../utils/heatSpots.js';

/** The live card the spot list shows, narrowed to the Map's in-scope set. */
export default function useShellSheetCard(input) {
  const { layers, data } = input;
  const { sheetKey, sheetScope } = layers;
  const { windowCards } = data;
  const sheetCard = sheetKey == null ? null : windowCards.find((c) => c.key === sheetKey) || null;
  /** The card the list shows: the live card, its spots narrowed to the Map's in-scope set. */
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
