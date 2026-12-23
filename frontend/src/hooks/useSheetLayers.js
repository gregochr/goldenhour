import { useCallback, useState } from 'react';

/**
 * The state of `WindowFirstShell`'s sheet layers — the Map's spot list and the four-day location sheet — and
 * {@code openSheetLayer}, which opens one and drops the rest. The Map callout's handoff
 * (`useLocationSheetHandoff`) and the shell's {@code askOpenInPlan} open the location sheet with the setters instead,
 * because they keep a window key that {@code openSheetLayer} clears. State only, with no effects and no release: the shell's {@code closeShellLayers} clears it with
 * these setters, during render on the settings edge, so it must be called above that edge
 * (`shell-app-split-plan.md` §3.2). The card the list shows is derived in the shell; the area sheet is the shell's own.
 *
 * @returns {{sheetKey: ?string, setSheetKey: function, sheetScope: ?object, setSheetScope: function,
 *   sheetSpot: ?object, setSheetSpot: function, sheetWindowKey: ?string, setSheetWindowKey: function,
 *   openSheetLayer: function}} {@code openSheetLayer} is stable
 */
export default function useSheetLayers() {
  /**
   * The location whose four-day sheet is open, or null (P8).
   *
   * <p>Only the spot's identity is held. Every figure the sheet prints — the rating, the prose, the
   * drive, the departure — is looked up live from the payloads on each render, so a sheet left open
   * across a poll shows the new forecast rather than a snapshot of the old one. Holding the derived
   * sheet here instead would be the same freeze, one level up.
   */
  const [sheetSpot, setSheetSpot] = useState(null);
  /**
   * The window the open sheet should FOCUS — `date:targetType`, or null.
   *
   * <p>Only the map's callout route sets it (increment §1): that route promises "the rest of THIS
   * narrative", so the sheet must open on the window whose prose was clicked, not on its own best.
   * Every other entry point leaves it null and keeps `buildLocationSheet`'s own seeding.
   *
   * <p>Held beside {@code sheetSpot} rather than on it, because it is not part of the location's
   * identity — the sheet is keyed on `sheetSpot.id ?? sheetSpot.name`, and folding a window into
   * that key would remount the whole dialog whenever the map's window changed underneath it.
   */
  const [sheetWindowKey, setSheetWindowKey] = useState(null);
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
   * Opens exactly ONE sheet layer (the list, the four-day location sheet or a spot sheet), taking down whatever else
   * was there.
   *
   * <p>Two of them open together would answer one Escape press twice, which breaches the one-layer-per-press rule, and
   * {@code useDialogFocus} is deliberately not a focus trap, so a keyboard reader can Tab back onto a layer under a
   * backdrop. Making them exclusive rather than ordering them is the smaller change and the better one: one layer, one
   * press to take it off.
   */
  const openSheetLayer = useCallback((next) => {
    setSheetSpot(next?.spot ?? null);
    // Every caller here is a PLAN surface, which carries no map window — and clearing rather than
    // leaving it is what stops one route's focused window riding onto another's sheet.
    setSheetWindowKey(null);
    setSheetKey(next?.sheetKey ?? null);
    setSheetScope(next?.sheetScope ?? null);
  }, []);
  return {
    sheetKey, setSheetKey, sheetScope, setSheetScope, sheetSpot, setSheetSpot, sheetWindowKey, setSheetWindowKey,
    openSheetLayer,
  };
}
