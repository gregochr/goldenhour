/** Where `MapView`'s place panel goes: docked at the map's edge, or stacked over Ask. */
import { doorOpensPlace } from './mapDoorPlans.js';

/**
 * Whether Ask's fit must leave the docked panel's room: it is up, or this door's best bet has still to open and would
 * dock. Asked as the camera moves, so an arrival already spent or barred leaves none.
 */
function askPanelRoomFor({
  placePanelOpen, panelWouldDock, planHandoff, arrivalSpentNonce, windowCardsByKey, locations, selectedLocationName,
}) {
  return () => placePanelOpen || (panelWouldDock && planHandoff?.source === 'plan'
    && arrivalSpentNonce.current !== planHandoff.nonce
    && doorOpensPlace(planHandoff, { windowCardsByKey, locations, selectedName: selectedLocationName }));
}

/**
 * Whether a place panel would stack over Ask (K5): the map is on screen, the dock shows its panel, and the window leaves
 * less than 900px of map for both columns side by side. The caller reads the slot.
 */
function goesOverAsk({ placeBeside, mapScreen, panelShown }) {
  return !placeBeside && (mapScreen == null || mapScreen.open) && panelShown;
}

/** `arrivalSpentNonce` is `useBestBetArrival`'s ref, read when `askPanelRoom` is asked, never while this builds. */
export function buildPlacePlacement({
  isMobile, selectedLoc, activeMapEvent, hideDayCard, placeBeside, mapScreen, panelShown, placeSlot, planHandoff,
  arrivalSpentNonce, windowCardsByKey, locations, selectedLocationName,
}) {
  /**
   * The docked place panel is up (map-place-panel-plan.md): every width but the phone, with a place selected and a
   * card to show for it. It publishes itself on the pane (`data-place-panel`) so the right-hand controls, the label
   * placer and the camera fits clear it.
   */
  const placePanelAny = !isMobile && selectedLoc != null && Boolean(activeMapEvent || hideDayCard);
  const placeGoesOverAsk = goesOverAsk({ placeBeside, mapScreen, panelShown });
  /** Ask's place slot when the panel stacks over Ask; null otherwise, and then the panel docks at the map's edge. */
  const stackNode = placePanelAny && placeGoesOverAsk && placeSlot?.node != null ? placeSlot.node : null;
  /** The panel is docked at the MAP's edge (the controls clear it, the camera pads for it); stacked, it is over Ask. */
  const placePanelOpen = placePanelAny && stackNode == null;
  /** A place is up that would stack over Ask: the same terms as `stackNode`, less the slot (a dock still to mount). */
  const placeWouldStack = placePanelAny && placeGoesOverAsk;
  /** A panel not up yet would dock over the map: what a door's fit asks when it runs, the pane shown. */
  const panelWouldDock = !isMobile && !(placeGoesOverAsk && placeSlot?.node != null);
  const askPanelRoom = askPanelRoomFor({
    placePanelOpen, panelWouldDock, planHandoff, arrivalSpentNonce, windowCardsByKey, locations, selectedLocationName,
  });

  return {
    placePanelAny, stackNode, placePanelOpen, placeWouldStack, panelWouldDock, askPanelRoom,
  };
}
