/**
 * The Map's drive and reach: the accessors over the reach map in force (home's, or the away origin's), the drive tier it
 * shares with the Plan bar, and the in-memory relaxation a Find pick makes. The facts about that map which need no hook
 * are built below `MapView`'s early return (`utils/mapReachFacts.js`).
 */
import { useCallback, useState } from 'react';
import {
  ANY_TIER_ID, reachIsMeasured, spotPassesReach, tierById,
} from '../utils/reachLens.js';

/**
 * @returns {object} {@code driveOverride}, the five per-place accessors, {@code passesDrive}, the drive tier and its
 *   setter, the effective filter in minutes (0 is Any) and {@code setDriveRelaxedFor}
 *
 * <p>{@code driveOff} sets the tier aside without writing it: a door whose named places must all be seen.
 */
export function useMapReach({
  heat, reachById, reachLens, reachMeasured, driveLocked, selectedLocationName, driveOff = false,
}) {
  /**
   * How far a location is, from wherever the caller is planning from.
   *
   * <p><b>An OVERWRITE, never a fallback.</b> When the reader's origin has moved to a region base
   * it hands this component a base-measured map, and a location missing from that map must read as
   * <em>unknown</em> — falling through to the reader's home figure would put two origins' journeys
   * on one screen, which is the one thing the shared/per-user seam exists to prevent. Absent an
   * override — the map at home — it reads `reachById`, the prop `WindowFirstMapPane` passes from the
   * SAME provider that feeds the Plan cards, so the tab and the Plan cards cannot disagree about a
   * drive after a refresh.
   *
   * <p>⚠️ Pre-existing bug, fixed on owner request: the override branch returned
   * {@code driveOverride.get(...)} — the whole {@code {driveMinutes, distanceMiles}} entry
   * (`originReachMap`'s own shape, `utils/planOrigin.js`) — rather than its {@code driveMinutes}
   * NUMBER, under any away origin. Every arithmetic consumer misbehaved silently: the drive-time
   * filter's {@code mins <= driveTimeFilter} compared a number against an object (always `false`,
   * so the filter matched nothing once away) and every duration rendering (the callout's Drive
   * fact, the label chips' hover tooltip) would have printed `[object Object]` the moment either
   * read a number rather than re-formatting the whole entry. It predates P9 — P9's own
   * {@code distanceMilesFor} below was built to read `reachById` directly rather than reuse this
   * one, which is what kept the callout's own miles fact from ever hitting it. Still an OVERWRITE,
   * never a fallback: a location absent from the override map reads `null`, never the home figure.
   *
   * <p>⚠️ {@code heat.beyondRegionNames} (`WindowFirstMapPane`'s own `heat` builder) is the ONE
   * read on this tab that stays deliberately HOME-ONLY and does NOT route through this accessor —
   * an away origin's scope is a single region, so "beyond your area" has nothing left to name.
   * Recorded here, per D1, so the next audit does not refile it as a leak.
   */
  const driveOverride = heat?.driveOverrideById ?? null;
  const driveMinutesFor = useCallback((locId) => {
    if (driveOverride) return driveOverride.get(Number(locId))?.driveMinutes ?? null;
    return reachById?.get(Number(locId))?.driveMinutes ?? null;
  }, [driveOverride, reachById]);
  /**
   * The reach entry for a location from the map in force (home's, or the away origin's override), for the gate that
   * narrows the scope pool by the drive tier. The SAME precedence {@code driveMinutesFor} applies.
   */
  const reachEntryFor = useCallback((locId) => (
    (driveOverride ?? reachById)?.get(Number(locId)) ?? null
  ), [driveOverride, reachById]);

  /**
   * The Map's drive tier IS the Plan bar's (reach-scoped-card-plan R3, D9): one shared {@code useReachLens} state, so
   * a tier chosen on either tab is the tier on both, and the Map's "All" is the lens's Any. It replaced the Map's own
   * {@code useState(0)}, which only caught up with the Plan on a door handoff.
   *
   * <p>⚠️ <b>Applied only where the reader's drives are measured.</b> The Plan's gate passes every spot for a reader
   * with no measured drive (nothing to gate on), and a tier that is on by default (a weekday opens on 45 min) must
   * not empty the Map of a reader whose home has no postcode. {@code reachMeasured} is the provider's once-computed
   * answer for the active origin; a standalone mount derives it from the reach map in force.
   *
   * <p>A mount with no shared lens (a test, or any host without the provider) keeps a local state pinned to Any, so it
   * draws exactly what the Map drew before. In the app the pane always hands the lens down.
   */
  const [localTierId, setLocalTierId] = useState(ANY_TIER_ID);
  const driveTier = reachLens ? reachLens.tier : tierById(localTierId);
  const selectDriveTier = reachLens ? reachLens.selectTier : setLocalTierId;
  const driveTierMeasured = reachMeasured ?? reachIsMeasured(driveOverride ?? reachById);
  // Filtering by drive time is Pro at every origin (docs/engineering/pro-features-gate-plan.md §9). The value is forced
  // to Any where it is APPLIED, not at the setters (a click, the reset and the breadcrumb all set it), so a locked
  // reader can never narrow the map by it; the count badge, the popover and the breadcrumb read this effective value.
  // A Find pick relaxes the drive filter for the Map ALONE and in memory: the shared reach lens (which persists and
  // moves the Plan bar too) is never written. The override names the place it was made for and lapses with that
  // selection, so the reader's own tier is back the moment they look at anything else.
  const [driveRelaxedFor, setDriveRelaxedFor] = useState(null);
  const driveRelaxed = driveRelaxedFor != null && driveRelaxedFor === selectedLocationName;
  const effectiveDriveTimeFilter = driveLocked || !driveTierMeasured || driveRelaxed || driveOff
    ? 0 : (driveTier?.limitMinutes ?? 0);
  /**
   * Whether the drive tier in force leaves a place on the map: the Plan's own gate ({@code spotPassesReach}) over the
   * reach map in force (the away origin's override, never falling back to home). Only an over-limit place and an
   * UNROUTABLE one (for a measured reader) are dropped; a place with no drive time yet (PENDING, or missing from the
   * map) is unknown and stays.
   */
  const passesDrive = useCallback((locId) => {
    const entry = reachEntryFor(locId);
    return spotPassesReach(
      { driveMinutes: entry?.driveMinutes ?? null, driveStatus: entry?.driveStatus ?? null },
      effectiveDriveTimeFilter > 0 ? effectiveDriveTimeFilter : null,
      driveTierMeasured,
    );
  }, [reachEntryFor, effectiveDriveTimeFilter, driveTierMeasured]);
  /** Sets the shared tier from the popover's minutes (0 is Any). */
  const setDriveTimeFilter = useCallback((minutes) => {
    selectDriveTier(minutes > 0 ? String(minutes) : ANY_TIER_ID);
  }, [selectDriveTier]);
  /**
   * The drive point the callout's Drive minutes are measured to ("Glenridding"), when the place has one
   * (reach-scoped-card-plan R1c) — read from the SAME map `driveMinutesFor` reads, so the name never describes a
   * different journey from the minutes beside it (home map at home, the override away).
   */
  const driveToFor = useCallback((locId) => {
    const entry = driveOverride ? driveOverride.get(Number(locId)) : reachById?.get(Number(locId));
    return entry?.driveTo ?? null;
  }, [driveOverride, reachById]);
  /**
   * The walk from that drive point, which the leave-by allows for (parking-spots-plan). Read from the SAME map as the
   * minutes, for the same reason as {@code driveToFor}.
   */
  const walkMinutesFor = useCallback((locId) => (
    (driveOverride ?? reachById)?.get(Number(locId))?.walkMinutes ?? null
  ), [driveOverride, reachById]);
  /**
   * Straight-line miles, for the selection callout's facts row ONLY (map-tab-v2-plan.md §3 P9) —
   * `driveMinutesFor` above never carries a mile figure at all (it is minutes-only), so the callout's own {@code distanceMiles} fact reads
   * this separate map instead.
   *
   * <p><b>Home origin only</b>, matching the reach-honesty rule the callout's own module comment
   * states: `driveOverride` set means the reader has moved to a region base, and
   * `originReachMap`'s own contract is that {@code distanceMiles} is ALWAYS null there — those miles
   * are measured from home, and printing them beside an away drive would put two different journeys
   * on one line (`utils/planOrigin.js`'s module comment). So this reads `null` outright once away,
   * rather than looking the location up in a map that would answer with the wrong journey's number.
   */
  const distanceMilesFor = useCallback((locId) => (
    driveOverride ? null : (reachById?.get(Number(locId))?.distanceMiles ?? null)
  ), [driveOverride, reachById]);

  return {
    driveOverride, driveMinutesFor, reachEntryFor, driveToFor, walkMinutesFor, distanceMilesFor, driveTier, driveTierMeasured,
    passesDrive, effectiveDriveTimeFilter, setDriveTimeFilter, setDriveRelaxedFor,
  };
}
