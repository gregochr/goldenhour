import { describe, it, expect } from 'vitest';
import shellSheetCard from '../utils/shellSheetCard.js';
import { heatSpotKey } from '../utils/heatSpots.js';

const SPOTS = [{ locationId: 1, locationName: 'Whitby' }, { locationId: 2, locationName: 'Saltburn' }];
const CARD = { key: '2026-12-24:SUNSET', dow: 'Thu', allSpots: SPOTS };
const only = (spot) => ({ spotKeys: new Set([heatSpotKey({ id: spot.locationId, name: spot.locationName })]) });

describe('shellSheetCard', () => {
  it('has no card with no list open', () => {
    expect(shellSheetCard(null, [CARD], null)).toStrictEqual({ sheetCard: null, sheetCardShown: null });
  });

  it('has no card once the window has left the forecast', () => {
    expect(shellSheetCard('2026-12-23:SUNSET', [CARD], null))
      .toStrictEqual({ sheetCard: null, sheetCardShown: null });
  });

  it('shows every spot when the Map sent no scope', () => {
    const { sheetCard, sheetCardShown } = shellSheetCard(CARD.key, [CARD], null);
    expect(sheetCard).toBe(CARD);
    expect(sheetCardShown).toStrictEqual(CARD);
  });

  it('narrows the shown card to the spots in scope and keeps the live card whole', () => {
    const { sheetCard, sheetCardShown } = shellSheetCard(CARD.key, [CARD], only(SPOTS[1]));
    expect(sheetCardShown).toStrictEqual({ ...CARD, allSpots: [SPOTS[1]] });
    expect(sheetCard.allSpots).toStrictEqual(SPOTS);
  });

  it('shows an empty list for a card with no spots', () => {
    const bare = { key: CARD.key };
    expect(shellSheetCard(CARD.key, [bare], null).sheetCardShown).toStrictEqual({ ...bare, allSpots: [] });
  });
});

describe('a window with no place list', () => {
  it('shows none', () => {
    const card = { key: CARD.key };

    expect(shellSheetCard(CARD.key, [card], null).sheetCardShown.allSpots).toEqual([]);
  });
});
