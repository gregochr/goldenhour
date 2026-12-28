import { useContext, useLayoutEffect, useRef, useState } from 'react';
import { CardMemoryContext } from '../context/CardMemoryContext.js';
import { useKeepCardFocus, useRestoreCardFocus } from './useCardFocus.js';
import { useAskPlaceSlot } from '../context/AskPlaceSlotContext.jsx';
import { useFocusKeptInside } from './useFocusKeptInside.js';

/** Whether focus is in Ask's body around the slot (not in the slot), which is about to be made inert. */
function isInAskBody(focused, stackNode) {
  return focused instanceof HTMLElement && stackNode.parentElement?.contains(focused) && !stackNode.contains(focused);
}

/**
 * Moves the host into `target` and puts back what the move cost: the write-up's scroll, and focus if the host held it
 * (an element loses focus when it is re-inserted). The scroll is `kept` when the scroller cannot say: the slot the host
 * was in may have left the document, or be hidden, before this runs, and such a scroller reads 0.
 *
 * @returns {boolean} whether the host held focus
 */
function moveHost(host, target, scroller, kept) {
  const focused = document.activeElement;
  const hadFocus = focused instanceof HTMLElement && host.contains(focused);
  const scrolled = scroller?.scrollTop || kept;
  if (host.parentNode !== target) target.appendChild(host);
  if (scroller) scroller.scrollTop = scrolled;
  if (hadFocus) focused.focus({ preventScroll: true });
  return hadFocus;
}

/**
 * Where the docked place panel's DOM lives: one host element, created once and MOVED between the map's chrome root and
 * Ask's slot, never re-created, so the write-up's scroll, focus and state survive Ask opening or closing under it
 * (map-place-panel-plan.md K5). It also makes Ask's body inert while the panel is over it (the dock's cover, read from
 * its place slot), and takes the host away with the panel.
 *
 * <p>Focus that the panel's own change drops is kept in the panel ({@code useFocusKeptInside}, which leaves an
 * unfocused window, and a focus dropped with no change of the card, as they are).
 *
 * <p>Its four layout effects run in this order: the scroll listener, the body back to its top for a new place, the
 * hosting, then (on unmount only) the host's removal.
 *
 * @param {object} input
 * @param {?object} input.map the Leaflet map
 * @param {?HTMLElement} input.stackNode Ask's place slot, or null to dock at the map's edge
 * @param {?*} input.locKey the selected place's key
 * @param {{current: ?HTMLElement}} input.closeRef the panel's focus survivor
 * @returns {{host: HTMLElement, chromeRoot: ?HTMLElement, scrollRef: {current: ?HTMLElement},
 *   backRef: {current: ?HTMLElement}, panelRef: Function}} the host to portal into, the map's chrome root, and the refs
 *   for the panel's scroller, "Back to Ask" and the panel itself
 */
export function usePlacePanelHost({
  map, stackNode, locKey, closeRef,
}) {
  const cover = useAskPlaceSlot()?.cover ?? null;
  const stacked = stackNode != null;
  const scrollRef = useRef(null);
  const backRef = useRef(null);
  const [host] = useState(() => {
    const el = document.createElement('div');
    el.className = 'wf-place-host';
    return el;
  });

  const { ref: panelRef } = useFocusKeptInside(closeRef);

  // Where the write-up was last scrolled to, for a move that happens after the scroller can no longer say.
  const scrolledRef = useRef(0);
  const memory = useContext(CardMemoryContext);
  const keyRef = useRef(locKey);
  useLayoutEffect(() => {
    keyRef.current = locKey;
  }, [locKey]);
  useLayoutEffect(() => {
    const note = ({ target }) => {
      if (target !== scrollRef.current) return;
      scrolledRef.current = target.scrollTop;
      memory.write(keyRef.current, { scroll: target.scrollTop });
    };
    host.addEventListener('scroll', note, true);
    return () => host.removeEventListener('scroll', note, true);
  }, [host, memory]);

  // The body shows the new place from its top, not wherever the last one was scrolled to. A panel drawn in place of the
  // sheet for the same place opens where that one was.
  const shownRef = useRef(null);
  useLayoutEffect(() => {
    if (shownRef.current?.key === locKey) return;
    const top = shownRef.current === null ? memory.read(locKey).scroll ?? 0 : 0;
    shownRef.current = { key: locKey };
    scrolledRef.current = top;
    if (scrollRef.current) scrollRef.current.scrollTop = top;
  }, [memory, locKey]);
  // Declared before the effect that removes the host, so the focused control is still in the document.
  useKeepCardFocus(() => host, locKey);

  const chromeRoot = map?.getContainer?.()?.parentElement ?? null;
  const target = stackNode ?? chromeRoot;
  // Hosting. In this order: note whether focus is in the Ask body about to be made inert, move the DOM, then move focus
  // INTO the panel if it was, then cover Ask.
  useLayoutEffect(() => {
    if (!target) return undefined;
    const askHadFocus = stacked && isInAskBody(document.activeElement, stackNode);
    const keptFocus = moveHost(host, target, scrollRef.current, scrolledRef.current);
    if (!keptFocus && askHadFocus) (backRef.current ?? scrollRef.current)?.focus({ preventScroll: true });
    if (stacked) cover?.set(true);
    return () => {
      if (stacked) cover?.set(false);
    };
  }, [target, stacked, stackNode, host, cover]);
  useRestoreCardFocus(() => host, locKey, closeRef);
  useLayoutEffect(() => () => host.remove(), [host]);

  return {
    host, chromeRoot, scrollRef, backRef, panelRef,
  };
}
