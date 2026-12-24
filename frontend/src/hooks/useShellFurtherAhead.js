import { useFavourites } from '../context/FavouritesContext.jsx';
import useFurtherAheadFeed from './useFurtherAheadFeed.js';
import useFurtherAheadShellState from './useFurtherAheadShellState.js';

/**
 * `WindowFirstShell`'s Further ahead: the feed, the state of the screen around it and the two jumps between the
 * sections (`shell-app-split-plan.md` F6).
 *
 * @param {object} input
 * @param {string} input.todayStr
 * @param {?string} input.comingUpLastSeenDate
 * @param {function} input.setComingUpLastSeenAt
 * @param {function} input.closeShellLayers the shell's one list of what a dialog is
 * @returns {object} the reader's favourites, the feed, the screen state and `goToPlan` / `openFurtherAhead`
 */
export default function useShellFurtherAhead({
  todayStr, comingUpLastSeenDate, setComingUpLastSeenAt, closeShellLayers,
}) {
  // The Further ahead feed and the screen's state around it (shell-app-split-plan.md W4a). `useFavourites` is read here and
  // returned, because the sheets read it too; the feed hook takes it for the "watching" count.
  const favouritesState = useFavourites();
  const {
    comingUp, comingUpEntryIds, comingUpBadge, watchingCount, furtherAheadJumpLabel,
    graduatedIds, setGraduatedIds, markSeen, handleFurtherAheadSeen,
  } = useFurtherAheadFeed({ todayStr, comingUpLastSeenDate, setComingUpLastSeenAt, favouritesState });
  const {
    comingUpFocus, requestFurtherAheadFocus, handleComingUpFocusHandled, scrollToThisWeek, openQuietDays,
    toggleQuietDay,
  } = useFurtherAheadShellState();
  /**
   * A Further ahead entry's "plan" action: closes the shell's layers, then scrolls back up to This week
   * ({@code scrollToThisWeek} says why). {@code onGoToPlan} accepts a date, which nothing reads yet (§11.9).
   */
  const goToPlan = (date) => {
    void date;
    closeShellLayers();
    scrollToThisWeek();
  };
  /**
   * Opens Further ahead (one-screen-plan.md O2): the "Further ahead ↓" jump. Stores the focus request and takes the
   * dialogs down, in that order.
   */
  const openFurtherAhead = () => {
    requestFurtherAheadFocus();
    closeShellLayers();
  };
  return {
    favouritesState, comingUp, comingUpEntryIds, comingUpBadge, watchingCount, furtherAheadJumpLabel, graduatedIds,
    setGraduatedIds, markSeen, handleFurtherAheadSeen, comingUpFocus, handleComingUpFocusHandled, openQuietDays,
    toggleQuietDay, goToPlan, openFurtherAhead,
  };
}
