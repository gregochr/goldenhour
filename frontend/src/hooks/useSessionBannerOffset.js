import { useRef, useLayoutEffect } from 'react';

/**
 * The session notice's slot, and the offset the map view starts below it.
 *
 * <p>While the map view is open the slot is fixed over the page (so the notice stays usable), which would cover the
 * view's header; the view starts below it instead, through one custom property on the root
 * (`--wf-session-banner-h`, read by `.wf-map-screen`'s `top`), kept equal to the slot's measured height. The
 * property is written once on open, follows the slot through a {@code ResizeObserver} where the browser has one, and
 * is removed on close. This is {@code App}'s only layout effect, and the first effect {@code App} declares itself.
 *
 * @param {boolean} mapViewOpen whether the map view is open (from {@code useShellBridge})
 * @returns {{current: ?HTMLElement}} the ref to put on the session notice's slot element
 */
export function useSessionBannerOffset(mapViewOpen) {
  const sessionSlotRef = useRef(null);
  useLayoutEffect(() => {
    const slot = sessionSlotRef.current;
    if (!mapViewOpen || !slot) return undefined;
    const root = document.documentElement;
    const apply = () => root.style.setProperty('--wf-session-banner-h', `${slot.offsetHeight}px`);
    apply();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(apply);
    observer?.observe(slot);
    return () => {
      observer?.disconnect();
      root.style.removeProperty('--wf-session-banner-h');
    };
  }, [mapViewOpen]);
  return sessionSlotRef;
}
