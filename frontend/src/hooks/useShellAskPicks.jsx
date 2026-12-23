/** A pick's "Show on map" action. */
export default function useShellAskPicks(input) {
  const { ask, view, entry, doors, p } = input;
  const { mapOpen } = view;
  const { closeAskSheet, askSheetShown } = entry;
  const { openMap } = doors;
  const { mapPane } = p;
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
  return { askPickActions };
}
