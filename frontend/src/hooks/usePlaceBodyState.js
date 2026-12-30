import { useContext, useLayoutEffect, useState } from 'react';
import { CardMemoryContext } from '../context/CardMemoryContext.js';
import { useWarnings } from '../context/WarningsContext.jsx';
import { warningsForWindow } from '../utils/warnings.js';
import { warningInputsFor } from '../utils/locationSheet.js';
import { isWildlifeOnly } from '../utils/locationTypes.js';
import { parseUtcInstant } from '../utils/conversions.js';
import { hasPlaceCard, isDayCard } from '../utils/placeCardRules.js';
import { noteSignpost } from '../utils/locationNote.js';
import { rowKey } from './useOutcomeRatings.js';
import { useSlotRatings } from './useSlotRatings.js';
import useLocationNote from './useLocationNote.js';
import useForecastHistory from './useForecastHistory.js';
import { useClockBoundary } from './useClockBoundary.js';
import { ratingView, showsSeenChips } from '../components/map/OutcomeRatingBlock.jsx';
import { seenLabel } from '../components/map/outcomeRatingCopy.js';
import { getRewindTo } from '../utils/rewind.js';
import { isEventTimePast, AFTERGLOW_MS } from '../utils/briefingDisplay.js';

/** Which place is selected, as far as the state resets care. */
function selectionKey(location) {
  return location?.id ?? location?.name ?? null;
}

/** A wood's or a bluebell wood's star is combined from two results and no table keeps it, so it has no history. */
const NO_HISTORY_TYPES = ['WOODLAND', 'BLUEBELL'];

/** THIS place's own event time for a solar window, from its stored forecast row; null otherwise. */
function solarEventTime(location, event) {
  const slotKey = event?.eventType === 'SUNRISE' ? 'sunrise' : 'sunset';
  return event?.kind === 'solar'
    ? (location?.forecastsByDate?.get?.(event.date)?.[slotKey]?.solarEventTime ?? null)
    : null;
}

/** The key the reader's rating of this place and window is held under; null where nothing can be recorded. */
function ratingKeyOf(location, event) {
  return event?.kind === 'solar' && location?.id != null
    ? rowKey(location.id, event.date, event.eventType) : null;
}

/** Whether the rating block is mounted for this place and window. Reads the app clock, so ask on every render. */
function ratingMounts({
  ratings, ratingKey, event, userRole, isHide, placeEventTime,
}) {
  const ratingRoleKnown = userRole === 'ADMIN' || userRole === 'PRO_USER' || userRole === 'LITE_USER';
  return ratings != null && ratingKey != null && ratings.covers(event.date) && ratingRoleKnown
    && Boolean(event?.past) && !isHide && getRewindTo() == null && isEventTimePast(placeEventTime);
}

/** The reader's record for the slot and what is in flight or failed for it; all empty while the block is absent. */
function ratingFlags(shown, ratings, key) {
  return {
    myRating: shown ? (ratings.mine.get(key) ?? null) : null,
    ratingSaving: shown && ratings.saving.has(key),
    ratingFailed: shown && ratings.saveError.has(key),
    tagSaving: shown && Boolean(ratings.tagSaving?.has(key)),
    tagFailed: shown && Boolean(ratings.tagSaveError?.has(key)),
  };
}

/** The rating block's layout, as a string the phone card's repaint can depend on; null without a block. */
function ratingLayoutOf(shown, state, tagFailed) {
  if (!shown) return null;
  return `${ratingView(state)}${state.saveError ? '!' : ''}${tagFailed ? '~' : ''}`
    + `${showsSeenChips(state) ? '+' : ''}`;
}

/** The Admin list's layout, likewise; null unless an ADMIN has the block. */
function adminLayoutOf(shown, open, {
  loading, failed, rows,
}) {
  if (!shown) return null;
  const tagged = (rows ?? []).filter((r) => seenLabel(r.seen)).length;
  return `${open ? 'o' : 'c'}${loading ? 'l' : ''}${failed ? 'f' : ''}:${rows?.length ?? '-'}:${tagged}`;
}

/** The warnings for a solar window that has not gone, always matched against the polled served list. */
function warningsHere(served, {
  location, event, slotIndex, scoreIndex,
}) {
  if (event?.kind !== 'solar' || event.past || !location) return [];
  return warningsForWindow(served, {
    ...warningInputsFor(location, event, slotIndex, scoreIndex),
    locationId: location.id ?? null,
  });
}

/** The warning strip's height changes when a chip arrives or leaves or the stale line flips, with nothing else moving. */
function warningLayoutOf(served, warnings) {
  return served.enabled
    ? `${served.stale ? 's' : 'f'}:${warnings.map((w) => `${w.warningId}${w.updated ? 'u' : ''}`).join(',')}`
    : '';
}

/**
 * The place's access note (access-notes-plan A2), for an ADMIN only, asked when a card is drawn on a window not past
 * ({@code wanted}). Once asked for a place it stays asked, so stepping onto a past window neither cancels nor repeats the
 * read, and a collapsed sheet keeps the answer. Anyone else passes no id, so nothing is asked.
 */
function useAccessNote(isAdmin, location, wanted) {
  const placeId = isAdmin ? (location?.id ?? null) : null;
  const [askedFor, setAskedFor] = useState(null);
  if (wanted && placeId != null && askedFor !== placeId) setAskedFor(placeId);
  return useLocationNote(placeId != null && askedFor === placeId ? placeId : null);
}

/**
 * The note's state: the read, its signpost's words, the title the signposts go to (held by a callback ref, because it
 * remounts when a past window gives way to a live one) and whether its other sections are open.
 */
function useNoteState(isAdmin, location, event, drawn, locKey) {
  const past = Boolean(event?.past);
  const accessNote = useAccessNote(isAdmin, location, drawn && !past);
  const [noteTitle, setNoteTitle] = useState(null);
  const memory = useContext(CardMemoryContext);
  const [noteOpen, setNoteOpen] = useState(() => memory.read(locKey).noteOpen ?? false);
  useLayoutEffect(() => {
    memory.write(locKey, { noteOpen });
  }, [memory, locKey, noteOpen]);
  // The note's other sections start closed on a new place; a window step keeps them as they are.
  const [prevPlace, setPrevPlace] = useState(locKey);
  if (locKey !== prevPlace) {
    setPrevPlace(locKey);
    setNoteOpen(false);
  }
  return {
    accessNote,
    noteSignpost: past ? null : noteSignpost(accessNote.note),
    noteTitle,
    setNoteTitle,
    noteOpen,
    setNoteOpen,
  };
}

/** Whether the card may show how the forecast has moved: Pro or Admin, a sunrise or sunset of a place with one. */
function mayShowHistory({ userRole, location, event, isHide, travelDay }) {
  if (userRole !== 'ADMIN' && userRole !== 'PRO_USER') return false;
  if (event?.kind !== 'solar' || location?.id == null || isHide) return false;
  const types = [location.locationType ?? []].flat();
  return !travelDay && getRewindTo() == null && !types.some((t) => NO_HISTORY_TYPES.includes(t));
}

/** The history of the window on screen, or null where the card shows none. */
function useMoved({
  drawn, userRole, location, event, isHide, travelDay, rating, ratingKnown,
}) {
  const cardStars = Number.isFinite(rating) ? Math.round(rating) : null;
  return useForecastHistory({
    wanted: drawn && mayShowHistory({ userRole, location, event, isHide, travelDay }),
    locationId: location?.id ?? null,
    date: event?.date ?? null,
    type: event?.eventType ?? null,
    cardStars,
    cardKnown: cardStars != null || Boolean(ratingKnown),
  });
}

/**
 * The state the Map tab's place card keeps ABOVE its content, shared by both parents (the phone's floating
 * {@code MapCallout} and the docked {@code MapPlacePanel}; docs/engineering/map-place-panel-plan.md section 6 #2).
 *
 * <p>It lives in a hook, called by the parent and handed to {@code MapPlaceBody} as props, rather than inside the
 * body, for the reason the callout always gave: the phone card places itself from a dependency list of its own
 * props and state, and a child's private state cannot be named in it. {@code changing},
 * {@code adminOpen}, the rating block's layout string, the Admin list's layout string and the warning strip's
 * layout string all change the card's height, so the phone card's repaint reads them from here.
 *
 * <p>What it owns: the rating block's two layout flags, the rating block's mount
 * condition and the reader's own rating for the slot, the Admin's "All ratings" rows, and the Met Office warnings for
 * the window, and an ADMIN's access note, and how the forecast has moved (Pro and Admin). The rating flags reset during render when the selection or the window changes, so a new selection never paints one frame with the previous place's state.
 *
 * @param {object} args
 * @param {?object} args.location the selected location
 * @param {?object} args.event the active EV row
 * @param {boolean} [args.dayMode] the tab has no event: a wildlife hide then still has a card
 * @param {?string} args.userRole the reader's role
 * @param {?object} args.ratings {@code useOutcomeRatings}'s return value, or null
 * @param {?object} args.slotIndex the briefing slot index
 * @param {?object} args.scoreIndex the score index
 * @param {boolean} [args.travelDay] the window falls on a travel day
 * @param {?number} [args.rating] the rating the card prints, which the history must agree with
 * @param {boolean} [args.ratingKnown] whether that answer has arrived
 * @returns {object} the state; see the keys below
 */
export function usePlaceBodyState({
  location, event, dayMode, userRole, ratings, slotIndex, scoreIndex, travelDay, rating, ratingKnown,
}) {
  // The shared Met Office warnings (a hook, so called unconditionally by the parent).
  const served = useWarnings();
  // The rating block's two layout states are OWNED here, not by the block (outcome-rating-plan.md section 1 #3, 2 #5):
  // `changing` swaps a 40px "You rated" row for the 44px grid; `adminOpen` is the Admin's "All ratings" box (O5a).
  const locKey = selectionKey(location);
  const blockKey = `${locKey}|${event?.id ?? ''}`;
  // What the card swapped out for this one had open for the same window (`utils/cardMemory.js`).
  const memory = useContext(CardMemoryContext);
  const keptBlock = () => {
    const kept = memory.read(locKey).block;
    return kept?.key === blockKey ? kept : null;
  };
  const [changing, setChanging] = useState(() => keptBlock()?.changing ?? false);
  const [adminOpen, setAdminOpen] = useState(() => keptBlock()?.adminOpen ?? false);
  useLayoutEffect(() => {
    memory.write(locKey, { block: { key: blockKey, changing, adminOpen } });
  }, [memory, locKey, blockKey, changing, adminOpen]);

  const isHide = isWildlifeOnly(location?.locationType);
  const placeEventTime = solarEventTime(location, event);
  // The gate below asks `isEventTimePast(placeEventTime)` at render; nothing else re-renders the card at the afterglow
  // boundary, so it re-renders itself there.
  const placeEventMs = parseUtcInstant(placeEventTime)?.getTime();
  useClockBoundary(placeEventMs == null ? null : placeEventMs + AFTERGLOW_MS);
  const ratingKey = ratingKeyOf(location, event);
  const showRating = ratingMounts({
    ratings, ratingKey, event, userRole, isHide, placeEventTime,
  });
  const {
    myRating, ratingSaving, ratingFailed, tagSaving, tagFailed,
  } = ratingFlags(showRating, ratings, ratingKey);
  const ratingLayout = ratingLayoutOf(showRating, {
    userRole, mine: myRating, changing, saving: ratingSaving, saveError: ratingFailed,
  }, tagFailed);

  // The Admin's "All ratings" list (O5a, plan section 2 #7): ADMIN only, and only while the block itself is mounted
  // for this slot.
  const isAdmin = userRole === 'ADMIN';
  const slotRatings = useSlotRatings({
    enabled: isAdmin && showRating,
    locationId: location?.id ?? null,
    date: event?.date ?? null,
    eventType: event?.eventType ?? null,
    open: adminOpen,
  });
  const adminLayout = adminLayoutOf(isAdmin && showRating, adminOpen, slotRatings);

  const drawn = hasPlaceCard(location, event, isDayCard(event, dayMode, isHide));
  const note = useNoteState(isAdmin, location, event, drawn, locKey);
  const moved = useMoved({
    drawn, userRole, location, event, isHide, travelDay, rating, ratingKnown,
  });

  // Met Office warnings for this window (weather-warnings-plan.md W2).
  const windowWarnings = warningsHere(served, {
    location, event, slotIndex, scoreIndex,
  });
  const warningLayout = warningLayoutOf(served, windowWarnings);

  // The rating block's two states reset on a new selection OR a new window (the admin list is per spot and window).
  const [prevBlockKey, setPrevBlockKey] = useState(blockKey);
  if (blockKey !== prevBlockKey) {
    setPrevBlockKey(blockKey);
    setChanging(false);
    setAdminOpen(false);
  }
  return {
    locKey,
    blockKey,
    isHide,
    changing,
    setChanging,
    adminOpen,
    setAdminOpen,
    showRating,
    ratingKey,
    myRating,
    ratingSaving,
    ratingFailed,
    tagSaving,
    tagFailed,
    ratingLayout,
    isAdmin,
    slotRatings,
    adminLayout,
    windowWarnings,
    warningLayout,
    moved,
    placeEventTime,
    ...note,
  };
}
