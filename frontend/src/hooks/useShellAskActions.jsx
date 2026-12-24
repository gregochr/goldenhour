import React from 'react';
import { ASK_SHEET_LABEL } from '../components/ask/askIds.js';
import { mappablePlaceOf } from '../utils/shellDerivations.js';
import { foreignDialogOpen } from '../utils/shellForeignDialog.js';

/**
 * What an Ask pick offers on `WindowFirstShell` (`shell-app-split-plan.md` F5): "Show on map" on its card and in "Plan
 * this", and the postcode nudge's route. It holds no state and calls no React hook.
 *
 * @param {object} input
 * @param {object} input.ask the conversation
 * @param {boolean} input.mapOpen
 * @param {?React.ReactNode} input.mapPane
 * @param {boolean} input.askSheetShown
 * @param {function} input.closeAskSheet
 * @param {function} input.openMap
 * @param {function} input.closeShellLayers
 * @param {?function} input.onOpenMapTab
 * @param {?function} input.onSetPostcode
 * @param {function} input.onOpenSettings
 * @param {function} input.askRestoreFallback
 * @param {{current: ?HTMLElement}} input.askTriggerRef
 * @param {{current: ?HTMLElement}} input.shellRef
 * @param {object[]} input.locations the roster
 * @returns {{askPickActions: function, askPlanActions: object}}
 */
export default function useShellAskActions({
  ask, mapOpen, mapPane, askSheetShown, closeAskSheet, openMap, closeShellLayers, onOpenMapTab, onSetPostcode,
  onOpenSettings, askRestoreFallback, askTriggerRef, shellRef, locations,
}) {
  /**
   * "Show on map ›" on a pick: select that pick, leave the sheet, land on the Map tab, keep the
   * answer. {@link openMap} is the route (it closes the sheet with the rest of the layers); the
   * numbered markers are F3's, so until then the Map shows nothing extra, and F3 reads the selected
   * pick this leaves. The view's own title takes focus on open, because the bar that opened the sheet is unmounted by
   * this very press and focus would otherwise fall to {@code <body>}.
   *
   * <p>From the DOCK the same route is right for the same reason and costs nothing extra: the dock is
   * NOT on {@link closeShellLayers}'s list, so it stays open beside the map with the conversation in it, and
   * the pressed control — which is not offered on the Map — goes with the tab, so focus is moved
   * rather than left to fall.
   */
  const askShowOnMap = (card) => {
    ask.selectPick(card.rank);
    if (mapOpen) {
      // The tablet's Ask sheet over the map view (F3): the view is already open, but a modal covers it.
      // Closing the sheet is the whole of "show": the map's camera was holding for exactly this
      // (`AskCameraController` waits while a modal stands over the pane) and fits the moment it goes.
      // Focus returns through the sheet's own restore, so nothing is moved here.
      closeAskSheet();
      return;
    }
    // The pressed control is not on the view, and the view's own title takes initial focus on open; the dock (which is
    // not a layer) stays open beside the view with the conversation in it.
    openMap({ from: null });
  };
  // The controls on a pick card's own row, AFTER the "Plan this ›" every card carries (that one is a move
  // of the conversation and `AskConversation` draws it on every surface, the phone's peek included). A
  // function whether or not it has anything to draw. "Show on map ›" is offered only where it goes
  // somewhere: a Map pane exists, and the reader is not already on it.
  // ...and, since F3, on the tablet's Ask SHEET over the Map: the picks are numbered on a map the sheet
  // covers, and this is the press that uncovers it (the dock, which covers nothing, is not offered it).
  const askCanShowOnMap = mapPane != null && (!mapOpen || askSheetShown);
  const askPickActions = (card) => (askCanShowOnMap ? (
    <button
      type="button"
      className="wf-ask-act"
      data-testid={`ask-show-on-map-${card.rank}`}
      // The visible words lead the name (WCAG 2.5.3), and the place follows so a list of these
      // buttons is not N identical "Show on map"s.
      aria-label={`Show on map — ${card.name}`}
      onClick={() => askShowOnMap(card)}
    >
      Show on map
      <span aria-hidden="true"> ›</span>
    </button>
  ) : null);
  /** The roster record the map can show for a place: a map exists, and it is enabled with coordinates. */
  const mapPlaceFor = (place) => (onOpenMapTab && mapPane != null ? mappablePlaceOf(place, locations) : null);
  /**
   * "Show on map ›" on a pick's "Plan this" view (F5, plan §2.8; one-place-card-plan.md §6): the map on the pick's own
   * place and window. The refusal is the Ask entry's own: a dialog this shell does not own cannot be taken down from
   * here, and a second modal must not open over it.
   *
   * @param {object} card the pick card ({@code buildPickCards})
   * @param {?Element} [pressed] the control the reader pressed, where focus returns when the view closes
   */
  const askShowPickOnMap = (card, pressed = null) => {
    // Ask's own sheet is a dialog outside this root, and this very press closes it: it is not a second
    // modal to refuse for. Every other dialog this shell does not own still is.
    const closesWithThisPress = (node) => askSheetShown && node.getAttribute('aria-label') === ASK_SHEET_LABEL;
    if (foreignDialogOpen(shellRef.current, closesWithThisPress)) return;
    // The sheet goes with this press and takes its control with it, so focus returns to the Ask entry instead: looked up
    // when the view closes, because the entry is re-rendered (and disabled while the sheet stands) in the meantime.
    const from = askSheetShown ? () => askTriggerRef.current : pressed;
    openMap({
      window: { date: card.date, eventType: card.targetType },
      focus: { kind: 'location', id: card.locationId ?? null, name: card.name },
      from,
    });
  };
  const askSetPostcode = () => {
    closeShellLayers();
    (onSetPostcode ?? onOpenSettings)?.(askRestoreFallback);
  };
  const askPlanActions = {
    showOnMap: onOpenMapTab && mapPane != null ? askShowPickOnMap : undefined,
    canShow: (card) => mapPlaceFor({ id: card.locationId ?? null, name: card.name }) != null,
    setPostcode: askSetPostcode,
  };
  return { askPickActions, askPlanActions };
}
