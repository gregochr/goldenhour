import { useEffect } from 'react';

/**
 * The area sheet's focus return in `WindowFirstShell` (`shell-app-split-plan.md` F5). The flag it reads is set by a
 * Find pick (`useFindPicks`) and spent here once the sheet has gone.
 *
 * @param {object} input
 * @param {?object} input.areaSheet the area sheet's entry, or null
 * @param {{current: boolean}} input.areaFromFindRef whether the sheet up was opened by a Find pick
 * @param {{current: ?HTMLElement}} input.shellRef
 * @returns {function(): ?Element} the sheet's focus-return address, read at close
 */
export default function useShellAreaSheetReturn({ areaSheet, areaFromFindRef, shellRef }) {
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
  return areaSheetFallback;
}
