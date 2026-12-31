import { buildSpread } from './windowFirstSpread.js';
import { standoutLead } from './verdictWords.js';
import { formatDriveDuration } from './briefingDisplay.js';
import { departureWithDay } from './locationSheet.js';
import { STATE_WORD } from './windowFirstRows.js';
import { VERDICT_LABEL } from './windowFirstCards.js';
import { restLineFor, topicsAllowRestLine } from './restLine.js';
import { ratingFace } from './ratingFace.js';

/**
 * The Best row's line for the one state where "not scored yet" would be false of the WINDOW
 * (plan-card-verdict-honesty-plan.md H2): the window carries a rated verdict, and every rated place
 * behind it is further than the active reach tier.
 *
 * <p>Production, 2026-10-13: Friday's sunrise read "Worth it" (Northumberland &amp; Tyneside, 38
 * rated) over a Spread of "none rated yet" and a Best of "not scored yet", because from the
 * 45-minute tier every rated spot of that region was beyond the ring. "Not scored yet" is true only
 * of the reader's POOL; the card never said whose word the verdict was, or that it was out of reach.
 * This names the region ({@code card.hotRegionName} — the SAME argmax the verdict word and the H1
 * mean came from, never a fresh pick) and the tier, formatted by {@link formatDriveDuration}, the
 * one formatter {@code REACH_TIERS} derives the lens bar's chip labels with, so "45 min" here and
 * on the chip cannot differ.
 *
 * <p><b>"Beyond" is claimable only where the tier could act.</b> Every condition below is
 * load-bearing: a measured drive ({@code reachMeasured} — an unknown drive passes every tier, so
 * without one nothing was gated and a rated verdict always leaves a rated spot in the pool); an
 * active tier ({@code reachLimitMinutes} non-null — under "Any" the pool is {@code allSpots}); a
 * non-empty pool (an empty one is "nothing in reach", a different and already-true sentence); and
 * a pool with nothing rated, measured by {@link buildSpread} so "rated" means what the Spread row
 * means by it. Between {@code allSpots} and {@code pool} the reach gate is the ONLY filter, so a
 * window that has a region mean and a pool with no rated spot has had its rated spots removed by
 * that gate. Away (an origin set) the scope is the origin's region, whose own mean is the word:
 * "beyond 45 min" is then measured from the origin, and is just as true.
 *
 * <p><b>The tier removes two different things, and only one of them is far</b> (reach-scoped-card-plan D1).
 * A rated place may be gone because its drive is longer than the tier, or because OpenRouteService has no
 * route to it at all ({@code card.reachUnroutableRemoved}, the rated places dropped as UNROUTABLE;
 * {@code card.reachFarRemoved}, those dropped for distance). Calling a place with no road "further than 45
 * min" is the very lie the unroutable status exists to end, so the line says "beyond" only of the far ones:
 * far only reads as it always did; mixed says "beyond 45 min or no route"; none far says "no route from
 * home" (or from the base), and never "beyond".
 *
 * <p><b>Not muted, and labelled "Region".</b> The muted ink and 400 weight of "nothing in reach"
 * mark a state with nothing to report; this is a fact about the window, so it keeps the primary
 * ink. The label is "Region" rather than "Best" because the line no longer names a best place —
 * it names whose verdict the word above is — and the word is six characters, as "Spread" is, so
 * the card's auto-width key column does not grow (a seven-character "Verdict" would take ~6px from
 * a value column that is only ~88px wide at 320px).
 *
 * @param {object} card the thumbnail descriptor
 * @returns {?object} the line (same shape as {@link bestReachLine}'s, plus {@code beyond: true}),
 *          or null when the card is not in this state
 */
export function verdictBeyondReach(card) {
  // The region the SERVED word is about: on a scoped card `hotRegionName` is the in-reach top region (the highlight
  // follows the word), so the region-wide one rides beside it.
  const region = card?.verdictScope != null ? card.regionHotRegionName : card?.hotRegionName;
  // A card wearing the tier's headline (reach-scoped-card-plan R2) has no region-wide mean of its own: its
  // `verdictMean` is the IN-REACH one, null exactly when nothing rated is within reach, which is the state this line
  // exists to explain. The region-wide word and mean it is about are the served ones the card carries beside it.
  const scopedWord = card?.verdictScope != null;
  if (!beyondApplies(card, region, scopedWord)) return null;
  const tier = formatDriveDuration(card.reachLimitMinutes);
  const unroutable = card.reachUnroutableRemoved ?? 0;
  const far = card.reachFarRemoved ?? 0;
  const from = card.reachOriginName ?? 'home';
  // ⚠️ An UNRATED word is not a verdict "of" a region (unrated-verdict-plan.md U2, review F8):
  // "The verdict is X's" would assert one the sample gate declined to give. The rated verdict's
  // title is unchanged.
  const regionWord = scopedWord ? card.regionVerdict : card.verdict;
  const words = { region, tier, from, scopedWord, ...beyondLeads(region, regionWord) };
  // Nothing was dropped as unroutable: the line is exactly what it was.
  if (unroutable === 0) return farOnlyLine(words);
  // Some rated places have no route, and some may also be far. "Beyond" is said of the far ones only.
  return noRouteLine(words, far > 0);
}

/**
 * Every gate the beyond-reach line needs, in the order the checks run: a region word with a mean, not away, not a
 * shaped body, a measured drive under a finite tier, and a non-empty pool with nothing rated.
 *
 * @param {object} card the thumbnail descriptor
 * @param {?string} region the region the served word is about
 * @param {boolean} scopedWord whether the card wears the tier's headline
 * @returns {boolean} true when the line may be claimed
 */
function beyondApplies(card, region, scopedWord) {
  const regionMean = scopedWord ? card.regionVerdictMean : card?.verdictMean;
  if (card?.away || !region || regionMean == null) return false;
  // A shaped (Lite) body has no reach tier to be beyond; its pool is emptied by the picks, which this line never says.
  if (card.picksScoped === true) return false;
  if (!card.reachMeasured || card.reachLimitMinutes == null) return false;
  const pool = card.pool ?? [];
  return pool.length !== 0 && buildSpread(pool).rated <= 0;
}

/**
 * The two lead phrases of the beyond line's title: the unscoped one and the scoped one.
 *
 * @param {string} region the region name
 * @param {?string} regionWord the verdict word the line is about
 * @returns {{lead: string, scopedLead: string}} the two leads
 */
function beyondLeads(region, regionWord) {
  const unrated = regionWord === 'UNRATED';
  const lead = unrated
    ? `Too few rated in ${region} to call it, and`
    : `The verdict is ${region}'s, and`;
  // The scoped title names the region-wide verdict outright ("Northumberland is Worth it; its rated places are
  // beyond 45 min"): the word printed above this line is the IN-REACH one, so "the verdict is" would claim it.
  const scopedLead = unrated
    ? `Too few rated in ${region} to call it; its rated places`
    : `${region} is ${VERDICT_LABEL[regionWord] ?? VERDICT_LABEL.AWAITING}; its rated places`;
  return { lead, scopedLead };
}

/**
 * The beyond line where nothing was dropped as unroutable.
 *
 * @param {object} w region, tier, from, scopedWord, lead and scopedLead
 * @returns {object} the line
 */
function farOnlyLine(w) {
  return {
    rating: null,
    label: null,
    // The card's place line (strip-back-plan.md SB1): "Nearest: <region>, beyond 45 min", one string shown and spoken.
    value: `Nearest: ${w.region}, beyond ${w.tier}`,
    muted: false,
    beyond: true,
    title: w.scopedWord
      ? `${w.scopedLead} are beyond ${w.tier}`
      : `${w.lead} its rated places are all further than ${w.tier} away`,
    tideGood: false,
    tideState: null,
    // The visible words, said as written (SC 2.5.3): the colon is punctuation, not speech.
    spoken: `nearest ${w.region}, beyond ${w.tier}`,
  };
}

/**
 * The beyond line where some rated places have no route.
 *
 * @param {object} w region, tier, from, scopedWord, lead and scopedLead
 * @param {boolean} mixed whether some of the removed places were also far
 * @returns {object} the line
 */
function noRouteLine(w, mixed) {
  const clause = mixed ? `beyond ${w.tier} / no route from ${w.from}` : `no route from ${w.from}`;
  return {
    rating: null,
    label: null,
    // One string, shown and spoken (strip-back-plan.md SB1).
    value: `Nearest: ${w.region}, ${clause}`,
    muted: false,
    beyond: true,
    title: noRouteTitle(w, mixed),
    tideGood: false,
    tideState: null,
    spoken: `nearest ${w.region}, ${clause}`,
  };
}

/**
 * The no-route beyond line's title.
 *
 * @param {object} w region, tier, from, scopedWord, lead and scopedLead
 * @param {boolean} mixed whether some of the removed places were also far
 * @returns {string} the title
 */
function noRouteTitle(w, mixed) {
  if (w.scopedWord) {
    return mixed
      ? `${w.scopedLead} are beyond ${w.tier} or have no route from ${w.from}`
      : `${w.scopedLead} have no route from ${w.from}`;
  }
  return mixed
    ? `${w.lead} its rated places are all further than ${w.tier} away or have no route from ${w.from}`
    : `${w.lead} its rated places have no route from ${w.from}`;
}

/**
 * Whether the reach tier could have acted on this window, and so whether an EMPTY pool may be blamed on it.
 *
 * <p>{@code reachMeasured} is reader-level now (reach-scoped-card-plan D2), so it is true on a window with no
 * spots at all, and even under "Any". "Nothing in reach" is only true where a finite tier was over some places:
 * a measured reader, a threshold, and at least one place to gate. Otherwise the window is simply empty.
 *
 * @param {object} card the thumbnail descriptor
 * @returns {boolean} true when "in reach" wording may describe an empty pool
 */
function reachActed(card) {
  return Boolean(card?.reachMeasured) && card.reachLimitMinutes != null && (card.reachTotal ?? 0) > 0;
}

/**
 * What the card's third row says about the best place this reader could actually drive to.
 *
 * <p><b>One function, three states, and the visible text and the spoken text are built together</b>
 * — the same discipline the accessible sentence has followed since P2, for the same reason: two
 * derivations of one claim are two chances to disagree about it.
 *
 * <ul>
 *   <li><b>A rated head</b> — the rating takes the label column in its own ramp colour and the name
 *       takes the whole value column, which is what lets a long name wrap to two lines rather than
 *       ellipsing.</li>
 *   <li><b>An empty pool</b> — nothing is within reach, which is the lens biting or a scope with
 *       nothing in it. The design's own copy.</li>
 *   <li><b>A pool with nothing rated</b> — the ORDINARY state on a far-horizon window, since T+4 is
 *       never evaluated. It must not read as "nothing in reach" (there are places, they are simply
 *       unrated) and it must not name the head as "best" (the order that chose it was alphabetical
 *       — {@code compareSpots} sorts unrated last, so an unrated head means no rating was compared
 *       at all). "Not scored yet" is the strip footer's own existing word for this state.</li>
 * </ul>
 *
 * <p><b>On a body shaped by the reader's sub-regions (S5b-1)</b> the pool holds their places only, so an empty one
 * is the picks' doing: where the reader holds a place in the current scope it says
 * {@code Nothing rated in your sub-regions} (the card swaps in its "stood down" words where their places stood down,
 * ux-findings-plan.md F3). The line is {@code null} (the row is not drawn) with no sub-region chosen, when the away
 * origin's region holds none of the reader's picks, and when a dropped woodland place of theirs is rated: in both of
 * the last two "nothing rated" would be false. A pool with places and no star says
 * {@code None of your sub-regions are rated for this sunrise yet.}; and the beyond-reach and "nothing in reach"
 * lines never fire, since a Lite reader has no tier to be beyond.
 *
 * <p><b>The rest line</b> (rest-line-plan.md): an empty pool on a card stood down by the weather says what to do
 * instead ({@link restLineFor}) rather than "nothing to show", only where {@link restLineApplies} holds.
 *
 * @param {object} card the thumbnail descriptor
 * @param {?Array<object>} [topics] the window's scope-filtered topic rows ({@code windowTopics}), which decide
 *        whether the rest line may show; omitted means unknown, and the line fails closed
 * @param {object} [options]
 * @param {boolean} [options.words] {@code speaksWords} of the window the rating is said for: the Map's header also
 *        says this line for a window that has passed, which keeps its stars
 * @param {boolean} [options.placeStars] This week's card only: the line carries {@code stars} and speaks the place
 *        with its stars, so a place's rating is never read as an area's verdict word. The map keeps its words
 * @returns {?{rating: ?number, label: ?string, value: string, muted: boolean, title: ?string,
 *          tideGood: boolean, tideState: ?string, spoken: string}} what to draw and what to say; null where
 *          the row is omitted (a shaped reader whose empty pool may not be spoken for)
 */
export function bestReachLine(card, topics, { words = true, placeStars = false } = {}) {
  const best = card?.bestReach ?? null;
  if (best) return servedBestLine(best, words, placeStars);
  // ⚠️ Tested BEFORE the fall-throughs below: a withheld pool HAS rated spots (the outlier and
  // maybe more), so `empty` is false and `verdictBeyondReach` could otherwise answer, and the card
  // would print "not scored yet" over a pool the guard deliberately declined to name. The title
  // takes the same reach rule as everywhere: "within reach" only where a drive tier acted.
  if (card?.bestReachWithheld === true) return withheldLine(card);
  // A body shaped by the reader's sub-regions (S5b-1): the pool holds only the places inside them, so an empty
  // one is the picks' doing, never "nothing in reach" or "nothing to show", and "not scored yet" is true only of
  // places the reader holds. No place in the pool: "nothing rated in your sub-regions" where the card's
  // `emptyPicksRow` says that is true, else omitted (null). Places, none rated: its own line.
  if (card?.picksScoped === true) return picksScopedLine(card);
  const beyond = verdictBeyondReach(card);
  if (beyond) return beyond;
  return unscoredLine(card, topics);
}

/** What the card says of water that is good but not timed to the light. */
const GOOD_WATER = 'good water here';

/** When to leave for the best place, with the day word where that is not the UK day of the light; else null. */
function leaveWords(best) {
  const departure = departureWithDay(best.solarEventTime, best.driveMinutes, best.walkMinutes);
  if (!departure) return null;
  return departure.dayWord ? `${departure.time} (${departure.dayWord})` : departure.time;
}

/**
 * How the best place and its rating open what is said of it. It starts with what the row prints: "Standout: Bamburgh"
 * for a Standout, else the place.
 *
 * @param {string} name the place
 * @param {{standout: boolean, word: ?string, spoken: string}} face its rating's {@code ratingFace}
 * @param {?number} stars the rating to say as stars in place of the word, or null
 * @returns {string}
 */
function bestSpokenLead(name, face, stars) {
  if (stars != null) return `${face.standout ? 'standout' : 'best'} place ${name}, ${ratingFace(stars, false).spoken}`;
  return face.standout ? `${standoutLead(name)}, ${face.word}` : `best ${name}, ${face.spoken}`;
}

/** The stars a This week card carries for its place; nothing on the map's line. */
function starsOf(best, placeStars) {
  return placeStars ? { stars: best.rating } : {};
}

/**
 * The line for a served best place.
 *
 * @param {object} best the card's {@code bestReach}
 * @param {boolean} words whether its rating is said in words
 * @param {boolean} placeStars whether the place's rating is printed and said as stars ({@link bestReachLine})
 * @returns {object} the line
 */
function servedBestLine(best, words, placeStars) {
  const drive = formatDriveDuration(best.driveMinutes);
  const leave = leaveWords(best);
  // Only the parts that exist: a user with no postcode has no drive and no leave time, and a
  // title reading "Region, , leave " is worse than a title naming the region alone.
  const parts = [best.regionName, drive, leave ? `leave ${leave}` : null].filter(Boolean);
  // The preference-axis glyph (tide-plan-card-plan.md §3 C2 task 1) — `bestReach.tideGood`,
  // `=== true` so a miss (`false`) and an inland spot (`null`) both read as no mark. Never
  // `tideOnTheLight`'s timing question — the two-tide-axes rule (§1 #6, §4 #3). A miss is
  // silent: no glyph, no tooltip clause, no spoken clause, anywhere below.
  const tideGood = best.tideGood === true;
  // The water is named only where it is timed to the light: good water that is not can be in a state
  // the place does not ask for, so it says so of the level alone and draws no state letter.
  const timed = tideGood && best.tideAligned === true;
  const tideStateWord = timed ? STATE_WORD[best.tideState] : null;
  const titleParts = [...parts];
  if (tideStateWord) titleParts.push(`${tideStateWord} — the water it wants`);
  else if (tideGood && !timed) titleParts.push(GOOD_WATER);
  const spokenTide = [];
  if (tideGood) {
    if (!timed) spokenTide.push(GOOD_WATER);
    else spokenTide.push(tideStateWord ? `${tideStateWord}, right here` : 'the tide is right here');
  }
  const face = ratingFace(best.rating, words);
  const cardStars = starsOf(best, placeStars);
  // Kept apart as well, for a reader that words the rating its own way (the map's header).
  const spokenRest = [...parts, ...spokenTide];
  return {
    rating: best.rating,
    // The card prints the Standout ahead of the name; a lower word is said only, the card's own word being above.
    standout: face.standout,
    // Present only on a This week card: what the row prints after the place's name.
    ...cardStars,
    label: null,
    // The place's id, read only by the bookmark mark for a bookmarked place; never a ranking input.
    locationId: best.locationId ?? null,
    value: best.locationName,
    muted: false,
    // The pick's own served sky (sky-symbols-plan.md, SK2), drawn before its name; the card decides whether to show
    // it (not on a stood-down, withheld or beyond-reach pick) and says its word in the sentence.
    sky: best.sky ?? null,
    title: titleParts.join(', ') || null,
    tideGood,
    // The matched state (tide-window-plan.md §4 #21) — the glyph's own letter reads this, never
    // a level or threshold computed here. Null on a miss, an inland pick, or water not timed to the light.
    tideState: timed ? (best.tideState ?? null) : null,
    // ⚠️ THE SAME PARTS THE TITLE CARRIES, joined for speech rather than for a tooltip. A `title`
    // on a non-focusable span inside a button named by `aria-labelledby` reaches nobody: not the
    // accessible name, not touch, not the keyboard. Leaving the region, the drive and the
    // departure there alone would make the one figure on this card a photographer actually acts
    // on — when to leave — pointer-only, which is the "number with no route to the thing it
    // counts" defect CLAUDE.md already records against Close-to-home. The tide clause rides the
    // same list for the same reason: `.wf-hc-pls` is `aria-hidden` (§1 #2), so this sentence is
    // the ONLY route the glyph's claim has to a screen reader. It now names the matched water
    // (tide-window-plan.md §4 #21), mirroring `mapTideFit.tideAccessibleClause`'s own match
    // wording, rather than the state-blind "the tide is right here" it used to read.
    spoken: [bestSpokenLead(best.locationName, face, cardStars.stars), ...spokenRest].join(', '),
    spokenRest,
  };
}

/**
 * The line for a pick the outlier guard declined to name.
 *
 * @param {object} card the thumbnail descriptor
 * @returns {object} the line
 */
function withheldLine(card) {
  const acted = Boolean(card.reachMeasured) && card.reachLimitMinutes != null;
  const where = acted ? 'within reach is well above every place around it'
    : 'here is well above every place around it';
  return {
    rating: null,
    label: 'Best',
    value: 'no clear pick',
    muted: true,
    title: `The highest rating ${where}, so none is named.`,
    tideGood: false,
    tideState: null,
    // Begins with the visible label's own word (WCAG 2.5.3). The reason rides here too: the
    // `title` above reaches a pointer only, and "no clear pick" with no why is a dead end for
    // everyone else.
    spoken: `Best, no clear pick: ${acted
      ? 'the top rating within reach is well above the places around it'
      : 'the top rating here is well above the places around it'}`,
  };
}

/**
 * The line for a body shaped by the reader's sub-regions.
 *
 * @param {object} card the thumbnail descriptor
 * @returns {?object} the line, or null when the pool is empty and may not be spoken for
 */
function picksScopedLine(card) {
  const empty = (card.pool?.length ?? 0) === 0;
  if (empty && card.emptyPicksRow !== true) return null;
  const event = card.targetType === 'SUNRISE' ? 'sunrise' : 'sunset';
  const value = empty
    ? 'Nothing rated in your sub-regions'
    : `None of your sub-regions are rated for this ${event} yet.`;
  return {
    rating: null,
    label: 'Best',
    value,
    muted: true,
    title: null,
    tideGood: false,
    tideState: null,
    spoken: `best, ${value}`,
  };
}

/**
 * Whether an empty-pool card may say the rest line instead of "nothing to show" (rest-line-plan.md section 2):
 * stood down by the weather ({@code STOOD_DOWN} or {@code FOG}), the reach tier did not act (else "nothing in reach"
 * names the control the reader can change), and no visible topic but a tide on the window.
 *
 * @param {object} card the thumbnail descriptor
 * @param {?Array<object>} topics the window's scope-filtered topic rows, or undefined when unknown (fails closed)
 * @returns {boolean} true when the rest line shows
 */
function restLineApplies(card, topics) {
  const reason = card?.blankedReason;
  if (reason !== 'STOOD_DOWN' && reason !== 'FOG') return false;
  if (reachActed(card)) return false;
  return topicsAllowRestLine(topics);
}

/**
 * The rest line's row: the same shape as the other Best lines, muted, with a plain-words title.
 *
 * @param {object} card the thumbnail descriptor
 * @returns {object} the line
 */
function restLine(card) {
  const value = restLineFor(card);
  return {
    rating: null,
    label: 'Best',
    value,
    muted: true,
    // The plain meaning, for a pointer: the card's own sentence already carries the note's reason, so the spoken
    // form does not repeat it.
    title: card.blankedReason === 'FOG' ? 'Ruled out by fog' : 'Ruled out by the weather',
    tideGood: false,
    tideState: null,
    spoken: `best, ${value}`,
  };
}

/**
 * The line for an empty pool, or a pool with nothing rated.
 *
 * @param {object} card the thumbnail descriptor
 * @param {?Array<object>} topics the window's scope-filtered topic rows (the rest line's topic test)
 * @returns {object} the line
 */
function unscoredLine(card, topics) {
  const empty = (card?.pool?.length ?? 0) === 0;
  if (empty && restLineApplies(card, topics)) return restLine(card);
  // ⚠️ "In reach" only where the reach axis could have acted — `card.reachMeasured`, computed once
  // in `buildWindowCards` and folded onto this descriptor. An unknown drive passes every tier (plan
  // §2.5), so for a reader with no home postcode the pool was never gated and an empty one means
  // this window has no sky-gated slots at all; blaming a control that did nothing is §6 clause 7's
  // own sentence.
  // A changeable window (changeable-plan.md): the run is waiting for the pattern to settle, so "nothing to show"
  // would say nothing is coming. Where the reach tier acted, "nothing in reach" still names the control to change.
  const waiting = empty && card?.blankedReason === 'CHANGEABLE' && !reachActed(card);
  const emptyWord = reachActed(card) ? 'nothing in reach' : (waiting ? 'wait and see' : 'nothing to show');
  return {
    rating: null,
    label: 'Best',
    value: empty ? emptyWord : 'not scored yet',
    muted: true,
    title: waiting ? 'Rated once the pattern settles' : null,
    tideGood: false,
    tideState: null,
    // Both forms keep the visible label's own word, so WCAG 2.5.3's label-in-name holds for a
    // speech-input user reading "Best" off the row.
    spoken: empty ? `best, ${emptyWord}` : 'best, not scored yet',
  };
}
