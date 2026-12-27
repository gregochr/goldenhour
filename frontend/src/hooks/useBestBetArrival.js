import { useEffect, useRef } from 'react';
import { bestBetArrival } from '../utils/mapDoorPlans.js';

/** A key held to change what another does: alone, it is not the reader doing anything. */
const MODIFIERS = new Set(['Shift', 'Control', 'Alt', 'Meta']);

/** Whether the reader's focus is in a text box outside the map: Ask's, asked while the map's code was still loading. */
function typingOutside(pane) {
  const focused = document.activeElement;
  return Boolean(focused?.matches('input, textarea, [contenteditable]')) && !pane?.contains(focused);
}

/**
 * <b>Best bet on arrival</b> (Fell F5g, tablet and desktop only): a plain WINDOW door (a Glance card or a lane with no
 * place of its own) opens the window's served best place ({@code card.pick}) selected in the place panel. The same
 * state write as a chip press, so the view's Back layer and {@code #map/...} address follow it exactly as for any
 * selection (`useMapHeader`'s route effect publishes it; nothing is pushed). It moves no focus, ever: the door put focus
 * where it wants it.
 *
 * <p>Never over a door that names a place, a region, a spot set, a night, a warning, a topic or a lens (those arrive
 * with their own subject). A door naming none drops the last selection first (`doorDropsSelection`), so it never
 * lands under the previous place's card. Nothing is derived: no pick (Lite, an
 * away origin that scoped it out, a region-only pick under the neighbour guard) opens nothing. On a phone nothing opens
 * on arrival; the best place's sheet carries the same "Why it's the best bet" when the reader opens it.
 *
 * <p>One chance per door: spent once the best bet opened, or the door named a place of its own, or the reader chose
 * something first, or was already typing in a box outside the map when it first drew. A best bet still waiting for its
 * card is also spent by any press or key, or a wheel over the map: it would land late, over whatever the reader opened
 * meanwhile (Ask's answer, a menu) and take focus from it. Called in `MapView` below the camera's hook, so
 * `markLateArrival`'s mark is read by a camera whose own effects have already run (mapview-split-plan.md, order
 * hazards).
 *
 * @param {object} args the door, the phone flag, what the door landing dropped, the selection and its setter, the
 *     window on screen and its cards, the roster, the camera's late-arrival mark and the map pane
 * @returns {{arrivalSpentNonceRef: {current: ?number}, arrivalOpenNameRef: {current: ?object}}} the last door whose
 *     chance is spent (read by the place placement), and the place the arrival opened until the reader touches the map
 *     (read by the Escape ladder)
 */
export function useBestBetArrival({
  isMobile, planHandoff, droppedSelectionRef, selectedLocationName, setSelectedLocationName, activeMapEvent,
  windowCardsByKey, locations, markLateArrival, mapPaneRef,
}) {
  const arrivalSpentNonceRef = useRef(null);
  /** The door nonce whose own window has been on screen, and the place the arrival opened until the reader touches the map. */
  const arrivalLandedNonceRef = useRef(null);
  const arrivalOpenNameRef = useRef(null);
  /** The door whose best bet is still waiting for its window or card. */
  const waitingNonceRef = useRef(null);
  useEffect(() => {
    if (planHandoff?.source !== 'plan' || arrivalSpentNonceRef.current === planHandoff.nonce) return;
    // A phone never opens the best bet on arrival, and a door that arrived there stays spent if the screen widens later.
    // Nor does a reader who is typing elsewhere get it: opening would take their focus.
    if (isMobile || typingOutside(mapPaneRef.current)) {
      arrivalSpentNonceRef.current = planHandoff.nonce;
      return;
    }
    const dropped = droppedSelectionRef.current;
    const stale = dropped?.nonce === planHandoff.nonce && dropped.name === selectedLocationName;
    // Once the drop has landed, the same name is the reader's own pick again, not the old selection.
    if (!stale) droppedSelectionRef.current = null;
    const arrival = bestBetArrival({
      door: planHandoff, selectedName: stale ? null : selectedLocationName, activeMapEvent, windowCardsByKey, locations,
      wasLanded: arrivalLandedNonceRef.current === planHandoff.nonce,
    });
    if (arrival.landed) arrivalLandedNonceRef.current = planHandoff.nonce;
    waitingNonceRef.current = arrival.wait ? planHandoff.nonce : null;
    if (arrival.wait) return;
    arrivalSpentNonceRef.current = planHandoff.nonce;
    if (arrival.name != null) {
      arrivalOpenNameRef.current = { name: arrival.name, seen: false };
      markLateArrival(arrival.name);
      void (async () => { setSelectedLocationName(arrival.name); })();
    }
  }, [
    isMobile, planHandoff, selectedLocationName, activeMapEvent, windowCardsByKey, locations, markLateArrival,
    droppedSelectionRef, setSelectedLocationName, mapPaneRef,
  ]);
  // Until the reader touches the map, the arrival selection is not a layer of theirs: Escape closes the view, not it.
  useEffect(() => {
    const open = arrivalOpenNameRef.current;
    if (open == null) return;
    // The write lands a render after the arrival: null before it is no verdict. After it, any other value is.
    if (selectedLocationName === open.name) open.seen = true;
    else if (selectedLocationName != null || open.seen) arrivalOpenNameRef.current = null;
  }, [selectedLocationName]);
  useEffect(() => {
    // A best bet still waiting is spent from anywhere on the page: Ask's dock is beside the map, not in it.
    const spendWaiting = () => {
      if (waitingNonceRef.current == null) return;
      arrivalSpentNonceRef.current = waitingNonceRef.current;
      waitingNonceRef.current = null;
    };
    const touched = (e) => {
      const inPane = Boolean(mapPaneRef.current?.contains(e.target));
      // A wheel elsewhere is the page being scrolled, not the reader doing something with the map or beside it.
      if (MODIFIERS.has(e.key) || (e.type === 'wheel' && !inPane)) return;
      // A door and the page move focus by themselves: only the reader's own press, key or wheel spends.
      if (e.type !== 'focusin') spendWaiting();
      if (inPane && !(e.type === 'keydown' && e.key === 'Escape')) arrivalOpenNameRef.current = null;
    };
    const events = ['pointerdown', 'keydown', 'focusin', 'wheel'];
    events.forEach((n) => document.addEventListener(n, touched, true));
    return () => events.forEach((n) => document.removeEventListener(n, touched, true));
  }, [mapPaneRef]);
  return { arrivalSpentNonceRef, arrivalOpenNameRef };
}
