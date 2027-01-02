import { formatDriveDuration, formatDriveDurationCompact } from './briefingDisplay.js';

/**
 * The reach lens — how far the user is willing to drive, and what that hides.
 *
 * <h2>The label IS the threshold, and that is the point of deriving it</h2>
 *
 * <p>The design's mock disagrees with itself: {@code LIM={any:9999,'30':30,'60':60,'120':120}} at
 * {@code Plan Window First v2.html:457} against {@code RL={'30':'45 min','60':'1h 30','120':'2h 30'}}
 * at {@code :494}. Every tier is wrong by a consistent offset — the chip reading "45 min" gates at
 * 30. Plan §2.5 states the intent as "45 min / 1h 30 / 2h 30 as a <em>time</em> lens", so the labels
 * are the spec and {@code LIM} is mock shorthand for a fixture whose drive times happened to be
 * round.
 *
 * <p><b>So the label is computed from the threshold rather than written beside it.</b> A chip reading
 * "45 min" that hides a 40-minute drive is the single most damaging thing this control can do, and
 * the only way to make it impossible is to leave no second number to drift. The formatter is the one
 * every spot card already prints its drive line with, so a chip and the cards it gates speak one
 * vocabulary — {@code 1h 30min} rather than the mock's {@code 1h 30}, which is the deviation this
 * buys and is recorded in the plan's §5c.
 *
 * <h2>The default is Any, and the far mark is a fixed limit</h2>
 *
 * <p>The filter starts at Any every day and a narrower choice lasts for that day. A spot is marked <em>far</em> when
 * its drive from the active origin is strictly over {@link FAR_DRIVE_MINUTES}, whichever tier is picked.
 *
 * <h2>A lens with no data is not a gate, but a confirmed omission is</h2>
 *
 * <p>Plan §2.5, rule 1, and it is the <b>normal first-run state</b> rather than a failure
 * (the retired Close-to-home service said so too). A spot with no drive time is
 * <em>unknown</em>, not out of reach: it passes every tier and is never far. {@link gateSpotsByReach}
 * and {@link isFarSpot} both key on {@code driveMinutes != null} for that reason, so a user with no
 * home postcode sees the control move and nothing else — a visible no-op, never a silently empty page.
 *
 * <p><b>Amended 2026-11-05 (reach-scoped-card-plan D1): there are three kinds of drive, not two.</b>
 * A missing drive time is either {@code PENDING} (nothing has measured it yet: still unknown, still
 * passes) or {@code UNROUTABLE} (the origin was fully measured after the place last moved, and
 * OpenRouteService had no route: a confirmed omission). Rule 1 stays true of absence, but a
 * confirmed omission no longer passes a finite tier for a reader whose drive times are measured —
 * a summit with no road otherwise "fitted within 45 min" from everywhere and, as a high-rated
 * mountain, won the Best row. The status is served ({@code driveStatus}, from the backend for home
 * and derived in {@code planOrigin.js} for an away base); the client never infers it.
 */

/** The tier that gates nothing. Its own id, so a stored value can name it. */
export const ANY_TIER_ID = 'any';

/**
 * The four tiers, tightest first — the order they are drawn in.
 *
 * <p>Ids are the threshold in minutes so a stored value is self-describing, and {@code label} is
 * derived rather than authored (see the class comment). {@code limitMinutes} of null means the tier
 * gates nothing at all, which is a different statement from a very large number: no arithmetic runs.
 *
 * <p>{@code shortLabel} is the compact form ("45m", "1h30") a card's second label line can afford,
 * derived from the same {@code limitMinutes} by the same module as {@code label} for the same
 * reason — no second number to drift. It is {@code null} for the tier that gates nothing: that tier
 * has no threshold to abbreviate, and a caller that names it uses its own words.
 */
export const REACH_TIERS = [45, 90, 150].map((limitMinutes) => ({
  id: String(limitMinutes),
  limitMinutes,
  label: formatDriveDuration(limitMinutes),
  shortLabel: formatDriveDurationCompact(limitMinutes),
})).concat([{
  id: ANY_TIER_ID, limitMinutes: null, label: 'Any', shortLabel: null,
}]);

/** The drive half of the phone lens's one button: "Any drive", "45 min drive". */
export const driveSummary = (tier) => (tier.id === ANY_TIER_ID ? 'Any drive' : `${tier.label} drive`);

/** A drive strictly over this many minutes is marked far. */
export const FAR_DRIVE_MINUTES = 90;

/**
 * Storage key for the reach tier, and <b>for nothing else</b>.
 *
 * <p>This started as one {@code photocast.planLens} key holding every lens setting, so that P11's
 * rating floor and location type could ride along — which meant writing it read–modify–write, to
 * avoid dropping fields this module does not own. <b>That was the wrong shape twice over.</b>
 *
 * <p>The design reason: reach "expires at the day roll" and P11's controls are "drilldown taste —
 * persists" (plan §5). Two settings with two different expiry policies in one object made the
 * policy a naming convention — the stamp had to be called {@code reachDay} so it could not be read
 * as covering the whole object — where separate keys make it structural. One key per concern is
 * also what {@code PLAN_RATING_KEY} already does.
 *
 * <p>The mechanical reason: a read–modify–write on shared storage re-persists whatever it finds
 * under that key, unvalidated. Nothing writes anything else there today, so nothing was actually
 * echoed — but CodeQL's {@code js/clear-text-storage-of-sensitive-data} flagged it, and correctly
 * as a <em>shape</em>: it models {@code localStorage} as a single store with no notion of keys, so
 * a {@code getItem} feeding a {@code setItem} is a conduit from every other write in the app,
 * {@code AuthContext}'s among them. The finding is a false positive about this key and a fair
 * comment about the pattern. Writing only the two fields this module owns removes both.
 *
 * <p>Convention follows {@code PLAN_RATING_KEY}: no version suffix until the stored shape changes
 * meaning, at which point bump the name rather than reinterpreting the old value.
 */
export const PLAN_REACH_KEY = 'photocast.planReach';

/** The tier for an id, or null when nothing matches. */
export function tierById(id) {
  return REACH_TIERS.find((tier) => tier.id === id) || null;
}

/**
 * The stored tier id, or null when there is none that still applies.
 *
 * <p>Null covers five different absences on purpose — no key, unparseable JSON, no {@code reach}
 * field, a tier id this build no longer has, and a choice made on an earlier day. All five mean the
 * same thing to the caller: fall back to Any. Nothing is written back, so an
 * expired choice does not resurrect itself the moment it is read.
 *
 * @param {string} todayStr ISO `YYYY-MM-DD` in Europe/London
 * @returns {?string} a tier id, or null
 */
export function readStoredTierId(todayStr) {
  try {
    const raw = localStorage.getItem(PLAN_REACH_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || parsed.reachDay !== todayStr) return null;
    return tierById(parsed.reach) ? parsed.reach : null;
  } catch {
    return null;
  }
}

/**
 * Records a tier choice against the day it was made on.
 *
 * <p><b>A whole-value write of the two fields this module owns — it never reads storage back.</b>
 * Both come from arguments a caller controls: {@code tierId} is rejected by {@link tierById} before
 * it gets here, and {@code todayStr} is the provider's own Europe/London date. Nothing that was
 * previously stored, under this key or any other, can survive into what is written. See
 * {@link PLAN_REACH_KEY} for why that matters more than the field-preserving merge it replaced.
 *
 * @param {string} tierId   the chosen tier
 * @param {string} todayStr ISO `YYYY-MM-DD` in Europe/London
 */
export function writeStoredTierId(tierId, todayStr) {
  try {
    localStorage.setItem(PLAN_REACH_KEY, JSON.stringify({ reach: tierId, reachDay: todayStr }));
  } catch {
    // Quota exceeded or private-browsing restriction — the choice still applies for this session
  }
}

/**
 * Whether a spot's drive is over {@link FAR_DRIVE_MINUTES}.
 *
 * <p>Strictly over, measured from whichever origin the drive times are for. An unknown drive is never far, and
 * neither is an UNROUTABLE place, which has no drive time.
 *
 * @param {?number} driveMinutes the spot's drive time, or null when unknown
 * @returns {boolean} true when the drive is long
 */
export function isFarSpot(driveMinutes) {
  return driveMinutes != null && driveMinutes > FAR_DRIVE_MINUTES;
}

/**
 * The scope a tier-scoped headline word is printed with, in the compact spelling the Spread row's qualifier uses:
 * {@code within 45m}, {@code within 1h30}, {@code within 2h30} (reach-scoped-card-plan D6, R2 step 9).
 *
 * <p>The PRINTED form: one function for every surface that prints a scoped word (the card's scope line, the dialog
 * badge, the search row), so they cannot differ. Speech takes {@link verdictScopeSpoken}.
 *
 * @param {?{tierMinutes: ?number}} verdictScope the card's {@code verdictScope}, absent when the word is not scoped
 * @returns {?string} e.g. {@code "within 45m"}, or null when the word is not scoped
 */
export function verdictScopeText(verdictScope) {
  const minutes = formatDriveDurationCompact(verdictScope?.tierMinutes ?? null);
  return minutes ? `within ${minutes}` : null;
}

/**
 * The scope in its SHORTEST printed form, for a cell too narrow for {@link verdictScopeText}: {@code ≤45m},
 * {@code ≤1h30}, {@code ≤2h30} (reach-scoped-card-plan R3). Visible only; speech still takes {@link verdictScopeSpoken}.
 *
 * @param {?{tierMinutes: ?number}} verdictScope the verdict's {@code scope}, absent when the word is not scoped
 * @returns {?string} e.g. {@code "≤45m"}, or null when the word is not scoped
 */
export function verdictScopeShort(verdictScope) {
  const minutes = formatDriveDurationCompact(verdictScope?.tierMinutes ?? null);
  return minutes ? `≤${minutes}` : null;
}

/**
 * The same scope as {@link verdictScopeText}, in the long form speech takes: {@code within 45 min},
 * {@code within 1h 30min}, {@code within 2h 30min}. The card's own precedent (the Spread qualifier, `spreadQualifier`)
 * prints short and speaks long, because "45m" is voiced as a letter; the visible string is the short one.
 *
 * @param {?{tierMinutes: ?number}} verdictScope the card's {@code verdictScope}, absent when the word is not scoped
 * @returns {?string} e.g. {@code "within 45 min"}, or null when the word is not scoped
 */
export function verdictScopeSpoken(verdictScope) {
  const minutes = formatDriveDuration(verdictScope?.tierMinutes ?? null);
  return minutes ? `within ${minutes.toLowerCase()}` : null;
}

/** The served status of a drive that no OpenRouteService route exists for (reach-scoped-card-plan D1). */
export const DRIVE_UNROUTABLE = 'UNROUTABLE';

/**
 * Whether a reach map holds any measured drive at all — the reader-level answer to "could a tier act".
 *
 * <p>Computed ONCE for the active origin (reach-scoped-card-plan D2, in {@code WindowFirstBriefingContext})
 * and passed to every gate as {@code measured}; no surface may re-derive it from a subset of spots, which
 * answers a different question (a region with no measured spot is not a reader with no measured drive).
 * A reader with no measured entry (no postcode, Lite, a cleared home) is unchanged by the unroutable rule:
 * everything passes and no surface says "within reach".
 *
 * @param {?Map} reachById location id to {@code {driveMinutes, ...}}, home's or the away origin's
 * @returns {boolean} true when at least one location has a drive time
 */
export function reachIsMeasured(reachById) {
  if (!reachById || typeof reachById.values !== 'function') return false;
  for (const entry of reachById.values()) {
    if (entry?.driveMinutes != null) return true;
  }
  return false;
}

/**
 * Whether a finite tier drops a spot because it is UNROUTABLE.
 *
 * <p>The single predicate {@link gateSpotsByReach} filters with and every "N have no route" count reads, so
 * what is removed and what is said to be removed are one test. Needs all three: a finite limit, a measured
 * reader, and the served {@code UNROUTABLE} status on a spot with no drive time.
 *
 * @param {object}  spot         a spot descriptor
 * @param {?number} limitMinutes the tier's threshold, null for "Any"
 * @param {boolean} measured     the reader-level {@link reachIsMeasured}
 * @returns {boolean} true when the gate removes this spot as unroutable
 */
export function isUnroutableDropped(spot, limitMinutes, measured) {
  return limitMinutes != null && measured === true
    && spot?.driveMinutes == null && spot?.driveStatus === DRIVE_UNROUTABLE;
}

/**
 * Whether one spot is within a tier: the predicate {@link gateSpotsByReach} filters with, extracted so the
 * This week field's reach split reads the same test as {@code card.pool}.
 *
 * @param {object}  spot         a descriptor with {@code driveMinutes} and {@code driveStatus}
 * @param {?number} limitMinutes the tier's threshold, null for "Any" (everything passes)
 * @param {boolean} measured     the reader-level {@link reachIsMeasured}
 * @returns {boolean} true when the spot is within the tier (or its drive is unknown)
 */
export function spotPassesReach(spot, limitMinutes, measured) {
  if (limitMinutes == null) return true;
  return spot.driveMinutes == null
    ? !isUnroutableDropped(spot, limitMinutes, measured)
    : spot.driveMinutes <= limitMinutes;
}

/**
 * The spots a tier leaves on screen.
 *
 * <p>Inclusive at the boundary: a 45-minute drive is within "45 min". A null limit returns the input
 * untouched, and so does a spot with no drive time unless its drive is UNROUTABLE (see the module
 * comment): a PENDING or never-measured spot is <em>unknown</em> and passes, which is why this is a
 * filter over a nullable field rather than a comparison with a default of zero.
 *
 * <p>{@code measured} is the reader-level answer ({@link reachIsMeasured}), never derived from
 * {@code spots}. Without it (the default) nothing is dropped as unroutable, which is how a caller that
 * has not been threaded behaves exactly as before.
 *
 * @param {Array} spots        ordered descriptors from {@code buildWindowSpots}
 * @param {?number} limitMinutes the active tier's threshold, or null for "Any"
 * @param {object} [options]
 * @param {boolean} [options.measured] whether this reader's drive times are measured at all
 * @returns {Array} the spots that pass, in the order they arrived
 */
export function gateSpotsByReach(spots, limitMinutes, { measured = false } = {}) {
  if (limitMinutes == null) return spots;
  return spots.filter((spot) => spotPassesReach(spot, limitMinutes, measured));
}
