import { useState, useRef, useCallback } from 'react';

/**
 * The bridge between {@code App} and the window-first shell: the screen the shell reports, and the closers and
 * map-view openers it registers, which the aurora banner and the guide (both outside the shell) call.
 *
 * <p>Called once, at the slot where {@code activeScreen} used to be declared. The two refs and the three
 * {@code register*} / close callbacks used to be declared further down; nothing between the two places reads them,
 * and a ref or a {@code useCallback} with no deps schedules no effect, so gathering them here changes no order
 * that is observable. Every callback keeps its empty deps (stable identity), and the refs are the same two objects
 * for the life of the component.
 *
 * @returns {{
 *   activeScreen: string, setActiveScreen: function, mapViewOpen: boolean,
 *   closeShellDialogs: {current: ?function}, registerCloseDialogs: function, closeAllShellDialogs: function,
 *   mapViewDoors: {current: ?{open: function, close: function}}, registerOpenMap: function
 * }} the screen in force (and its setter, which the shell's {@code onScreenChange} and the error boundary's
 *   {@code onCrash} write), whether the map view is open, the registered closer and its two entry points, and the
 *   registered map-view openers with their registrar
 */
export function useShellBridge() {
  /**
   * The screen in force, as the shell reports it: {@code 'plan'}, {@code 'map'} (the view is open) or {@code 'operations'}.
   * `App` cannot otherwise learn it (the view's state is shell-internal), and it needs it to lift the session notice over
   * the view, inert its own banners behind it, and tell the guide which page to follow. Defaults to `'plan'`: the shell
   * is on the screen at first render whatever the device.
   *
   * <p>⚠️ A `calc(100dvh - …)` height chain (measured masthead + banner block, each via its own `ResizeObserver`) was
   * tried here first for the old full-frame Map tab and reverted: a live measurement found 16px of page scroll surviving
   * with every banner suppressed, an inter-element MARGIN/gap a `ResizeObserver` on element BOXES structurally cannot
   * see. The map is a fixed VIEW now (`MapScreen`), so no height arithmetic remains.
   */
  const [activeScreen, setActiveScreen] = useState('plan');
  /** Whether the map view is open (the shell reports `'map'` while it is). */
  const mapViewOpen = activeScreen === 'map';
  /**
   * The dialogs the Plan shell owns, closed on request. The shell registers its closer here
   * (`registerCloseDialogs`) because the aurora banner sits OUTSIDE the shell and a press on the Map
   * tab never changes tab, so nothing else would take a Map-hosted four-day sheet down before the
   * window changes under it.
   */
  const closeShellDialogs = useRef(null);
  const registerCloseDialogs = useCallback((closer) => { closeShellDialogs.current = closer; }, []);
  /** The same closer as a function, for the guide's two-deep rule (it takes the shell's dialogs down). */
  const closeAllShellDialogs = useCallback(() => closeShellDialogs.current?.(), []);
  /**
   * The shell's map-view openers, registered here (`registerOpenMap`) because the aurora banner sits OUTSIDE the
   * shell: {@code open(request)} is the shell's `openMap`, {@code close(options)} closes the view.
   */
  const mapViewDoors = useRef(null);
  const registerOpenMap = useCallback((doors) => { mapViewDoors.current = doors; }, []);
  return {
    activeScreen,
    setActiveScreen,
    mapViewOpen,
    closeShellDialogs,
    registerCloseDialogs,
    closeAllShellDialogs,
    mapViewDoors,
    registerOpenMap,
  };
}
