import { areaRegions } from './planningArea.js';
import { DRIVE_UNROUTABLE } from './reachLens.js';

/**
 * The origin — the frame of reference the whole Plan tab is written from (plan §4.8, D5).
 *
 * <p>Home is the default and was the only one through P6, which is why every phase before this
 * was written origin-agnostic. Moving the origin to a region is the design's headline state: it
 * decides <b>the pool</b> (which spots the page is about), <b>the frame</b> (what all six
 * thumbnails and the row maps are fitted to), <b>the drive figures</b> (and therefore the reach
 * gate, the far mark and the leave-by line), and <b>the lens label</b>. The prototype states it in
 * one line — "a region is Plan with the origin moved" — and this module is where that sentence is
 * made mechanical, so no surface can implement half of it.
 *
 * <h2>⚠️ The shared matrix and the per-user reach map must never mix</h2>
 *
 * <p>Two different questions produce two different numbers here, and they arrive over two
 * endpoints that are deliberately on opposite sides of the caching seam: {@code
 * GET /api/user/settings/reach} answers "how far is this from your house" and is never
 * ETag-revalidated (a revalidated body persists to a browser HTTP cache JavaScript cannot evict on
 * logout); {@code GET /api/regions/drive-times} answers "how far is this from Keswick", which is
 * the same for every reader, and rides the shared cacheable payload.
 *
 * <p>So {@link originReachMap} builds its map from the shared matrix <b>alone</b>. In particular it
 * does not borrow {@code distanceMiles} from the per-user map to fill the gap: those miles are
 * measured from the reader's home, and printing them beside an away drive time would put two
 * different journeys in one line — the single most damaging thing this feature could do, because
 * the leave-by line is derived from exactly these figures and a reader acts on a departure time
 * without checking it. Absent is the honest answer, and the spot card already renders a drive with
 * no distance.
 *
 * <h2>What the origin may filter, and what it may not</h2>
 *
 * <p>Plan §3's rule stands unchanged: the reach <em>lens</em> never filters the field. The origin
 * is a different thing and is allowed to choose the scope — that is what §4.8 specifies it for,
 * and it is the same licence {@code planningArea} already holds for framing. The distinction is
 * whose property the filter is about: how far you would drive belongs to the reader and may not
 * touch the field; <em>where you are planning from</em> is the question the reader just asked.
 */

/**
 * The reach tier an origin move selects — the design's "reach auto-drops to 1h 30".
 *
 * <p>An away base is somewhere you are staying, so the drives are short and the honest default is
 * tighter than the one derived for a day trip from home. It is a tier <em>id</em> rather than a
 * threshold because that is what {@code useReachLens.selectTier} takes, and the label is derived
 * from the threshold there — the one place it is allowed to be written down.
 */
export const AWAY_TIER_ID = '90';

/**
 * How far before a base's last full measurement a place may have moved and still read PENDING.
 *
 * <p>The client twin of the server's {@code DriveTimeRefreshJob.ROSTER_VISIBILITY_MARGIN} (one hour), which
 * {@code DriveStatus.of} applies to the home status the same way. A place whose routing point changed within
 * this margin BEFORE the stamp may not have been visible to the roster read that produced it, so it reads
 * PENDING (kept by every tier), never UNROUTABLE. Keep the two in step.
 */
export const ROSTER_VISIBILITY_MARGIN_MS = 60 * 60 * 1000;

/** Milliseconds since the epoch for a served timestamp, or null when absent or unparseable. */
function servedMs(value) {
  if (typeof value !== 'string' || value === '') return null;
  // A region's stamp is an Instant ("...Z"); a location's `driveTargetChangedAt` is a UTC wall-clock
  // `LocalDateTime` with no zone designator, which `Date.parse` would read as LOCAL time.
  const zoned = /(Z|[+-]\d{2}:?\d{2})$/.test(value) ? value : `${value}Z`;
  const ms = Date.parse(zoned);
  return Number.isFinite(ms) ? ms : null;
}

/**
 * What a missing drive from a region base is: PENDING, or UNROUTABLE (reach-scoped-card-plan D1).
 *
 * <p>The away counterpart of the server's {@code DriveStatus.of}, derived here because the matrix
 * ({@code GET /api/regions/drive-times}) keeps its shape: UNROUTABLE needs the base fully measured
 * ({@code region.drivesMeasuredAt}) after the place's routing point last changed
 * ({@code location.driveTargetChangedAt}), by more than {@link ROSTER_VISIBILITY_MARGIN_MS}. Either input
 * absent, or unparseable, reads PENDING: unknown, never a guess at "no route".
 *
 * @param {?string} measuredAt      the base's last full-measurement stamp ({@code drivesMeasuredAt})
 * @param {?string} targetChangedAt the place's {@code driveTargetChangedAt}
 * @returns {'PENDING'|'UNROUTABLE'} the status of a drive that has no row
 */
export function missingDriveStatus(measuredAt, targetChangedAt) {
  const measured = servedMs(measuredAt);
  const changed = servedMs(targetChangedAt);
  if (measured == null || changed == null) return 'PENDING';
  return changed < measured - ROSTER_VISIBILITY_MARGIN_MS ? DRIVE_UNROUTABLE : 'PENDING';
}

/**
 * Whether a region can be an origin at all.
 *
 * <p>A base is admin-entered and nullable: a region's centroid is frequently offshore, so every
 * drive time computed from it would measure a journey nobody can make, and the backend rejects a
 * partial base for the same reason. A baseless region is still <em>found</em> by search — it is
 * only "Plan from here" that is disabled, with a title saying why, because hiding it would make
 * the search look broken for a region the reader can plainly see on the map.
 *
 * @param {?object} region a region record from {@code GET /api/regions}
 * @returns {boolean} true when the region carries a complete base
 */
export function canBeOrigin(region) {
  return Boolean(region)
    && typeof region.baseName === 'string' && region.baseName.trim() !== ''
    && typeof region.baseLat === 'number' && Number.isFinite(region.baseLat)
    && typeof region.baseLon === 'number' && Number.isFinite(region.baseLon);
}

/**
 * Whether a region may be planned from <em>right now</em>, and which test refused it.
 *
 * <h2>Why this is one function and not two inline ladders</h2>
 *
 * <p>Search has asked this question since M3, and the area sheet asks the same one. Two ladders
 * would be two answers — a region the search box calls unplannable and another surface offers
 * anyway, one dialog apart.
 *
 * <p>Three disqualifiers: <b>switched off</b> (the briefing carries no event summaries for it at
 * all, so every window would land on the away empty state), <b>no base town</b>
 * ({@link canBeOrigin} — every drive would measure a journey from a point that is frequently
 * offshore), and <b>already the origin</b> (a control with no visible effect, which plan §3 rule 14
 * bans outright). They do not subsume one another — a region can be off, baseless AND current — so
 * a caller wording a single sentence picks by <em>precedence</em>, and both callers here take them
 * in that order.
 *
 * <h2>⚠️ It returns the VERDICT and never the words, and that is a correction</h2>
 *
 * <p>The first cut returned a ready-made {@code reason} string and both surfaces printed it. The
 * strings were written for a dropdown row whose subject is a region, and on the sheet the subject is
 * a <em>place</em>: "You are already planning from here", under a heading reading <b>Bamburgh</b>,
 * claims the origin is Bamburgh — false, and it is the commonest of the three, since every local
 * place a reader opens after moving the origin hits it. The other two named no region at all on a
 * surface where the affirmative sibling does ({@code Plan from Northumberland}). So the shared thing
 * is the test; each surface writes its own sentence about its own subject.
 *
 * @param {?object} region          a region record from {@code GET /api/regions}
 * @param {*}       [currentOriginId] the id of the origin in force, or null at home
 * @returns {{can: boolean, current: boolean, off: boolean, based: boolean}}
 */
export function originAction(region, currentOriginId = null) {
  const off = region?.enabled === false;
  const based = canBeOrigin(region);
  const current = Boolean(region) && currentOriginId != null && region.id === currentOriginId;
  return { can: Boolean(region) && !off && based && !current, current, off, based };
}

/**
 * The origin descriptor for a region, or null when it cannot be one.
 *
 * <p>Three fields and no more: the id keys the drive-time matrix, the name keys the spot pool
 * (regions join by name across the two payloads — see {@code heatSpots.js}), and the base name is
 * what the chip and the lens label print. Nothing here carries a rating, a count or a verdict:
 * those are all the forecast's answers and are read off the payload each render, so an origin can
 * never go stale against the forecast it frames.
 *
 * @param {?object} region a region record from {@code GET /api/regions}
 * @returns {?{id: *, name: string, baseName: string}} the origin, or null
 */
export function toOrigin(region) {
  if (!canBeOrigin(region)) return null;
  return { id: region.id, name: region.name, baseName: region.baseName.trim() };
}

/**
 * Where each roster place's drive is measured to, for the places that have a drive point.
 *
 * @param {Array<{id: *, drivePointName: ?string}>} roster the places
 * @returns {Map<number, string>} location id to drive point name
 */
function drivePointNames(roster) {
  const names = new Map();
  for (const location of roster) {
    const locationId = Number(location?.id);
    if (Number.isFinite(locationId) && location.drivePointName) names.set(locationId, location.drivePointName);
  }
  return names;
}

/**
 * The walk from the drive point, for the places that have a drive point and a walk recorded: the matrix is measured
 * to that point, so the walk goes with its minutes (parking-spots-plan).
 *
 * @param {Array<{id: *, drivePointName: ?string, drivePointWalkMinutes: ?number}>} roster the places
 * @returns {Map<number, number>} location id to walk minutes
 */
function drivePointWalks(roster) {
  const walks = new Map();
  for (const location of roster) {
    const locationId = Number(location?.id);
    if (Number.isFinite(locationId) && location.drivePointName && location.drivePointWalkMinutes != null) {
      walks.set(locationId, location.drivePointWalkMinutes);
    }
  }
  return walks;
}

/**
 * Adds one MEASURED entry to {@code map} for each usable cell of the origin's matrix row.
 *
 * @param {Map} map the reach map being built
 * @param {object} rows {@code {locationId: minutes}}
 * @param {Map<number, string>} names {@link drivePointNames}
 * @param {Map<number, number>} walks {@link drivePointWalks}
 */
function addMatrixRows(map, rows, names, walks) {
  for (const [locationId, minutes] of Object.entries(rows)) {
    if (typeof minutes !== 'number' || !Number.isFinite(minutes)) continue;
    // The keys arrive as JSON object keys, i.e. strings, and every consumer looks a spot up by its
    // numeric `locationId`. Coerced here, once, rather than at each `get`.
    const id = Number(locationId);
    if (!Number.isFinite(id)) continue;
    map.set(id, {
      driveMinutes: minutes,
      distanceMiles: null,
      driveStatus: 'MEASURED',
      // The matrix is measured to the place's drive point when it has one, so the away line says where to
      // (reach-scoped-card-plan R1c). Served on the roster, which is already passed for the missing-drive status.
      // Only when set, so an entry for an ordinary place is shaped exactly as it was.
      ...(names.has(id) ? { driveTo: names.get(id) } : {}),
      ...(walks.has(id) ? { walkMinutes: walks.get(id) } : {}),
    });
  }
}

/**
 * The reach map an away origin plans from — <b>built from the shared matrix alone</b>.
 *
 * <p>It is deliberately the same SHAPE as the per-user reach map ({@code Map<locationId,
 * {driveMinutes, distanceMiles}>}), so it can be handed to {@code buildWindowCards} in that map's
 * place and every downstream consumer — the drive chip, the reach gate, the far mark, the leave-by
 * line and the planning-area arithmetic — switches together. P5 recorded this as a requirement
 * rather than an option: {@code spot.driveMinutes} has exactly one producer, so the away figure
 * must <b>overwrite</b> it, not sit beside it, or the reach line and the leave line would describe
 * two different journeys with no test able to fail.
 *
 * <p>{@code distanceMiles} is always null — see the module comment for why it is not borrowed.
 *
 * <p><b>Each entry carries a {@code driveStatus}</b> (reach-scoped-card-plan D1): MEASURED for a matrix row,
 * and, when the roster is passed, an entry with no drive for every location the matrix has no row for, either
 * PENDING or UNROUTABLE by {@link missingDriveStatus}. Without {@code locations} only the matrix rows appear,
 * as before.
 *
 * <p>Null (not an empty map) when there is no origin, so the caller's "am I away" test is the
 * origin itself rather than the emptiness of a map that is legitimately empty before the first
 * nightly sweep.
 *
 * @param {?object} origin the origin descriptor, or null for home
 * @param {?object} matrix {@code {regionId: {locationId: minutes}}} from the shared endpoint
 * @param {object} [status]
 * @param {?string} [status.measuredAt] the origin region's {@code drivesMeasuredAt}
 * @param {?Array<{id: *, driveTargetChangedAt: ?string}>} [status.locations] the roster, for the places the
 *        matrix has no row for
 * @returns {?Map} location id to {driveMinutes, distanceMiles, driveStatus, driveTo}, or null at home
 */
export function originReachMap(origin, matrix, { measuredAt = null, locations = null } = {}) {
  if (!origin) return null;
  const rows = matrix?.[origin.id] ?? matrix?.[String(origin.id)] ?? null;
  const map = new Map();
  const roster = Array.isArray(locations) ? locations : [];
  if (rows) addMatrixRows(map, rows, drivePointNames(roster), drivePointWalks(roster));
  for (const location of roster) {
    const id = Number(location?.id);
    if (!Number.isFinite(id) || map.has(id)) continue;
    map.set(id, {
      driveMinutes: null,
      distanceMiles: null,
      driveStatus: missingDriveStatus(measuredAt, location.driveTargetChangedAt),
    });
  }
  return map;
}

/**
 * The spots the page is about — the planning area at home, one region when away.
 *
 * <p>One module for both, so the strip, the row maps and the Map tab's opening bounds cannot
 * disagree about what is in shot. At home this is exactly {@code areaSpots} and nothing changes;
 * away it is the origin's own region, which is what makes all six thumbnails re-frame on the move.
 *
 * <p>Matched on region NAME, because that is the only key the locations payload and the briefing
 * payload share (see {@code heatSpots.js}) — and byte-identically, never normalised, for the
 * reason recorded there.
 *
 * @param {Array}   spots     the whole heat catalogue
 * @param {?Map}    reachById per-user reach, for the home arm's planning area
 * @param {?object} origin    the origin descriptor, or null for home
 * @returns {Array} the scoped subset, in input order
 */
export function scopeSpots(spots, reachById, origin) {
  const names = new Set(scopeRegions(spots, reachById, origin));
  return (Array.isArray(spots) ? spots : []).filter((s) => s && names.has(s.regionName));
}

/**
 * The same scope, named rather than enumerated — the region names the page is about.
 *
 * <p>{@link scopeSpots} is now defined in terms of this, so the two cannot drift: the away arm is a
 * set of one and the home arm is {@code areaRegions}, which is precisely what {@code areaSpots}
 * filters on. Extracting it changed no answer, and {@code planOrigin.test.js} passing unedited is
 * the proof.
 *
 * <p>It exists for a one-spot question — "is the place I just
 * searched for inside the plan?" — that the spot list cannot answer. Handing {@code scopeSpots} a
 * single-element array would compute the planning area <em>from that one spot</em>, so its own
 * drive would become its region's minimum and a region reachable through a nearer neighbour could
 * read as beyond. Filtering the whole catalogue and testing membership by object identity is the
 * other wrong answer: the provider rebuilds the catalogue on every poll, so a sheet left open
 * across one would hold a stale object, match nothing, and quietly relabel a place the reader can
 * reach as "outside your plan". A region NAME survives both.
 *
 * @param {Array}   spots     the whole heat catalogue
 * @param {?Map}    reachById per-user reach, for the home arm's planning area
 * @param {?object} origin    the origin descriptor, or null for home
 * @returns {string[]} the region names in scope
 */
export function scopeRegions(spots, reachById, origin) {
  if (origin) return [origin.name];
  return areaRegions(spots, reachById);
}

/**
 * The spots one window is about — every spot at home, the origin's own region when away.
 *
 * <p>Deliberately not {@code gateSpotsByRegion} from {@code windowFirstRegions.js}, which is the
 * same predicate: that module imports {@code windowFirstCards.js}, and {@code windowFirstCards.js}
 * is this function's caller, so reusing it would close an import cycle. The predicate is one
 * comparison; the cycle would be a permanent hazard.
 *
 * <p>It runs BEFORE both lens gates, where the region <em>selection</em> runs after them. That is
 * the difference between a scope and a filter: the origin decides what the page is about, so the
 * counts the card prints are counts of the scope; the rail's selection narrows what the lens
 * already chose, so its counts stay counts of the lens.
 *
 * @param {Array}   spots  a window's spots
 * @param {?object} origin the origin descriptor, or null for home
 * @returns {Array} the spots in scope, in the order they arrived
 */
export function gateSpotsByOrigin(spots, origin) {
  if (!origin) return spots;
  return (Array.isArray(spots) ? spots : []).filter((spot) => spot?.regionName === origin.name);
}
