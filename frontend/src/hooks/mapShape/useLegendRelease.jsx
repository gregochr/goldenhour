import { useEffect } from 'react';

/** Prototype: lifted from MapView by the shape codemod. */
export function useLegendRelease({ mapPaneRef, marksOut, menusOut }) {
  const { legendMounted } = marksOut;
  const { openMapMenu, setOpenMapMenu } = menusOut;
  useEffect(() => {
    if (openMapMenu !== 'legend' || legendMounted) return;
    // The panel that held the open menu is gone, and with it the focus (to <body>, where the pane's
    // Escape rule cannot hear): park focus on the pane, then close the menu so it does not reopen
    // on a later mount.
    const active = document.activeElement;
    if (!active || active === document.body) mapPaneRef.current?.focus({ preventScroll: true });
    // A one-shot reconciliation of a menu with the panel that vanished under it; it ends the
    // condition that fired it, so it cannot cascade.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setOpenMapMenu(null);
  }, [openMapMenu, legendMounted]);
}