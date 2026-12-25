import { useCallback, useEffect, useMemo, useState } from 'react';
import { fetchRegionDriveTimes, fetchRegions } from '../api/regionApi.js';
import { cacheGeneration, readSwrCache, writeSwrCache } from '../utils/swrCache.js';
import { originReachMap, toOrigin } from '../utils/planOrigin.js';
import { reachIsMeasured } from '../utils/reachLens.js';

/**
 * The region list and the shared drive-time matrix before their own fetches land.
 *
 * <p>Their own constants rather than a share of {@code EMPTY_ARRAY}: the matrix is a plain object
 * keyed by region id, and a shared empty is exactly how two shapes end up documented as one.
 */
export const EMPTY_REGIONS = [];
const EMPTY_MATRIX = {};
/**
 * SWR key for the two shared region reads, stored as ONE entry `{ regions, matrix }` so the pair is
 * written, read and evicted together and a fresh regions list can never sit beside a stale matrix.
 * Not role-specific: neither payload differs by reader (the matrix is "base town to roster", the
 * same for everyone), so no per-user data rides it.
 * Measured at P2f: worst case (24 regions all with a base x a 209-location roster) is 46.8 KB for
 * the matrix and 3.4 KB for the regions, ~50 KB raw (~100 KB as UTF-16) against iOS's ~5 MB, so
 * it fits beside the briefing. A write that fails is dropped by `swrCache` and costs only the
 * instant paint of these two.
 */
const REGION_ORIGIN_CACHE_KEY = 'regionOrigin:shared';
/** Admin-managed and nightly-refreshed; a week old is still the right answer to paint from. */
const REGION_CACHE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
/**
 * The frame of reference: the regions, the origin chosen from them, and the reach map planned from there.
 *
 * @param {Map<number, object>} reachById the reader's drive times from home
 * @param {Array} locations the enabled roster
 * @returns {{regions: Array, origin: ?object, setOrigin: Function, effectiveReachById: Map,
 *           reachMeasured: boolean}}
 */
export default function useRegionOrigin(reachById, locations) {
  // The cached pair, read once. Both halves or neither: an entry missing either is a miss.
  const [{ regions, regionMatrix }, setRegionOrigin] = useState(() => {
    const cached = readSwrCache(REGION_ORIGIN_CACHE_KEY, REGION_CACHE_MAX_AGE_MS);
    return Array.isArray(cached?.regions) && cached.matrix && typeof cached.matrix === 'object'
      ? { regions: cached.regions, regionMatrix: cached.matrix }
      : { regions: EMPTY_REGIONS, regionMatrix: EMPTY_MATRIX };
  });
  /**
   * The frame of reference the whole Plan tab is written from — null is home (plan §4.8).
   *
   * <p><b>In memory only, deliberately.</b> An origin is a question a reader is asking right now
   * ("what is it doing near Keswick this week"), not a preference like the rating floor — and the
   * reach tier it drops is stamped with today's date, so a persisted origin would restore a frame
   * without restoring the lens that framed it. A reload returns home, which is the state every
   * other surface in the app already assumes.
   */
  const [origin, setOriginState] = useState(null);
  /**
   * The regions and the shared region-base drive-time matrix — the origin's two inputs.
   *
   * <p><b>Both are shared, user-independent data</b>, which is the whole reason the origin can
   * exist at all: "how far is this from Keswick" is the same answer for every reader, so it may
   * ride a cacheable endpoint, where the reach map ({@code useHomeReach}) may not. They are kept apart on this side
   * of the wire too — see {@code planOrigin.js}.
   *
   * <p>Fetched once per mount rather than on the poll: a region's base is admin-managed and the
   * matrix is rewritten by a nightly job, so neither can move inside a session in a way the reader
   * would notice. The two are fetched together and committed together, state and cache: if
   * EITHER fails nothing changes, so the reader keeps the cached pair (or, on a first visit, both
   * empty, which reads as "no region has a base": search still finds nothing to plan from, the
   * chip stays on home, and nothing claims a drive it does not have). A fresh regions list is
   * never paired with a stale matrix, which could name a base whose drive times are for another.
   */
  useEffect(() => {
    const gen = cacheGeneration(); // BEFORE the awaits — the logout race in {@code WindowFirstBriefingProvider}'s comment
    Promise.all([fetchRegions(), fetchRegionDriveTimes()]).then(([rows, matrix]) => {
      const nextRegions = rows || EMPTY_REGIONS;
      const nextMatrix = matrix || EMPTY_MATRIX;
      setRegionOrigin({ regions: nextRegions, regionMatrix: nextMatrix });
      if (rows && matrix) {
        writeSwrCache(REGION_ORIGIN_CACHE_KEY, { regions: rows, matrix }, gen);
      }
    }).catch(() => {});
  }, []);

  /**
   * The reach map the page actually plans from — <b>overwritten</b> when the origin moves, never
   * extended.
   *
   * <p>P5 recorded this as a requirement: {@code spot.driveMinutes} has exactly one producer, so
   * an away figure has to replace the home one rather than sit beside it as a second field. Both
   * the reach line and the leave-by line read that one field, so a second producer would let one
   * card describe two different journeys with no test able to fail.
   *
   * <p>Null origin gives back the per-user map untouched, so the home path is byte-identical.
   */
  const effectiveReachById = useMemo(() => {
    const record = origin ? regions.find((region) => region?.id === origin.id) : null;
    // Away, a place with no matrix row is PENDING or UNROUTABLE by the base's `drivesMeasuredAt` and the place's
    // `driveTargetChangedAt` (both served; `originReachMap` derives it). Home arrives with `driveStatus` served.
    return originReachMap(origin, regionMatrix, {
      measuredAt: record?.drivesMeasuredAt ?? null,
      locations,
    }) ?? reachById;
  }, [origin, regionMatrix, regions, locations, reachById]);

  /**
   * Whether any drive is measured for the active origin — computed ONCE here (reach-scoped-card-plan D2) and
   * handed to every gate and every "within reach" wording. It is a fact about the reader and the origin, so
   * no surface may re-derive it from a subset of spots: a region with no measured spot is not a reader with no
   * measured drive. False for a reader with no postcode (and for Lite), which leaves every tier a no-op.
   */
  const reachMeasured = useMemo(() => reachIsMeasured(effectiveReachById), [effectiveReachById]);

  /**
   * Moves the origin.
   *
   * <p><b>It touches the reach lens through nothing but the default it supplies</b> (see the
   * {@code useReachLens} call in {@code WindowFirstBriefingProvider}). Two consequences, both deliberate: nothing is persisted, so a
   * reload — which returns the origin home — returns the lens with it; and the far mark, the reset
   * button and the readout all name one number, because the origin moved the default rather than
   * reaching over to move the selection.
   *
   * <p>A LITE reader is pinned to "Any" and the default gates nothing for them either way, so the
   * move changes their scope and nothing else — which is correct.
   *
   * <p>Takes a region RECORD, not a descriptor, so the caller cannot construct an origin out of a
   * baseless region: {@code toOrigin} returns null for one and the call becomes a return home.
   */
  const setOrigin = useCallback((region) => {
    setOriginState(region ? toOrigin(region) : null);
  }, []);

  return {
    regions, origin, setOrigin, effectiveReachById, reachMeasured,
  };
}
