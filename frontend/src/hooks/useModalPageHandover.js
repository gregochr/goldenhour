import { useLayoutEffect } from 'react';

/** Anything a keyboard can land on, for the hand-back when the prompt closes. */
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), '
  + 'select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * A modal page portalled to {@code <body>} over the mounted app (the first-run prompts): while it is up the app is
 * {@code inert} and focus is in the dialog; on close focus goes back to the control that held it, or else to the app's
 * first focusable, never to {@code <body>}.
 *
 * <p><b>The {@code inert} walk starts from a ref OUTSIDE the portal</b>, a node in the app's own subtree; it climbs to
 * the child of {@code <body>} that holds the app. A layout effect with a hand-set attribute, for the reason
 * {@code useAppInertWhile} gives. jsdom has no {@code inert}; tests assert the attribute.
 *
 * @param {{current: ?Element}} anchorRef a node inside the app's container
 * @param {{current: ?HTMLElement}} dialogRef the dialog to focus on mount
 */
export default function useModalPageHandover(anchorRef, dialogRef) {
  useLayoutEffect(() => {
    const opener = document.activeElement;
    let container = anchorRef.current;
    while (container?.parentElement && container.parentElement !== document.body) {
      container = container.parentElement;
    }
    // Never <body> or <html> themselves: an app mounted straight into <body> has no container below.
    const usable = container && container !== document.body && container !== document.documentElement;
    // Not ours to set, nor to clear, if something else already holds it.
    const owned = Boolean(usable) && !container.hasAttribute('inert');
    if (owned) container.setAttribute('inert', '');
    dialogRef.current?.focus();
    return () => {
      if (owned) container.removeAttribute('inert');
      // Never into a container something ELSE holds inert: focus() there is a silent no-op.
      if (usable && container.isConnected && !container.hasAttribute('inert')) {
        const target = opener && opener !== document.body && opener.isConnected
          && container.contains(opener) ? opener : container.querySelector(FOCUSABLE);
        target?.focus({ preventScroll: true });
      }
    };
    // Mount and unmount only; both refs are stable for the caller's life.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}
