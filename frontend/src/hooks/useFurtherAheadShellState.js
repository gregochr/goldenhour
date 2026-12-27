import { useCallback, useRef, useState } from 'react';
import {
  FURTHER_AHEAD_HEADING_ID, THIS_WEEK_HEADING_ID, focusSectionHeading,
} from '../utils/screenSections.js';
import { NO_QUIET_OPEN } from '../utils/quietDays.js';

/**
 * The screen's own state around Further ahead (`shell-app-split-plan.md` W4a): the pending "focus the heading"
 * request, the way back to This week, and the quiet days the reader has opened. State, refs and plain handlers only,
 * with no effect and no network. {@code useShellFurtherAhead} wraps {@code requestFurtherAheadFocus} and
 * {@code scrollToThisWeek} in {@code openFurtherAhead} and {@code goToPlan}, which call the shell's
 * {@code closeShellLayers} (the one list of its dialogs), because this hook cannot reach it and must not.
 *
 * <p>The handlers are re-created every render, as they were in the shell; the one {@code useCallback} keeps its
 * empty deps.
 *
 * @returns {{comingUpFocus: ?{seq: number}, requestFurtherAheadFocus: function, handleComingUpFocusHandled: function,
 *   scrollToThisWeek: function, openQuietDays: Set<string>, toggleQuietDay: function}} the request, its two doors and
 *   the opened quiet days
 */
export default function useFurtherAheadShellState() {
  // A pending "focus Further ahead's heading" request (see `openFurtherAhead`).
  const [comingUpFocus, setComingUpFocus] = useState(null);
  const comingUpSeq = useRef(0);
  /**
   * The quiet days the reader has opened this session (screen-spec.md D5), by ISO date. The shell's own state, not the
   * strip's: the strip is a lazy pane that remounts on a viewport flip, and an opened day stays opened for the session.
   * A fold is a presentation choice, never persisted.
   */
  const [openQuietDays, setOpenQuietDays] = useState(NO_QUIET_OPEN);
  const toggleQuietDay = useCallback((date) => {
    setOpenQuietDays((prev) => {
      const next = new Set(prev);
      if (next.has(date)) next.delete(date);
      else next.add(date);
      return next;
    });
  }, []);
  /**
   * Scrolls to and focuses This week's heading: what keeps focus from falling to {@code <body>} when the pressed
   * Further ahead card is no longer where the reader was (the failure {@code FurtherAhead}'s own retry-focus effect
   * argues against). The shell's {@code goToPlan} closes the dialogs first.
   */
  const scrollToThisWeek = () => {
    // Your places (or its hint) sits above This week's section: scroll it into place first, so the reader does not land
    // with it scrolled away behind the lens. The heading still takes focus (without a second scroll).
    const strip = document.querySelector('[data-testid="your-places"], [data-testid="your-places-hint"]');
    if (strip) {
      strip.scrollIntoView?.({ block: 'start' });
      document.getElementById(THIS_WEEK_HEADING_ID)?.focus({ preventScroll: true });
    } else {
      focusSectionHeading(THIS_WEEK_HEADING_ID);
    }
  };
  /**
   * Stores a request {@code {seq}} for Further ahead's heading to take focus; {@code seq} makes a second press a new
   * request. The request lives in the shell's state, so it survives the commit that closes the dialogs;
   * {@code FurtherAhead} answers it through {@link handleComingUpFocusHandled}. (It once named an entry to open;
   * nothing does any more, since a lane's entry is not listed (a run apart) and Your places lost its date chips,
   * screen-spec.md D2.)
   */
  const requestFurtherAheadFocus = () => {
    comingUpSeq.current += 1;
    setComingUpFocus({ seq: comingUpSeq.current });
  };
  /**
   * Further ahead has answered the request: focus goes to the section's heading, scrolled into view, so it never falls
   * to {@code <body>}.
   */
  const handleComingUpFocusHandled = () => {
    setComingUpFocus(null);
    focusSectionHeading(FURTHER_AHEAD_HEADING_ID);
  };
  return {
    comingUpFocus,
    requestFurtherAheadFocus,
    handleComingUpFocusHandled,
    scrollToThisWeek,
    openQuietDays,
    toggleQuietDay,
  };
}
