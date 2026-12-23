import { useEffect, useRef, useLayoutEffect } from 'react';

/** The map's remembered origin, the Operations focus return and the close handle App holds. */
export default function useShellCloseRegistration(input) {
  const { view, operationsShown, layers, p } = input;
  const { mapView, mapFromRef, screenHeadingNode } = view;
  const { menuBtnRef, closeShellLayers } = layers;
  const { registerCloseDialogs } = p;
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
   * would take a Map-hosted four-day sheet down before the window changed under it. The closer is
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
