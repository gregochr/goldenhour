import { getEventTime } from './briefingDisplay.js';
import { gateSpotsByReach, isUnroutableDropped, reachIsMeasured } from './reachLens.js';
import { gateSpotsByRating } from './ratingLens.js';
import { buildWindowSpots, placesOf } from './windowFirstSpots.js';
import { gateSpotsByOrigin } from './planOrigin.js';
import { resolveRegionDisplay } from './tierUtils.js';
import { eventName } from './dayNames.js';
import { VERDICT_WORDS } from './verdictWords.js';
import { windowTime } from './baseLight.js';

/**
 * The window-card descriptors — one per rendered solar window.
 *
 * <h2>It reads the window projection, and almost nothing else</h2>
 *
 * <p>{@code BriefingWindow} was built for exactly this surface, so the card is close to a
 * pass-through: verdict, best rating, confidence, badges and pick all arrive derived. What this
 * module adds is the framing the payload deliberately withholds — the window "carries no date and
 * no target type. Both are the enclosing BriefingDay and BriefingEventSummary" — plus the two
 * judgements that are the client's to make: which card leads, and what the header may honestly say.
 *
 * <h2>What the header may claim</h2>
 *
 * <p>The design's meta reads {@code best 4.0★ · 23 within reach}. Neither half survives here.
 * The star is {@code best spot 4★}: {@code bestRating} is an {@code Integer} in 1–5, so {@code 4.0★}
 * asserts a precision the field does not carry — and the word <em>spot</em> is load-bearing rather
 * than decorative. Since the verdict badge became the top region's AVERAGE (plan §2), this number
 * describes one location while the badge beside it describes a whole region, so the two can read
 * {@code Poor · best spot 4★} and both be true. The label is what makes that two facts instead of a
 * contradiction, which is the entire condition on which {@code bestRating} was allowed to stay on
 * the payload at all.
 *
 * <p><b>And {@code bestRating} is deliberately NOT re-derived from the gated set</b>, which is
 * visible the moment the lens bites: a header can read {@code best spot 5★ · 7 within reach} over a
 * strip topping out at 4★, because the 5★ is beyond the tier. That is two true claims about two
 * different things — the star is the <em>window's</em> best, the count is what <em>this user</em>
 * can drive to — and it is useful in that state, since it says a better spot exists further out.
 * Re-deriving it would make one window's "best" differ per user for the same night, put it out of
 * step with every other surface that reads the projection, and move a quality signal when the
 * reader touched a control explicitly about distance. Plan §2.7's rule that the star is never
 * touched by the confidence channel applies here for the same reason.
 */

/** 'sunrise' | 'sunset' — the window's own event, lower case for use inside a phrase. Exported
 *  in the one place the window words live. */
export function eventWord(targetType) {
  return targetType === 'SUNRISE' ? 'sunrise' : 'sunset';
}

/** Sentence case for the standalone form, where the kicker already carries the day. */
function eventTitle(targetType) {
  return targetType === 'SUNRISE' ? 'Sunrise' : 'Sunset';
}

/**
 * The badge's word for a display verdict.
 *
 * <p><b>{@code AWAITING} is not a poor forecast and must not read as one.</b> The payload is
 * explicit about it — "AWAITING is reachable and means the window has neither a rating nor a triage
 * signal" — and the design's badge builder knows only three states, so the fourth needs a word the
 * product already speaks. That phrase is <b>"Not scored"</b>, on the neutral badge rather than
 * the red one — the same claim the matrix footer, the map callout and the
 * field map's own overlay already make ("unshaded — not scored", "Not scored yet"), where
 * "Awaiting" (this label until the copy pass) never said what was awaited. Every surface that
 * renders this enum now prints one phrase.
 *
 * <p>⚠️ <b>The width was measured, not assumed.</b> {@code .wf-hc-vd} is {@code nowrap} +
 * {@code text-overflow: ellipsis} in a {@code 1fr} grid column, so a longer word here can only
 * ellipsise, never wrap. Measured in Chromium against the running app: "Not scored" is 55.9px at
 * 11px/600 Figtree (re-measured for Fell F1), and the slot resolves to 252px or wider at every layout the strip
 * produces — 375px phone (day-major, 315px cards), 820px (182px), 1100px (four columns, 252px).
 * Nothing clips. A future card face that narrows that column has to re-check this word.
 */
export const VERDICT_LABEL = {
  ...VERDICT_WORDS,
  // ⚠️ UNRATED (unrated-verdict-plan.md U2): the weather screen did not rule the window out and no
  // trustworthy rating has called it — a region whose rated sample fails the verdict sample gate,
  // or one with no rating at all, used to wear the triage pass as "Worth it"/"Maybe". It is NOT
  // AWAITING ("nothing was said") and NOT Poor ("the weather said no"): ratings exist or the
  // weather passed, and neither is enough to recommend. 'Too few rated' is the WINDOW/REGION word
  // (card, pill, drilldown rows, rail, grid cell); a SLOT says 'Not rated' (SLOT_VERDICT_LABEL).
  // 13 characters — wider than any other word here (69.2px at the card's 11px/600 Figtree; the pill's
  // 10px/700 sentence-case word is 63.6px), so every NARROW surface prints
  // {@link VERDICT_LABEL_SHORT} and keeps this full word in its accessible name.
  UNRATED: 'Too few rated',
  AWAITING: 'Not scored',
};

/**
 * The per-surface SHORT FORM of each window/region verdict word — the ONE home of the pair
 * (unrated-verdict-plan.md U2, adversarial-review fix F1–F4).
 *
 * <p>Only {@code UNRATED} differs: "Too few" is 7 characters, a truncation that still reads as a count
 * qualifier ("Too few [rated]"). It is deliberately NOT "Unrated", which would be false of a region
 * with 38 ratings. A surface that prints it MUST keep {@code VERDICT_LABEL.UNRATED} in its accessible
 * name — visually-hidden text, or, on the Plan card, the card's own spoken sentence — so the short
 * form shortens the picture and never the claim. Surfaces: the Plan card's value row (everywhere:
 * its column is 83–89px at 320, 640 and a docked 1024, measured), the Map drilldown's row (a 62px
 * grid track), the peek sheet's "Other windows" cell (a 78px flex-none cell) and the window pill
 * at 811px and below (measured: the full word clips the day label at 320–430px and itself at
 * 640–700px). Every other surface prints the full word.
 */
export const VERDICT_LABEL_SHORT = {
  ...VERDICT_LABEL,
  UNRATED: 'Too few',
};

/**
 * The word to DRAW for a descriptor's {@code verdict} on a surface that prints short forms: the
 * short form where one exists, else the descriptor's own {@code label} unchanged (an away window's
 * "Not forecast", or any word this module does not own).
 *
 * @param {?string} verdict the served display verdict, null for an away window
 * @param {string} label the descriptor's own full label
 * @returns {string}
 */
export function shortVerdictLabel(verdict, label) {
  const short = verdict ? VERDICT_LABEL_SHORT[verdict] : null;
  return short && short !== VERDICT_LABEL[verdict] ? short : label;
}

/**
 * The slot-level word for a display verdict — one LOCATION's row, not a region or a window.
 *
 * <p>Read by exactly three consumers: Ask's pick card ({@code askModel.js}) and the Map callout's
 * verdict slot — the latter through
 * {@code locationSheet.unratedSlotWord}, which carries the three-way choice for a slot with no
 * rating ("Not rated" / "Poor" / "Not scored yet"; the Codex review of #1140 caught that this
 * comment once named them while they still hardcoded "Not scored yet"). A spot chip is
 * NOT a reader: it draws a star badge for a rated spot and nothing at all for an unrated one
 * (no verdict word is ever printed on it), so there is no word to localise there.
 *
 * <p>The two levels share every word but one: a region is "Too few rated" because the SAMPLE is
 * small, which is a claim about a population; a slot is one place with no rating of its own, and
 * "Not rated" is the true thing to say of it (unrated-verdict-plan.md U2). Deliberately a separate
 * map rather than a branch inside {@link VERDICT_LABEL} so a slot-level reader can never pick up
 * the population wording by accident.
 */
export const SLOT_VERDICT_LABEL = {
  ...VERDICT_LABEL,
  UNRATED: 'Not rated',
};

/**
 * Which verdicts carry the confidence channel.
 *
 * <p>Confidence qualifies a <em>recommendation</em>. Decaying a Poor or an Awaiting badge would say
 * "we are unsure it is bad", which is not what the channel means and not a claim the derivation
 * supports. The same gate ships on the since-deleted `VerdictPill`, and the rail already sets its
 * own tile confidence to null on an all-poor day. It also sidesteps a real defect: the neutral
 * badge's border is a token rather than an `rgba()` literal, so it cannot decay with its fill, and
 * a half-decayed badge would look like a rendering bug.
 */
export const CONFIDENCE_VERDICTS = new Set(['WORTH_IT', 'MAYBE']);

/**
 * Which verdicts carry the SERVED confidence tier on the card descriptor, for the field's haze
 * ({@code confidenceScalar}) — {@link CONFIDENCE_VERDICTS} plus {@code UNRATED}. A superset on
 * purpose and NOT a second badge gate: every badge decay / provisional mark tests
 * {@code CONFIDENCE_VERDICTS} itself (see {@code buildWindowCards}).
 */
const HAZE_VERDICTS = new Set([...CONFIDENCE_VERDICTS, 'UNRATED']);

/**
 * The least rating the best-reachable line will name once a neighbour outlier was skipped to reach
 * it (neighbour-guard-plan.md §4 G3). A client twin of the server's
 * {@code NeighbourOutlierGuard.NAMED_FLOOR} (Java): deliberately a fixed 3 on both sides, not the
 * guard's configurable {@code min-rating}, so the BEST BET pick and this line cannot disagree about
 * one window. Change both together.
 */
export const NEIGHBOUR_NAMED_FLOOR = 3;

/**
 * The pool's best-reachable spot, and whether the neighbour guard withheld it.
 *
 * <p>The first spot of the pool carrying a rating that is not a served {@code neighbourOutlier}.
 * The pool arrives ordered by {@code compareSpots} (rating desc, unrated last), so with no outlier
 * this is exactly the head when the head is rated, and null when it is not. If an outlier was
 * skipped and that spot is rated below {@link NEIGHBOUR_NAMED_FLOOR} — or no rated spot remains
 * after the skip — nothing is named and {@code withheld} is true. A filter over a served flag, never
 * a second ranking.
 *
 * @param {Array<object>} pool the reach-gated, pre-floor spots in {@code compareSpots} order
 * @returns {{bestReach: ?object, withheld: boolean}}
 */
export function bestReachOf(pool) {
  const spots = pool || [];
  let skipped = false;
  for (const spot of spots) {
    if (spot?.rating == null) break;
    if (spot.neighbourOutlier === true) {
      skipped = true;
      continue;
    }
    if (skipped && spot.rating < NEIGHBOUR_NAMED_FLOOR) return { bestReach: null, withheld: true };
    return { bestReach: spot, withheld: false };
  }
  return { bestReach: null, withheld: skipped };
}

/**
 * The regions of a window that may be ranked, named or counted — the projector's own filter.
 *
 * <p><b>An all-woodland region is excluded, and that exclusion is the whole of this function.</b>
 * {@code PlanWindowProjector.rank} drops a region holding no non-canopy slot before it ranks
 * anything, unless the entire window is canopy — and {@code BriefingRegion.meanRating} falls back
 * to canopy slots <em>per region</em>, so an all-wood region publishes a mean derived from
 * inverted-polarity scores. Reducing over the raw region list therefore lets a wood rated 4.8 on a
 * misty dawn outrank a sky window at 4.2 and take rank 1, under its own header reading "Poor" and
 * beside a thumbnail that paints no heat there at all (the field is sky-gated — `heatSpots.js`).
 * That is the same defect P1's review caught in the field itself, one surface along.
 *
 * <p>The gate is the presence of a sky slot, never whether one is <em>rated</em> — the projector's
 * rule, copied here as {@code buildWindowSpots} already copies it, and the difference is an
 * ordinary misty sunrise: the fog that leaves every sky slot unrated is the same fog that scores
 * the wood well.
 *
 * <p>Exported at P3 because the open row's rail and band rank, name and count the same set. Two
 * copies of this filter would be two answers to "which regions exist in this window", and the one
 * that got it wrong would be the surface a reader is looking at.
 *
 * @param {?object} es the event summary
 * @returns {Array<object>} the rankable regions, in payload order
 */
export function eligibleRegions(es) {
  const regions = es?.regions || [];
  const slots = regions.flatMap((region) => region?.slots || []);
  // An all-canopy WINDOW keeps its woods, exactly as the projector does: there is no sky answer to
  // prefer, and dropping every region would leave the window unrankable rather than honestly ranked
  // on what was measured.
  const allCanopy = slots.length > 0 && slots.every((slot) => slot.canopy);
  return regions.filter((region) => {
    const regionSlots = region?.slots || [];
    // A region with NO slots is kept: it carries no canopy claim either way, and the projector's
    // own filter passes it (`r.slots().isEmpty() || …anyMatch(s -> !s.canopy())`).
    return allCanopy || regionSlots.length === 0 || regionSlots.some((slot) => !slot.canopy);
  });
}

/**
 * The best-rated REGION in a window, over the same regions the backend's own ranking votes on.
 *
 * <p>One scan, two consumers: {@link topMeanRating} takes its number and {@link topRegionMovement}
 * takes its name and its delta. They must be the same region — a chip reading "▲0.6 in Cumbria"
 * beside a rank derived from a different region's mean is two answers to "which region leads this
 * window" — and one scan is the only way that cannot drift.
 *
 * <p><b>Ties break on the NAME, and the rail agrees.</b> {@code buildRegionRows} ranks the open
 * row's region rail with {@link byMeanThenName} (eligible first, then the mean, then the name) and
 * the Map drilldown ranks with the same comparator, which orders exactly as {@link
 * pickTopEligibleRegion} does — so the thumbnail's chip, the rail's rank 1 eight pixels below and
 * the map's first row name one region, each carrying its own delta. A payload-order tiebreak here
 * would split them. {@code windowFirstRegions.test.js} and {@code mapDrilldown.test.js} pin the
 * agreement on a thin-4.4-versus-sound-3.5 fixture.
 *
 * @param {?object} es the event summary
 * @returns {?object} the leading eligible region record, or null when none carries a finite mean
 */
function topRegion(es) {
  return pickTopEligibleRegion(eligibleRegions(es));
}

/**
 * The argmax itself, over an ALREADY-eligible region list — the single comparator behind every
 * "which region leads this window" answer in the app.
 *
 * <p><b>The name carries the constraint the signature cannot.</b> It was `pickTopRegion` in the
 * first cut of this phase, and an adversarial review charged that a later phase would grep for "top
 * region", find a newly public export, and hand it a raw {@code summary.regions} — silently
 * re-admitting the canopy defect the filter exists to prevent. The parameter cannot enforce it, so
 * the name says it.
 *
 * <p><b>Extracted because a second caller arrived, and the doc above predicted exactly this.</b>
 * {@link topRegion}'s own note ends "Keep them identical, or reconverge both on one helper"; the
 * Map tab's window verdict (`utils/mapVerdict.js`, map-landing-plan.md §3 L1) is the third surface
 * that has to name the same region, and it cannot call {@link topRegion} because its candidate set
 * is scope-limited rather than the whole event summary. So the loop moved here and both callers
 * share it — which is the reconvergence, not a new rule.
 *
 * <p><b>The eligibility filter is the CALLER's job, deliberately.</b> {@link eligibleRegions} takes
 * an event summary, because the all-canopy fallback is a property of the whole window; a
 * scope-limited caller must still apply it against the FULL summary and narrow afterwards, or a
 * window that is all-canopy outside your area but mixed inside it would answer the canopy question
 * differently on the two tabs. `mapVerdict.buildRegionVerdictIndex` does exactly that — it folds
 * over `eligibleRegions(summary)` at index-build time, before any scope is known.
 *
 * <p>Ties break on the region NAME (`localeCompare`), matching `buildRegionRows`' own
 * `mb === ma ? a.name.localeCompare(b.name) : mb - ma` — see {@link topRegion}'s note for the
 * defect that rule exists to prevent.
 *
 * <p><b>Verdict-eligible regions rank first (plan-card-verdict-honesty-plan.md H1).</b>
 * {@code PlanWindowProjector.BY_RANK} orders {@code verdictEligible()} regions ahead of every
 * ineligible one BEFORE it compares means, and the window's verdict WORD is its top region's
 * {@code displayVerdict}. This argmax used to compare means alone, so a thinly-sampled region at 4.4
 * (the verdict-minimum-sample rule withholds its own verdict) out-ranked a sufficiently-sampled
 * region at 3.5 here while the projector crowned the 3.5 one — the card would have printed the 3.5
 * region's word beside the 4.4 region's figure. The wire carries the two booleans the record's
 * {@code verdictEligible()} reads ({@code sampleSufficient}, {@code forcedSample}; absent = not
 * eligible, the same safe direction), so this is a selection among served records, never a
 * threshold. It also tightens {@code mapVerdict}'s scope-limited argmax onto the same order, which
 * is the agreement that file's own doc claims. The projector's further tiebreak — rated-voter
 * count — is not on the wire ({@code scoredLocationCount} is canopy-inclusive, a different
 * population), and needs none here: two regions tied on the served mean print the same figure
 * whichever one the projector picked.
 *
 * @param {Array<object>} regions eligible region records; anything without a finite `meanRating`
 *        is skipped rather than ranked, so an unscored region can never win
 * @returns {?object} the leading region record, or null when none carries a finite mean
 */
export function pickTopEligibleRegion(regions) {
  let best = null;
  for (const region of Array.isArray(regions) ? regions : []) {
    const mean = region?.meanRating;
    if (typeof mean !== 'number' || !Number.isFinite(mean)) continue;
    if (best === null || outranks(region, best)) {
      best = region;
    }
  }
  return best;
}

/**
 * {@code BriefingRegion.verdictEligible()} as the wire carries it — the sample gate passed, or a
 * force-evaluation exemption. Absent on a legacy payload, which reads as NOT eligible.
 *
 * <p>Exported so the region rail and the Map drilldown rank with the SAME test the card's top
 * region is chosen by, rather than a second copy that could drift (F2 of the H1–H3 review).
 *
 * @param {?object} region a served region record, or a rail row carrying {@code sampleSufficient}/
 *        {@code forcedSample} through
 * @returns {boolean}
 */
export function verdictEligible(region) {
  return region?.sampleSufficient === true || region?.forcedSample === true;
}

/**
 * Whether {@code a} ranks above {@code b} in the projector's order (H1): verdict-eligible first,
 * then the better served mean, then the NAME. Both arguments carry a finite mean.
 */
function outranks(a, b) {
  const ea = verdictEligible(a);
  const eb = verdictEligible(b);
  if (ea !== eb) return ea;
  if (a.meanRating !== b.meanRating) return a.meanRating > b.meanRating;
  return String(a.regionName ?? '').localeCompare(String(b.regionName ?? '')) < 0;
}

/**
 * The best REGION mean in a window, over the same regions the backend's own ranking votes on.
 *
 * @param {?object} es the event summary
 * @returns {?number} the best eligible region mean, or null when none carries one
 */
function topMeanRating(es) {
  return topRegion(es)?.meanRating ?? null;
}

/**
 * The mean a verdict word may be printed beside: the region's served mean when the region is
 * verdict-eligible or its word is {@code UNRATED}, else null (silence — a triage STAND_DOWN has no
 * mean standing behind it).
 *
 * @param {?object} scoped the origin's region record when away, else null
 * @param {?object} top the window's top region when not away
 * @returns {?number}
 */
function verdictMeanOf(scoped, top) {
  const region = scoped ?? top;
  if (!region) return null;
  // Two states may print a mean: a verdict-eligible region (the word IS a reading of the mean) and
  // an UNRATED one (unrated-verdict-plan.md U2) — "Too few rated 3.6★" is the honest card: the
  // figure is the evidence the gate withheld a verdict from, and the word says so in the same
  // breath. What stays silent is an ineligible region whose word is a triage STAND_DOWN (or
  // AWAITING): a figure beside "Poor" would contradict the weather call it rests on.
  if (!verdictEligible(region) && resolveRegionDisplay(region) !== 'UNRATED') return null;
  const mean = region.meanRating;
  return typeof mean === 'number' && Number.isFinite(mean) ? mean : null;
}

/**
 * What a card says beside a verdict word over a window nothing was scored in (unscored-reason-card-plan.md §3.3):
 * one table keyed by the card's {@code blankedReason}. A LOOKUP on the served {@code coverageReason} enum, the
 * {@code VERDICT_LABEL} precedent: no threshold, no selection, no reason is ever derived on the client.
 *
 * <p>{@code visible} is short enough for the mean's own slot ("too far out", 11 characters, is the widest at about 48px at 10px; "undecided" has 9); {@code spoken}
 * is the honesty filter's served label in full, so the card, its {@code title}, its sentence and the region rail
 * speak one vocabulary. {@code AWAY}, {@code UNKNOWN} and an absent reason are deliberately not in the table: they
 * stay silent, as before. Away cards never print the note (the strip drops it), so {@code AWAY} never reaches a face.
 *
 * <p>Width: see the measurement recorded in the C2 plan Status and the changelog. The note is the part that gives
 * way ({@code .wf-hc-note} shrinks and ellipsises, and its {@code title} carries the full phrase).
 */
export const BLANKED_REASON_WORDS = Object.freeze({
  STOOD_DOWN: Object.freeze({ visible: 'unsettled', spoken: 'Too unsettled to forecast' }),
  FOG: Object.freeze({ visible: 'fog', spoken: 'Fog forecast' }),
  NOT_ATTEMPTED: Object.freeze({ visible: 'too far out', spoken: 'Not scored at this range' }),
  // A NOT_ATTEMPTED window still inside the rated horizon (T+2, T+3): the run waits for the pattern to settle.
  CHANGEABLE: Object.freeze({ visible: 'undecided', spoken: 'Undecided, not rated yet' }),
  FAILED: Object.freeze({ visible: 'run failed', spoken: 'Forecast unavailable' }),
});

/**
 * The card's blanked reason from a record that carries the served {@code coverageReason} / {@code fog} pair
 * (a {@code BriefingWindow}, a tier window or an origin's {@code BriefingRegion}): a lookup, never a derivation.
 *
 * @param {?object} source the record to read
 * @returns {?string} {@code 'STOOD_DOWN' | 'FOG' | 'NOT_ATTEMPTED' | 'CHANGEABLE' | 'FAILED'}, or null (AWAY, UNKNOWN, absent)
 */
function blankedReasonFrom(source) {
  const reason = source?.coverageReason;
  if (reason === 'STOOD_DOWN') return source.fog === true ? 'FOG' : 'STOOD_DOWN';
  if (reason === 'NOT_ATTEMPTED' && source.changeable === true) return 'CHANGEABLE';
  return reason === 'NOT_ATTEMPTED' || reason === 'FAILED' ? reason : null;
}

/**
 * The card's served sky for a weather stand-down (rest-line-plan.md): read from the same record the blanked reason
 * is, and only where that reason is a stand-down (the server sets it for no other). A lookup, never derived.
 *
 * @param {?string} reason the card's blanked reason
 * @param {?object} scoped the tier window, or null
 * @param {?object} scopedRegion the origin's region record, or null
 * @param {?object} win the served window projection
 * @returns {?string} a {@code SkyCondition} name, or null
 */
function blankedSkyOf(reason, scoped, scopedRegion, win) {
  if (reason !== 'STOOD_DOWN' && reason !== 'FOG') return null;
  return (scoped ?? scopedRegion ?? win)?.sky ?? null;
}

/**
 * The region a window's verdict WORD came from when no region carries a mean to rank it by — the
 * server's own {@code PlanWindowProjector.BY_RANK} order over mean-less regions: a region with
 * slots ahead of a blanked one, a blanked region the honesty filter worded anything but AWAITING
 * (a real stand-down) ahead of a blanked AWAITING one, then the name. Client twin of the three
 * steps of that comparator that still discriminate once every mean is absent; a selection among
 * served records, never a threshold.
 *
 * @param {Array<object>} regions the eligible region records
 * @returns {?object} the region the word came from, or null for an empty list
 */
function pickMeanlessWordRegion(regions) {
  let best = null;
  const rank = (region) => {
    const blanked = Array.isArray(region?.slots) && region.slots.length === 0;
    return [blanked ? 1 : 0, blanked && resolveRegionDisplay(region) === 'AWAITING' ? 1 : 0];
  };
  for (const region of Array.isArray(regions) ? regions : []) {
    if (!region) continue;
    if (best === null) { best = region; continue; }
    const [a1, a2] = rank(region);
    const [b1, b2] = rank(best);
    const before = a1 !== b1 ? a1 < b1
      : a2 !== b2 ? a2 < b2
        : String(region.regionName ?? '').localeCompare(String(best.regionName ?? '')) < 0;
    if (before) best = region;
  }
  return best;
}

/**
 * Whether the card's verdict word is a weather stand-down over a BLANKED region (plan-card-
 * verdict-honesty-plan.md H4): the word is {@code STAND_DOWN} and the region it came from — the
 * origin's region when scoped, else the window's top region (the one {@link verdictMeanOf} reads),
 * else, with no mean anywhere, the projector's pick among mean-less regions — has an empty served
 * {@code slots} list. The honesty filter empties a region's slots exactly when it blanks it, and
 * since it words an unknown reason AWAITING, a blanked STAND_DOWN can only be weather triage: the
 * card then says so rather than leave "Poor" to be read as a rating. A STAND_DOWN region that still
 * has slots gets no qualifier.
 *
 * @param {string} verdict the verdict the card wears
 * @param {?object} scoped the origin's region record when away, else null
 * @param {?object} es the event summary
 * @returns {boolean}
 */
function verdictBlankedOf(verdict, scoped, es) {
  if (verdict !== 'STAND_DOWN') return false;
  const region = scoped ?? topRegion(es) ?? pickMeanlessWordRegion(eligibleRegions(es));
  return Array.isArray(region?.slots) && region.slots.length === 0;
}

/**
 * Why the window the card wears was not scored (unscored-reason-card-plan.md §6 C2.1), READ from the served record
 * the card's word comes from, never selected or derived here: the tier window while a scoped headline is worn, else
 * the origin's own region, else the served {@code BriefingWindow}. The server picked the region (and so the
 * reason) the window's word came from, so the word and the note cannot describe two regions.
 *
 * <p><b>Legacy fallback</b> for a record without the field (a payload cached before the reason existed): a
 * {@code STAND_DOWN} over an empty-slot region (the old {@link verdictBlankedOf} rule) is {@code 'STOOD_DOWN'};
 * an AWAITING says nothing.
 *
 * @param {string} verdict the verdict the card wears
 * @param {?object} scoped the tier window, or null
 * @param {?object} scopedRegion the origin's region record, or null
 * @param {?object} win the served window projection
 * @param {?object} es the event summary
 * @returns {?string} {@code 'STOOD_DOWN' | 'FOG' | 'NOT_ATTEMPTED' | 'CHANGEABLE' | 'FAILED'}, or null
 */
function blankedReasonOf(verdict, scoped, scopedRegion, win, es) {
  const source = scoped ?? scopedRegion ?? win;
  if (source?.coverageReason != null) return blankedReasonFrom(source);
  if (scoped) return scoped.blanked === true ? 'STOOD_DOWN' : null;
  return verdictBlankedOf(verdict, scopedRegion, es) ? 'STOOD_DOWN' : null;
}

/**
 * The leading region's movement since the previous forecast run — the strip's per-window chip.
 *
 * <p><b>The window's TOP region, not its biggest mover.</b> The chip sits on a thumbnail whose
 * verdict word already describes that region, so a delta from somewhere else in the same
 * window would qualify a claim it is not about. It is one figure about one region, and the region
 * is named in the change line under the strip.
 *
 * <p><b>Null and a measured zero are different answers and stay so.</b> The backend publishes
 * {@code meanRatingDelta} only where both sides of the subtraction were scored in the same pair of
 * builds; anything else is absent, and absent renders nothing at all. A real {@code 0.0} — this region did not
 * move — is carried through as measured (the change line names no move for it). Collapsing them would make
 * "did not move" indistinguishable from "no previous run to compare against", which is precisely the degrade
 * every other channel on this arm keeps silent.
 *
 * @param {?object} es the event summary
 * @returns {?{regionName: string, delta: number}} the leading region's movement, or null
 */
function topRegionMovement(es) {
  return regionMovement(topRegion(es));
}

/**
 * One region's movement in the shape the chip renders, or null.
 *
 * <p>Extracted so the roster-wide arm and the origin-scoped arm cannot answer the shape question
 * differently — the null-versus-measured-zero rule above is the whole contract, and two copies of
 * it is how one of them loses the distinction.
 *
 * @param {?object} region a served {@code BriefingRegion}
 * @returns {?{regionName: string, delta: number}} its movement, or null
 */
function regionMovement(region) {
  const delta = region?.meanRatingDelta;
  if (typeof delta !== 'number' || !Number.isFinite(delta)) return null;
  return { regionName: region.regionName, delta };
}

/**
 * The origin's own served region record for one window, or null.
 *
 * <p><b>Why the card re-points rather than keeps the window's roll-up.</b> {@code BriefingWindow}'s
 * {@code bestRating}, {@code verdict}, {@code confidence} and the leading region's mean are all
 * roll-ups over the WHOLE roster — the backend knows nothing about the origin, which is client-only
 * by design. Left in place under an away scope they put two populations one gap apart in the same
 * meta row: a header reading {@code Worth it · best spot 5★ · 3 within reach} over a strip whose
 * best card is 2★, because the 5 belongs to a region the reader has just scoped away from. The same
 * mismatch drives the Order control, whose {@code Best} ranking would order six windows by a region
 * outside the scope and print an ordinal for it.
 *
 * <p><b>Nothing is recomputed.</b> Every field taken here is one the backend already serves per
 * region ({@code BriefingRegion.bestRating}, {@code displayVerdict}, {@code meanRating},
 * {@code confidence}, {@code meanRatingDelta}) — the same records the open row's rail and band
 * render. That is the whole reason this is a re-point rather than a client-side max: a max over
 * {@code card.spots} would re-create exactly the aggregation class Phase 3 of the verdict
 * consolidation moved server-side, minus its canopy rule.
 *
 * <p>Matched on region NAME, byte-identically, because that is the key the two payloads share
 * ({@code heatSpots.js}). Null when the window carries no record for the origin's region — an
 * ordinary state, since not every region appears in every window — and the caller then falls back
 * to the window's own figures, which is honest: with nothing served for this region there is
 * nothing scoped to say.
 *
 * @param {?object} es     the event summary
 * @param {?object} origin the origin descriptor, or null for home
 * @returns {?object} the origin region's served record, or null
 */
function originRegion(es, origin) {
  if (!origin) return null;
  return eligibleRegions(es).find((region) => region?.regionName === origin.name) ?? null;
}

/**
 * The server's headline for each window at the ACTIVE reach tier, keyed by window (reach-scoped-card-plan R2).
 *
 * <p>Null — "there is no scoped headline, wear the served one" — unless every condition that makes one true holds:
 * a map of tiers was handed in ({@code WindowFirstBriefingContext} holds it only while an answer computed from this
 * very briefing is in hand), a finite tier is active, and the reader's drives are measured for the origin. Under
 * "Any" nothing is gated, so the served headline IS the answer and the cards are exactly what they were.
 *
 * <p>A selection among served records, never a derivation: nothing here reads a rating or compares a number.
 *
 * @param {?Object<string, Array<object>>} tiers the reach-verdicts body's {@code tiers}, keyed by minutes
 * @param {?number} limitMinutes the active tier's threshold, null under "Any"
 * @param {boolean} measured the reader-level {@link reachIsMeasured} answer
 * @returns {?Map<string, object>} window key ({@code date:targetType}) to the tier's entry, or null
 */
function indexScopedWindows(tiers, limitMinutes, measured) {
  if (!tiers || limitMinutes == null || measured !== true) return null;
  const windows = tiers[String(limitMinutes)];
  if (!Array.isArray(windows)) return null;
  return new Map(windows.map((window) => [`${window.date}:${window.targetType}`, window]));
}

/**
 * The served confidence the card's haze reads: the origin's own region when away, else the window's.
 *
 * @param {?object} scopedRegion the origin's region record, or null
 * @param {?object} win the window projection
 * @returns {?string} the served tier, or null
 */
function servedConfidenceOf(scopedRegion, win) {
  return (scopedRegion ? scopedRegion.confidence : win?.confidence) ?? null;
}

/**
 * The served rating of the place a pick names (screen-spec D3): the {@code claudeRating} of the slot in the pick's own
 * region whose {@code locationId} is the pick's (falling back to the location name when the pick carries no id). This
 * is the slot the projector named the pick from, read, never ranked: it can sit below the window's best, because the
 * pick is the best place of the top-ranked region. Null when the pick names no place, the slot is not there, or it
 * carries no rating (a place outside a Lite reader's picks has its rating stripped at the edge).
 *
 * @param {?object} es   the window's served event summary
 * @param {object}  pick the served {@code BriefingWindow.Pick}
 * @returns {?number} the slot's whole-star rating, or null
 */
function pickSlotRating(es, pick) {
  if (!pick.locationName && pick.locationId == null) return null;
  const region = (es?.regions || []).find((r) => r?.regionName === pick.regionName);
  const slot = (region?.slots || []).find((s) => (pick.locationId != null
    ? s?.locationId === pick.locationId
    : s?.locationName === pick.locationName));
  return typeof slot?.claudeRating === 'number' ? slot.claudeRating : null;
}

/**
 * A served pick in the shape a card carries it.
 *
 * @param {?object} pick the served {@code BriefingWindow.Pick}
 * @param {?object} es   the window's served event summary, for the pick place's own slot rating
 * @returns {?object} the card's pick, or null
 */
function cardPick(pick, es) {
  return pick
    ? {
      kind: pick.kind === 'BEST' ? 'best' : 'also',
      regionName: pick.regionName,
      headline: pick.headline,
      detail: pick.detail || null,
      locationName: pick.locationName || null,
      locationId: pick.locationId ?? null,
      rating: pickSlotRating(es, pick),
    }
    : null;
}

/** The lens of a caller that has none: gates nothing and marks nothing. */
const NO_LENS = Object.freeze({ limitMinutes: null, defaultLimitMinutes: null });

/**
 * Builds the window cards for the rendered event set.
 *
 * <p><b>Away days get no card.</b> A travel day still carries slots — the pipeline skips
 * *evaluation*, not collection — so the projector turns them into STAND_DOWN or AWAITING and a
 * naive card list would put a "Poor" card under a rail tile reading "Not forecast". That is a
 * contradiction on one screen, and it is still the rule.
 *
 * <p>What changed at P9 is that the absence is no longer silent. {@code buildPaneItems} in
 * {@code windowFirstAway.js} folds a dashed row back in where the missing windows fall, because the
 * render cap (once six events, now whole days) is applied <em>before</em> the travel filter — so an away day spends a slot and then
 * vanishes, and the pane's date order skips a day with nothing to say why. This function stays
 * unchanged: it still returns cards only, and the away rows are built from the same event array
 * beside it rather than smuggled through as a fifth card variant.
 *
 * <p><b>The same event array the rail rolled up</b> is the input, so the two can never disagree
 * about which windows exist — which is also what lets the pick badge and the rail's pick flag point
 * at one set.
 *
 * @param {Array}  upcomingEvents [{date, targetType}], already ordered and capped
 * @param {Array}  briefingDays   briefing.days
 * @param {string} todayStr       today's ISO date in Europe/London
 * @param {string} tomorrowStr    tomorrow's ISO date in Europe/London
 * @param {Set}    travelDayDates dates the operator is away
 * @param {?Map}   reachById      per-user drive minutes and distance, keyed by location id. Empty
 *                                until its own request resolves, and empty for the whole session
 *                                for a user with no home postcode — in both cases every spot simply
 *                                renders without its reach line, because a lens with no data is not
 *                                a gate (plan §2.5).
 * @param {object} [lens]         the page-wide lens, both axes. {@code limitMinutes} is the active
 *                                reach tier's threshold and {@code minRating} the active floor's,
 *                                each null when that control gates nothing;
 *                                {@code defaultLimitMinutes} is today's derived default and is what
 *                                marks a spot {@code far}. (The tier and floor IDS used to ride
 *                                along too, because the per-card empty state had to name the
 *                                control it would move and a threshold cannot name a chip. That
 *                                state is page-level since M2 — {@code planConflicts.js} reads the
 *                                ids off the lenses directly — so the thresholds are all this
 *                                needs.) The default gates nothing and marks nothing,
 *                                which is what a caller with no lens should get — never a silent
 *                                gate at some assumed distance. {@code origin} is the frame of
 *                                reference (plan §4.8) — null is home and scopes nothing; a region
 *                                origin narrows every window to that region BEFORE either gate,
 *                                because the page is then about that region rather than about the
 *                                roster. It rides on the lens object rather than as a seventh
 *                                positional argument for the reason the two thresholds already
 *                                do — this signature is at its limit. {@code reachMeasured} is the
 *                                reader-level "is any drive measured for this origin" answer,
 *                                computed once by the provider (D2) and handed to every gate; absent,
 *                                it is asked of {@code reachById} here. {@code allowedIds} (S5b-1) is
 *                                the briefing's served {@code allowedLocationIds} as a Set, on a body
 *                                the server SHAPED by the reader's sub-region picks and null on every
 *                                other; it marks the places outside the picks {@code gated} and takes
 *                                them out of the pool. {@code reachVerdicts} (reach-scoped-card-plan R2) is the
 *                                reach-verdicts body's {@code tiers}, held only while it was computed from this
 *                                very briefing: with an entry for the active tier a card wears the server's
 *                                in-reach headline (word, mean, haze confidence, blanked, thin count, pick) and
 *                                carries {@code verdictScope}; without one every card is exactly what it was.
 * @param {boolean} [picksLocked] true when the reader does not have best bets (LITE): every card's
 *                                {@code pick} is null. Defaults to false so every PRO caller is unchanged.
 * @returns {Array} one card descriptor per upcoming window (the Plan matrix's cards)
 */
export function buildWindowCards(
  upcomingEvents, briefingDays, todayStr, tomorrowStr, travelDayDates, reachById,
  lens = NO_LENS,
  picksLocked = false,
) {
  const ctx = readLensContext(lens, reachById);
  const input = {
    briefingDays, todayStr, tomorrowStr, reachById, picksLocked, base: lens?.base,
  };
  const live = (upcomingEvents || []).filter((e) => !travelDayDates?.has(e.date));
  const cards = live.map((event, index) => buildWindowCard(event, index, input, ctx));
  return dropOrphanAlsos(cards);
}

/**
 * The lens, read once for every card of one {@link buildWindowCards} call.
 *
 * @param {?object} lens      the page-wide lens (see {@link buildWindowCards})
 * @param {?Map}    reachById per-user drive minutes and distance, keyed by location id
 * @returns {{limitMinutes: ?number, minRating: ?number, origin: ?object, defaultLimitMinutes: ?number,
 *            measured: boolean, scopedWindows: ?Map<string, object>, allowedIds: ?Set, picksInScope: boolean}}
 * @internal Exported for tests; callers use buildWindowCards.
 */
export function readLensContext(lens, reachById) {
  const limitMinutes = lens?.limitMinutes ?? null;
  // Whether this READER's drive times are measured for the active origin (reach-scoped-card-plan D2): one
  // answer for every card, computed once in `WindowFirstBriefingContext` and passed as `lens.reachMeasured`.
  // Asked of the whole reach map here only for a caller that does not pass it, and never of a card's own
  // spots: a region with no measured spot is not a reader with no measured drive.
  const measured = lens?.reachMeasured ?? reachIsMeasured(reachById);
  return {
    limitMinutes,
    minRating: lens?.minRating ?? null,
    origin: lens?.origin ?? null,
    defaultLimitMinutes: lens?.defaultLimitMinutes ?? null,
    measured,
    // The server's headline at the active tier, when one is held (reach-scoped-card-plan R2): swaps the verdict
    // word, its mean, the haze confidence, the blanked note, the thin count and the pick for the in-reach ones.
    // Null leaves every card exactly what it was.
    scopedWindows: indexScopedWindows(lens?.reachVerdicts, limitMinutes, measured),
    // The served `allowedLocationIds` as a Set, on a body the server SHAPED by the reader's sub-region picks only
    // (S5b-1); null for every Pro, Admin and flag-off reader, which leaves every spot exactly as it was.
    allowedIds: lens?.allowedIds instanceof Set ? lens.allowedIds : null,
    picksInScope: holdsPickInScope(lens),
  };
}

/**
 * Whether the reader holds a place in the page's current scope: any sub-region place at home, and away one that the
 * origin gate ({@code gateSpotsByOrigin}) would keep. Asked of the locations list, not the window's slots, because the
 * honesty filter empties those (ux-findings-plan.md F3). Away with no list in hand it says no.
 *
 * @param {?object} lens the page-wide lens
 * @returns {boolean}
 */
function holdsPickInScope(lens) {
  const allowedIds = lens?.allowedIds;
  if (!(allowedIds instanceof Set) || allowedIds.size === 0) return false;
  if (!lens.origin) return true;
  const own = (lens.locations ?? []).filter((location) => allowedIds.has(location.id));
  return gateSpotsByOrigin(own, lens.origin).length > 0;
}

/**
 * Whether a place of the reader's carries a rating on a woodland slot the sky window dropped
 * ({@code buildWindowSpots}), so that "nothing rated in your sub-regions" would be false. Read by running the same
 * spot builder over the woodland slots alone, where they are kept, then the same origin and picks rules.
 *
 * @param {?object} es  the window's served event summary
 * @param {object}  ctx the lens context ({@link readLensContext})
 * @returns {boolean}
 */
function hasRatedOwnWood(es, ctx) {
  const woods = {
    ...es,
    regions: (es?.regions ?? []).map((region) => ({ ...region, slots: (region.slots ?? []).filter((s) => s.canopy) })),
  };
  const spots = buildWindowSpots(woods, new Map(), null, ctx.allowedIds);
  return placesOf(gateSpotsByOrigin(spots, ctx.origin)).some((spot) => spot.rating != null);
}

/**
 * The window's served event summary for one date and event, or undefined.
 *
 * @param {?Array} briefingDays briefing.days
 * @param {string} date         the window's ISO date
 * @param {string} targetType   {@code SUNRISE} | {@code SUNSET}
 * @returns {?object}
 * @internal Exported for tests; callers use buildWindowCards.
 */
export function findEventSummary(briefingDays, date, targetType) {
  const day = (briefingDays || []).find((d) => d.date === date);
  return (day?.eventSummaries || []).find((e) => e.targetType === targetType);
}

/**
 * Whether a card leads, and the kicker it wears.
 *
 * <p>Lead is TODAY'S first window, not simply the first card. Both terms are load-bearing:
 * {@code date === todayStr} alone fires twice before dawn (today's sunrise AND its sunset are both
 * upcoming), and {@code index === 0} alone moves the gold onto tomorrow's sunrise the moment today's
 * last event passes — at which point the rail's gold tile has already gone, so the two surfaces
 * would contradict each other. Together they yield exactly one lead card, or none, and always
 * agree with the rail.
 *
 * <p>"Tonight" only where it is true. A lead card can be today's SUNRISE, where the word is simply
 * wrong, and the alternative ("This morning") is vocabulary the product speaks nowhere else —
 * §6 bans inventing any. So the warmest word on the screen stays where it is honest, and the
 * day moves into the title everywhere else.
 *
 * @param {number} index      the card's position in the live event list
 * @param {string} date       the window's ISO date
 * @param {string} targetType {@code SUNRISE} | {@code SUNSET}
 * @param {string} todayStr   today's ISO date in Europe/London
 * @returns {{lead: boolean, kicker: ?string}}
 * @internal Exported for tests; callers use buildWindowCards.
 */
export function leadAndKicker(index, date, targetType, todayStr) {
  const lead = index === 0 && date === todayStr;
  return { lead, kicker: lead && targetType === 'SUNSET' ? 'Tonight' : null };
}

/**
 * The verdict word the served record wears: the origin's own region when away, else the window.
 *
 * <p>A scoped region with no served verdict is AWAITING, not the window's: falling back to the
 * roster's word would put "Worth it" on a card about a region nothing was said about.
 *
 * <p>⚠️ <b>Through {@code resolveRegionDisplay}, not the raw field</b> — map-landing-plan.md §3 L5
 * step 6b asked for BOTH raw readers to converge on the helper and only {@code windowFirstRegions}
 * moved, which left the two disagreeing where before they had at least agreed by both being raw.
 * The helper prefers the served {@code displayVerdict} and MAPS the legacy triage {@code verdict}
 * where the cached payload carries only that; reading raw here dropped to {@code AWAITING} while
 * the region rail beside it said {@code Worth it}. Found by the cross-phase review on #792 (§4 #39).
 *
 * @param {?object} scopedRegion the origin's region record, or null
 * @param {?object} win          the served window projection
 * @returns {string}
 * @internal Exported for tests; callers use buildWindowCards.
 */
export function servedVerdictOf(scopedRegion, win) {
  const verdictSource = scopedRegion ? resolveRegionDisplay(scopedRegion) : null;
  return verdictSource || win?.verdict || 'AWAITING';
}

/**
 * The verdict a card wears: the tier's headline word when one is held (R2), else the served one. The word
 * stays a LOOKUP on the served {@code displayVerdict}; no comparison enters this path.
 *
 * @param {?object} scoped        the tier's entry for this window, or null
 * @param {string}  servedVerdict the served word
 * @returns {string}
 * @internal Exported for tests; callers use buildWindowCards.
 */
export function wornVerdictOf(scoped, servedVerdict) {
  return scoped ? (scoped.displayVerdict || 'AWAITING') : servedVerdict;
}

/**
 * A region's served mean when it is a finite number, else null.
 *
 * @param {?object} region a served region record
 * @returns {?number}
 */
function finiteMeanOf(region) {
  return typeof region.meanRating === 'number' && Number.isFinite(region.meanRating) ? region.meanRating : null;
}

/**
 * The window's spot populations, in the order the gates run.
 *
 * <p>Derived from the SAME event summary the window projection was, so the strip's top card and the header's
 * {@code best N★} read one population — see {@code buildWindowSpots} for the two filters that keep them in
 * step. The origin's scope runs FIRST, before either lens gate: away, the page is about one region, so the lens
 * chooses within that region rather than across the roster, and every downstream count sees one population.
 * Reach first, then rating — the order the two counts describe. {@code reached} is what the floor chose from.
 *
 * <p>⚠️ The pool a Lite reader's counts, spread, thin-sample line, best place and tide fit read is the places
 * INSIDE their sub-regions (S5b-1, B2): a gated place is in neither half of any count. {@code allSpots},
 * {@code reached} and {@code spots} keep the gated places (the Map and the eclipse race read them), so only the
 * pool is filtered. With nothing gated {@code placesOf} hands {@code reached} back untouched.
 *
 * @param {?object} es        the window's served event summary
 * @param {?Map}    reachById per-user drive minutes and distance
 * @param {object}  ctx       the lens context ({@link readLensContext})
 * @returns {{windowSpots: Array, allSpots: Array, spots: Array, pool: Array, ownSpots: Array}}
 * @internal Exported for tests; callers use buildWindowCards.
 */
export function spotPopulationsOf(es, reachById, ctx) {
  const windowSpots = buildWindowSpots(es, reachById, ctx.defaultLimitMinutes, ctx.allowedIds);
  const allSpots = gateSpotsByOrigin(windowSpots, ctx.origin);
  const reached = gateSpotsByReach(allSpots, ctx.limitMinutes, { measured: ctx.measured });
  return {
    windowSpots,
    allSpots,
    spots: gateSpotsByRating(reached, ctx.minRating),
    pool: placesOf(reached),
    ownSpots: placesOf(allSpots),
  };
}

/**
 * How many RATED places the finite tier removed, split by why.
 *
 * <p>Counted over the reader's own places so the figure matches {@code reachTotal}. {@code unroutableRated}
 * is the rated ones the tier removed because ORS has no route to them, and {@code farRated} the rated places
 * it removed for distance: the Best row's "beyond" line needs both, so that it never calls an unroutable
 * place far (and says nothing about distance when none was).
 *
 * @param {Array}  ownSpots the places inside the reader's sub-regions, before the reach gate
 * @param {Array}  pool     the places the reach gate left
 * @param {object} ctx      the lens context ({@link readLensContext})
 * @returns {{unroutableRated: number, farRated: number}}
 * @internal Exported for tests; callers use buildWindowCards.
 */
export function removedRatedCountsOf(ownSpots, pool, ctx) {
  const unroutableDropped = ownSpots.filter((spot) => isUnroutableDropped(spot, ctx.limitMinutes, ctx.measured));
  const unroutableRated = unroutableDropped.filter((spot) => spot.rating != null).length;
  const farRated = ownSpots.filter((spot) => spot.rating != null).length
    - pool.filter((spot) => spot.rating != null).length - unroutableRated;
  return { unroutableRated, farRated };
}

/**
 * The served (roster-wide, or the origin's own) region name the strip may brighten.
 *
 * @param {?object} scopedRegion the origin's region record, or null
 * @param {?object} es           the window's served event summary
 * @returns {?string}
 * @internal Exported for tests; callers use buildWindowCards.
 */
export function servedHotRegionNameOf(scopedRegion, es) {
  if (scopedRegion) return finiteMeanOf(scopedRegion) !== null ? (scopedRegion.regionName ?? null) : null;
  return topRegion(es)?.regionName ?? null;
}

/**
 * The served pick a card carries: withheld for a locked reader, for a window with none, and when the pick names
 * a region the origin has scoped away.
 *
 * <p>The pick is the forecast's own recommendation over the whole roster, and its badge opens a dialog naming
 * that region — on a page framed to the Lakes, a {@code BEST BET} flag for Northumberland recommends somewhere
 * the reader has just said they are not. Withheld rather than re-derived: choosing a "best in this region"
 * would be a client-side pick, and picks are server-owned (plan §2.12). Best bets are Pro
 * (pro-features-gate-plan.md §7): a locked reader gets no pick even when the payload still carries one.
 *
 * @param {?object}  win         the served window projection
 * @param {?object}  es          the window's served event summary
 * @param {?object}  origin      the origin descriptor, or null for home
 * @param {boolean}  picksLocked true for a reader without best bets
 * @returns {?object}
 * @internal Exported for tests; callers use buildWindowCards.
 */
export function servedPickOf(win, es, origin, picksLocked) {
  return !picksLocked && win?.pick && (!origin || win.pick.regionName === origin.name)
    ? cardPick(win.pick, es)
    : null;
}

/**
 * The best of the window's REGION means, for the Order control's {@code Best} ranking (plan §2.12 and §4.3).
 *
 * <p>Deliberately a different quantity from {@code bestRating}, which is one location's score: ranking six
 * windows by a single best spot would put a window with one exceptional location above one where a whole region
 * is good. Null when nothing in the window carries a mean — a window with no mean sorts last rather than as a
 * zero. Scoped (R2): the active tier's top-region mean, so {@code Best} ranks the windows by what is within reach.
 *
 * @param {?object} scoped       the tier's entry for this window, or null
 * @param {?object} scopedRegion the origin's region record, or null
 * @param {?object} es           the window's served event summary
 * @returns {?number}
 * @internal Exported for tests; callers use buildWindowCards.
 */
export function windowTopMeanOf(scoped, scopedRegion, es) {
  if (scoped) return scoped.topMeanRating ?? null;
  return scopedRegion ? finiteMeanOf(scopedRegion) : topMeanRating(es);
}

/**
 * The leading region's movement the card carries — null while a scoped headline is worn (R2): the served
 * movement is the SERVED top region's, and beside the tier's word it would name a region the word is no longer
 * about. The server serves no in-reach movement, so the honest answer is silence.
 *
 * @param {?object} scoped       the tier's entry for this window, or null
 * @param {?object} scopedRegion the origin's region record, or null
 * @param {?object} es           the window's served event summary
 * @returns {?{regionName: string, delta: number}}
 * @internal Exported for tests; callers use buildWindowCards.
 */
export function cardMovementOf(scoped, scopedRegion, es) {
  if (scoped) return null;
  return scopedRegion ? regionMovement(scopedRegion) : topRegionMovement(es);
}

/**
 * The TOP REGION's confidence for the card.
 *
 * <p>The HAZE and the BADGE are different channels and gate differently (unrated-verdict-plan.md U2, review
 * F5). Poor and Awaiting carry null (the haze then falls back to the horizon's inferred tier). UNRATED keeps the
 * server's tier — an ineligible region is floored LOW there — while the BADGE decay and {@code ProvisionalMark}
 * stay gated on {@code CONFIDENCE_VERDICTS} at their own mounts. Scoped too (R2): the strip feeds it to the
 * kernel's haze, so a roster-wide tier would paint a field drawn for one region at another region's certainty.
 *
 * @param {string}  verdict      the verdict the card wears
 * @param {?object} scoped       the tier's entry for this window, or null
 * @param {?string} servedTier   the served confidence ({@link servedConfidenceOf})
 * @returns {?string}
 * @internal Exported for tests; callers use buildWindowCards.
 */
export function cardConfidenceOf(verdict, scoped, servedTier) {
  if (!HAZE_VERDICTS.has(verdict)) return null;
  return scoped ? (scoped.confidence ?? null) : servedTier;
}

/**
 * The card's identity, day label, time and verdict word.
 *
 * @param {object} k the card's working record ({@link buildWindowCard})
 * @returns {object}
 */
function headFields(k) {
  const { date, targetType, kicker, win, es, verdict } = k;
  return {
    key: `${date}:${targetType}`,
    date,
    targetType,
    lead: k.lead,
    kicker,
    // With a kicker the day is already stated, so the title is the event alone. Without one it
    // carries both, exactly as every non-lead card in the design does.
    when: kicker
      ? eventTitle(targetType)
      : eventName(date, eventWord(targetType), k.input.todayStr),
    // The time at the reader's base, else the named best place's own, else the served one (the projection's answer,
    // the slot scan being the fallback for a payload cached before windows existed). Blank while the light loads.
    time: windowTime(
      k.input.base, date, targetType, k.reachPick.bestReach?.solarEventTime ?? null,
      win?.eventTime || (es ? getEventTime(es) : null),
    ),
    verdict,
    verdictLabel: VERDICT_LABEL[verdict] || VERDICT_LABEL.AWAITING,
  };
}

/**
 * The region a card's worth-it count covers: the tier window's top region, the origin's region, else the region the
 * window leads with (the one a shaped body names, else the server's ranking).
 */
function countRegionOf(scoped, scopedRegion, es) {
  if (scoped) return scoped.topRegionName ?? null;
  if (scopedRegion) return scopedRegion.regionName ?? null;
  return es?.shapedLeadRegion ?? topRegion(es)?.regionName ?? null;
}

/**
 * The card's rating-side figures: best spot, region means, blanked reason, movement, hot region and confidence.
 *
 * <p>{@code bestRating} is null for EVERY window of a shaped (Lite) body: the server strips
 * {@code BriefingWindow.bestRating}, so null there does NOT say nothing is rated. {@code verdictMean} is the
 * mean the card may PRINT beside its word (plan-card-verdict-honesty-plan.md H1, review F1): an INELIGIBLE
 * region is still ranked and still carries a mean, but its word is the weather-triage fallback, so printing the
 * figure would claim a reading the word does not come from. {@code hotRegionName} is the SAME argmax
 * {@code movement} reads, never a fresh one; scoped (R2) it is the in-reach top region the server named.
 *
 * @param {object} k the card's working record ({@link buildWindowCard})
 * @returns {object}
 */
function ratingFields(k) {
  const { scoped, scopedRegion, win, es, verdict, served } = k;
  // The served record the word comes from: the tier window, the origin's region, else the window.
  const source = scoped ?? scopedRegion ?? win;
  return {
    bestRating: scopedRegion ? (scopedRegion.bestRating ?? null) : (win?.bestRating ?? null),
    topMeanRating: windowTopMeanOf(scoped, scopedRegion, es),
    verdictMean: scoped ? (scoped.meanRating ?? null) : served.verdictMean,
    // "23 of 38 places": served beside that record's word, over the reader's own places, and never added up here.
    worthItCount: source?.worthItCount ?? null,
    placeCount: source?.placeCount ?? null,
    // The region those two cover, from the same record: the window's own are its leading region's, not the roster's,
    // and a reader has to be told which (the best place named under it can be in another).
    countRegion: countRegionOf(scoped, scopedRegion, es),
    // Why nothing was scored, read off the served record the word comes from (the tier window, the origin's
    // region, else the window). A lookup, never derived.
    blankedReason: blankedReasonOf(verdict, scoped, scopedRegion, win, es),
    // The served sky behind a weather stand-down, for the Best row's rest line; null otherwise.
    blankedSky: blankedSkyOf(blankedReasonOf(verdict, scoped, scopedRegion, win, es), scoped, scopedRegion, win),
    movement: cardMovementOf(scoped, scopedRegion, es),
    hotRegionName: scoped ? (scoped.topRegionName ?? null) : served.hotRegionName,
    confidence: cardConfidenceOf(verdict, scoped, servedConfidenceOf(scopedRegion, win)),
  };
}

/**
 * The card's spot populations and the window's served places and warnings.
 *
 * <p>{@code allSpots} is the set BEFORE the reach gate, carried for the drill-down, which owns its own reach
 * control and must be able to widen past the bar's tier. {@code eventIso} and the served warning ids are
 * carried verbatim for the weather-warning surfaces (weather-warnings-plan.md W3); {@code placeIds} is the
 * window's OWN listed places, before the origin scope, so a page scoped to one region cannot make another
 * region's warning come and go between briefing fetches.
 *
 * @param {object} k the card's working record ({@link buildWindowCard})
 * @returns {object}
 */
function populationFields(k) {
  const { win, es, pops } = k;
  return {
    spots: pops.spots,
    allSpots: pops.allSpots,
    eventIso: win?.eventTime || (es ? getEventTime(es) : null) || null,
    placeIds: pops.windowSpots.map((spot) => spot.locationId).filter((id) => id != null),
    warningIds: Array.isArray(win?.warningIds) ? win.warningIds : [],
  };
}

/**
 * The card's reach claims: whether the axis could act, what the tier removed, the pool, and the best place.
 *
 * <p>{@code reachMeasured} is a claim about the READER, not about this window's survivors: an unknown drive
 * passes every tier (plan §2.5), so a reader with no home postcode has every gate open and every surface that
 * prints "within reach" would name a filter that never ran. {@code pool} is {@code reached} itself rather than a
 * copy, and the rating floor is deliberately NOT applied to it. {@code bestReach} is the pool's first rated spot
 * that is not a served {@code neighbourOutlier} (neighbour-guard-plan.md G3); there is no second "pick the best"
 * comparator here, only a skip of the server's flag plus the client twin of the named floor.
 *
 * @param {object} k the card's working record ({@link buildWindowCard})
 * @returns {object}
 */
function reachFields(k) {
  const { ctx, es, pops, counts } = k;
  const outsideCount = pops.allSpots.length - pops.ownSpots.length;
  const reachPick = k.reachPick;
  return {
    reachMeasured: ctx.measured,
    reachUnroutableRemoved: counts.unroutableRated,
    reachFarRemoved: counts.farRated,
    reachOriginName: ctx.origin?.baseName ?? null,
    // Null under "Any" (plan-card-verdict-honesty-plan.md H2): what keeps "beyond" unsayable when no tier acted.
    reachLimitMinutes: ctx.limitMinutes,
    pool: pops.pool,
    // Present ONLY on a shaped body's card (S5b-1), so every Pro, Admin and flag-off card is the object it
    // always was.
    ...(ctx.allowedIds ? {
      outsideCount,
      picksScoped: true,
      // Whether an emptied pool may say so (ux-findings-plan.md F3): only where the reader holds a place in scope and
      // none of their dropped woods is rated.
      emptyPicksRow: ctx.picksInScope && !hasRatedOwnWood(es, ctx),
    } : {}),
    bestReach: reachPick.bestReach,
    bestReachWithheld: reachPick.withheld,
    reachTotal: pops.allSpots.length - outsideCount,
  };
}

/**
 * The card's served tide, badges and pick.
 *
 * <p>{@code tide} is the raw served {@code BriefingWindowTide}, which the Map tab's tide strip needs whole.
 * {@code allBadges} is the ONE badge list: a second list nothing renders is how two surfaces come to disagree
 * about which topics a window has. Scoped (R2) the pick is the server's among the windows within reach, still
 * withheld for a locked reader.
 *
 * @param {object} k the card's working record ({@link buildWindowCard})
 * @returns {object}
 */
function tailFields(k) {
  const { win, es, scoped, served } = k;
  return {
    // The served `earlyPromise` from the record the card's word comes from: the tier window while a scoped headline
    // is worn, else the origin's region, else the served window (the server set it from the region its verdict came
    // from). A lookup: never a region chosen here, and never re-derived from the sample flags.
    earlyPromise: (scoped ?? k.scopedRegion ?? win)?.earlyPromise === true,
    tide: win?.tide ?? null,
    allBadges: win?.badges || [],
    pick: scoped ? (k.input.picksLocked ? null : cardPick(scoped.pick, es)) : served.pick,
    ...scopedHeadlineFields(k),
  };
}

/**
 * The tier's scope and the SERVED figures it replaced, present only when a scoped headline is worn. Absent keys,
 * not nulls, so a card without a scoped headline is the object it always was.
 *
 * <p>The scope line, the spoken sentence and the dialog badge print {@code verdictScope}; H2's "beyond the tier"
 * line needs the region-wide word and mean because the scoped mean is null exactly when nothing rated is within
 * reach; the Map's window control keeps reading the served confidence and pick until R3 moves the Map.
 *
 * @param {object} k the card's working record ({@link buildWindowCard})
 * @returns {object}
 */
function scopedHeadlineFields(k) {
  if (!k.scoped) return {};
  return {
    verdictScope: { tierMinutes: k.ctx.limitMinutes },
    regionVerdict: k.servedVerdict,
    regionVerdictMean: k.served.verdictMean,
    regionHotRegionName: k.served.hotRegionName,
    regionConfidence: HAZE_VERDICTS.has(k.servedVerdict) ? servedConfidenceOf(k.scopedRegion, k.win) : null,
    regionPick: k.served.pick,
  };
}

/**
 * One window's card descriptor.
 *
 * @param {{date: string, targetType: string}} event the upcoming event
 * @param {number} index the event's position in the live list
 * @param {{briefingDays: ?Array, todayStr: string, tomorrowStr: string, reachById: ?Map,
 *          picksLocked: boolean}} input the call's shared inputs
 * @param {object} ctx the lens context ({@link readLensContext})
 * @returns {object}
 */
function buildWindowCard(event, index, input, ctx) {
  const { date, targetType } = event;
  const es = findEventSummary(input.briefingDays, date, targetType);
  const win = es?.window;
  // The origin's own served record, when the page is scoped to one region. Everything that would otherwise
  // describe the whole roster reads from it instead — see `originRegion`.
  const scopedRegion = originRegion(es, ctx.origin);
  const scoped = ctx.scopedWindows?.get(`${date}:${targetType}`) ?? null;
  const servedVerdict = servedVerdictOf(scopedRegion, win);
  const pops = spotPopulationsOf(es, input.reachById, ctx);
  // The served (roster-wide, or the origin's own) figures. Computed unconditionally: they are the card when no
  // scoped headline is held, and the `region*` fields beside the scoped one when it is.
  const served = {
    hotRegionName: servedHotRegionNameOf(scopedRegion, es),
    verdictMean: verdictMeanOf(scopedRegion, scopedRegion ? null : topRegion(es)),
    pick: servedPickOf(win, es, ctx.origin, input.picksLocked),
  };
  const k = {
    ...leadAndKicker(index, date, targetType, input.todayStr),
    date,
    targetType,
    es,
    win,
    scopedRegion,
    scoped,
    servedVerdict,
    verdict: wornVerdictOf(scoped, servedVerdict),
    pops,
    reachPick: bestReachOf(pops.pool),
    counts: removedRatedCountsOf(pops.ownSpots, pops.pool, ctx),
    served,
    input,
    ctx,
  };
  return {
    ...headFields(k),
    ...ratingFields(k),
    ...populationFields(k),
    ...reachFields(k),
    ...tailFields(k),
  };
}

/**
 * Belt-and-braces: an Also with no surviving Best badges a runner-up to a plan nobody on screen can see. This
 * explicit check is now the ONLY protection — the day rail had an emergent one and the rail went at P2. The
 * backend's own pick pool is scoped to the rendered event set (plan-verdict-consolidation-plan.md Phase 1), so
 * this should be a no-op against a fresh payload — it exists for the payload that is not fresh: an SWR-cached
 * response can sit for up to 12h, during which the window the BEST pick named can fall out of
 * {@code upcomingEvents} while the Also's window survives. Staleness is a client-side fact no backend fix can
 * reach.
 *
 * @param {Array<object>} cards the window cards
 * @returns {Array<object>} the cards, with every Also's pick nulled when no Best survived
 * @internal Exported for tests; callers use buildWindowCards.
 */
export function dropOrphanAlsos(cards) {
  if (!cards.some((c) => c.pick?.kind === 'best')) {
    return cards.map((c) => (c.pick?.kind === 'also' ? { ...c, pick: null } : c));
  }
  return cards;
}


/**
 * The badge channel a hot topic's type belongs to.
 *
 * <p>Five channels ship as tokens; anything unrecognised takes the neutral base badge rather than
 * being forced into the nearest one, because a badge's colour names its channel and a wrong colour
 * is a wrong claim. New topic types are therefore additive and fail quietly.
 *
 * <p>ECLIPSE and LUNAR_ECLIPSE are matched FIRST and exactly, ahead of the substring tests below
 * them. Order matters here in a way it does not for the others: the tests are substring matches on
 * the whole type string, so a future kind named for an eclipse of a different body — a lunar
 * eclipse at a coastal spot, say — must not be captured by whichever loose test happens to hit
 * first. `LUNAR_ECLIPSE` shares the solar eclipse's channel by design (one channel, two types —
 * lunar-eclipse-plan.md §2.1, §4 #1): every registry in this codebase is keyed on the type string
 * already, so a shared `body` field would be more plumbing for the same touch count, and a fake
 * type such as `LUNAR_ECLIPSE_TIDE` still falls through to the substring arms below because it is
 * not an exact match — it stays on the `tide` channel, never `eclipse`.
 *
 * @param {string} type the topic type from the payload
 * @returns {'eclipse'|'tide'|'nlc'|'aurora'|'snow'|'plain'} the badge channel
 */
export function badgeChannel(type) {
  const t = String(type || '').toUpperCase();
  if (t === 'ECLIPSE' || t === 'LUNAR_ECLIPSE') return 'eclipse';
  if (t.includes('TIDE') || t.includes('SURGE')) return 'tide';
  if (t.includes('NLC') || t.includes('NOCTILUCENT')) return 'nlc';
  if (t.includes('AURORA')) return 'aurora';
  if (t.includes('SNOW') || t.includes('FROST')) return 'snow';
  return 'plain';
}
