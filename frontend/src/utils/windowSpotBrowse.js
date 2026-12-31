import { SKY_SUBJECT_TYPES, locationTypeLabel } from './locationTypes.js';
import { gateSpotsByReach, tierById } from './reachLens.js';
import {
  ANY_RATING_ID, RATING_FLOORS, floorIdFor, gateSpotsByRating, ratingFloorById,
} from './ratingLens.js';
import { compareSpots } from './windowFirstSpots.js';
import { heatSpotKey } from './heatSpots.js';
import { filterRankOf } from './standDown.js';

/**
 * The drill-down's browsing filters — the rating floor, the location type, and what they may say.
 *
 * <h2>⚠️ The rating floor is no longer owned here</h2>
 *
 * <p>Plan §5f put it in this sheet and argued the scope: reach governs the rendered windows, a floor is
 * "about the list you are reading now". The design handoff overrules that and the floor is now a
 * page-wide lens beside reach — {@code utils/ratingLens.js} owns the vocabulary, the storage and the
 * gate, and records why §5f's stated hazard does not fire. What is left here is the sheet's own
 * <em>browsing</em> use of it: the floor it opens on is <b>inherited</b> from the bar and its own
 * changes are local, exactly as the reach control has always worked in this component.
 *
 * <p>So this module no longer reads or writes {@code localStorage}. A floor set inside the dialog
 * dies with it; the one the reader keeps is the one on the bar.
 *
 * <h2>A lens is not a gate when it has no data — extended to both browsing axes</h2>
 *
 * <p>Plan §2.5 rule 1 states it for reach: a spot with no drive time is <em>unknown</em>, not out of
 * reach. The same rule, applied to a control rather than to a row, is what makes these two safe:
 *
 * <ul>
 *   <li><b>The rating control is offered only when something is rated</b>, and when it is not
 *       offered the floor does not run. Without that pairing the inherited floor is a trap: a floor
 *       of 4★ would silently empty an unevaluated window's drill-down with no control in the dialog
 *       to explain it or take it back. The two halves only work together — see {@link browseSpots},
 *       where the same predicate gates both. <b>The bar needs no such predicate</b>, because its
 *       control is sticky and therefore always on screen.</li>
 *   <li><b>The type control is offered only when there is a choice to make</b> — two or more
 *       distinct types among the window's own spots. One type is not a filter, it is a label, and a
 *       segmented control with one real option is the demo control §6 bans. Deriving the options
 *       from the population rather than from the enum also means no chip can ever be offered that
 *       matches nothing.</li>
 * </ul>
 *
 * <p>An unrated spot <em>fails</em> a floor, which is the opposite of the reach rule and
 * deliberately so — the reasoning now lives beside the gate, in {@code ratingLens.js}.
 */

/**
 * Re-exported so the sheet and its tests keep one import for the axis they filter on. The sheet opens on the floor its
 * opener holds, the bar's or the Map's, through {@code floorIdFor}.
 */
export { ANY_RATING_ID, RATING_FLOORS, floorIdFor, ratingFloorById };

/**
 * A window card's spots as a list may show them. A list opened from the Map holds the rated places and the ones the
 * weather ruled out (which carry no rating and read Poor), since the Map draws no unrated place under its loosest
 * floor.
 *
 * @param {object} card the window card, carrying {@code allSpots}
 * @param {boolean} ratedOnly
 * @param {?Set<string>} [ruledOutKeys] the Map's ruled-out places, as {@code heatSpotKey}s
 */
export function listedSpots(card, ratedOnly, ruledOutKeys = null) {
  const all = card.allSpots || [];
  const spots = ruledOutKeys?.size > 0
    // The keys are the Map's answer when the list opened: a place rated since then shows its rating.
    ? all.map((spot) => (spot.rating == null && ruledOutKeys.has(heatSpotKey({ id: spot.locationId, name: spot.locationName }))
      ? { ...spot, ruledOut: true } : spot))
    : all;
  return ratedOnly ? spots.filter((spot) => filterRankOf(spot.rating, spot.ruledOut) != null) : spots;
}

/**
 * A night's spots carry {@code serverRank}, the served order's index, which replaces the sunset ranking: the client
 * sorts nothing of its own there. Places the served order does not hold (gated) come after.
 */
function compareBrowsed(a, b) {
  if (a.serverRank == null && b.serverRank == null) return compareSpots(a, b);
  return (a.serverRank ?? Infinity) - (b.serverRank ?? Infinity);
}

/** The type option that filters nothing. */
export const ANY_TYPE_ID = 'any';

/**
 * The types a spot's location carries that this sheet may name, in display order.
 *
 * <p>Joined by <b>name</b>, because that is the only key both sides carry: the briefing slot has a
 * location id and the enabled-locations list has both, but the roster this arm receives is keyed
 * for display. A name that misses yields no types, and a spot with no types is <b>offered by no
 * chip and kept only by "Any"</b> — an unknown kind of place does not match "Seascape", for the
 * same reason an unrated spot does not meet a rating floor. It is never hidden while the control
 * is absent, because a control that is not offered does not gate (see {@link browseSpots}).
 *
 * <p><b>{@code SKY_SUBJECT_TYPES}, not {@code DISPLAY_TYPES} — the difference is WOODLAND and it is
 * load-bearing.</b> This sheet reads the strip's population, which drops canopy slots
 * ({@code windowFirstSpots.js}), and the backend flags those via
 * {@code LocationEntity.isWoodlandOnly()} — WOODLAND <em>and no</em> LANDSCAPE/SEASCAPE/WATERFALL.
 * So a wood with an open aspect (Allen Banks: LANDSCAPE + BLUEBELL + WOODLAND) is in this list and
 * would otherwise be offered a "Woodland" chip — a complete-sounding word over a set the enclosed
 * woods had already been removed from, with nothing on screen saying so. That is the same
 * over-claim as a count describing a set nothing filtered, which §6 bans. {@code SKY_SUBJECT_TYPES}
 * is exactly the right set and already exists with the reasoning written down: "types whose subject
 * is the sky … WOODLAND is deliberately ABSENT: a location under a canopy has no sky to forecast."
 * Allen Banks then appears under <em>Landscape</em>, which is true of it and is why it is here at
 * all. BLUEBELL is absent from both sets anyway, for the reason {@code locationTypes.js} records.
 *
 * @param {object} spot        a descriptor from {@code buildWindowSpots}
 * @param {?Map<string, string[]>} typesByName location name → its {@code locationType} array
 * @returns {string[]} enum names, ordered
 */
export function spotTypes(spot, typesByName) {
  const raw = typesByName?.get(spot.locationName);
  const list = Array.isArray(raw) ? raw : (raw == null ? [] : [raw]);
  return SKY_SUBJECT_TYPES.filter((type) => list.includes(type));
}

/**
 * The type chips this window can honestly offer, or an empty list when it can offer none.
 *
 * <p>Derived from the spots rather than from the enum — see the module comment. Fewer than two
 * distinct types means there is no choice to make, and the caller renders no control at all.
 *
 * @param {Array} spots the window's full spot list, before any filter
 * @param {?Map<string, string[]>} typesByName location name → its {@code locationType} array
 * @returns {Array<{id: string, label: string}>} `Any` first, then each present type, or `[]`
 */
export function typeOptionsFor(spots, typesByName) {
  const present = new Set();
  for (const spot of spots) {
    for (const type of spotTypes(spot, typesByName)) present.add(type);
  }
  if (present.size < 2) return [];
  // This second pass ORDERS; it does not filter. `spotTypes` is the only guard, and `present` is
  // already restricted to what it returns — a mutation sweep proved the point by swapping this list
  // for the full enum and killing nothing. Said out loud so the next reader does not take it for a
  // second gate and tighten one of the two while leaving the other.
  return [{ id: ANY_TYPE_ID, label: 'Any type' }].concat(
    SKY_SUBJECT_TYPES.filter((type) => present.has(type))
      .map((type) => ({ id: type, label: locationTypeLabel(type) })),
  );
}

/**
 * Whether this window has anything for a rating floor to act on: a rating, or a place the weather ruled out.
 *
 * <p>The control's own render condition, and the gate's — they must be one predicate, or a stored
 * floor applies with no control on screen to undo it. See the module comment.
 *
 * @param {Array} spots the window's full spot list
 * @returns {boolean} true when at least one spot is rated
 */
export function hasRatings(spots) {
  return spots.some((spot) => filterRankOf(spot.rating, spot.ruledOut) != null);
}

/**
 * The spots left after all three browsing filters, ordered.
 *
 * <p><b>One function, so the list and every number describing it cannot disagree.</b> §6 requires a
 * footer's claimed count to match what is rendered, and the only way to guarantee that is for the
 * count to be the length of the array that was drawn. The order is {@link compareSpots} — exported
 * at P6 for exactly this, so the strip and the sheet can never rank the same spots differently.
 *
 * @param {object} args
 * @param {Array}  args.spots       the window's full spot list, ungated
 * @param {?number} args.limitMinutes the sheet's own reach threshold, null for "Any"
 * @param {boolean} [args.measured] the reader-level {@code card.reachMeasured}: whether a finite threshold
 *        also drops places with no route from the origin (reach-scoped-card-plan D1). The sheet browses the
 *        same gate the card ran, so it takes the card's answer rather than re-deriving one from its spots.
 * @param {string} args.ratingFloorId the chosen floor's id
 * @param {string} args.typeId       the chosen type's id
 * @param {?Map<string, string[]>} args.typesByName location name → its {@code locationType} array
 * @returns {Array} the spots to draw
 */
export function browseSpots({
  spots, limitMinutes, ratingFloorId, typeId, typesByName, measured = false,
}) {
  let kept = gateSpotsByReach(spots, limitMinutes, { measured });

  // Paired with the control's own render condition on purpose — a floor that runs while its chip is
  // absent is a filter the reader cannot see, cannot explain and cannot take back.
  const floor = hasRatings(spots) ? ratingFloorById(ratingFloorId)?.min ?? null : null;
  kept = gateSpotsByRating(kept, floor);

  // Same pairing: `typeOptionsFor` returns nothing when there is no choice, and then nothing gates.
  const typeOffered = typeId !== ANY_TYPE_ID
    && typeOptionsFor(spots, typesByName).some((option) => option.id === typeId);
  if (typeOffered) kept = kept.filter((spot) => spotTypes(spot, typesByName).includes(typeId));

  return kept.slice().sort(compareBrowsed);
}

/**
 * What the empty list may honestly suggest — naming a control only where relaxing <em>it alone</em>
 * would put something on screen.
 *
 * <p>The design's line is "Nothing matches — widen the reach or drop the rating floor", which names
 * two controls unconditionally. Derived is better, but "is this control narrower than its loosest
 * setting" is not enough either, and the failure is concrete: a user with no drive times at all —
 * the normal first-run state — has a reach tier that gated nothing, so telling them to widen it
 * sends them to the one control that cannot help. §2.5 rule 2 makes the same point about counts,
 * that the word <em>reach</em> belongs to a set that was actually gated.
 *
 * <p>So each candidate is tested by <b>re-running the filters with that one control loosened</b>.
 * Three extra passes over a list bounded by a window's roster, for a sentence that then names only
 * what would work — and when two of them would each work alone, it says so, which is more useful
 * than a list of everything currently set.
 *
 * <p>Naming nothing is reachable and is <em>not</em> a contradiction: the window's own spot list can
 * be empty, or every control can be loose already. The sentence then states that rather than
 * suggesting a control.
 *
 * @param {object} args the same arguments {@link browseSpots} was called with
 * @returns {string} the sentence
 */
export function browseEmptyLine(args) {
  const wouldHelp = (override) => browseSpots({ ...args, ...override }).length > 0;
  const suggestions = [];
  if (args.limitMinutes != null && wouldHelp({ limitMinutes: null })) {
    suggestions.push('widen the reach');
  }
  if (args.ratingFloorId !== ANY_RATING_ID && wouldHelp({ ratingFloorId: ANY_RATING_ID })) {
    suggestions.push('drop the rating floor');
  }
  if (args.typeId !== ANY_TYPE_ID && wouldHelp({ typeId: ANY_TYPE_ID })) {
    suggestions.push('clear the type');
  }
  if (suggestions.length === 0) return 'No spots in this window.';
  const last = suggestions.pop();
  const joined = suggestions.length === 0 ? last : `${suggestions.join(', ')} or ${last}`;
  return `Nothing matches — ${joined}.`;
}

/**
 * How many are drawn, and how many the controls could bring back.
 *
 * <p>The second number appears only when it means something, which is the rule the strip footer
 * already holds: with nothing filtered, {@code N of N} is a count dressed as a comparison. The
 * design's word "loaded" is dropped for the reason it was dropped there — nothing here is lazily
 * fetched, and every spot in {@code total} was in hand before any filter ran.
 *
 * @param {number} visible spots drawn
 * @param {number} total   spots the filters chose from
 * @returns {string} the count
 */
export function browseCountLine(visible, total) {
  if (visible >= total) return `${visible} spot${visible === 1 ? '' : 's'}`;
  return `${visible} of ${total}`;
}

/**
 * Whether the dialog is now showing more than the page behind it: either of its two inherited lenses is LOOSER than the
 * bar's.
 *
 * <p>Keyed on DIRECTION, not on difference. {@code tierId !== barTierId} fires just as readily when the reader has
 * tightened the sheet below the bar's tier, and "widened for browsing" over a list that is shorter than the strip behind
 * it is simply false. A null limit is the loosest of all, so it compares as +∞ rather than as absent.
 *
 * <p>Both axes, since P15c: the floor is inherited too, and loosening it shows the reader spots the page behind the
 * dialog is hiding. That is the same statement about the same dialog, and marking only one of the two ways to reach it
 * would leave the other silent.
 *
 * @param {object} choices
 * @param {string} choices.tierId the sheet's drive tier
 * @param {string} choices.barTierId the bar's
 * @param {string} choices.ratingFloorId the sheet's rating floor
 * @param {string} choices.barFloorId the bar's
 * @returns {boolean}
 */
export function isWidened({
  tierId, barTierId, ratingFloorId, barFloorId,
}) {
  const limitMinutes = tierById(tierId)?.limitMinutes ?? null;
  const barLimit = tierById(barTierId)?.limitMinutes ?? null;
  const barFloor = ratingFloorById(barFloorId)?.min ?? null;
  const floorMin = ratingFloorById(ratingFloorId)?.min ?? null;
  return (limitMinutes ?? Infinity) > (barLimit ?? Infinity)
    || (floorMin ?? 0) < (barFloor ?? 0);
}
