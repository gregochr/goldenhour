

/** Prototype: lifted from MapView by the shape codemod. */
export function buildOverlayClosers({ menusOut, selectedCard }) {
  const { bestBetOpenerRef, setBestBetKey, setOpenMapMenu, setOpenWarningId, warningOpenerRef } = menusOut;
  /**
   * Hands focus back to the button that opened a panel when the panel closes with focus inside it or lost to the page
   * (the Close button unmounts with the panel, which would drop focus to {@code <body>}); leaves it where it is when
   * the reader has moved on to something else (a menu chip pressed, the map itself). A button that is gone gets none.
   */
  function restoreFocusTo(opener) {
    const active = document.activeElement;
    const lost = !active || active === document.body || Boolean(active.closest?.('.wf-warning-region, .wf-bestbet-panel'));
    if (lost && opener?.isConnected) opener.focus({ preventScroll: true });
  }
  function closeWarning() {
    const opener = warningOpenerRef.current;
    setOpenWarningId(null);
    restoreFocusTo(opener);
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

  return { closeBestBet, closeWarning, toggleBestBet };
}