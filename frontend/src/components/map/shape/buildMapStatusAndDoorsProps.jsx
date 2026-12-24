

function statusOf({ eventsOut, props, ratingsOut, spotsOut, topicAnnounce, unscoredStatesOut }) {
  const { activeMapEvent } = eventsOut;
  const { getRatingForLocation, ratingRetrying, selectedLoc } = ratingsOut;
  const { paneVisible } = props;
  const { tideModeSaveFailed } = spotsOut;
  const { unscoredLineShown } = unscoredStatesOut;
  return {
            tideModeSaveFailed, paneVisible, ratingRetrying, unscoredLineShown, selectedLoc, activeMapEvent,
            getRatingForLocation, topicAnnounce,
          };
}

function doorsOf({ askPanelStateOut, dockPickOn, placePlacementOut, selectionOut }) {
  const { backToAsk } = selectionOut;
  const { handleSelectAskPick } = askPanelStateOut;
  const { placeWouldStack, stackNode } = placePlacementOut;
  return {
            pickOn: dockPickOn,
            backOn: stackNode != null,
            placeOpen: placeWouldStack,
            onPick: handleSelectAskPick,
            onBack: backToAsk,
          };
}

/** Prototype: MapStatusAndDoors's props. */
export function buildMapStatusAndDoorsProps(shown) {
  return {
    status: statusOf(shown),
    doors: doorsOf(shown),
  };
}
