import { useCallback, useRef } from 'react';

/** Whether these changes took `node` out, itself or with something around it. */
function tookOut(changes, node) {
  return changes.some((change) => [...change.removedNodes].some((removed) => removed.contains(node)));
}

/** The element `root`'s host sits in: the map's chrome or Ask's slot for the docked panel. */
const columnOf = (root) => root.parentNode?.parentNode;

/** The control in `root` that stands where `was` did: the same node, else the one with its test id, if only one has. */
function sameControl(root, was) {
  if (root.contains(was.node)) return was.node;
  const alike = was.testId ? root.querySelectorAll(`[data-testid="${was.testId}"]`) : [];
  return alike.length === 1 ? alike[0] : null;
}

/**
 * Keeps keyboard focus in a place card when the card's own change drops it: React takes the control out (Close becoming
 * "Back to Ask", another place's write-up), or the card moves to another column. Focus goes to the same control where
 * there still is one that can take it (the same node, or the only one with its id), else to the fallback, and only ever
 * from `<body>`: it is never taken from
 * anything that has it. A focus dropped by anything else, or a window that has no focus, is left as it is, and a card
 * that closes leaves focus to whoever closed it.
 *
 * <p>The record ends when focus moves outside the card, and at any press but one on the control that has focus (such a
 * press fires no new focus event).
 *
 * <p>It looks after the fact (a `MutationObserver`), so a component that hands focus on itself, in a layout effect,
 * has already done so.
 *
 * @param {{current: ?HTMLElement}} fallbackRef the control to give focus to when the one that had it is gone
 * @returns {{ref: function(HTMLElement): function(): void, rootRef: {current: ?HTMLElement}}} the ref to put on the
 *   card's root element, and that element for a caller that needs it
 */
export function useFocusKeptInside(fallbackRef) {
  const rootRef = useRef(null);
  const ref = useCallback((root) => {
    rootRef.current = root;
    let kept = null;
    const press = ({ target }) => {
      if (!kept?.node.contains(target)) kept = null;
    };
    const note = ({ target }) => {
      kept = root.contains(target)
        ? { node: target, testId: target.getAttribute('data-testid'), column: columnOf(root) }
        : null;
    };
    const rescue = (changes) => {
      const now = document.activeElement;
      if (!kept || (now && now !== document.body) || !document.hasFocus()) return;
      if (!tookOut(changes, kept.node) && kept.column === columnOf(root)) return;
      const again = sameControl(root, kept);
      again?.focus({ preventScroll: true });
      // A disabled control takes nothing: the fallback then.
      if (!again || document.activeElement !== again) fallbackRef.current?.focus({ preventScroll: true });
    };
    const observer = new MutationObserver(rescue);
    observer.observe(root, { childList: true, subtree: true });
    document.addEventListener('focusin', note, true);
    document.addEventListener('pointerdown', press, true);
    return () => {
      rootRef.current = null;
      observer.disconnect();
      document.removeEventListener('focusin', note, true);
      document.removeEventListener('pointerdown', press, true);
    };
  }, [fallbackRef]);
  return { ref, rootRef };
}
