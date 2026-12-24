import { useEffect, useRef } from 'react';
import { bestBetArrival } from '../../utils/mapDoorPlans.js';

/** Prototype: lifted from MapView by the shape codemod. */
export function useBestBetArrival({
  droppedSelection, eventsOut, isMobile, mapPaneRef, props, scopeOut, selectedLocationName,
  setSelectedLocationName,
}) {
  const { activeMapEvent } = eventsOut;
  const { locations, planHandoff, windowCardsByKey } = props;
  const { markLateArrival } = scopeOut;
  const arrivalSpentNonce = useRef(null);
  /** The door nonce whose own window has been on screen, and the place the arrival opened until the reader touches the map. */
  const arrivalLandedNonce = useRef(null);
  const arrivalOpenName = useRef(null);
  /**
   * <b>Best bet on arrival</b> (Fell F5g, tablet and desktop only): a plain WINDOW door (a Glance card or a lane with no
   * place of its own) opens the window's served best place ({@code card.pick}) selected in the place panel. The same
   * state write as a chip press, so the view's Back layer and {@code #map/...} address follow it exactly as for any
   * selection (the route effect above publishes it; nothing is pushed). It moves no focus, ever: the door put focus
   * where it wants it.
   *
   * <p>Never over a door that names a place, a region, a spot set, a night, a warning, a topic or a lens (those arrive
   * with their own subject). A door naming none drops the last selection first (`doorDropsSelection`), so it never
   * lands under the previous place's card. Nothing is derived: no pick (Lite, an
   * away origin that scoped it out, a region-only pick under the neighbour guard) opens nothing. On a phone nothing opens
   * on arrival; the best place's sheet carries the same "Why it's the best bet" when the reader opens it.
   */
  useEffect(() => {
    if (planHandoff?.source !== 'plan' || arrivalSpentNonce.current === planHandoff.nonce) return;
    // A phone never opens the best bet on arrival, and a door that arrived there stays spent if the screen widens later.
    if (isMobile) {
      arrivalSpentNonce.current = planHandoff.nonce;
      return;
    }
    const dropped = droppedSelection.current;
    const stale = dropped?.nonce === planHandoff.nonce && dropped.name === selectedLocationName;
    const arrival = bestBetArrival({
      door: planHandoff, selectedName: stale ? null : selectedLocationName, activeMapEvent, windowCardsByKey, locations,
      wasLanded: arrivalLandedNonce.current === planHandoff.nonce,
    });
    if (arrival.landed) arrivalLandedNonce.current = planHandoff.nonce;
    if (arrival.wait) return;
    arrivalSpentNonce.current = planHandoff.nonce;
    if (arrival.name != null) {
      arrivalOpenName.current = { name: arrival.name, seen: false };
      markLateArrival(arrival.name);
      void (async () => { setSelectedLocationName(arrival.name); })();
    }
  }, [isMobile, planHandoff, selectedLocationName, activeMapEvent, windowCardsByKey, locations, markLateArrival]);
  // Until the reader touches the map, the arrival selection is not a layer of theirs: Escape closes the view, not it.
  useEffect(() => {
    const open = arrivalOpenName.current;
    if (open == null) return;
    // The write lands a render after the arrival: null before it is no verdict. After it, any other value is.
    if (selectedLocationName === open.name) open.seen = true;
    else if (selectedLocationName != null || open.seen) arrivalOpenName.current = null;
  }, [selectedLocationName]);
  useEffect(() => {
    const touched = (e) => {
      if (arrivalOpenName.current != null && mapPaneRef.current?.contains(e.target)
        && !(e.type === 'keydown' && e.key === 'Escape')) arrivalOpenName.current = null;
    };
    const events = ['pointerdown', 'keydown', 'focusin'];
    events.forEach((n) => document.addEventListener(n, touched, true));
    return () => events.forEach((n) => document.removeEventListener(n, touched, true));
  }, []);

  return { arrivalOpenName, arrivalSpentNonce };
}