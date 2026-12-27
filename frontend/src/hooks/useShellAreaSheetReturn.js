import { useEffect, useRef } from 'react';

/**
 * Where the area sheet's focus goes back to (`shell-app-split-plan.md` F5, F7): the flag a Find pick sets
 * (`useFindPicks`), spent here once the sheet has gone, and the chip that opened it (`ShellYourPlaces`).
 *
 * @param {object} input
 * @param {?object} input.areaSheet the area sheet's entry, or null
 * @param {{current: ?HTMLElement}} input.shellRef
 * @returns {{areaSheetFallback: function(): ?Element, areaFromFindRef: {current: boolean},
 *   areaOpenerRef: {current: ?HTMLElement}}} the sheet's focus-return address, read at close, and the two refs
 */
export default function useShellAreaSheetReturn({ areaSheet, shellRef }) {
  // True while the area sheet up was opened by a Find pick: its close returns focus to the Find button.
  const areaFromFindRef = useRef(false);
  // The chip that opened the area sheet, where a place opened from one of its rows returns focus on close.
  const areaOpenerRef = useRef(null);
  /**
   * The area sheet's focus-return address when it was opened from Find, whose pressed row went with Find: the Find
   * button. Otherwise null, so {@code useDialogFocus}'s own restore stands. Read at CLOSE time.
   */
  const areaSheetFallback = () => {
    const find = shellRef.current?.querySelector('[data-testid="window-first-search"]');
    return areaFromFindRef.current && find?.isConnected ? find : null;
  };
  // The area sheet's focus-return flag is spent once it is gone (the dialog's own restore has read it by then: a
  // child's cleanup runs before this effect).
  useEffect(() => {
    if (areaSheet == null) areaFromFindRef.current = false;
  }, [areaSheet, areaFromFindRef]);
  return { areaSheetFallback, areaFromFindRef, areaOpenerRef };
}
