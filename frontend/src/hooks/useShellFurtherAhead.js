import { useFavourites } from '../context/FavouritesContext.jsx';
import useFurtherAheadFeed from './useFurtherAheadFeed.js';
import useFurtherAheadShellState from './useFurtherAheadShellState.js';
import useFirstDrawHold from './useFirstDrawHold.js';
import useThisWeekDrawn from './useThisWeekDrawn.js';
import useEarlyFurtherAhead from './useEarlyFurtherAhead.js';

/**
 * `WindowFirstShell`'s Further ahead: the feed, the state of the screen around it and the two jumps between the
 * sections (`shell-app-split-plan.md` F6).
 *
 * @param {object} input
 * @param {string} input.todayStr
 * @param {?string} input.comingUpLastSeenDate
 * @param {function} input.setComingUpLastSeenAt
 * @param {function} input.closeShellLayers the shell's one list of what a dialog is
 * @param {Array} [input.paneItems] This week's items; non-empty once the briefing is ready to draw
 * @param {boolean} [input.settingsPending] whether the reader's settings have neither answered nor failed
 * @param {boolean} [input.loading] whether the briefing is in flight
 * @param {Array} [input.heatStripCards] This week's cards
 * @param {Array} [input.heatSpots] the places the heat strip draws
 * @param {boolean} [input.placesPending] whether the places are still being fetched
 * @returns {object} the reader's favourites, the feed, the screen state, `goToPlan` / `openFurtherAhead`,
 *        `holding` (whether the screen's first drawing is held back), and `phase` / `onStripDrawn`
 *        ({@code useThisWeekDrawn}), and `furtherAheadHidden`: the phase is `'waiting'` and no jump has been pressed
 */
export default function useShellFurtherAhead({
  todayStr, comingUpLastSeenDate, setComingUpLastSeenAt, closeShellLayers, paneItems = [], settingsPending = false,
  loading = false, heatStripCards = [], heatSpots = [], placesPending = false,
}) {
  // The screen's first drawing waits (briefly) for the answers that would otherwise move the cards once drawn.
  const holding = useFirstDrawHold(paneItems.length > 0, settingsPending);
  // Until This week is drawn (or never can be), Further ahead stays out of the way, so the cards do not push it down.
  const { phase, onStripDrawn } = useThisWeekDrawn({
    loading, hasCards: heatStripCards.length > 0, hasSpots: heatSpots.length > 0, placesPending, holding,
  });
  const { asked, ask } = useEarlyFurtherAhead(phase);
  const furtherAheadHidden = phase === 'waiting' && !asked;
  // The Further ahead feed and the screen's state around it (shell-app-split-plan.md W4a). `useFavourites` is read here and
  // returned, because the sheets read it too; the feed hook takes it for the "watching" count.
  const favouritesState = useFavourites();
  const {
    comingUp, comingUpEntryIds, comingUpBadge, watchingCount, furtherAheadJumpLabel,
    graduatedIds, setGraduatedIds, markSeen, handleFurtherAheadSeen,
  } = useFurtherAheadFeed({ todayStr, comingUpLastSeenDate, setComingUpLastSeenAt, favouritesState });
  const {
    comingUpFocus, requestFurtherAheadFocus, handleComingUpFocusHandled, scrollToThisWeek, openQuietDays,
    toggleQuietDay, laneBlocks,
  } = useFurtherAheadShellState();
  /**
   * A Further ahead entry's "plan" action: closes the shell's layers, then scrolls back up to This week
   * ({@code scrollToThisWeek} says why). The caller ({@code onGoToPlan}) sends a date, which nothing reads yet (§11.9).
   */
  const goToPlan = () => {
    closeShellLayers();
    scrollToThisWeek();
  };
  /**
   * Opens Further ahead (one-screen-plan.md O2): the "Further ahead ↓" jump. Stores the focus request and takes the
   * dialogs down, in that order.
   */
  const openFurtherAhead = () => {
    ask();
    requestFurtherAheadFocus();
    closeShellLayers();
  };
  return {
    favouritesState, comingUp, comingUpEntryIds, comingUpBadge, watchingCount, furtherAheadJumpLabel, graduatedIds,
    setGraduatedIds, markSeen, handleFurtherAheadSeen, handleComingUpFocusHandled, openQuietDays,
    toggleQuietDay, laneBlocks, goToPlan, openFurtherAhead, holding, phase, onStripDrawn,
    furtherAheadHidden,
    // A request made while the section is hidden is answered when it is shown again.
    comingUpFocus: furtherAheadHidden ? null : comingUpFocus,
  };
}
