import { useEffect } from 'react';

/** Forgets how a sheet was opened once it has gone, and returns focus to an Ask control. */
export default function useShellSheetReturn(input) {
  const {
    layers, areaFromFindRef, askSheetReturnRef, sheetTabReturnRef, sheetFromFindRef, askOpenerRef, view,
  } = input;
  const { areaSheet, sheetSpot } = layers;
  const { screenHeadingNode, screenFocusNode } = view;
  // The area sheet's focus-return flag is spent once it is gone (the dialog's own restore has read it by then: a
  // child's cleanup runs before this effect).
  useEffect(() => {
    if (areaSheet == null) areaFromFindRef.current = false;
  }, [areaSheet, areaFromFindRef]);
  useEffect(() => {
    if (sheetSpot != null) return;
    askSheetReturnRef.current = false;
    sheetTabReturnRef.current = false;
    sheetFromFindRef.current = false;
    const opener = askOpenerRef.current;
    if (!opener) return;
    askOpenerRef.current = null;
    const focused = document.activeElement;
    const nowhere = !focused || focused === document.body || focused === document.documentElement;
    // Send back only a reader left on nowhere, or where the dock's rescue parks focus under the sheet: the screen's
    // heading, or the map view's title when the view was already open as the opener was recorded (`overView`). A view
    // that opens as the sheet closes has just focused its title, and keeps it. Anywhere else is the reader's choice.
    const parked = focused === screenHeadingNode() || (opener.overView && focused === screenFocusNode());
    if ((nowhere || parked) && opener.node.isConnected && !opener.node.closest('[inert]')) {
      opener.node.focus({ preventScroll: true });
    }
  }, [sheetSpot, screenHeadingNode, screenFocusNode, askOpenerRef, askSheetReturnRef, sheetFromFindRef, sheetTabReturnRef]);
}
