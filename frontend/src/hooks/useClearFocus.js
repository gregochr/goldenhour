import { useCallback, useEffect, useRef } from 'react';

/** What can take focus in the panel; a disabled control cannot. */
const FIRST_CONTROL = 'button:not(:disabled), input:not(:disabled), [tabindex]:not([tabindex="-1"])';

/**
 * The Filters popover's two "Clear" controls, and where each leaves the keyboard. Both unmount the control that was
 * pressed, so focus is handed to the panel's first control, or to the chip when the panel is gone: never to `<body>`
 * and never away from the open panel.
 *
 * @param {object} args
 * @param {{current: ?Element}} args.panelRef the panel, whose first control takes the focus
 * @param {{current: ?Element}} args.chipRef the chip, the fallback once the panel is gone
 * @param {?{onClear: function}} args.doorLens the Plan door's standing narrowing, or null
 * @param {boolean} args.showClear whether "Clear all" is drawn
 * @param {function} args.onClearAll what "Clear all" calls
 * @returns {{clearDoorLens: function, clearAll: function}} the two presses. Each arms its hand-off BEFORE calling,
 *        because the callback may re-render the panel before it returns
 */
export function useClearFocus({
  panelRef, chipRef, doorLens, showClear, onClearAll,
}) {
  const focusFirstControl = useCallback(() => {
    const first = panelRef.current?.querySelector(FIRST_CONTROL);
    (first ?? chipRef.current)?.focus({ preventScroll: true });
  }, [panelRef, chipRef]);

  const doorClearedRef = useRef(false);
  const hasDoorLens = Boolean(doorLens);
  useEffect(() => {
    if (hasDoorLens || !doorClearedRef.current) return;
    doorClearedRef.current = false;
    focusFirstControl();
  }, [hasDoorLens, focusFirstControl]);

  // "Clear all" goes once nothing is active. Only a focus actually lost is moved: were the button to stay (something
  // still active), a later toggle turning it off must keep the focus the reader has by then.
  const allClearedRef = useRef(false);
  useEffect(() => {
    if (showClear || !allClearedRef.current) return;
    allClearedRef.current = false;
    if (document.activeElement === document.body) focusFirstControl();
  }, [showClear, focusFirstControl]);

  const clearDoorLens = () => { doorClearedRef.current = true; doorLens.onClear(); };
  const clearAll = () => { allClearedRef.current = true; onClearAll(); };
  return { clearDoorLens, clearAll };
}
