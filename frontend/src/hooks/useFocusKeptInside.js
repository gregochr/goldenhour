import { useCallback, useRef } from 'react';

/** The control in `root` that stands where `was` did: the same node, else the one with its test id. */
function sameControl(root, was) {
  if (root.contains(was.node)) return was.node;
  return was.testId ? root.querySelector(`[data-testid="${was.testId}"]`) : null;
}

/**
 * Keeps keyboard focus in a place card when the control holding it goes with nobody pressing elsewhere: React takes it
 * out of the page (Close becoming "Back to Ask", another place's write-up, the column the card sat in being removed).
 * Focus goes to the same control where there still is one, else to the fallback, and only ever from `<body>`: it is
 * never taken from anything that has it. The record ends when focus moves outside the card and at any press, so a
 * reader who has moved on is left alone.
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
    const forget = () => { kept = null; };
    const note = ({ target }) => {
      kept = root.contains(target) ? { node: target, testId: target.getAttribute('data-testid') } : null;
    };
    const rescue = () => {
      const now = document.activeElement;
      if (!kept || (now && now !== document.body)) return;
      (sameControl(root, kept) ?? fallbackRef.current)?.focus({ preventScroll: true });
    };
    const observer = new MutationObserver(rescue);
    observer.observe(root, { childList: true, subtree: true });
    document.addEventListener('focusin', note, true);
    document.addEventListener('pointerdown', forget, true);
    return () => {
      rootRef.current = null;
      observer.disconnect();
      document.removeEventListener('focusin', note, true);
      document.removeEventListener('pointerdown', forget, true);
    };
  }, [fallbackRef]);
  return { ref, rootRef };
}
