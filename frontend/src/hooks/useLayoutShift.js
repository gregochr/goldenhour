import { useEffect, useRef, useState } from 'react';
import { createCardMemory } from '../utils/cardMemory.js';
import { useMediaQuery } from './useMediaQuery.js';
import { BOOK_QUERY } from '../utils/phoneLayout.js';

/** The menus that belong to one layout: left open across a change of it they are unseen, and swallow an Escape. */
const LAYOUT_MENUS = new Set(['peek:win', 'peek:tide', 'peek:lay', 'peek:ask', 'pulldown', 'window']);

/**
 * What the map does about the window changing shape (a folding phone opened or closed, a rotation): releases the menus of
 * the layout being left, keeps the place card's memory while a place is selected, and says whether the window is the book.
 *
 * @param {object} args
 * @param {boolean} args.isMobile the phone layout
 * @param {?string} args.selectedLocationName the selected place
 * @param {function(function): void} args.setOpenMapMenu the menu switch's setter
 * @param {{current: ?HTMLElement}} args.mapPaneRef the map pane, where focus goes when the control that had it is gone
 * @returns {{cardMemory: object, book: boolean}}
 */
export function useLayoutShift({
  isMobile, selectedLocationName, setOpenMapMenu, mapPaneRef,
}) {
  const [cardMemory] = useState(createCardMemory);
  const book = useMediaQuery(BOOK_QUERY);
  // The last control of the map view (its own sheets are portalled out of it) to hold focus: a change of layout may take it away with no card to answer for it.
  const focused = useRef(null);
  useEffect(() => {
    const note = ({ target }) => {
      focused.current = target.closest?.('.wf-map-screen, [data-testid="bottom-sheet-root"]') ? target : null;
    };
    document.addEventListener('focusin', note, true);
    return () => document.removeEventListener('focusin', note, true);
  }, []);
  const wasMobile = useRef(isMobile);
  useEffect(() => {
    if (wasMobile.current === isMobile) return undefined;
    wasMobile.current = isMobile;
    setOpenMapMenu((current) => (LAYOUT_MENUS.has(current) ? null : current));
    // After the menus have gone and the other layout has drawn.
    const frame = requestAnimationFrame(() => {
      const lost = focused.current && !focused.current.isConnected;
      if (lost && (!document.activeElement || document.activeElement === document.body)) {
        mapPaneRef.current?.focus({ preventScroll: true });
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [isMobile, setOpenMapMenu, mapPaneRef]);
  useEffect(() => {
    if (selectedLocationName == null) cardMemory.clear();
  }, [selectedLocationName, cardMemory]);
  return { cardMemory, book };
}
