import { useEffect, useLayoutEffect, useRef } from 'react';

/**
 * The effects that follow the map's doors in `WindowFirstShell` (`shell-app-split-plan.md` F4), in this order: the
 * element the map view was opened from is kept in its ref, closing Operations returns focus to the ☰ button, and `App`
 * is handed the closer of the shell's layers.
 *
 * @param {object} input
 * @param {?object} input.mapView the map view's state, or null
 * @param {{current: *}} input.mapFromRef where the opener is kept for the close that follows
 * @param {boolean} input.operationsShown whether Operations is showing
 * @param {{current: ?HTMLElement}} input.menuBtnRef the ☰ button
 * @param {function} input.screenHeadingNode the fallback focus target
 * @param {function} input.closeShellLayers the shell's one close list
 * @param {function} [input.registerCloseDialogs] `App`'s register, handed the closer and then null
 */
export default function useShellCloseRegistration({
  mapView, mapFromRef, operationsShown, menuBtnRef, screenHeadingNode, closeShellLayers, registerCloseDialogs,
}) {
  // The element the open was pressed on, kept by an effect (the close that needs it runs after the state is gone).
  // `mapFromRef` is a ref from `useMapViewState`, stable for the shell's life, which the lint cannot see through the hook.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (mapView) mapFromRef.current = mapView.from; }, [mapView]);
  /**
   * Operations' focus (one-screen-plan.md D9). Closing returns focus to the ☰ menu button (the door it was opened
   * through, in the commit that shows the screen again, whichever way it closed: "‹ PhotoCast", Back or Forward).
   * Opening needs nothing here: {@code OperationsScreen} focuses its own heading on mount.
   */
  const operationsWasUp = useRef(false);
  useLayoutEffect(() => {
    if (operationsWasUp.current && !operationsShown) {
      (menuBtnRef.current ?? screenHeadingNode())?.focus({ preventScroll: true });
    }
    operationsWasUp.current = operationsShown;
  }, [operationsShown, screenHeadingNode, menuBtnRef]);

  /**
   * Registers a "close the dialogs this shell owns" callback with `App` (overlay convergence C4).
   * The aurora banner sits OUTSIDE the shell and, pressed with the map view open, moves nothing - so nothing
   * would take a Map-hosted sheet down before the window changed under it. The closer is
   * {@link closeShellLayers}, the shell's one list of what a dialog is. Kept in a
   * ref refreshed every commit (it closes over this render's state), and registered once.
   */
  const closeOwnDialogs = useRef(null);
  useEffect(() => {
    closeOwnDialogs.current = () => closeShellLayers();
  });
  useEffect(() => {
    registerCloseDialogs?.(() => closeOwnDialogs.current?.());
    return () => registerCloseDialogs?.(null);
  }, [registerCloseDialogs]);
}
