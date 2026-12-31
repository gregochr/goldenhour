import { useMemo } from 'react';
import { useWarnings } from '../context/WarningsContext.jsx';
import { reconcileFeed } from '../utils/comingUpWarnings.js';
import { deriveBadge, selectSinceEntry } from '../utils/comingUpArrivals.js';
import { appNow } from '../utils/rewind.js';

/**
 * The feed Further ahead lists, and what is new in it: the ONE place both are derived (one-screen-plan.md O2, D6).
 *
 * <p>The wire feed is reconciled against the polled Met Office warnings (a withdrawn warning is not an entry), and every
 * entry left is listed, including the dates This week also draws as lanes (further-ahead-keep-dates-plan.md). The NEW
 * badge and the since-line read that whole set, ignoring the chip filter ("what is new anywhere in what is listed",
 * never "in the selected family"). The "Further ahead ↓" jump and the section's heading both read this result, so they
 * cannot disagree.
 *
 * @param {?object} wireEvents the served feed ({@code entries}, {@code counts}, {@code bands})
 * @param {?string} lastSeenDate the reader's {@code comingUpLastSeenDate}
 * @returns {{events: ?object, badge: ?object, sinceEntry: ?object}}
 */
export default function useListedFeed(wireEvents, lastSeenDate) {
  const served = useWarnings();
  const events = useMemo(
    () => reconcileFeed(wireEvents, served, appNow().getTime()),
    [wireEvents, served],
  );
  const badge = useMemo(
    () => deriveBadge(events?.entries, events?.bands, lastSeenDate),
    [events, lastSeenDate],
  );
  const sinceEntry = useMemo(
    () => selectSinceEntry(events?.entries, events?.bands, lastSeenDate),
    [events, lastSeenDate],
  );
  return { events, badge, sinceEntry };
}
