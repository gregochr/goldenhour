import { useMemo } from 'react';
import { useAsk } from '../context/AskContext.jsx';

/**
 * The context a question typed on a surface is sent with, and the chips say it is
 * (`docs/engineering/ask-photocast-plan.md` §2.6, F3).
 *
 * <p>In the map view it is what the Map pane last published — the region in scope, the window the pill
 * shows, and the words for both ({@code utils/askMapContext.js}). Anywhere else, and on the Map before
 * the pane has published (no briefing yet), it is "all regions", with the surface's own label. The
 * answer STORES the context it was asked in, so this is read at the moment of asking and never again.
 *
 * <p>One hook for the conversation and the input row — the two pieces every surface (dock, sheet, peek)
 * is built from — so they can never disagree about what the question will carry. {@code scope} is the
 * Ready list's: a single region in scope is that region, anything else is {@code all} (§6 Q8).
 *
 * <p>{@code placeName} is the last place opened in this map visit, given only while it has a briefing slot in the window
 * the NEXT question carries (a window the reader removed is none; with none, any slot): ask-question-buttons-plan.md B4.
 * It is for the question buttons to word a sentence with and is never sent as a field of a request.
 * {@code windowAway} says that next question's window is a travel day's, which the buttons are not offered for;
 * it is not sent either.
 *
 * @param {'map'|'plan'} view the view the surface is on (the map view, or the screen)
 * @param {string} viewLabel the surface's own chip text, used wherever the Map has nothing to say
 * @returns {{view: string, regionIds: Array<number>, scope: (string|number), viewLabel: string,
 *   windowId: ?string, windowLabel: ?string, windowAway: boolean, placeName: ?string}} {@code windowId}, {@code windowLabel} and
 *   {@code placeName} are null — never undefined — wherever there is nothing to name
 */
export default function useAskRequestContext(view, viewLabel) {
  const { mapContext, removedWindow } = useAsk();
  return useMemo(() => {
    if (view === 'map' && mapContext) {
      const { place, windowId } = mapContext;
      const carried = windowId !== null && windowId !== removedWindow;
      const briefed = carried ? place?.inWindow : place?.inAny;
      return {
        view,
        regionIds: mapContext.regionIds,
        scope: mapContext.regionIds.length === 1 ? mapContext.regionIds[0] : 'all',
        viewLabel: mapContext.viewLabel,
        windowId: mapContext.windowId,
        windowLabel: mapContext.windowLabel,
        windowAway: carried && mapContext.windowAway === true,
        placeName: briefed ? place.name : null,
      };
    }
    return {
      view, regionIds: [], scope: 'all', viewLabel, windowId: null, windowLabel: null, windowAway: false,
      placeName: null,
    };
  }, [view, viewLabel, mapContext, removedWindow]);
}
