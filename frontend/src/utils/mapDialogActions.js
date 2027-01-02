/**
 * The map's warning, Best bet and drilldown layers: what closes and opens each, and where focus goes then. A plain
 * function, not a hook: `MapView` calls it below its early return. Everything it hands back is new on every render, as
 * these were inside the component, so each reads that render's values.
 */
export function buildDialogActions({
  warningOpenerRef, bestBetOpenerRef, setOpenWarningId, setBestBetKey, setOpenMapMenu, selectedCard, setPanelRegion,
  setPanelReturnTo, winPillRef,
}) {
  /**
   * Hands focus back to the button that opened a panel when the panel closes with focus inside it or lost to the page
   * (the Close button unmounts with the panel, which would drop focus to {@code <body>}); leaves it where it is when
   * the reader has moved on to something else (a menu chip pressed, the map itself). A button that is gone gets none.
   */
  function restoreFocusTo(opener) {
    const active = document.activeElement;
    const lost = !active || active === document.body
      || Boolean(active.closest?.('.wf-bestbet-panel'));
    if (lost && opener?.isConnected) opener.focus({ preventScroll: true });
  }

  /**
   * The chip that opened a warning's popover, found by its id again when it was remounted (the phone breakpoint).
   */
  function warningChip(opener) {
    if (!opener || opener.isConnected) return opener;
    return [...document.querySelectorAll('[data-warning-chip]')]
      .find((chip) => chip.dataset.warningChip === opener.dataset.warningChip) ?? null;
  }

  function closeWarning() {
    const chip = warningChip(warningOpenerRef.current);
    const active = document.activeElement;
    setOpenWarningId(null);
    // Focus returns to the chip from nowhere, the pane, the map (which takes focus on any press) or the popover itself,
    // never from another control the tap focused.
    if (!active || active === document.body
      || active.matches('.wf-map-tab, .leaflet-container') || active.closest('.wf-warning-region')) {
      chip?.focus({ preventScroll: true });
    }
  }

  function closeBestBet() {
    const opener = bestBetOpenerRef.current;
    setBestBetKey(null);
    restoreFocusTo(opener);
  }

  function toggleBestBet(opener) {
    if (!selectedCard) return;
    setOpenMapMenu(null);
    setOpenWarningId(null);
    bestBetOpenerRef.current = opener ?? null;
    setBestBetKey((cur) => (cur === selectedCard.key ? null : selectedCard.key));
  }

  /**
   * Opening the drilldown, at its FIRST level (map-landing-plan.md §3 L5, L6).
   *
   * <p>⚠️ <b>A function rather than an inline arrow, because it is a two-part invariant and a
   * future entry point must not be able to do half of it.</b> The design has the drilldown "entered
   * three ways" (the pill menu footer row, the landing card it has since lost, a pick chip); only the
   * first is built, and a later entry point is the reason this is named. `panelRegion` deliberately survives a close —
   * chasing every `setOpenMapMenu(null)` caller is how one gets missed — so it is the OPEN that has
   * to reset the level, and every route in must come through here.
   *
   * <p>It is also the sole writer of `'window-panel'`, which is what makes the stale name
   * unobservable and what lets `onClose`/`onZoomToRegion` leave the level alone (see their own
   * note at the mount).
   */
  function openDrilldown() {
    setPanelRegion(null);
    setPanelReturnTo(null);
    setOpenMapMenu('window-panel');
  }

  /**
   * Closing the whole drilldown, from either level's ✕.
   *
   * <p>⚠️ Focus back to the pill, because the ✕ is inside the panel it unmounts — without it focus
   * falls to {@code <body>}, where the pane's key handler never fires and the next Tab restarts at
   * the top of the document. The same reason `WindowControl`'s own two rows carry it.
   */
  function closeDrilldown() {
    winPillRef.current?.focus();
    setPanelRegion(null);
    setOpenMapMenu(null);
  }

  return {
    closeWarning, closeBestBet, toggleBestBet, openDrilldown, closeDrilldown,
  };
}
