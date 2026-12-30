import { useContext, useLayoutEffect, useRef } from 'react';
import { CardMemoryContext } from '../context/CardMemoryContext.js';
import { describeControl, findControl } from '../utils/cardMemory.js';

/**
 * Remembers which control held focus when a card is taken away. Call it BEFORE any layout effect that removes the card's
 * DOM, so the focused node is still in the document.
 *
 * @param {function(): ?HTMLElement} rootOf the card's root element
 * @param {?*} locKey the selected place's key
 */
export function useKeepCardFocus(rootOf, locKey) {
  const memory = useContext(CardMemoryContext);
  const latest = useRef(null);
  useLayoutEffect(() => {
    latest.current = { rootOf, locKey };
  });
  useLayoutEffect(() => () => {
    const { rootOf: root, locKey: key } = latest.current;
    const focused = document.activeElement;
    if (focused && root()?.contains(focused)) memory.write(key, { focus: describeControl(focused) });
  }, [memory]);
}

/**
 * Puts focus on the same control of a card drawn in place of another, or on `fallbackRef`'s, so it is never left on the
 * page. Call it AFTER whatever puts the card's DOM in the document. Takes focus only from `<body>`.
 *
 * @param {function(): ?HTMLElement} rootOf the card's root element
 * @param {?*} locKey the selected place's key
 * @param {{current: ?HTMLElement}} fallbackRef the card's close button
 */
export function useRestoreCardFocus(rootOf, locKey, fallbackRef) {
  const memory = useContext(CardMemoryContext);
  const latest = useRef(null);
  useLayoutEffect(() => {
    latest.current = { rootOf, locKey, fallbackRef };
  });
  useLayoutEffect(() => {
    const { rootOf: root, locKey: key, fallbackRef: fallback } = latest.current;
    const kept = memory.read(key).focus;
    const element = root();
    if (!kept || !element) return;
    memory.write(key, { focus: null });
    if (document.activeElement && document.activeElement !== document.body) return;
    (findControl(element, kept) ?? fallback.current)?.focus({ preventScroll: true });
  }, [memory]);
}
