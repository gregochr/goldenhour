import {
  useCallback, useEffect, useMemo, useRef, useState,
} from 'react';
import { buildChronology } from '../utils/comingUpFeed.js';
import { readFurtherAheadFilter, writeFurtherAheadFilter } from '../utils/furtherAheadFilter.js';
import { readOpenOverrides, writeOpenOverrides } from '../utils/comingUpOpen.js';
import { comingUpOutsideFacts } from '../utils/comingUpOutside.js';
import { useWindowFirstBriefing } from '../context/WindowFirstBriefingContext.jsx';
import useListedFeed from '../hooks/useListedFeed.js';
import {
  activeFilterOf, chipsOf, countsOf, outsideByEntryFor, rowOrderOf, totalEntriesOf, trimmedAnyOf, unlistedOf,
  visibleChipsOf, watchedIdsOf, watchedKeysOfEntry,
} from './furtherAheadModel.js';

/**
 * What the Further ahead section draws, step by step: the listed feed, the reader's watches, the chips and the one
 * chronology (FurtherAhead.jsx's body used to hold every one of these inline).
 *
 * @param {object} args
 * @param {?object} args.wireEvents the served feed
 * @param {?Set<string>} args.graduatedIds ids of the entries This week already shows as lanes
 * @param {?string} args.comingUpLastSeenDate the reader's stored last-seen date
 * @param {string} args.status the fetch status
 * @param {string} args.todayStr the reader's today
 * @param {?Array<string>} args.forecastDates the dates the reader holds a forecast for
 * @param {?Array} args.locations the served enabled roster
 * @param {string} args.storedFilter the remembered chip
 * @param {object} args.favourites the favourites context value
 * @returns {object} the feed, chips, month groups, outside-your-picks lines and the row order
 */
export default function useFurtherAheadView({
  wireEvents, graduatedIds, comingUpLastSeenDate, status, todayStr, forecastDates, locations, storedFilter, favourites,
}) {
  // Met Office warning entries (W3b) are reconciled against the polled warnings, and the entries This week draws as
  // lanes are taken out, in ONE place shared with the "Further ahead ↓" jump (`hooks/useListedFeed.js`), so the badge on
  // the jump and on this heading are the same number and neither counts an entry this section does not list.
  const {
    events, listedEntries, badge, sinceEntry,
  } = useListedFeed(wireEvents, graduatedIds, comingUpLastSeenDate);
  const { allowedLocationIds } = useWindowFirstBriefing();
  const watchesReady = favourites.status === 'ready';
  const servedEntries = events?.entries;
  const watchedKeysOf = useCallback(
    (entry) => watchedKeysOfEntry(watchesReady, favourites.dates, entry, servedEntries),
    [watchesReady, favourites.dates, servedEntries],
  );
  const unlisted = useMemo(
    () => unlistedOf(watchesReady, status, favourites.dates, events, todayStr),
    [watchesReady, status, favourites.dates, events, todayStr],
  );
  const watchedIds = useMemo(
    () => watchedIdsOf(listedEntries, watchedKeysOf),
    [listedEntries, watchedKeysOf],
  );
  const trimmedAny = trimmedAnyOf(events, listedEntries);
  const counts = countsOf(events);
  const totalEntries = totalEntriesOf(listedEntries);
  const chips = useMemo(
    () => chipsOf(trimmedAny, listedEntries, counts),
    [trimmedAny, listedEntries, counts],
  );
  const visibleChips = useMemo(() => visibleChipsOf(chips), [chips]);
  const activeFilter = activeFilterOf(visibleChips, storedFilter);
  const monthGroups = useMemo(
    () => buildChronology(
      listedEntries, todayStr, activeFilter, comingUpLastSeenDate, forecastDates, { keepIds: watchedIds, unlisted },
    ),
    [listedEntries, todayStr, activeFilter, comingUpLastSeenDate, forecastDates, watchedIds, unlisted],
  );
  const renderedEntries = useMemo(() => monthGroups.flatMap((group) => group.entries), [monthGroups]);
  const outsideFacts = useMemo(
    () => comingUpOutsideFacts(locations, allowedLocationIds),
    [locations, allowedLocationIds],
  );
  const outsideByEntry = useMemo(
    () => outsideByEntryFor(outsideFacts, status, renderedEntries),
    [outsideFacts, status, renderedEntries],
  );
  const rowOrder = useMemo(() => rowOrderOf(monthGroups), [monthGroups]);
  return {
    badge,
    sinceEntry,
    watchedKeysOf,
    unlisted,
    totalEntries,
    visibleChips,
    activeFilter,
    monthGroups,
    outsideFacts,
    outsideByEntry,
    rowOrder,
  };
}

/**
 * The remembered chip (D7), read once; a chip press writes it back (and the reset a deep link makes does not).
 *
 * @returns {{sectionRef: object, storedFilter: string, chooseFilter: function}} the section's ref, the remembered chip
 *          and the press handler
 */
export function useChipFilter() {
  const [storedFilter, setStoredFilter] = useState(readFurtherAheadFilter);
  const sectionRef = useRef(null);
  /** A filter press: remembered, and the section scrolls to its top (focus stays on the chip) so the new list starts in view. */
  const chooseFilter = (filterId) => {
    setStoredFilter(filterId);
    writeFurtherAheadFilter(filterId);
    sectionRef.current?.scrollIntoView?.({ block: 'start' });
  };
  return { sectionRef, storedFilter, chooseFilter };
}

/**
 * The reader's own open and close presses, by entry id, kept for the session and overriding the default
 * (utils/comingUpOpen.js): a row starts closed unless the reader watches it.
 *
 * @returns {{openOverrides: object, setOpenFor: function}} the overrides and the setter for one entry
 */
export function useOpenOverrides() {
  const [openOverrides, setOpenOverrides] = useState(readOpenOverrides);
  useEffect(() => { writeOpenOverrides(openOverrides); }, [openOverrides]);
  const setOpenFor = (entryId, open) => setOpenOverrides((prev) => ({ ...prev, [entryId]: open }));
  return { openOverrides, setOpenFor };
}
