import { isFarSpot } from './reachLens.js';
import { BADGE_INK_DARK, BADGE_INK_LIGHT } from './palette.js';

/**
 * The spots in a shooting window — the film strip's descriptors, its ordering, and its badge.
 *
 * <h2>Two contracts, joined here</h2>
 *
 * <p>Plan §2.2. Shared window content (name, region, rating) comes from {@code /api/briefing};
 * per-user reach (drive minutes, distance) comes from {@code GET /api/user/settings/reach} and must
 * never ride the briefing, which is ETag-revalidated and therefore persists its body to a browser
 * HTTP cache JavaScript cannot evict on logout. The two are joined on {@code locationId} — the only
 * key both carry, since the reach contract has no location name at all. A slot cached before slots
 * carried an id joins to nothing and simply renders without its reach line.
 *
 * <h2>The strip reads the same slot population the header star does</h2>
 *
 * <p>{@code PlanWindowProjector.bestRating} takes a max over <em>regioned, non-canopy</em> slots,
 * falling back to canopy slots only when the window has nothing else. If the strip read a wider set
 * it could show a spot rated above the header's {@code best N★} — a card contradicting its own
 * heading. So both rules are mirrored here:
 *
 * <ul>
 *   <li><b>Unregioned slots are dropped.</b> They are never enriched with Claude scores, so their
 *       rating is always null, and the card has a region line with nothing to put in it.</li>
 *   <li><b>Canopy slots are dropped unless every slot is one.</b> A woodland GO means heavy cloud
 *       and mist — the opposite of what a sky rating means — so a wood's 4★ beside a coast's 4★
 *       would be two opposite claims in one badge. CLAUDE.md is explicit that anything reducing a
 *       slot to one number must filter on this flag, and a badge is exactly that. The cost is real:
 *       a wood in bluebell season is a genuinely good destination that this strip will not list.
 *       P11's drill-down, which can carry a type control and a second vocabulary, is where that
 *       belongs — not a badge whose colour would mean the opposite of its neighbours'.</li>
 * </ul>
 */

/** The projector's own rating bounds. A value outside them is discarded, never displayed. */
const MIN_RATING = 1;
const MAX_RATING = 5;

/**
 * The two inks a rating badge may print in.
 *
 * <p>Literals rather than tokens because {@link readableInkOn} does contrast arithmetic on them,
 * and a {@code var()} would leave the maths describing a colour the badge no longer uses. The dark
 * one is the ink the (since deleted) v2 map marker printed its own rating in. Every ink choice now goes
 * through {@link readableInkOn}.
 *
 * <p>⚠️ <b>The light ink is pure white and not {@code --color-ink}.</b> On the dark ramp (Fell F3a)
 * luminance rises with the score, so the low and middle steps want light ink and the top steps dark.
 * Measured on the dark ramp's `hex(1..5)`, white gives 11.61 / 9.56 / <b>4.83</b> / 2.54 / 1.50 and the dark
 * ink gives 1.54 / 1.87 / 3.69 / 7.03 / 11.90, so every step clears 4.5:1 with the same two-ink
 * derivation and the ink flips between 3★ (white, 4.83) and 4★ (dark). 3★ is the narrow one: dark ink
 * would fail it at 3.69. Darkening a stop to rescue an ink would break D2's point, which is that the
 * badge and the field beneath it mean the same thing by the same colour.
 */

/** sRGB relative luminance, per WCAG 2.2. Expects `#RRGGBB`. */
function luminance(hex) {
  const channels = [1, 3, 5].map((i) => {
    const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

/**
 * WCAG contrast ratio between two `#RRGGBB` colours.
 *
 * <p>Private. It was briefly exported (Stage 5b) so a test could recompute an AA claim about
 * `ScoreBar`'s ramp-derived number tint from live hex values; that tint was removed in Stage 7's
 * prerequisite — a ramp is a fill scale and cannot double as a text scale — and the test went with
 * it. {@link readableInkOn} is the only caller now. If a future test needs this again, export it
 * again deliberately rather than leaving a reader guessing why it is public.
 */
function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/**
 * Whichever of the two badge inks is more readable on the given fill.
 *
 * <p><b>Derived rather than tabulated, because the palette it reads is not this file's to change.</b>
 * The badge's palette is {@code scoreRamp} (D2), whose luminance rises with the score, so one ink
 * cannot clear AA on all five steps: the dark ink fails on 1★ to 3★ and the light ink on 4★ and 5★.
 * Picking per step is therefore forced, and computing it means a palette change cannot silently drop
 * a step below AA the way five hard-coded pairs would (see {@link BADGE_INK_LIGHT}).
 *
 * @param {string} fillHex the badge fill, `#RRGGBB`
 * @returns {string} the ink to print the rating in
 */
export function readableInkOn(fillHex) {
  return contrast(BADGE_INK_DARK, fillHex) >= contrast(BADGE_INK_LIGHT, fillHex)
    ? BADGE_INK_DARK
    : BADGE_INK_LIGHT;
}

/**
 * The rating badge's fill and ink, or null when the spot carries no rating.
 *
 * <p>Null rather than a grey placeholder, for the reason the window header omits its star: an
 * unrated spot is one nothing has looked at, which is a different statement from a poor one.
 *
 * <p><b>The fill comes from {@code scoreRamp} (D2, P5), and the gate had to be written out to keep
 * that from changing what the badge shows.</b> The old five-key marker table answered
 * {@code undefined} for anything outside its keys, so the old {@code fill ?} test was the domain
 * check as well as the null check. the ramp's `hex` is defined on the continuum and <em>clamps</em>,
 * so it answers a colour for 0, for 6 and for 2.5 — which would have put a badge on an unrated spot
 * and printed "2.5★" where the table drew nothing. The bounds are {@link MIN_RATING}/{@link
 * MAX_RATING}, the <em>rating's</em> own, and deliberately not the ramp's {@code RAMP_MIN}/
 * {@code RAMP_MAX}: they coincide today, but {@code scoreRamp} is shared with the heat kernel and
 * the markers, and a ramp re-based to 0–100 would silently widen this badge to paint a "0★".
 *
 * <p>It restates the old table's domain for every input the payload can produce, with one exception
 * worth naming: object indexing coerces, so a string key like {@code '4'} answered a colour there
 * and this does not. Jackson serialises {@code claudeRating} as a JSON number, so no live payload
 * reaches it.
 *
 * @param {?number} rating 1–5, or null
 * @param {{hex: Function}} ramp the theme's ramp (`rampFor(theme)`), so a theme change repaints the badge
 * @returns {?{background: string, color: string}} inline style, or null
 */
export function spotBadgeStyle(rating, ramp) {
  if (!Number.isInteger(rating) || rating < MIN_RATING || rating > MAX_RATING) return null;
  const fill = ramp.hex(rating);
  return { background: fill, color: readableInkOn(fill) };
}

/**
 * The strip's ordering — rating descending, then drive time ascending, then name.
 *
 * <p><b>One comparator, exported, because the footer states the order it claims.</b> §6 requires a
 * footer's claimed sort to match what is rendered, and the only way to guarantee that is for the
 * sentence and the sort to read the same function. P11's drill-down ranks the same spots and takes
 * this one rather than authoring a second.
 *
 * <p>Both nulls sort <em>last</em>, and for the same reason: an unknown is not a good. An unrated
 * spot is not better than a 1★, and a spot with no drive time is not nearer than one 20 minutes
 * away — plan §2.5's rule that absence means "unknown, never out of reach" (amended 2026-11-05: an UNROUTABLE
 * place is dropped by a finite tier before this ranking sees it) cuts both ways. Name is
 * the final tie-break so the order is total and stable; with neither ratings nor drive times — the
 * normal first-run state — it is the *only* key that fires, which is why
 * {@link spotOrderStatement} has a fourth sentence.
 *
 * @param {object} a a spot descriptor
 * @param {object} b a spot descriptor
 * @returns {number} sort order
 */
export function compareSpots(a, b) {
  // Outside the reader's sub-regions (S5b-1): a gated place has no star to rank by, and sorts after every place
  // the reader holds, whatever its name. Absent on every Pro, Admin and flag-off spot, so their order is as it was.
  if (Boolean(a.gated) !== Boolean(b.gated)) return a.gated ? 1 : -1;
  const ratingA = a.rating ?? -Infinity;
  const ratingB = b.rating ?? -Infinity;
  if (ratingA !== ratingB) return ratingB - ratingA;
  const driveA = a.driveMinutes ?? Infinity;
  const driveB = b.driveMinutes ?? Infinity;
  if (driveA !== driveB) return driveA - driveB;
  return a.locationName.localeCompare(b.locationName);
}

/**
 * What the footer may honestly say about the order.
 *
 * <p>A sort key that no spot carries never fires, so naming it would describe a ranking that did
 * not happen — §6's "every footer's claimed sort and count matches what is rendered", applied to
 * the sort half. All four sentences are reachable: a user with no home postcode has no drive times
 * at all (the normal first-run state), and a briefing whose windows are still awaiting evaluation
 * has no ratings.
 *
 * @param {Array} spots the spots as rendered
 * @returns {string} the sentence
 */
export function spotOrderStatement(spots) {
  const keys = [];
  if (spots.some((s) => s.rating != null)) keys.push('rating');
  if (spots.some((s) => s.driveMinutes != null)) keys.push('drive time');
  return keys.length === 0 ? 'Listed alphabetically.' : `Ranked by ${keys.join(', then ')}.`;
}

/**
 * The spots that are in the reader's sub-regions: every spot but a gated one. On a body that was not shaped
 * nothing is gated, so this returns its input untouched (same array).
 *
 * @param {?Array<object>} spots spot descriptors from {@link buildWindowSpots}
 * @returns {Array<object>} the places the reader's picks cover, in the order they arrived
 */
export function placesOf(spots) {
  const list = Array.isArray(spots) ? spots : [];
  return list.some((spot) => spot?.gated) ? list.filter((spot) => !spot.gated) : list;
}

/** Mirrors the projector: a rating outside 1–5 is discarded rather than displayed. */
function usableRating(rating) {
  return rating != null && rating >= MIN_RATING && rating <= MAX_RATING;
}

/** The window's served tide fact for a slot's location: by id first, then by name. */
function tideFactOf(slot, factsById, factsByName) {
  return (slot.locationId != null ? factsById.get(slot.locationId) : undefined)
    ?? (slot.locationName ? factsByName.get(slot.locationName) : undefined);
}

/**
 * This window's served per-location tide facts, by id and by name (a legacy slot has no id).
 * First entry wins, as the server's one-per-location rule and `buildTideAlignmentIndex` both say.
 */
function indexTideFacts(eventSummary) {
  const factsById = new Map();
  const factsByName = new Map();
  const facts = eventSummary?.window?.tideFacts;
  for (const fact of Array.isArray(facts) ? facts : []) {
    if (fact?.locationId != null && !factsById.has(fact.locationId)) factsById.set(fact.locationId, fact);
    if (fact?.locationName && !factsByName.has(fact.locationName)) factsByName.set(fact.locationName, fact);
  }
  return { factsById, factsByName };
}

/**
 * Outside the picks: the server's own marker, or a shaped list that does not name the place. A slot with no
 * id cannot be matched, so only the marker claims it (`isOutsidePicks` makes the same call).
 */
function isGatedSlot(slot, allowedIds) {
  return slot.gated === true
    || (allowedIds instanceof Set && slot.locationId != null && !allowedIds.has(slot.locationId));
}

/**
 * Adds the reader's own drive to the place, and whether it is beyond the default reach.
 *
 * <p>This and {@link addTide} write onto the spot, in key order, rather than returning objects to be spread into
 * it: they run for every place in every window on each poll, and a spread there costs a copy per slot.
 */
function addReach(spot, reach, farOverMinutes) {
  spot.driveMinutes = reach?.driveMinutes ?? null;
  spot.distanceMiles = reach?.distanceMiles ?? null;
  // MEASURED / PENDING / UNROUTABLE, served for home and derived for an away base
  // (reach-scoped-card-plan D1); null when the origin has no entry for this place. A spot with no drive
  // time and no status is unknown and passes every tier, exactly as before; only the gate reads UNROUTABLE.
  spot.driveStatus = reach?.driveStatus ?? null;
  // The drive point the minutes are measured to ("Glenridding"), when the place has one (R1c). Only when
  // present, so a spot with none is shaped exactly as it was.
  if (reach?.driveTo) spot.driveTo = reach.driveTo;
  spot.far = isFarSpot(spot.driveMinutes, farOverMinutes);
}

/**
 * Adds the tide facts the best-reach glyph reads (the card's `N on tide` chip and its `tideFit` were deleted in
 * strip-back-plan.md SB1) — copied flat from THIS WINDOW'S served tide facts
 * (`window.tideFacts`, joined by location id then name), never off the slot
 * (docs/engineering/window-tide-facts-plan.md): tide is computed from stored tide tables and
 * has nothing to do with Claude coverage, so it is served beside the slots rather than on
 * them. The spot POPULATION still comes from slots, so the pool itself remains the one
 * population every reader of tide on this card counts (plan §2/§5 #2) — a coastal location
 * with a fact and no slot is not a spot, and a slot with no fact is a spot with no tide.
 *
 * <p>Coastal is `tideState != null` — the server's own "coastal with a derivable answer"
 * predicate (tide-plan-card-plan.md §1 #1, §4 #8, §5 #5), and the only locations that have a
 * fact at all. `tideAligned` and `tideGood` are keyed off `tideState` so an inland spot reads `null`
 * ("no fit answer"), never `false` ("a mismatch nobody has a want for"). `tideQuality` is null except
 * on an aligned fact (`@JsonInclude(NON_NULL)`), and `meanQuality` below already treats a
 * matched spot's quality as optional.
 */
function addTide(spot, fact) {
  spot.tideState = fact?.tideState ?? null;
  spot.tideAligned = fact?.tideState == null ? null : fact.tideAligned ?? null;
  // Good water, with the one fallback for a payload that serves no `tideGood`.
  spot.tideGood = fact?.tideState == null ? null : fact.tideGood ?? fact.tideAligned ?? null;
  spot.tideQuality = fact?.tideAlignmentQuality ?? null;
}

/**
 * Builds the ordered spot descriptors for one window.
 *
 * @param {?object} eventSummary the window's event summary, carrying `regions[].slots[]` (the spot
 *        population) and `window.tideFacts` (each spot's tide)
 * @param {?Map<number, {driveMinutes: ?number, distanceMiles: ?number}>} reachById per-user reach,
 *        keyed by location id. Empty until the reach request resolves, and empty forever for a user
 *        with no home postcode — in both cases every card simply renders without its reach line.
 * @param {?number} [farOverMinutes] today's default reach in minutes. A spot beyond it is marked
 *        {@code far}; null marks nothing. Deliberately the DEFAULT tier rather than the selected
 *        one — {@link isFarSpot} carries the reasoning, and the caller passes today's default so
 *        that gating and marking are the same judgement made once.
 * @param {?Set<*>} [allowedIds] the briefing's served {@code allowedLocationIds} as a Set, on a SHAPED body only
 *        (S5b-1). A slot the server marked {@code gated}, or one whose id that list does not name, becomes a spot
 *        with {@code gated: true} and no star: it stays in the list (the Map names it) but is in
 *        neither half of any count. Null leaves every spot exactly as it was.
 * @returns {Array} spot descriptors, ordered by {@link compareSpots}
 */
export function buildWindowSpots(eventSummary, reachById, farOverMinutes = null, allowedIds = null) {
  const regioned = (eventSummary?.regions || []).flatMap(
    (region) => (region.slots || []).map((slot) => ({ slot, regionName: region.regionName })),
  );
  if (regioned.length === 0) return [];

  // Keyed on the PRESENCE of a sky slot, never on whether one is rated — the projector's rule, and
  // the difference is an ordinary misty sunrise: the fog that leaves every sky slot unrated is the
  // same fog that scores the wood well, so a rated-keyed test would hand that window to the wood.
  const canopyCounts = regioned.every(({ slot }) => slot.canopy);

  const { factsById, factsByName } = indexTideFacts(eventSummary);

  return regioned
    .filter(({ slot }) => canopyCounts || !slot.canopy)
    .map(({ slot, regionName }) => {
      const reach = slot.locationId == null ? null : reachById?.get(slot.locationId);
      const fact = tideFactOf(slot, factsById, factsByName);
      const gated = isGatedSlot(slot, allowedIds);
      const spot = {
        key: String(slot.locationId ?? slot.locationName),
        locationId: slot.locationId ?? null,
        locationName: slot.locationName,
        regionName: regionName || null,
        // THIS location's own event time, not the window's. Sunrise spans tens of minutes across
        // the roster, and `leaveBy` is advice to one person driving to one place — where the
        // window header's time is the earliest across a region set, chosen for determinism. The
        // consequence is on screen and is the right trade: a card can read `21:11` in its header
        // and a leave time derived from 21:25.
        //
        // RAW, not the formatted string, and the formatting happens per RENDERED card instead.
        // `formatInstantUk` builds an `Intl` formatter per call (~0.09 ms against 0.002 ms cached),
        // and this join runs over the whole roster × the rendered windows on every poll and every window
        // focus — 204 × 6 = 1,224 formats to serve the handful of cards actually drawn. Both
        // consumers call one pure function on these same two fields, so they cannot disagree.
        // Null renders no leave-by line at all; see `leaveBy` for why that is defensive rather
        // than a shape the payload has ever had.
        solarEventTime: slot.solarEventTime ?? null,
        // A gated place carries no star (the server strips it; this holds the line for a place the list names out).
        rating: !gated && usableRating(slot.claudeRating) ? slot.claudeRating : null,
        // The server's neighbour guard (neighbour-guard-plan.md): a served `true` or absent, copied
        // verbatim so a spot never carries `false`. The star stays on the spot; only the "best
        // reachable" naming reads this.
        ...(!gated && slot.neighbourOutlier === true ? { neighbourOutlier: true } : {}),
        // Only when true, so a Pro, Admin or flag-off spot is shaped exactly as it was (S5b-1).
        ...(gated ? { gated: true } : {}),
        // The slot's served sky (docs/engineering/sky-symbols-plan.md, SK2): weather, not a rating, so it is never
        // stripped and never derived here. Null when the slot has no weather.
        sky: slot.sky ?? null,
      };
      addReach(spot, reach, farOverMinutes);
      addTide(spot, fact);
      return spot;
    })
    .sort(compareSpots);
}
