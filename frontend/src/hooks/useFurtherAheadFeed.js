import { useCallback, useMemo, useRef, useState } from 'react';
import { markComingUpSeen } from '../api/settingsApi.js';
import { useWarnings } from '../context/WarningsContext.jsx';
import { warningsKey } from '../utils/comingUpWarnings.js';
import { comingUpEntryIdsOf } from '../utils/shellDerivations.js';
import { watchedStillToCome } from '../utils/watchedDates.js';
import useComingUpFeed from './useComingUpFeed.js';
import useListedFeed from './useListedFeed.js';
import useSettledWithin from './useSettledWithin.js';

/** No lane carries an almanac entry: the starting value of the graduated set, shared so it costs no allocation. */
const NO_ENTRY_IDS = new Set();

/** The longest the first almanac request waits for the first warnings read to answer or fail (ms). */
export const WARNINGS_FIRST_READ_CAP_MS = 3000;

/**
 * The Further ahead feed and everything the shell derives from it (`shell-app-split-plan.md` W4a): the almanac fetch
 * keyed on the polled warning set, the ids This week already draws as lanes, the NEW badge, the "watching" count, the
 * jump's accessible name, and the two writes that mark the feed seen. Hooks and memos only, in the order they sat in
 * `WindowFirstShell`; the shell calls it at the slot of the first of them, with `useFavourites()` read just above it
 * because the sheets read the same value.
 *
 * @param {object} inputs what the feed reads
 * @param {string} inputs.todayStr the reader's UK civil date, `YYYY-MM-DD`
 * @param {?string|undefined} inputs.comingUpLastSeenDate the reader's last-seen date; `null` is "never", `undefined`
 *        is "not answered yet"
 * @param {function} inputs.setComingUpLastSeenAt publishes a new last-seen date to the provider
 * @param {object} inputs.favouritesState the `useFavourites()` value
 * @returns {{comingUp: {status: string, events: ?object, retry: function}, comingUpEntryIds: Set<string>,
 *   comingUpBadge: ?object, watchingCount: number, furtherAheadJumpLabel: (string|undefined),
 *   graduatedIds: Set<string>, setGraduatedIds: function, markSeen: function, handleFurtherAheadSeen: function}}
 *   the feed and its derivations
 */
export default function useFurtherAheadFeed({
  todayStr, comingUpLastSeenDate, setComingUpLastSeenAt, favouritesState,
}) {
  // The feed is fetched for every reader, scrolled to or not: the "Further ahead" jump's badge (plan D3/D4/D13)
  // needs to know about arrivals. See useComingUpFeed.js's own class doc for the reversal.
  // The polled warning set keys a silent refetch: the server merges the Met Office warning entries per request, and the
  // feed is otherwise fetched once a day, so without this a new or withdrawn warning could stay unseen for hours.
  const polledWarnings = useWarnings();
  const warningSetKey = useMemo(() => warningsKey(polledWarnings), [polledWarnings]);
  // The first request waits for the first warnings read to answer or fail (capped), so a live warning does not fetch
  // the feed twice at load: once under the empty key, again under the set that just arrived. Latched: every later key
  // change still refetches, which is what bounds how long a new warning may take to show.
  const warningsSettled = useSettledWithin(!polledWarnings.pending, WARNINGS_FIRST_READ_CAP_MS);
  const feed = useComingUpFeed(warningsSettled, todayStr, warningSetKey);
  // Not asked for yet reads as loading: the pane draws nothing for `idle`.
  const comingUp = feed.status === 'idle' ? { ...feed, status: 'loading' } : feed;
  // The almanac entries This week already draws as lanes, reported by the heat strip (one-screen-plan.md D5). Further
  // ahead lists everything else. The strip reports only when the SET changes (it keys on the sorted ids), so a
  // re-render that draws the same lanes writes nothing; the setter is stable, so it never re-fires the strip's effect.
  const [graduatedIds, setGraduatedIds] = useState(NO_ENTRY_IDS);
  // The ids Coming up lists under its All filter — every served entry, which is what the pills' jump may target
  // (glance-topic-strip-plan.md R1/R4). Empty unless the feed is READY: a stale `events` while a retry loads, or
  // after a failure, names rows that are not on screen.
  const comingUpEntryIds = useMemo(
    () => comingUpEntryIdsOf(comingUp.status, comingUp.events),
    [comingUp.status, comingUp.events],
  );
  /**
   * The tab badge's state (plan D3/D4/D12) — null (no element at all) in the overwhelmingly common
   * case. Read off the WHOLE served feed, never the chip-filtered subset the pane itself may be
   * showing: the badge answers "is anything new anywhere in the feed", a question the active filter
   * must not narrow.
   */
  const { badge: comingUpBadge } = useListedFeed(comingUp.events, graduatedIds, comingUpLastSeenDate);
  // The watched dates not yet past (screen-spec.md D2), drawn beside the jump. Only for a reader whose list has landed,
  // and only above zero: a Lite reader or the error state never shows a "0".
  const watchingCount = favouritesState.status === 'ready'
    ? watchedStillToCome({ dates: favouritesState.dates, entries: comingUp.events?.entries, todayStr })
    : 0;
  /**
   * The "Further ahead ↓" jump's accessible name (D6). With a badge it carries the badge's meaning, which the
   * `aria-hidden` badge span cannot; without one the name computes from the button's own text. The two band names
   * ({@code interrupt}, {@code announce}) are the surprise model's, not the reader's, so a screen-reader user hears
   * only the difference they encode: one exceptional arrival versus several ordinary ones.
   */
  const furtherAheadJumpLabel = (comingUpBadge || watchingCount > 0)
    ? [
      'Further ahead',
      comingUpBadge && (comingUpBadge.band === 'interrupt'
        ? 'one rare date added'
        : `${comingUpBadge.count} new date${comingUpBadge.count === 1 ? '' : 's'}`),
      watchingCount > 0 && `${watchingCount} watching`,
    ].filter(Boolean).join(', ')
    : undefined;
  /**
   * Marks the feed seen — both `Mark seen`'s own press and the quiet bootstrap write below share
   * this one function, because the service does not distinguish the two callers (plan D3).
   *
   * <p>Optimistic AND reconciled: the local date moves to `todayStr` immediately, before the
   * request settles, clearing the badge and every NEW flag without waiting on a round trip — but
   * a SUCCESSFUL response's own `comingUpLastSeenDate` then overwrites that guess, the same
   * reconciliation the bootstrap write below already does. `todayStr` is the reader's own London
   * civil date and will usually already match what the server's clock resolves "now" to, but
   * "usually" is not "always" — a skewed client clock, or a press within the last moments before
   * the UK civil day rolls over, can disagree with the server by a day, and nothing else in this
   * session re-fetches settings to notice (`App`'s `useReaderSettings` reads them once, on mount,
   * and the settings dialog's own read never overwrites a known date). Applying the echoed value
   * closes that gap the instant it would otherwise open. A FAILED write is left on the
   * optimistic guess rather than rolled back: the design's own bias throughout is that silence is
   * the safe failure, and reverting to "still new" on a dropped response would flash the badge
   * back on for no reason a reader could see.
   */
  const markSeen = useCallback(() => {
    setComingUpLastSeenAt(todayStr);
    markComingUpSeen()
      .then((settings) => {
        if (settings?.comingUpLastSeenDate) setComingUpLastSeenAt(settings.comingUpLastSeenDate);
      })
      .catch(() => {});
  }, [setComingUpLastSeenAt, todayStr]);
  /**
   * The bootstrap write (plan D3, the round-3 external-review fix for a deadlock that otherwise
   * disables the badge for every account forever): a null `comingUpLastSeenDate` renders as
   * "nothing new", `Mark seen` is the only other write, and the since-line hosting it only renders
   * when something IS new — so without this, an account that has never opened the tab can never
   * reach the one control that would set the timestamp, and stays null permanently.
   *
   * <p>Fires once, the FIRST time Further ahead's heading reaches the viewport while `comingUpLastSeenDate` is
   * exactly {@code null} (not `undefined`, which means "not answered yet" — see the context's own class
   * doc — and must not be mistaken for "never seen"). It was "the first open of the Coming up tab"; the heading
   * intersecting is the same moment on a screen with no tab (one-screen-plan.md D6). That first visit shows no badge
   * and no NEW flags, matching D3's chosen quiet bias: the write happens silently, not as a visible "welcome"
   * moment. ⚠️ Scrolling PAST the section does not clear the badge (owner, 2026-11-23); only "Mark seen" does.
   *
   * <p>The guard ref is reset on failure, not left permanently spent — a dropped request must retry
   * the NEXT time the heading reaches the viewport rather than never again, but must not retry
   * instantly either: {@code FurtherAhead} calls this on each intersection, never on a timer, so a
   * reader sitting still gives it no second chance and a scroll away and back gives it exactly one.
   */
  const bootstrapFiredRef = useRef(false);
  const handleFurtherAheadSeen = useCallback(() => {
    if (comingUpLastSeenDate !== null) return;
    if (bootstrapFiredRef.current) return;
    bootstrapFiredRef.current = true;
    markComingUpSeen()
      .then((settings) => setComingUpLastSeenAt(settings?.comingUpLastSeenDate ?? todayStr))
      .catch(() => { bootstrapFiredRef.current = false; });
  }, [comingUpLastSeenDate, todayStr, setComingUpLastSeenAt]);
  return {
    comingUp,
    comingUpEntryIds,
    comingUpBadge,
    watchingCount,
    furtherAheadJumpLabel,
    graduatedIds,
    setGraduatedIds,
    markSeen,
    handleFurtherAheadSeen,
  };
}
