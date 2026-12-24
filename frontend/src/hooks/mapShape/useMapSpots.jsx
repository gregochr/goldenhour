import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { addAskPickSpots, buildSpot } from '../../utils/mapViewModel.js';
import { tideViewSignature } from '../../utils/mapTideFit.js';

/** Prototype: lifted from MapView by the shape codemod. */
export function useMapSpots({
  bounds_Out, datesOut, fieldOut, props, ratingsOut, reachOut, tideCuesOut, windowStateOut,
}) {
  const { activeStates } = fieldOut;
  const { activeWindowPast } = datesOut;
  const { askPicks, askSelectedRank, date, locations, outcomeRatings } = props;
  const { driveMinutesFor } = reachOut;
  const { eventType } = windowStateOut;
  const {
    getRatingForLocation, getTideOnLightForLocation, scopedVisibleLocations, selectedLoc, stoodPlaces,
  } = ratingsOut;
  const { tideBoundsRef, tideBoundsVersion, tidePoolsRef, tideRenderedSigRef } = bounds_Out;
  const { tideBoundsSeen, tideCuesOn, tideGatePool, tidePeekShown } = tideCuesOut;
  /**
   * The Tide peek button's one-shot pulse (map-mobile-sheet-plan.md §3 M5 task 3) — plays once on a
   * false → true transition of `tidePeekShown` (`tideCuesOn` for PRO), ARMED ONLY after the first bounds-backed evaluation.
   *
   * <p>`tideViewBounds` is `null` until `BoundsTracker`'s own mount effect reports the real
   * viewport (declared above, alongside `handleTideBounds`), so a coastal Worth-it window's FIRST
   * resolved visibility is itself a post-mount `false → true` — pulsing on it would fire on every
   * load of a tide-eligible window, not on a genuine change (a Codex finding on the plan's M0). The
   * ref is therefore seeded, never compared, on the first render whose `tideViewBounds` is not
   * null; only renders after that seed ever set the pulse.
   *
   * <p>Declared here (a hook, so it must run unconditionally, ahead of the
   * {@code if (!date || locations.length === 0)} early return a few hundred lines down) rather than
   * beside {@code tideCloseGateRef} above: unlike that ref's hand-off, this effect needs
   * {@code tideCuesOn} and {@code tideViewBounds} as VALUES, not a ref written after the return, and
   * both are already in scope here.
   */
  const tidePulseArmedRef = useRef({ armed: false, prevTideVisible: false });
  const [tidePulse, setTidePulse] = useState(false);
  useEffect(() => {
    if (!tideBoundsSeen) return; // no bounds report yet — nothing to arm or compare against
    const state = tidePulseArmedRef.current;
    if (!state.armed) {
      // The seed render: record where things stand, but this is the baseline, never a transition.
      state.armed = true;
      state.prevTideVisible = tidePeekShown;
      return;
    }
    if (!state.prevTideVisible && tidePeekShown) setTidePulse(true);
    state.prevTideVisible = tidePeekShown;
  }, [tidePeekShown, tideBoundsSeen]);
  /** Clears the pulse on the animation's own `animationend` (`MapPeekSheet`'s `onTidePulseEnd`) —
   * never a timer, which could race a second transition landing mid-animation. Under
   * `prefers-reduced-motion: reduce` the CSS drops the animation outright (this file's existing
   * convention), so the class simply sits inert until the next genuine transition overwrites it;
   * either way nothing ever double-pulses, since `setTidePulse(true)` above is idempotent. */
  const clearTidePulse = useCallback(() => setTidePulse(false), []);
  /**
   * The Layers Tide segment's own save-failure announcement (map-mobile-sheet-plan.md §3 M5 task
   * 4) — folded into the tab's ONE status region (`components/map/MapStatusAndDoors.jsx`), never a second live region.
   * `saveTideMode` itself already reverts `mapTideMode` to the hook's last-persisted baseline on a
   * failure (`useReaderSettings.js`'s own doc), so this state carries only the WORDS a screen
   * reader needs, cleared the instant a later press succeeds or is itself in flight.
   */
  const [tideModeSaveFailed, setTideModeSaveFailed] = useState(false);

  /**
   * The Map tab's label catalogue (map-tab-v2-plan.md §3 P8) — `MapLabels`' own "named" pool,
   * `scopedVisibleLocations`, the un-scoped `visibleLocations` narrowed by scope. Joined with the
   * current window's rating via the SAME accessor the star-threshold filter uses
   * (`getRatingForLocation`).
   *
   * <p>⚠️ Appends the SELECTED location's own row when the pool's filters have dropped it (PR #734
   * review): {@code chipCandidates}' own "the selected location always gets its chip" guarantee
   * (P8) can only force a chip for a spot that actually exists in the array it is handed — a
   * selection resolved from the full roster (see {@code selectedLoc}'s own comment) but absent from
   * this FILTERED one got a ring and a callout with no chip to anchor beside. Pushed rather than
   * unshifted: {@code chipCandidates}' own selected-name handling already moves it to the front.
   */
  const spotOf = useCallback((loc) => buildSpot({
    loc,
    tide: getTideOnLightForLocation(loc),
    rating: getRatingForLocation(loc),
    driveMinutes: driveMinutesFor(loc.id),
    tideCuesOn,
    activeStates,
    activeWindowPast,
    outcomeRatings,
    date,
    eventType,
  }), [
    getRatingForLocation, getTideOnLightForLocation, driveMinutesFor, tideCuesOn,
    activeWindowPast, outcomeRatings, date, eventType, activeStates,
  ]);
  const labelSpots = useMemo(() => {
    const spots = scopedVisibleLocations.map(spotOf);
    // A selected stood-down place stays its stood label (MapLabels keeps it, `data-selected`), so it is not
    // pushed here as an ordinary chip - that would unmount the focused label (stood-down-place-labels-plan.md).
    if (selectedLoc && !spots.some((s) => s.name === selectedLoc.name)
      && !stoodPlaces.some((p) => p.name === selectedLoc.name)) {
      spots.push(spotOf(selectedLoc));
    }
    // ⚠️ Ask PhotoCast's picks (F3, plan §2.7). Every pick is on the map: one the reader's rating
    // floor, subject chips or scope removed is APPENDED, exactly as the selected location is above,
    // because the answer named it and a numbered card with no number on the map is the failure. The
    // pick rides on the spot as `askPick` — the card's own facts for the PICK'S window (rank, short
    // window, that window's rating and verdict) — so the chip draws those and not the active window's
    // `rating`, which the spot keeps for everything else that reads it. Identity is id first, name
    // second (`heatSpots`' doctrine). A place may win MORE than one pick — a ranking follow-up over the
    // thread's own picks can return one place at two windows — and the map has one position per place,
    // so it is ONE chip carrying every rank it won (`askPick.ranks`, present only then, so a single-pick
    // place's `askPick` is exactly what it was). The chip is `selected` when ANY of its picks is, and
    // shows the facts of the chosen pick (else the lowest rank's); `selectedRank` says which, so a press
    // can move on to the next. The camera keys on the selection's nonce and the place's position, never
    // on a rank, so choosing either pick flies to the one chip. A pick whose location the catalogue does
    // not hold, or holds without coordinates, has nowhere to be drawn and is skipped.
    if (askPicks.length > 0) addAskPickSpots(spots, { askPicks, askSelectedRank, locations, spotOf });
    return spots;
  }, [
    scopedVisibleLocations, selectedLoc, spotOf, locations, askPicks, askSelectedRank, stoodPlaces,
  ]);
  // P4d: what `handleTideBounds` compares a new report against. Refreshed after every render that changed a
  // pool or took a bounds bump, so the stored signature is always the one the screen is showing (a pool
  // change with the viewport still must update it, or a later pan could be judged against a stale answer).
  // A LAYOUT effect, on purpose: `HeatBoundsController`'s synchronous refit fires `moveend` from a child's
  // PASSIVE effect in the same commit as a pool change (a scope switch), and layout effects all run before
  // any passive one, so the report is judged against this commit's pools, never the previous ones. The report
  // is heard at all only because `BoundsTracker`'s handlers keep one identity, so it stays subscribed.
  useLayoutEffect(() => {
    tidePoolsRef.current = { gatePool: tideGatePool, stripPool: labelSpots };
    tideRenderedSigRef.current = tideBoundsVersion > 0
      ? tideViewSignature(tideBoundsRef.current, tideGatePool, labelSpots) : null;
  }, [tideGatePool, labelSpots, tideBoundsVersion]);

  return { clearTidePulse, labelSpots, setTideModeSaveFailed, spotOf, tideModeSaveFailed, tidePulse };
}