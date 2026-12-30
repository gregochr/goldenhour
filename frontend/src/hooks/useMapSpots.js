/**
 * The Map's label catalogue: the spots MapLabels draws ({@link useMapSpots}: the pool in scope, the selection, Ask's picks) and the big-seas
 * chips beside them ({@link useBigSeasChips}), which MapView calls after the tide hand-off.
 */
import { useCallback, useMemo } from 'react';
import { appNow } from '../utils/rewind.js';
import { bigSeasFor } from '../utils/bigSeas.js';
import { bigSeasChipItems, dropProtectedBigSeasChips, NO_BIG_SEAS_CHIPS } from '../utils/bigSeasChips.js';
import { addAskPickSpots, buildSpot } from '../utils/mapViewModel.js';

/**
 * The labelled spots, Ask's pick spots among them, and {@code spotOf}, which the topic marks build their appended
 * places with.
 */
export function useMapSpots({
  getTideOnLightForLocation, getRatingForLocation, driveMinutesFor, tideCuesOn, activeStates, activeWindowPast,
  outcomeRatings, date, eventType, scopedVisibleLocations, selectedLoc, locations, askPicks, askSelectedRank,
  isRuledOutLocation, ruledOutPool,
  ruledOutLocations, focusLensNames,
}) {
  /**
   * The Map tab's label catalogue (map-tab-v2-plan.md §3 P8) — `MapLabels`' own "named" pool,
   * `scopedVisibleLocations`, the un-scoped `visibleLocations` narrowed by scope. Joined with the
   * current window's rating via the SAME accessor the star-threshold filter uses
   * (`getRatingForLocation`).
   *
   * <p>⚠️ Appends the SELECTED location's own row when the pool's filters have dropped it (PR #734
   * review): {@code chipCandidates}' own "the selected location always gets its chip" guarantee
   * (P8) can only force a chip for a spot that actually exists in the array it is handed — a
   * selection resolved from the full roster (see {@code selectedLoc}'s own comment in `hooks/useMapPlacePools.js`) but absent from
   * this FILTERED one got a ring and a callout with no chip to anchor beside. Pushed rather than
   * unshifted: {@code chipCandidates}' own selected-name handling already moves it to the front.
   */
  const spotOf = useCallback((loc) => buildSpot({
    loc,
    tide: getTideOnLightForLocation(loc),
    rating: getRatingForLocation(loc),
    ruledOut: isRuledOutLocation(loc),
    driveMinutes: driveMinutesFor(loc.id),
    tideCuesOn,
    activeStates,
    activeWindowPast,
    outcomeRatings,
    date,
    eventType,
    focusLensNames,
  }), [
    getRatingForLocation, isRuledOutLocation, getTideOnLightForLocation, driveMinutesFor, tideCuesOn,
    activeWindowPast, outcomeRatings, date, eventType, activeStates, focusLensNames,
  ]);
  const labelSpots = useMemo(() => {
    const spots = scopedVisibleLocations.map(spotOf);
    if (selectedLoc && !spots.some((s) => s.name === selectedLoc.name)) {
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
    scopedVisibleLocations, selectedLoc, spotOf, locations, askPicks, askSelectedRank,
  ]);

  /** The ruled-out places a region's name label is built over, whatever the filters left. */
  const ruledOutSpots = useMemo(() => ruledOutPool.map(spotOf), [ruledOutPool, spotOf]);
  /** The region panel's: every ruled-out place, since its rated rows are narrowed by neither dark sky nor a lens. */
  const panelRuledOutSpots = useMemo(() => ruledOutLocations.map(spotOf), [ruledOutLocations, spotOf]);

  /** The pick spots that actually reached the map — what dims the rest and what the camera frames. */
  const askPickSpots = labelSpots.filter((spot) => spot.askPick);
  const askActive = askPickSpots.length > 0;

  return { spotOf, labelSpots, ruledOutSpots, panelRuledOutSpots, askPickSpots, askActive };
}

/** The big-seas chips for the window on screen, and the selection the callout's High-water lead reads. */
export function useBigSeasChips({
  bigSeas, activeMapEvent, mapEvents, locations, driveMinutesFor, labelSpots, zoom, heatOffered,
}) {
  // ── The big-seas chips (big-seas plan F2) ─────────────────────────────────────────────────────────
  // ONE list, which both label layers draw and the legend key's condition reads, so the key can never
  // name chips that are not there. Joined to the FULL roster by id, never to `labelSpots`, which drops
  // ruled-out places and anything under the star floor (the storm-day case). Imported from the leaf
  // `bigSeasChips.js`, not `mapLabels.js`, so this file keeps clear of `d3-geo` (the lazy chunks').
  const bigSeasSelection = bigSeasFor(bigSeas, activeMapEvent, mapEvents, appNow());
  const bigSeasDay = bigSeasSelection.form === 'full' ? bigSeasSelection.day : null;
  const bigSeasRoster = useMemo(() => {
    if (!bigSeasDay) return null;
    return new Map(locations.map((loc) => [loc.id, {
      name: loc.name,
      lat: loc.lat,
      lon: loc.lon,
      regionName: loc.regionName,
      driveMinutes: driveMinutesFor(loc.id),
    }]));
  }, [bigSeasDay, locations, driveMinutesFor]);
  const bigSeasEvKind = activeMapEvent?.kind ?? null;
  const bigSeasEvType = activeMapEvent?.eventType ?? null;
  const bigSeasEvPast = Boolean(activeMapEvent?.past);
  // The Ask picks' places, so their ordinary chips are never suppressed for a big-seas chip.
  const askPickNames = useMemo(
    () => new Set(labelSpots.filter((spot) => spot.askPick).map((spot) => spot.name)),
    [labelSpots],
  );
  const bigSeasChips = useMemo(() => {
    if (!bigSeasDay || !bigSeasRoster) return NO_BIG_SEAS_CHIPS;
    const items = bigSeasChipItems(
      bigSeasDay,
      bigSeasRoster,
      zoom,
      { kind: bigSeasEvKind, eventType: bigSeasEvType, past: bigSeasEvPast },
    );
    // The selected place KEEPS its big-seas chip (it is the button just pressed; unmounting it would
    // drop focus to <body>); only an Ask pick displaces one.
    return dropProtectedBigSeasChips(items, { askNames: askPickNames });
  }, [bigSeasDay, bigSeasRoster, zoom, bigSeasEvKind, bigSeasEvType, bigSeasEvPast, askPickNames]);
  /** Whether chips are drawn: the one condition the chip mounts and the legend key share. */
  const bigSeasShown = heatOffered && bigSeasChips.length > 0;

  return { bigSeasSelection, bigSeasDay, bigSeasChips, bigSeasShown };
}
