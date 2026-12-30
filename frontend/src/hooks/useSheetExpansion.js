import { useCallback, useContext, useLayoutEffect, useRef, useState } from 'react';
import { CardMemoryContext } from '../context/CardMemoryContext.js';
import { dragIntent } from '../utils/placeSheet.js';

/**
 * The phone place sheet's two views: whether the full one is showing, and the ways to change it (the grabber and "More
 * about this place" press it; a drag on the grabber or head pulls it). The choice survives a window step and resets for
 * a new place, and survives the card being swapped for the docked panel and back (`utils/cardMemory.js`). Collapsing
 * unmounts the rest, so focus inside it is moved to the grabber first.
 *
 * @param {?*} locKey the selected place's id or name
 * @returns {{expanded: boolean, setExpanded: function(boolean): void, toggle: function(): void,
 *            grabberRef: {current: ?HTMLElement}, restRef: {current: ?HTMLElement}, drag: object,
 *            swallowClick: function(object): boolean}}
 */
export function useSheetExpansion(locKey) {
  const memory = useContext(CardMemoryContext);
  const [expanded, setState] = useState(() => memory.read(locKey).expanded ?? false);
  const [prevKey, setPrevKey] = useState(locKey);
  if (locKey !== prevKey) {
    setPrevKey(locKey);
    setState(false);
  }
  useLayoutEffect(() => {
    memory.write(locKey, { expanded });
  }, [memory, locKey, expanded]);
  const grabberRef = useRef(null);
  const restRef = useRef(null);
  const startRef = useRef(null);
  const draggedRef = useRef(false);

  const setExpanded = useCallback((next) => {
    if (!next && restRef.current?.contains(document.activeElement)) grabberRef.current?.focus();
    setState(next);
  }, []);
  const toggle = useCallback(() => setExpanded(!expanded), [expanded, setExpanded]);

  const drag = {
    onPointerDown: (e) => {
      draggedRef.current = false;
      // The head holds buttons of its own (bookmark, close): a press on one is theirs.
      if (e.currentTarget !== grabberRef.current && e.target.closest?.('button, a')) return;
      startRef.current = e.clientY;
      e.currentTarget.setPointerCapture?.(e.pointerId);
    },
    onPointerUp: (e) => {
      const from = startRef.current;
      startRef.current = null;
      if (from == null) return;
      const intent = dragIntent(e.clientY - from);
      if (intent == null) return;
      // Only the grabber is itself a button that a drag's click would toggle; a head drag leaves no click to swallow.
      draggedRef.current = e.currentTarget === grabberRef.current;
      setExpanded(intent);
    },
    onPointerCancel: () => { startRef.current = null; },
  };

  /**
   * True once after a mouse drag on the grabber: the click the browser fires for it must not also toggle. A touch drag
   * fires no click, so the flag can outlive it: a keyboard press ({@code detail} 0) is never swallowed, and the next
   * pointer press clears the flag.
   */
  const swallowClick = useCallback((event) => {
    const was = draggedRef.current && event?.detail !== 0;
    draggedRef.current = false;
    return was;
  }, []);

  return {
    expanded, setExpanded, toggle, grabberRef, restRef, drag, swallowClick,
  };
}
