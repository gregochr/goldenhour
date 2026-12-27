import { useLayoutEffect } from 'react';

/**
 * The page behind the Ask sheet, dead while it is open: {@code inert} on the app's own container (the
 * ancestor of the given node that sits directly under {@code <body>} — {@code #root} in production).
 * The sheet is portalled to a different child of {@code <body>}, so it is not covered; the banners
 * above the shell, the footer, the masthead and the screen all are (shell-app-split-plan.md W9b).
 *
 * <p>⚠️ <b>A layout effect, and an attribute set by hand, on purpose.</b> {@code useDialogFocus}
 * restores focus to the opener in a PASSIVE cleanup when the sheet closes, and a node inside an
 * {@code inert} subtree cannot take focus. This effect's cleanup runs earlier in the SAME commit, so
 * {@code inert} is already gone when the restore runs. The same attribute driven by a React state in
 * an ancestor would come off one commit later, after the restore had failed. The reverse is handled
 * too: setting it blurs the opener before the sheet reads it as its return address, which is why the
 * sheet takes {@code restoreFallback}. jsdom has no {@code inert}; tests assert the attribute.
 *
 * <p>Call it at its own slot: the order of the shell's layout effects is part of its behaviour.
 *
 * @param {boolean} active whether the page is to be inert
 * @param {{current: ?Element}} nodeRef a node inside the app's container; not a dependency, so a ref
 */
export default function useAppInertWhile(active, nodeRef) {
  useLayoutEffect(() => {
    if (!active) return undefined;
    let container = nodeRef.current;
    while (container?.parentElement && container.parentElement !== document.body) {
      container = container.parentElement;
    }
    // Never <body> or <html> themselves: a shell mounted straight into <body> has no container below it.
    if (!container || container === document.body || container === document.documentElement) {
      return undefined;
    }
    // Not ours to set, nor to clear, if something else already holds it.
    if (container.hasAttribute('inert')) return undefined;
    container.setAttribute('inert', '');
    return () => container.removeAttribute('inert');
    // The ref comes in from the caller and is stable for its life, which the lint cannot see.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);
}
