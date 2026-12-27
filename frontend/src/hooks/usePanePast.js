import { useMemo } from 'react';
import { useAuth } from '../context/AuthContext.jsx';
import { useOutcomeRatings } from './useOutcomeRatings.js';
import { useRewind } from './useRewind.js';
import { compareText } from '../utils/compareText.js';
import { buildPastSolarWindows } from '../utils/mapEvents.js';
import { emptyOlderDay, olderDayState } from '../utils/mapOlderDay.js';
import { ratedCountByWindow } from '../utils/outcomeRatingJoin.js';

/**
 * Everything the Map pane holds about the past: the windows that can be stepped back onto, the older day that can
 * still be loaded, and the reader's own ratings of those windows.
 *
 * @param {object} args
 * @param {Array<object>} args.locations the enabled locations, with their forecast rows
 * @param {string[]} args.dates every date with a sunrise or sunset forecast
 * @param {string} args.todayStr the UK civil today
 * @param {string[]} args.loadedPastDays the older days already fetched
 * @param {string[]} args.emptyPastDays the subset of those that came back with no rows
 * @param {?Function} args.onLoadOlderDay fetches one older stored day; null offers none
 * @returns {{pastSolarWindows: Array<object>, rewound: boolean, outcomeRatings: object, ratedCounts: ?Map,
 *   canLoadOlder: boolean, nextOlderDate: ?string, emptyOlderDayDate: ?string}}
 */
export function usePanePast({
  locations, dates, todayStr, loadedPastDays, emptyPastDays, onLoadOlderDay,
}) {
  /**
   * The Map tab's PAST windows (outcome-rating-plan.md §2 #2): every (date, targetType) the
   * locations hold at least one forecast row for with {@code date <= today}, each with the earliest
   * {@code solarEventTime} among its rows — the instant that decides whether the window has
   * elapsed. Built here, from {@code forecastsByDate}, and never from the briefing: the briefing
   * withdraws a window once it is over, which is exactly when this list starts to matter. The
   * window control's rows, the pane's rating reads and the forwarding rule are all derived from it
   * in {@code MapView}; a filter/min over served rows, the already-licensed class (CLAUDE.md
   * Backend-heavy), reading no rating.
   */
  const pastSolarWindows = useMemo(
    () => buildPastSolarWindows(locations, todayStr), [locations, todayStr],
  );

  /**
   * The reader's own outcome ratings for the past windows (outcome-rating-plan.md §2 #5) — read for
   * the oldest past date this pane knows of through today, re-read when an older day lands (that
   * date moves) and when the forecasts refresh ({@code locations} is rebuilt by every refresh), and
   * handed to {@code MapView} as one object for the callout's rating block. A per-user join of the
   * reader's own records onto windows and spots, never a derivation over the shared briefing; held
   * in state alone, so a logout cannot carry them to the next account. Offered to nobody while a
   * rewind is in force (§5 #6): a rewind is a screenshot of the forecast as it stood.
   */
  const { role } = useAuth();
  const rewound = useRewind() != null;
  const ratingsFrom = useMemo(() => {
    const past = (Array.isArray(dates) ? dates : []).filter((d) => d && d < todayStr).sort(compareText);
    return past[0] ?? todayStr ?? null;
  }, [dates, todayStr]);
  const outcomeRatings = useOutcomeRatings({
    role, rewound, from: ratingsFrom, to: todayStr ?? null, refreshKey: locations,
  });

  /**
   * How many locations the reader has rated for each PAST window — the window control's and the peek
   * sheet's {@code {n} rated} (outcome-rating-plan.md §2 #6, O4b), "didn't see it" included. A
   * per-user join of the reader's own records onto the past windows this pane found, one of the two
   * new named members of CLAUDE.md's Backend-heavy per-user-join class
   * ({@code utils/outcomeRatingJoin.js}); never a derivation over the shared briefing. A window the
   * reader's ratings are not known for (older day still being read, a failed read, a rewind) is
   * ABSENT from the map, so the menus print nothing rather than a false {@code Not rated}. Today's two
   * windows are counted too: the elapsed one is a past row whether or not a forecast row carried it.
   */
  const ratedCounts = useMemo(() => {
    if (rewound || !todayStr) return null;
    return ratedCountByWindow({
      ratings: outcomeRatings,
      windows: [
        ...pastSolarWindows,
        { date: todayStr, targetType: 'SUNRISE' },
        { date: todayStr, targetType: 'SUNSET' },
      ],
      locations,
    });
  }, [rewound, todayStr, outcomeRatings, pastSolarWindows, locations]);

  /**
   * Whether the window control may offer one more stored past day, and which (outcome-rating-plan.md
   * §2 #2, O3b): the day before the oldest date held — the forecast list's {@code dates} unioned with
   * the older days already fetched, an empty one included — never older than T-4, and never while an
   * admin rewind is in force (the Rewind view turns the clock back, and a rewound GET would be
   * answered for the rewound clock; plan §5 #6). Absent a loader there is nothing to offer. A
   * lookup over dates the pane already holds, the already-licensed filter/map class (CLAUDE.md
   * Backend-heavy): it reads no rating and no server rule beyond the {@code MAX_PAST_DAYS} mirror.
   */
  const { canLoadOlder, nextOlderDate } = useMemo(() => {
    const state = olderDayState({
      dates, loadedPastDays, todayStr, rewound,
    });
    return onLoadOlderDay ? state : { canLoadOlder: false, nextOlderDate: null };
  }, [dates, loadedPastDays, todayStr, rewound, onLoadOlderDay]);
  // The most recently loaded older day, when it came back with no rows: the menus say so in the Load
  // row's place (outcome-rating-plan.md §4 #15, amended 2026-10-17). Null with no loader.
  const emptyOlderDayDate = useMemo(
    () => (onLoadOlderDay ? emptyOlderDay({ loadedPastDays, emptyPastDays }) : null),
    [loadedPastDays, emptyPastDays, onLoadOlderDay],
  );

  return {
    pastSolarWindows, rewound, outcomeRatings, ratedCounts, canLoadOlder, nextOlderDate, emptyOlderDayDate,
  };
}
