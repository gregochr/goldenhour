import { useCallback, useRef, useState } from 'react';
import { dragIntent } from '../utils/placeSheet.js';

/**
 * The phone place sheet's two views: whether the full one is showing, and the ways to change it (the grabber and "More
 * about this place" press it; a drag on the grabber or head pulls it). The choice survives a window step and resets for
 * a new place. Collapsing unmounts the rest, so focus inside it is moved to the grabber first.
 *
 * @param {?*} locKey the selected place's id or name
 * @returns {{expanded: boolean, setExpanded: function(boolean): void, toggle: function(): void,
 *            grabberRef: {current: ?HTMLElement}, restRef: {current: ?HTMLElement}, drag: object,
 *            swallowClick: function(): boolean}}
 */
export function useSheetExpansion(locKey) {
  const [expanded, setState] = useState(false);
  const [prevKey, setPrevKey] = useState(locKey);
  if (locKey !== prevKey) {
    setPrevKey(locKey);
    setState(false);
  }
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
      draggedRef.current = true;
      setExpanded(intent);
    },
    onPointerCancel: () => { startRef.current = null; },
  };

  /** True once after a drag: the click the browser fires for it must not also toggle. */
  const swallowClick = useCallback(() => {
    const was = draggedRef.current;
    draggedRef.current = false;
    return was;
  }, []);

  return {
    expanded, setExpanded, toggle, grabberRef, restRef, drag, swallowClick,
  };
}
