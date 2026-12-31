import { useCallback, useState } from 'react';

/**
 * The state of `WindowFirstShell`'s sheet layer, the Map's spot list, and {@code openSheetLayer}, which opens or drops
 * it. State only, with no effects and no release: {@code closeShellLayers} (`useShellLayerState`, which calls this) clears
 * it with these setters, during render on the settings edge (`shell-app-split-plan.md` §3.2). The card the list shows
 * is derived in the shell.
 *
 * @returns {{sheetKey: ?string, setSheetKey: function, sheetScope: ?object, setSheetScope: function,
 *   openSheetLayer: function, refreshSheetCard: function}} the two functions are stable
 */
export default function useSheetLayers() {
  /**
   * The drill-down's window, held by KEY rather than by the card object.
   *
   * <p>A card is a derived snapshot: the provider rebuilds every one of them on the ten-minute
   * poll, when the reach fetch lands, and whenever the lens tier moves. Holding the object would
   * leave the sheet describing a list the page behind it had already replaced — and the reach
   * control inside it filtering an array nothing else on screen still uses. Holding the key means
   * the sheet always reads the live card, and a window that has passed simply closes it rather than
   * becoming a dialog about a window that no longer exists.
   */
  const [sheetKey, setSheetKey] = useState(null);
  /**
   * The Map's snapshot at the press that opened the list (glance-to-map-plan.md G1), so the list says what the Map
   * says. {@code {spotKeys, floorId, tierId, onPick}}: the {@code heatSpotKey}s the Map held in scope (the list's
   * spots are intersected with them, so its counts match the Map's), the Map's own rating floor and drive tier ids
   * (what the sheet opens on), and the callback that selects a place on the Map in place. The list opens only from
   * the Map, so this is set and cleared together with {@code sheetKey} in {@code openSheetLayer}: a stale snapshot
   * can never ride onto another opening.
   */
  const [sheetScope, setSheetScope] = useState(null);
  /**
   * Opens the Map's spot list, or (given nothing) takes it down.
   */
  const openSheetLayer = useCallback((next) => {
    setSheetKey(next?.sheetKey ?? null);
    setSheetScope(next?.sheetScope ?? null);
  }, []);
  /**
   * A night's card is a snapshot the shell cannot look up again (the briefing serves no night), so the Map hands it
   * over whenever it changes. Only an open list of that night takes it, and only when something differs.
   */
  const refreshSheetCard = useCallback((card) => {
    setSheetScope((scope) => (scope?.card?.key === card.key && JSON.stringify(scope.card) !== JSON.stringify(card)
      ? { ...scope, card } : scope));
  }, []);
  return {
    sheetKey, setSheetKey, sheetScope, setSheetScope, openSheetLayer, refreshSheetCard,
  };
}
