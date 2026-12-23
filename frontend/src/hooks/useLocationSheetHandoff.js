import { useEffect, useRef } from 'react';

/**
 * The Map tab callout's four-day-sheet handoff (map-tab-v2-plan.md §3 P9) — `openFullMapTab`'s
 * shape, in reverse.
 *
 * <p><b>The sheet lands as the ONLY dialog layer on either route, and the two routes differ only
 * in whether the tab moves.</b> {@code inPlan} is true for the callout's `Open in Plan` button,
 * whose label names the Plan tab, and false for the clamped prose's `Four days here ›`, which is
 * a peek: the map stays on screen behind the sheet and the callout stays mounted, so dismissing
 * the sheet returns the reader to the selection they opened it from (an owner ask — "I'd like it
 * to stay with the map behind, then I can back track on my user journey").
 *
 * <p>⚠️ <b>Both routes go through {@link closeShellLayers}.</b> It is the shell's one list of "take every dialog
 * this shell owns down", so a dialog added later cannot reach one route and miss the other.
 *
 * <p>⚠️ <b>The clearing and the {@code setSheetSpot} must stay in ONE synchronous body.</b>
 * {@link closeShellLayers} clears {@code sheetSpot} (along with the Map list's `sheetKey`), so the
 * {@code setSheetSpot} call below survives only because it is in the SAME React batch: two calls to one setter inside
 * one commit resolve to the LAST one, never the {@code null} made a line earlier.
 *
 * <p>Guarded by its own nonce and its own ref, so a stale handoff is never acted on twice.
 *
 * <p>Call it in the shell's slot for this effect, after the refs it sets.
 *
 * @param {object} input
 * @param {?object} input.locationSheetHandoff {@code {id, name, regionName, inPlan, date, targetType, opener, nonce}}
 * @param {boolean} input.mapOpen
 * @param {function} input.closeMap
 * @param {function} input.closeShellLayers the shell's one list of its dialogs
 * @param {function} input.setSheetSpot
 * @param {function} input.setSheetWindowKey
 * @param {function} input.screenHeadingNode
 * @param {{current: ?{node: Element, overView: boolean}}} input.askOpenerRef set to the control to return to (and
 *     whether the map view stays open under the sheet), or null
 * @param {{current: boolean}} input.sheetTabReturnRef set when the sheet opened on the screen
 */
export default function useLocationSheetHandoff({
  locationSheetHandoff, mapOpen, closeMap, closeShellLayers, setSheetSpot, setSheetWindowKey, screenHeadingNode,
  askOpenerRef, sheetTabReturnRef,
}) {
  const sheetHandoffNonce = locationSheetHandoff?.nonce ?? null;
  const lastHandledSheetHandoff = useRef(locationSheetHandoff?.nonce ?? null);
  useEffect(() => {
    if (sheetHandoffNonce == null || sheetHandoffNonce === lastHandledSheetHandoff.current) return;
    lastHandledSheetHandoff.current = sheetHandoffNonce;
    const toScreen = locationSheetHandoff.inPlan === true;
    // A sheet opened from a place panel stacked over the dock (K5): the pressed control is inside the dock, which goes
    // inert under the sheet, so it is passed explicitly (Safari does not focus a pressed button) and focus is returned
    // to it on close, by the effect that does the same for "Open in Plan".
    const stackedOpener = locationSheetHandoff.opener;
    // `overView`: the view stays open under the sheet, so the dock's rescue parks focus on the view's title.
    askOpenerRef.current = stackedOpener instanceof HTMLElement && stackedOpener.closest('[data-place-slot]')
      ? { node: stackedOpener, overView: mapOpen && !toScreen } : null;
    // `inPlan`: close the map view and open the sheet on the screen (D12); focus returns to the screen when the sheet
    // closes. Otherwise the sheet is layer 1 over the view, which stays.
    if (toScreen) {
      // A handoff arriving from OUTSIDE this component: responding to it is the effect's whole purpose.
      if (mapOpen) closeMap({ restoreFocus: false });
    }
    closeShellLayers();
    setSheetSpot({
      id: locationSheetHandoff.id ?? null,
      name: locationSheetHandoff.name ?? '',
      regionName: locationSheetHandoff.regionName ?? null,
    });
    // The window the map was on, so the sheet opens ON it rather than on its own best — see
    // `MapView.handleOpenLocationSheet`'s note for the defect this closes. Null for every other
    // entry point (search, a field chip, a spot card), which keeps their seeding exactly as it was.
    setSheetWindowKey(locationSheetHandoff.date && locationSheetHandoff.targetType
      ? `${locationSheetHandoff.date}:${locationSheetHandoff.targetType}`
      : null);
    // ⚠️ ONLY on the route that leaves the map view: an external ask arrives with focus wherever the caller (a callout
    // button that is about to be hidden along with its whole view) left it. On the peek route the view is NOT hidden —
    // the button is still on screen behind the sheet — so moving focus to the heading would both send the reader
    // somewhere they did not ask to go and overwrite the very element `useDialogFocus` is about to capture as the
    // sheet's return address.
    if (toScreen) {
      // The opener (on the map view) goes hidden and a browser refuses focus there: close returns to the screen.
      sheetTabReturnRef.current = true;
      requestAnimationFrame(() => screenHeadingNode()?.focus());
    }
    // One handoff is acted on once, in the render it arrives in. `closeShellLayers` and `closeMap` are new functions
    // every render and `mapOpen` changes with the view, so listing them would only re-run this to be turned away by the
    // nonce; the nonce and the handoff are the trigger.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sheetHandoffNonce, locationSheetHandoff]);
}
