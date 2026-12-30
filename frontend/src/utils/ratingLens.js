/**
 * The rating lens — the lowest star the reader still wants to hear about.
 *
 * <h2>It moved onto the bar, and plan §5f said not to. Here is what changed</h2>
 *
 * <p>P11 put the rating floor in the drill-down sheet and argued it on <b>scope</b>: reach is a
 * judgement about today that governs the rendered windows, where a floor is "about the list you are reading
 * now". The design handoff that this module implements overrules that — the floor is a global lens
 * beside reach — and the one concrete hazard §5f raised turns out not to fire. Its words were: "a
 * global 4★ floor would leave a card reading {@code best 5★} over a strip its own control had
 * emptied of everything below 4". <b>A floor cannot remove the best-rated spot.</b> If the window's
 * best clears the floor it is still drawn; if it does not, the strip is empty and the card says so
 * in a line that names the floor. The collision was with a filter that removes from the <em>top</em>
 * — which reach does, and the plan already accepts that pairing ("two true claims about two
 * different things").
 *
 * <p>What the move does cost is stated where it is paid: {@code windowFirstCards.js} withholds the
 * header's "N within reach" while a floor is active, because that set was gated on two axes and the
 * word names one.
 *
 * <h2>§5f's real rule survives, by a different route</h2>
 *
 * <p>"The rating control is offered only when something is rated, and the floor does not run when it
 * is not offered." Its purpose was that a stored floor must never filter a page with no control on
 * screen to explain it. On a sticky bar the control is <em>always</em> on screen, so the pairing is
 * satisfied by construction rather than by a predicate — and an unevaluated window empties into a
 * line that names the floor and offers to drop it in one tap. The sheet keeps the predicate, because
 * its control is still conditional.
 *
 * <h2>An unrated spot fails the floor</h2>
 *
 * <p>Unchanged from §5f, and deliberately not symmetrical with reach's rule that an unknown drive
 * time passes every tier. "Worth it" is a claim about what was measured, and an unknown does not
 * meet it. Written as an explicit null test rather than {@code (rating ?? 0) >= min}, because that
 * coercion is the one §5e caught rendering {@code ☆☆☆☆☆} for an unrated spot.
 */
import { FLOORS, floorLabel, normaliseFloor } from './ratingFace.js';
import { filterRankOf } from './standDown.js';

/** The floor that floors nothing. Its own id, so a stored value can name it. */
export const ANY_RATING_ID = 'any';

/**
 * The id a stored or requested floor stands for: the star filters offer three (verdict-words-plan.md R11), so a 1 or 2
 * is Any, a 3 "Maybe and up" and a 4 or 5 "Worth it".
 *
 * @param {number|string} floor a minimum rating, 1 to 5
 * @returns {string} {@code 'any'}, {@code '3'} or {@code '4'}
 */
export function floorIdFor(floor) {
  const normal = normaliseFloor(Number(floor));
  return normal === FLOORS[0] ? ANY_RATING_ID : String(normal);
}

/** The three floors the bar and a window's full list offer, loosest first, in words: both list sunrises and sunsets. */
export const RATING_FLOORS = FLOORS.map((floor) => ({
  id: floorIdFor(floor), min: floor === FLOORS[0] ? null : floor, label: floorLabel(floor, true),
}));

/** The floor for an id, or null when nothing matches. */
export function ratingFloorById(id) {
  return RATING_FLOORS.find((floor) => floor.id === id) || null;
}

/**
 * Storage key for the rating floor, and <b>for nothing else</b>.
 *
 * <p>Its own key rather than a field on {@code photocast.planReach}, which is the shape plan
 * §5c`:866-876` rejected when it split them: reach expires at the day roll and this does not, so one
 * object would make the expiry policy a naming convention where two keys make it structural. The
 * write is a whole value that never reads storage back — CodeQL models {@code localStorage} as one
 * store with no notion of keys, so a {@code getItem} feeding a {@code setItem} is a conduit from
 * every other write in the app.
 *
 * <p><b>No day stamp, and that is the difference from reach.</b> "How far will I drive tonight" is a
 * judgement about one evening; "I only care about Worth it" is taste, and re-asking it every
 * morning would be the same nagging a per-day reach avoids in the other direction.
 *
 * <p>The key is unchanged from the sheet-owned floor it replaces, and that is deliberate: the value
 * means the same thing it always did.
 */
export const PLAN_RATING_KEY = 'photocast.planRating';

/**
 * The stored floor's id, or null when there is none to act on: no key, unparseable JSON, or a value that is neither
 * 'any' nor a rating. A floor stored by an earlier build ('5' was one) reads as the floor it now stands for.
 *
 * @returns {?string} an id of {@link RATING_FLOORS}, or null
 */
export function readStoredRatingFloorId() {
  try {
    const raw = localStorage.getItem(PLAN_RATING_KEY);
    if (!raw) return null;
    const stored = JSON.parse(raw)?.rating;
    if (stored === ANY_RATING_ID) return stored;
    const floor = Number(stored);
    return Number.isInteger(floor) && floor >= 1 && floor <= 5 ? floorIdFor(floor) : null;
  } catch {
    return null;
  }
}

/**
 * Records a floor. A whole-value write of the one field this module owns.
 *
 * @param {string} floorId the chosen floor, already validated by the caller
 */
export function writeStoredRatingFloorId(floorId) {
  try {
    localStorage.setItem(PLAN_RATING_KEY, JSON.stringify({ rating: floorId }));
  } catch {
    // Quota exceeded or private-browsing restriction — the choice still applies for this session
  }
}

/**
 * The spots a floor leaves on screen.
 *
 * <p>A null minimum returns the input untouched. An unrated spot is dropped — see the module
 * comment for why that is the opposite of {@code gateSpotsByReach}'s rule and meant to be.
 *
 * @param {Array} spots ordered descriptors from {@code buildWindowSpots}
 * @param {?number} minRating the active floor's threshold, or null for "Any"
 * @returns {Array} the spots that pass, in the order they arrived
 */
export function gateSpotsByRating(spots, minRating) {
  if (minRating == null) return spots;
  return spots.filter((spot) => {
    const rank = filterRankOf(spot.rating, spot.ruledOut);
    return rank != null && rank >= minRating;
  });
}

/*
 * ⚠️ There is deliberately no `nextLooserFloorId` here, and no `nextWiderTierId` in `reachLens.js`.
 * Both were written for the empty card's way out and both were wrong for it: the NEXT step down is
 * not necessarily a step that puts anything on screen, and a button that loosens the lens and
 * leaves the card empty is the demo control §6 bans, arriving by a slightly longer route.
 * `planConflicts.js` walks each ladder until a step actually passes, which is why it needs
 * `RATING_FLOORS` and `REACH_TIERS` rather than a next-step helper.
 */
