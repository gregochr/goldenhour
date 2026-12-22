import { useEffect, useLayoutEffect, useRef } from 'react';
import { foreignDialogOpen } from '../utils/shellForeignDialog.js';

/** The popover and the trigger that opens it: a press or focus there is not leaving the upsell. */
const isUpsellDoor = (target, rootRef, triggerRef) => (
  rootRef.current?.contains(target) || triggerRef.current?.contains(target)
);

/**
 * The Ask upsell's behaviour (shell-app-split-plan.md W9a): the render-phase release, the two document listeners
 * that close it and the focus repair. The state itself stays in the shell, because {@code closeShellLayers} clears
 * it, so the hook takes the value and the setter. The handlers that open and close it stay in the shell too.
 *
 * @param {object} options
 * @param {?string} options.askUpsellFor the entry kind that opened the upsell, or null
 * @param {function} options.setAskUpsellFor its state setter
 * @param {boolean} options.askUpsellOpen whether it is open this render
 * @param {?string} options.askEntryKind the entry it would hang from now
 * @param {boolean} options.askLocked
 * @param {boolean} options.askBlocked the control is really disabled
 * @param {boolean} options.askDialogOpen a shell dialog or settings stands
 * @param {{current: ?Element}} options.shellRef the shell's root
 * @param {{current: ?Element}} options.askUpsellRootRef the popover's root
 * @param {{current: ?Element}} options.askTriggerRef the Ask bar or field on screen
 * @param {function(): ?Element} options.screenFocusNode the screen's own focus target
 */
export default function useAskUpsell({
  askUpsellFor, setAskUpsellFor, askUpsellOpen, askEntryKind, askLocked, askBlocked, askDialogOpen, shellRef,
  askUpsellRootRef, askTriggerRef, screenFocusNode,
}) {
  // Let go during render, so no commit holds a state that is not open (the cases: `isAskUpsellOpen`'s doc).
  if (askUpsellFor !== null && !askUpsellOpen) setAskUpsellFor(null);
  // An outside press closes the upsell. A `document` listener in the CAPTURE phase so nothing on the page
  // (Leaflet stops some of its own pointer events) can hide the press; it swallows nothing, so a Plan card
  // still opens its popup on the same click. ⚠️ Not `useOutsideDismiss`: that ignores presses inside the map
  // frame, and a press on the map must close this popover, which belongs to the masthead and not the map.
  // It stands down over a dialog this shell does not own (the postcode prompt, the four-day sheet), where a
  // press would otherwise close the upsell invisibly behind it. The trigger's own press toggles, so it is
  // excluded here.
  useEffect(() => {
    if (!askUpsellOpen) return undefined;
    const onPointerDown = (event) => {
      if (foreignDialogOpen(shellRef.current)) return;
      const target = event.target;
      if (isUpsellDoor(target, askUpsellRootRef, askTriggerRef)) return;
      setAskUpsellFor(null);
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => document.removeEventListener('pointerdown', onPointerDown, true);
    // The setter and the refs come in from the shell and are stable for its life, which the lint cannot see.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [askUpsellOpen]);
  // Focus leaving through the TRIGGER (Shift+Tab from the heading lands on it, the popover stays open, and a
  // second Shift+Tab goes on into the tab list or the page) never fires the popover's own `onBlur`, which only
  // sees blurs inside the popover. So, while open, any focus arriving outside both the popover and the trigger
  // closes it WITHOUT moving focus. Focus events with a null target are not focus arriving anywhere.
  useEffect(() => {
    if (!askUpsellOpen) return undefined;
    const onFocusIn = (event) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (isUpsellDoor(target, askUpsellRootRef, askTriggerRef)) return;
      setAskUpsellFor(null);
    };
    document.addEventListener('focusin', onFocusIn);
    return () => document.removeEventListener('focusin', onFocusIn);
    // As above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [askUpsellOpen]);
  // A swap strands focus: the trigger (or the popover that held it) unmounts when the entry changes kind
  // or the lock goes, and focus cannot be moved during the render that lets the state go. So, once the
  // upsell has been dropped for THAT reason (not by a close, which put focus back itself, and not by a
  // dialog opening, which owns focus now) and focus is on <body> or detached, send it to the new trigger,
  // else to the tab in force.
  const askUpsellWasOpenFor = useRef(null);
  useLayoutEffect(() => {
    const was = askUpsellWasOpenFor.current;
    askUpsellWasOpenFor.current = askUpsellOpen ? askUpsellFor : null;
    if (was === null || askUpsellOpen) return;
    // A plain close put focus back itself, and a dialog opening owns it now. A block that is NOT a dialog (the
    // backend going down disables the trigger) has no owner, so it falls through to the repair.
    const blockedWithoutDialog = askBlocked && !askDialogOpen;
    if (was === askEntryKind && askLocked && !blockedWithoutDialog) return;
    const active = document.activeElement;
    if (active && active !== document.body && active.isConnected) return;
    const trigger = askTriggerRef.current;
    const target = trigger?.isConnected && !trigger.disabled ? trigger : screenFocusNode();
    target?.focus({ preventScroll: true });
    // As above: `askTriggerRef` is the shell's own ref.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [askUpsellOpen, askUpsellFor, askEntryKind, askLocked, askBlocked, askDialogOpen, screenFocusNode]);
}
