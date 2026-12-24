

/** Prototype: lifted from MapView by the shape codemod. */
export function buildMapPresses({ dialogsOut, jumpResetScope, menusOut, props, scopeOut, spotsOut }) {
  const { bumpHeatFit, setHeatArea, setJumpFitOverride } = scopeOut;
  const { saveTideMode, tideLocked } = props;
  const { setOpenMapMenu } = menusOut;
  const { setPanelRegion, setPanelReturnTo, winPillRef } = dialogsOut;
  const { setTideModeSaveFailed } = spotsOut;
  /**
   * The Regions list's own way back (`RegionsJump`'s `onReset`) — clears a standing jump and refits
   * to {@link jumpResetArea}, the exact inverse of {@link jumpToRegion} above.
   *
   * <p><b>Not {@code resetToMyArea}</b>, though that is what `⌂` and the scope segment call. A
   * reader who had deliberately chosen Everywhere BEFORE jumping must not be snapped to My area by
   * a press that asked to undo one region's framing — that is a scope decision they made and this
   * control never carried. Where the jump DID flip scope ({@code restoreArea}, set above),
   * restoring it is the rest of the same undo rather than a second choice.
   *
   * <p>⚠️ {@code setHeatArea} therefore runs on every press but is a **no-op wherever the jump
   * changed nothing** — {@code jumpResetScope} falls through to the current {@code heatArea} in
   * that case. It reads that value and never {@code jumpResetArea}; see the pair's own doc for why
   * writing scope through the LABEL's gate is a regression rather than a simplification.
   *
   * <p>⚠️ The nonce bump is belt-and-braces, and saying otherwise would be wrong: clearing the
   * override already changes `heatBounds` from the region's box to the `heatArea`-derived one, and
   * `HeatBoundsController` keys on `${nonce}|${JSON.stringify(bounds)}`, so the BOUNDS half re-arms
   * it on every path a test can reach. What the bump covers is the pair no test constructs — a
   * `jumpFitSeq` that happens to equal `heatFitNonce` while the region's padded box deep-equals the
   * fallback box — and it keeps this function's shape identical to `resetToMyArea`'s, which is the
   * more useful property.
   */
  function clearRegionJump() {
    setJumpFitOverride(null);
    setHeatArea(jumpResetScope);
    bumpHeatFit();
    setOpenMapMenu(null);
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

  /**
   * The Layers Tide segment's press handler (map-mobile-sheet-plan.md §3 M5 task 4) — the segment
   * moves at once (`saveTideMode` sets `mapTideMode` synchronously before its own save resolves,
   * `useReaderSettings.js`'s own doc), and this only has to react to the OUTCOME: clear a standing
   * failure message on a save that succeeds or is itself superseded/ended by a newer press, or show
   * one when this reader's own choice comes back `'failed'` (the hook has already reverted the
   * shown/stored mode to its last-persisted baseline by the time the promise settles).
   */
  function handleTideModePress(mode) {
    // A locked (LITE) reader never writes the tide mode: the segment is disabled, and this is the belt.
    if (!saveTideMode || tideLocked) return;
    // Clear a standing failure message the instant a fresh press is made — a reader retrying should
    // not keep reading the previous attempt's outcome while this one is still in flight.
    setTideModeSaveFailed(false);
    saveTideMode(mode).then((outcome) => {
      setTideModeSaveFailed(outcome === 'failed');
    });
  }

  return { clearRegionJump, closeDrilldown, handleTideModePress, openDrilldown };
}