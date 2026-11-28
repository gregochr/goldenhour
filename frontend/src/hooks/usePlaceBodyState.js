import { useState } from 'react';
import { useWarnings } from '../context/WarningsContext.jsx';
import { warningsForWindow } from '../utils/warnings.js';
import { warningInputsFor } from '../utils/locationSheet.js';
import { isWildlifeOnly } from '../utils/locationTypes.js';
import { parseUtcInstant } from '../utils/conversions.js';
import { rowKey } from './useOutcomeRatings.js';
import { useSlotRatings } from './useSlotRatings.js';
import { useClockBoundary } from './useClockBoundary.js';
import { ratingView, showsSeenChips } from '../components/map/OutcomeRatingBlock.jsx';
import { seenLabel } from '../components/map/outcomeRatingCopy.js';
import { getRewindTo } from '../utils/rewind.js';
import { isEventTimePast, AFTERGLOW_MS } from '../utils/briefingDisplay.js';

/**
 * The state the Map tab's place card keeps ABOVE its content, shared by both parents (the phone's floating
 * {@code MapCallout} and the docked {@code MapPlacePanel}; docs/engineering/map-place-panel-plan.md section 6 #2).
 *
 * <p>It lives in a hook, called by the parent and handed to {@code MapPlaceBody} as props, rather than inside the
 * body, for the reason the callout always gave: the phone card places itself from a dependency list of its own
 * props and state, and a child's private state cannot be named in it. {@code stripOpen}, {@code changing},
 * {@code adminOpen}, the rating block's layout string, the Admin list's layout string and the warning strip's
 * layout string all change the card's height, so the phone card's repaint reads them from here.
 *
 * <p>What it owns: the every-event strip's open flag, the rating block's two layout flags, the rating block's mount
 * condition and the reader's own rating for the slot, the Admin's "All ratings" rows, and the Met Office warnings for
 * the window. The strip and the rating flags reset during render when the selection (or, for the rating flags, the
 * window) changes, so a new selection never paints one frame with the previous place's state.
 *
 * @param {object} args
 * @param {?object} args.location the selected location
 * @param {?object} args.event the active EV row
 * @param {?string} args.userRole the reader's role
 * @param {?object} args.ratings {@code useOutcomeRatings}'s return value, or null
 * @param {?object} args.slotIndex the briefing slot index
 * @param {?object} args.scoreIndex the score index
 * @returns {object} the state; see the keys below
 */
export function usePlaceBodyState({
  location, event, userRole, ratings, slotIndex, scoreIndex,
}) {
  // The shared Met Office warnings (a hook, so called unconditionally by the parent).
  const served = useWarnings();
  const [stripOpen, setStripOpen] = useState(false);
  // The rating block's two layout states are OWNED here, not by the block (outcome-rating-plan.md section 1 #3, 2 #5):
  // `changing` swaps a 40px "You rated" row for the 44px grid; `adminOpen` is the Admin's "All ratings" box (O5a).
  const [changing, setChanging] = useState(false);
  const [adminOpen, setAdminOpen] = useState(false);

  const locKey = location?.id ?? location?.name ?? null;

  const isHide = isWildlifeOnly(location?.locationType);
  const slotKey = event?.eventType === 'SUNRISE' ? 'sunrise' : 'sunset';
  const placeEventTime = event?.kind === 'solar'
    ? (location?.forecastsByDate?.get?.(event.date)?.[slotKey]?.solarEventTime ?? null)
    : null;
  // The gate below asks `isEventTimePast(placeEventTime)` at render; nothing else re-renders the card at the afterglow
  // boundary, so it re-renders itself there.
  const placeEventMs = parseUtcInstant(placeEventTime)?.getTime();
  useClockBoundary(placeEventMs == null ? null : placeEventMs + AFTERGLOW_MS);
  const ratingKey = event?.kind === 'solar' && location?.id != null
    ? rowKey(location.id, event.date, event.eventType) : null;
  const ratingRoleKnown = userRole === 'ADMIN' || userRole === 'PRO_USER' || userRole === 'LITE_USER';
  const showRating = ratings != null && ratingKey != null && ratings.covers(event.date) && ratingRoleKnown
    && Boolean(event?.past) && !isHide && getRewindTo() == null && isEventTimePast(placeEventTime);
  const myRating = showRating ? (ratings.mine.get(ratingKey) ?? null) : null;
  const ratingSaving = showRating && ratings.saving.has(ratingKey);
  const ratingFailed = showRating && ratings.saveError.has(ratingKey);
  const tagSaving = showRating && Boolean(ratings.tagSaving?.has(ratingKey));
  const tagFailed = showRating && Boolean(ratings.tagSaveError?.has(ratingKey));
  const ratingState = {
    userRole, mine: myRating, changing, saving: ratingSaving, saveError: ratingFailed,
  };
  const ratingLayout = showRating
    ? `${ratingView(ratingState)}${ratingFailed ? '!' : ''}${tagFailed ? '~' : ''}`
      + `${showsSeenChips(ratingState) ? '+' : ''}`
    : null;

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
  const adminLayout = isAdmin && showRating
    ? `${adminOpen ? 'o' : 'c'}${slotRatings.loading ? 'l' : ''}${slotRatings.failed ? 'f' : ''}:${slotRatings.rows?.length ?? '-'}:${(slotRatings.rows ?? []).filter((r) => seenLabel(r.seen)).length}`
    : null;

  // Met Office warnings for this window (weather-warnings-plan.md W2): solar windows only, not for a window already
  // gone; always matched against the polled served list.
  const windowWarnings = event?.kind === 'solar' && !event.past && location
    ? warningsForWindow(served, {
      ...warningInputsFor(location, event, slotIndex, scoreIndex),
      locationId: location.id ?? null,
    })
    : [];
  // The strip's height changes when a chip arrives or leaves or the stale line flips, with nothing else moving.
  const warningLayout = served.enabled
    ? `${served.stale ? 's' : 'f'}:${windowWarnings.map((w) => `${w.warningId}${w.updated ? 'u' : ''}`).join(',')}`
    : '';

  // The strip collapses back to its default the moment the selection itself changes. Adjusted DURING RENDER (React's
  // own pattern for "reset state when a prop changes") so a fresh selection never paints one frame with the previous
  // location's strip still open.
  const [prevLocKey, setPrevLocKey] = useState(locKey);
  if (locKey !== prevLocKey) {
    setPrevLocKey(locKey);
    setStripOpen(false);
  }
  // The rating block's two states reset on a new selection OR a new window (the admin list is per spot and window).
  const blockKey = `${locKey}|${event?.id ?? ''}`;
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
    stripOpen,
    setStripOpen,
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
  };
}
