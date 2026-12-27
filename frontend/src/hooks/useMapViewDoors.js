/** The two ways the map view's own header reaches into the pane (mapview-split-plan.md M4). */
import { useEffect, useRef } from 'react';

/**
 * The caller assigns {@code escapeCloseRef.current} and hands {@code stepControlRef} to the window control; both are
 * read at press time. {@code mapScreen} is the view's offer, null outside the view.
 *
 * @returns {{escapeCloseRef: {current: function}, stepControlRef: {current: ?function}}}
 */
export function useMapViewDoors(mapScreen) {
  // The Escape ladder is the caller's (it reads values derived after its early return); the view reaches it
  // through this ref, assigned there on every render.
  const escapeCloseRef = useRef(() => false);
  const publishEscape = mapScreen?.publishEscape;
  useEffect(() => {
    publishEscape?.(() => escapeCloseRef.current());
  }, [publishEscape]);
  // The window stepper for the arrow keys on the view's header: the window control's OWN step (it keeps this ref
  // pointed at it), so every guard it has (loading, either end, the older-day fetch) applies and none is re-derived.
  const stepControlRef = useRef(null);
  const publishStep = mapScreen?.publishStep;
  useEffect(() => {
    publishStep?.((delta) => stepControlRef.current?.(delta));
  }, [publishStep]);
  return { escapeCloseRef, stepControlRef };
}
