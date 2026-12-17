import { chipCounts, chipCountsOf } from '../utils/comingUpFeed.js';
import { unlistedWatches, watchedKeysFor } from '../utils/watchedDates.js';
import { entrySubject, outsideLineText } from '../utils/comingUpOutside.js';
import { warningDoorWindow } from '../utils/warningLens.js';
import { isEntryOpen } from '../utils/comingUpOpen.js';

/**
 * The React-free steps of the Further ahead section (FurtherAhead.jsx): what the served feed, the reader's watches and
 * the chosen chip say about what to draw. Each is a small pure function of its arguments; nothing here derives a new
 * fact (the client only decides what to show of what the server served).
 */

/** The select press of a layout with no detail panel. */
const noop = () => {};

/** Served counts default to zero, matching a payload that has not arrived yet or a degraded
 * legacy shape ({@code {entries: []}}, which carries no {@code counts} key at all). */
export const EMPTY_COUNTS = { fixed: 0, forecast: 0, byFamily: {} };

/**
 * A warning's "These N places on the map ›" (weather-warnings-plan.md section 16.6): through the Map door, withheld with
 * every other map door when the pane knows there is no forecast to map (`forecastDates` known empty).
 *
 * @param {?function} onShowOnMap the shell's map door
 * @param {?Array<string>} forecastDates the dates the reader holds a forecast for; null/undefined is "not known yet"
 * @param {string} todayStr the reader's today
 * @returns {(function|undefined)} the door the warning row calls, or undefined when it is withheld
 */
export function warningMapDoorFor(onShowOnMap, forecastDates, todayStr) {
  if (!((forecastDates == null || forecastDates.length > 0) && onShowOnMap)) return undefined;
  return (warning, regionId) => onShowOnMap({
    kind: 'warning',
    ...warningDoorWindow(warning, todayStr),
    warningId: warning.warningId,
    regionId: regionId ?? null,
  });
}

/**
 * The stored watches bound to one entry (the one-home rule), for the row's mark, its default and its Watch control.
 *
 * @param {boolean} watchesReady whether the favourites have loaded
 * @param {Array} dates the stored date watches
 * @param {object} entry the entry
 * @param {?Array} servedEntries the served feed's entries
 * @returns {Array} the watch keys bound to the entry, empty until the favourites are ready
 */
export function watchedKeysOfEntry(watchesReady, dates, entry, servedEntries) {
  return watchesReady ? watchedKeysFor(dates, entry, servedEntries) : [];
}

/**
 * The watches the SERVED feed does not name: a muted row each, in its date's month, so they can still be taken away.
 *
 * @param {boolean} watchesReady whether the favourites have loaded
 * @param {string} status the fetch status
 * @param {Array} dates the stored date watches
 * @param {?object} events the reconciled feed
 * @param {string} todayStr the reader's today
 * @returns {Array} the unlisted rows, empty until the favourites are ready and the feed has arrived
 */
export function unlistedOf(watchesReady, status, dates, events, todayStr) {
  return watchesReady && status === 'ready'
    ? unlistedWatches({ dates, entries: events?.entries, todayStr }) : [];
}

/**
 * Ids of the listed entries the reader watches: shown whatever the filter says.
 *
 * @param {?Array} listedEntries the listed entries
 * @param {function} watchedKeysOf entry to its watch keys
 * @returns {Set<string>} the watched ids
 */
export function watchedIdsOf(listedEntries, watchedKeysOf) {
  return new Set((Array.isArray(listedEntries) ? listedEntries : [])
    .filter((entry) => watchedKeysOf(entry).length > 0).map((entry) => entry.id));
}

/**
 * Whether entries were taken out of the served list. With nothing taken out the listed array is the served one, and the
 * chips read the served counts as they always did.
 *
 * @param {?object} events the reconciled feed
 * @param {Array} listedEntries the listed entries
 * @returns {boolean} true when the listed array is shorter than the served one
 */
export function trimmedAnyOf(events, listedEntries) {
  return Array.isArray(events?.entries) && listedEntries.length !== events.entries.length;
}

/**
 * The served counts, or zeros when the payload carries none.
 *
 * @param {?object} events the reconciled feed
 * @returns {object} the counts
 */
export function countsOf(events) {
  return events?.counts ?? EMPTY_COUNTS;
}

/**
 * How many entries the section lists.
 *
 * @param {?Array} listedEntries the listed entries
 * @returns {number} the count, zero before the feed arrives
 */
export function totalEntriesOf(listedEntries) {
  return listedEntries?.length ?? 0;
}

/**
 * The chips, counted from the list the section draws when entries were taken out, else from the served counts.
 *
 * @param {boolean} trimmedAny whether entries were taken out
 * @param {Array} listedEntries the listed entries
 * @param {object} counts the served counts
 * @returns {Array<{id: string, label: string, count: number}>} every chip
 */
export function chipsOf(trimmedAny, listedEntries, counts) {
  return trimmedAny ? chipCountsOf(listedEntries) : chipCounts(counts);
}

/**
 * A chip with nothing behind it is not drawn.
 *
 * @param {Array<{id: string, count: number}>} chips every chip
 * @returns {Array} All, and every chip with a count
 */
export function visibleChipsOf(chips) {
  return chips.filter((chip) => chip.id === 'all' || chip.count > 0);
}

/**
 * A remembered filter whose chip is not drawn reads as All (without overwriting the stored choice, which comes back if
 * the entries do).
 *
 * @param {Array<{id: string}>} visibleChips the chips drawn
 * @param {string} storedFilter the remembered filter
 * @returns {string} the filter in force
 */
export function activeFilterOf(visibleChips, storedFilter) {
  return visibleChips.some((chip) => chip.id === storedFilter) ? storedFilter : 'all';
}

/**
 * Whether the chips and the topics link are drawn: only once there is a list behind them.
 *
 * @param {string} status the fetch status
 * @param {number} totalEntries the listed count
 * @returns {boolean} true when the chips show
 */
export function chipsShown(status, totalEntries) {
  return status === 'ready' && totalEntries > 0;
}

/**
 * Whether the "no dates" note is drawn: gated on `ready`, never on the request in flight.
 *
 * @param {string} status the fetch status
 * @param {number} totalEntries the listed count
 * @param {Array} unlisted the unlisted watch rows
 * @returns {boolean} true when the empty note shows
 */
export function emptyNoteShown(status, totalEntries, unlisted) {
  return status === 'ready' && totalEntries === 0 && unlisted.length === 0;
}

/**
 * S5b-2: a Lite reader whose body the server shaped by their sub-region picks. `outsideFacts` is null on every other
 * body (Pro, Admin, enforcement off), so nothing draws and the section is unchanged. The line sits on every entry whose
 * door row finds no matching allowed place; the ONE door goes on the first such entry.
 *
 * @param {?object} outsideFacts the outside-your-picks facts, null on every other body
 * @param {string} status the fetch status
 * @param {Array} renderedEntries the entries as the page draws them
 * @returns {{byId: Map<string, {subject: string, text: string}>, doorId: ?string}} the line per entry and the door's entry
 */
export function outsideByEntryFor(outsideFacts, status, renderedEntries) {
  const byId = new Map();
  if (!outsideFacts || status !== 'ready') return { byId, doorId: null };
  let doorId = null;
  renderedEntries.forEach((entry) => {
    const subject = entrySubject(entry);
    const text = subject ? outsideLineText(subject, outsideFacts, entry.dayChips?.length === 1) : null;
    if (!text) return;
    byId.set(entry.id, { subject, text });
    if (doorId === null) doorId = entry.id;
  });
  return { byId, doorId };
}

/**
 * The one door onto the map for the outside-your-picks line: on the first entry that carries a line.
 *
 * @param {?{subject: string}} outside the entry's line, if it has one
 * @param {string} entryId the entry's id
 * @param {?string} doorId the entry that carries the door
 * @param {?object} outsideFacts the outside-your-picks facts
 * @returns {?{subject: string, count: number, zeroPicks: boolean}} the door's props, or null
 */
export function outsideDoorFor(outside, entryId, doorId, outsideFacts) {
  return outside && entryId === doorId ? {
    subject: outside.subject,
    count: outsideFacts[outside.subject].roster,
    zeroPicks: outsideFacts.zeroPicks,
  } : null;
}

/**
 * The focus-owed order of the unlisted rows and entry rows, as the page draws them (next row after a removal).
 *
 * @param {Array} monthGroups the month groups
 * @returns {Array<{kind: string, id: string}>} one stop per row
 */
export function rowOrderOf(monthGroups) {
  return monthGroups.flatMap((group) => group.items.map((item) => (item.type === 'entry'
    ? { kind: 'entry', id: item.view.id }
    : { kind: 'unlisted', id: item.row.key })));
}

/**
 * The row after an unlisted row, where focus goes when it is stopped.
 *
 * @param {Array<{kind: string, id: string}>} rowOrder the rows as drawn
 * @param {string} key the stopped row's key
 * @returns {?{kind: string, id: string}} the next row, or null when it was last or is not drawn
 */
export function nextRowAfterUnlisted(rowOrder, key) {
  const at = rowOrder.findIndex((each) => each.kind === 'unlisted' && each.id === key);
  return at >= 0 ? rowOrder[at + 1] ?? null : null;
}

/**
 * What the filter chips need of the section.
 *
 * @param {object} view the view steps (visibleChips, activeFilter)
 * @param {object} focus the focus steps (allChipRef, onChipFocus, onChipBlur)
 * @param {function} chooseFilter the chip press
 * @returns {object} the props of the chips
 */
export function chipBarProps(view, focus, chooseFilter) {
  return {
    visibleChips: view.visibleChips,
    activeFilter: view.activeFilter,
    allChipRef: focus.allChipRef,
    onChipFocus: focus.onChipFocus,
    onChipBlur: focus.onChipBlur,
    onChoose: chooseFilter,
  };
}

/**
 * What one entry row needs of the section: the outside-your-picks lines, the open and watch state, the doors and the
 * owed-focus recorder.
 *
 * @param {object} args
 * @param {object} args.view the view steps
 * @param {function} args.oweFocus the owed-focus recorder
 * @param {object} args.open the reader's open presses and their setter ({openOverrides, setOpenFor})
 * @param {object} args.doors the doors and context ({onGoToPlan, onShowOnMap, locations, warningMapDoor, todayStr})
 * @param {?{selectedId: ?string, select: function}} [args.selection] the desktop detail selection (absent on the phone layout)
 * @returns {object} the feed context renderFeedEntry reads
 */
export function feedFor({
  view, oweFocus, open, doors, selection = null,
}) {
  return {
    outsideByEntry: view.outsideByEntry,
    outsideFacts: view.outsideFacts,
    watchedKeysOf: view.watchedKeysOf,
    entryOpen: (entry) => isEntryOpen(entry, open.openOverrides, view.watchedKeysOf(entry).length > 0),
    setOpenFor: open.setOpenFor,
    oweFocus,
    onGoToPlan: doors.onGoToPlan,
    onShowOnMap: doors.onShowOnMap,
    locations: doors.locations,
    warningMapDoor: doors.warningMapDoor,
    todayStr: doors.todayStr,
    split: selection !== null,
    selectedId: selection?.selectedId ?? null,
    select: selection?.select ?? noop,
  };
}

/** The letters of a month's name the bar prints ("December" is "Dec"). */
const MONTH_BAR_LETTERS = 3;

/**
 * The month bar's chips (Fell F5h, D12): one per month that holds a row, in date order, with the row count the month
 * rule's list holds (entries and unlisted watches both). A month with nothing in it has no group, so it has no chip.
 * The bar is drawn only when there are two or more months to jump between.
 *
 * @param {Array} monthGroups the month groups as drawn
 * @returns {Array<{key: string, label: string, fullLabel: string, count: number}>} the chips, empty when fewer than
 *          two months hold rows
 */
export function monthBarOf(monthGroups) {
  if (!Array.isArray(monthGroups) || monthGroups.length < 2) return [];
  return monthGroups.map((group) => ({
    key: group.key,
    label: group.monthLabel.slice(0, MONTH_BAR_LETTERS),
    fullLabel: `${group.monthLabel} ${group.year}`,
    count: group.items.length,
  }));
}

/**
 * The entry rows as drawn, in order (unlisted watches are not selectable).
 *
 * @param {Array} monthGroups the month groups
 * @returns {Array<object>} the entry views
 */
export function entryViewsOf(monthGroups) {
  return monthGroups.flatMap((group) => group.items.filter((item) => item.type === 'entry').map((item) => item.view));
}

/**
 * Which entry the desktop detail panel shows (D12): the reader's own pick while that row is still drawn, else the first
 * watched row, else the first row; null when no entry is drawn.
 *
 * @param {Array} monthGroups the month groups
 * @param {function} watchedKeysOf entry to its watch keys
 * @param {?string} pickedId the id the reader last selected, or null
 * @returns {?string} the selected entry's id
 */
export function selectedEntryIdOf(monthGroups, watchedKeysOf, pickedId) {
  const views = entryViewsOf(monthGroups);
  if (views.length === 0) return null;
  if (pickedId && views.some((view) => view.id === pickedId)) return pickedId;
  return (views.find((view) => watchedKeysOf(view).length > 0) ?? views[0]).id;
}

/**
 * What one entry needs of the section to draw its panel: its watch keys, its open state, and the sub-regions line and
 * door it carries. Shared by the phone layout's rows and the desktop detail panel, so the two cannot disagree.
 *
 * @param {object} entry the entry view
 * @param {object} feed the feed context ({@link feedFor})
 * @returns {{watchedKeys: Array<string>, open: boolean, outsideLine: ?string, outsideDoor: ?object}} the context
 */
export function entryContextOf(entry, feed) {
  const outside = feed.outsideByEntry.byId.get(entry.id);
  const watchedKeys = feed.watchedKeysOf(entry);
  return {
    watchedKeys,
    open: feed.entryOpen(entry),
    outsideLine: outside?.text ?? null,
    outsideDoor: outsideDoorFor(outside, entry.id, feed.outsideByEntry.doorId, feed.outsideFacts),
  };
}
