import { useEffect, useRef, useState } from 'react';

/**
 * Where focus goes when the sub-region section removes the control the reader was on.
 *
 * <ul>
 *   <li>Opening the inline picker removes Change or View: to the section's heading.</li>
 *   <li>Closing the picker, or finishing a first choice: to the button that opens it. One render later than the
 *       close, because Settings is still inert under the confirmation or the sheet in the render that closes it,
 *       and an inert button takes no focus.</li>
 *   <li>Leaving the phone sheet's confirmation: back to Save, or the sheet if Save cannot take it.</li>
 * </ul>
 *
 * @param {object} options
 * @param {boolean} options.pickerOpen a picker is on screen, inline or in the sheet
 * @param {boolean} options.sheetOpen the phone sheet is up
 * @param {boolean} options.confirming the save confirmation is up
 * @param {boolean} options.isMobile
 * @param {{current: boolean}} options.returnFocusRef set by whoever closed the picker and wants the focus back
 * @param {() => void} options.openPicker opens the picker
 */
export function useSubRegionFocus({ pickerOpen, sheetOpen, confirming, isMobile, returnFocusRef, openPicker }) {
  const openerRef = useRef(null);
  const headingRef = useRef(null);
  const saveRef = useRef(null);
  const toHeadingRef = useRef(false);
  const wasConfirmingRef = useRef(false);
  const [returns, setReturns] = useState(0);

  useEffect(() => {
    if (pickerOpen && toHeadingRef.current) {
      toHeadingRef.current = false;
      headingRef.current?.focus();
    }
    if (!pickerOpen && returnFocusRef.current) {
      returnFocusRef.current = false;
      setReturns((n) => n + 1);
    }
  }, [pickerOpen, returnFocusRef]);

  useEffect(() => {
    if (returns > 0) openerRef.current?.focus();
  }, [returns]);

  useEffect(() => {
    const left = wasConfirmingRef.current && !confirming;
    wasConfirmingRef.current = confirming;
    const save = saveRef.current;
    if (!left || !sheetOpen || !save) return;
    save.focus();
    if (document.activeElement !== save) save.closest('[role="dialog"]').focus();
  }, [confirming, sheetOpen]);

  /** The reader pressed Change or View. On a phone the sheet takes focus itself. */
  function open() {
    if (!isMobile) toHeadingRef.current = true;
    openPicker();
  }

  return { openerRef, headingRef, saveRef, open };
}
