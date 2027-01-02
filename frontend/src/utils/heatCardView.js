import { BLANKED_REASON_WORDS } from './windowFirstCards.js';
import { areaLabel } from './heatAreaLabel.js';
import { worthItCount } from './verdictWords.js';
import { chipClock } from './windowFirstTopics.js';
import { stoodPhrase } from './mapStandDown.js';
import { clearLineSpoken, skyPhrase } from './skyCondition.js';
import { warningName } from './warnings.js';

/**
 * The colour token a verdict word takes, by served tier (Fell F3b): ONE token per tier on every surface. Exported so a
 * test can assert that EVERY word in {@code VERDICT_LABEL} has an entry — the explicit-arm rule
 * (unrated-verdict-plan.md U2): a verdict with no entry would read as a lookup miss, which is how a new value would
 * silently become AWAITING.
 *
 * <p>{@code UNRATED}, {@code AWAITING} and {@code AWAY} are three entries, not one fall-through: the weather did not
 * rule an UNRATED window out, but no trustworthy rating has called it, and it must wear neither a verdict colour nor the
 * Poor grey (they differ by word, by design).
 *
 * @see verdictWordTone
 */
export const VERDICT_WORD_TONE = {
  WORTH_IT: 'verdict-5',
  MAYBE: 'verdict-4',
  STAND_DOWN: 'ink-3',
  UNRATED: 'ink-2',
  AWAITING: 'ink-2',
  AWAY: 'ink-2',
};

/**
 * The colour token for a served verdict word.
 *
 * <p>⚠️ <b>A lookup on the served tier alone, never a threshold and never the star.</b> A card can truthfully read
 * "Poor" while holding a highly rated spot; that rating describes a place that may be out of reach, and Lite never receives it: it
 * never lifts or lowers a tier's colour.
 *
 * @param {?string} verdict the served {@code DisplayVerdict}, or null for an away card
 * @returns {string} `verdict-5`, `verdict-4`, `ink-3` or `ink-2`
 */
export function verdictWordTone(verdict) {
  return VERDICT_WORD_TONE[verdict] ?? VERDICT_WORD_TONE.AWAY;
}

/**
 * How strong the card's word is, "23 of 38 places in Northumberland" or "8 of 38 worth it in Northumberland": in full
 * (also the spoken form), with the region's short name, and as the "23/38" a narrow card prints. The short form names
 * no region, so it is printed only beside "Worth it" and only where the best place under it is in the region counted.
 * Shown only beside a word that has a printable mean behind it (plan-card-verdict-honesty-plan.md H1): a triage
 * fallback, an unrated window and an away cell say nothing.
 *
 * @param {object} card the thumbnail descriptor
 * @param {boolean} rated whether the word has ratings behind it
 * @returns {?{full: string, brief: string, short: ?string}} the count, or null
 */
function strengthOf(card, rated) {
  const { worthItCount: count, placeCount: total, countRegion: region } = card;
  if (!rated || count == null || total == null || !region) return null;
  const worthIt = card.verdict === 'WORTH_IT';
  const bestElsewhere = card.bestReach?.regionName != null && card.bestReach.regionName !== region;
  return {
    full: worthItCount(count, total, worthIt, region),
    brief: worthItCount(count, total, worthIt, areaLabel(region, true)),
    short: worthIt && !bestElsewhere ? `${count}/${total}` : null,
  };
}

/**
 * The reason note a window nothing was scored in prints in the count's own slot (H4,
 * unscored-reason-card-plan.md), and the words the accessible name says for it.
 *
 * <p>There is no mean there, never both; an away card prints no note. The reason is a served enum
 * looked up in one table.
 *
 * <p>WCAG 2.5.3: the visible word must sit inside the accessible name. "unsettled" and "fog" already
 * sit inside their served labels; "too far out", "undecided" and "run failed" do not, so they are echoed after
 * the label.
 *
 * @param {object} card the thumbnail descriptor
 * @param {boolean} rated whether the word has ratings behind it
 * @returns {{blankedWords: ?object, blankedNote: boolean, blankedSpoken: ?string}} the note
 */
function blankedView(card, rated) {
  const blankedWords = card.away || rated ? null : (BLANKED_REASON_WORDS[card.blankedReason] ?? null);
  const blankedSpoken = blankedWords && !blankedWords.spoken.toLowerCase().includes(blankedWords.visible)
    ? `${blankedWords.spoken}, ${blankedWords.visible}`
    : blankedWords?.spoken;
  return { blankedWords, blankedNote: blankedWords != null, blankedSpoken };
}

/**
 * The stood-down ground a card's thumbnail draws, and the words for a window with no score.
 *
 * <p>A stood-down window is not "not scored": it was looked at (the Map's wording).
 *
 * @param {object} card the thumbnail descriptor
 * @param {object} ctx the per-render values (see {@link heatCardView})
 * @returns {{stoodHere: Array, stoodUnrated: boolean, notScoredWords: string}} the stood-down view
 */
function stoodView(card, ctx) {
  const stoodHere = card.away ? [] : ctx.stoodInFrame(card.key);
  const stoodUnrated = ((ctx.shaped ? ctx.groundSets?.get?.(card.key)?.unrated : ctx.unratedSets?.get?.(card.key))
    ?.length ?? 0) > 0;
  const notScoredWords = stoodHere.length === 0 ? 'not scored'
    : (stoodUnrated
      ? 'some ruled out, none rated yet'
      : 'ruled out by the weather — no place rated');
  return { stoodHere, stoodUnrated, notScoredWords };
}

/**
 * Whether a card's Best row may say its places stood down: a pool with places, or a shaped reader's emptied pool that
 * the card may speak for (ux-findings-plan.md F3).
 *
 * @param {object} card the thumbnail descriptor
 * @param {object} ctx the per-render values (see {@link heatCardView})
 * @param {number} poolTotal how many places the reader's pool holds
 * @returns {boolean}
 */
function mayStand(card, ctx, poolTotal) {
  return poolTotal > 0 || (ctx.shaped && card.emptyPicksRow === true);
}

/**
 * The Best row's own flags: whether it says "stood down" instead of a place, whether the pick is
 * bookmarked, and whether its clause joins the spoken sentence.
 *
 * <p>The VISIBLE Best row says what the sentence above says (big-seas F4; Map parity:
 * "Stood down by the weather — no place rated for this event"). "none rated yet" / "not scored yet"
 * read as a fault or "too far ahead" over a hatch that means the weather ruled the places out. Read
 * off the values just computed, never a second predicate; a non-empty pool only — an empty pool
 * keeps "nothing in reach". The one empty pool that gets the words is a shaped reader's whose
 * card may speak for it ({@code emptyPicksRow}, ux-findings-plan.md F3): the honesty filter empties a
 * region with nothing rated, for a weather stand-down and also for AWAY, NOT_ATTEMPTED, FAILED and
 * UNKNOWN, so the words still need stood ground in frame. The shaped body gets the same words: its stood places are limited to
 * the reader's own inside `stoodInFrame`, and its "some places stood down" test reads
 * `ground.unrated`, so ground outside the picks never makes it say "stood down". `derived` stays
 * stood-blind; this overrides at render.
 *
 * <p>⚠️ The clause is suppressed when the window carries no rating anywhere — the pool then has no
 * rated spot either, so "not scored" and "best, not scored yet" would be one fact said twice in a
 * sentence that has to stay scannable across six cards. NOT suppressed on an empty pool: the face
 * still says "nothing in reach", and "nothing is scored" is a different claim from "nothing is
 * reachable". ⚠️ Also suppressed whenever the POOL's own rated count is zero (independent of
 * `notScored`, which answers for the whole window rather than this reach-gated pool): the spoken
 * pool clause says "none rated yet" for that state, and repeating "best, not scored yet" right after
 * it is the same fact twice. ⚠️ EXCEPT in the H2 state (`facts.best.beyond`,
 * plan-card-verdict-honesty-plan.md): there the Best row no longer says "not scored yet" at all — it
 * names the region whose verdict the word is and that it is beyond the tier — so its clause is NEW
 * information, not a repeat, and replaces the suppressed one.
 *
 * @param {object} card the thumbnail descriptor
 * @param {object} ctx the per-render values (see {@link heatCardView})
 * @param {object} part the values already derived for this card
 * @returns {{bestStood: boolean, bestStarred: boolean, bestSpoken: boolean}} the Best row's flags
 */
function bestView(card, ctx, part) {
  const {
    facts, notScored, stoodHere, poolTotal,
  } = part;
  const stoodWords = notScored && stoodHere.length > 0 && mayStand(card, ctx, poolTotal);
  const bestStood = stoodWords && facts.best && facts.best.rating == null && !facts.best.beyond;
  const bestStarred = facts.best?.locationId != null && ctx.isStarred(facts.best.locationId);
  const bestSpoken = !(card.away || !facts.best || (ctx.shaped && notScored)
    || (notScored && poolTotal > 0 && !facts.best.beyond));
  return { bestStood, bestStarred, bestSpoken };
}

/**
 * The accessible name's opening clauses: the door ("Open Saturday sunrise on the map", G2a: the card
 * opens the Map), then the same words as before, so the visible time, verdict and pick words stay
 * in the name (WCAG 2.5.3). An away cell is a read-out and keeps the plain label.
 *
 * @param {object} card the thumbnail descriptor
 * @param {object} view the card's view model so far
 * @returns {Array<string>} the clauses
 */
function leadClauses(card, view) {
  return [card.away ? card.label : `Open ${card.label} on the map`, card.time,
    // "Not scored" is display:none beside a reason note (index.css), so the note's label stands for it.
    view.blankedNote && card.verdict === 'AWAITING' ? null : card.verdictLabel]
    .concat(view.blankedNote ? [view.blankedSpoken] : [])
    .concat(view.strength ? [view.strength.full] : [])
    .filter(Boolean);
}

/**
 * The clauses about the window having no score, and the stood-down count.
 *
 * <p>Shaped, with places and none rated: the Best row's own words ("None of your sub-regions are
 * rated for this sunset yet.") say it, so "not scored" is not said as well. A stood-down window
 * keeps its own wording. With a reason note present its spoken form is said once above, so the bare
 * "not scored" clause is dropped where it would repeat it; a stood-places clause describes the
 * PLACES and is kept (both are true). The shaped Best row's own words stay: they are on screen.
 *
 * <p>Big-seas plan F4: the hatch is a picture, so its count is said too (same list the canvas gets).
 *
 * @param {object} card the thumbnail descriptor
 * @param {object} view the card's view model so far
 * @returns {Array<string>} the clauses
 */
function notScoredClauses(card, view) {
  const { facts, stoodHere } = view;
  const shapedBest = view.shaped && facts.best;
  return []
    .concat(view.notScored && !(view.blankedNote && stoodHere.length === 0 && !shapedBest)
      ? [shapedBest && stoodHere.length === 0 ? facts.best.spoken : view.notScoredWords]
      : [])
    .concat(card.away ? [] : stoodPhrase(stoodHere.length));
}

/**
 * The Best pick's own clause, and the sky at that place.
 *
 * <p>The pick's own symbol is drawn only while the pick is shown as a place, and its word is said
 * only when the Best clause itself is (the same condition), straight after it.
 *
 * @param {object} view the card's view model so far
 * @returns {Array<string>} the clauses
 */
function bestClauses(view) {
  const {
    facts, bestSpoken, bestStood, bestStarred,
  } = view;
  return []
    .concat(bestSpoken ? [bestStarred ? `${facts.best.spoken}, bookmarked` : facts.best.spoken] : [])
    .concat(bestSpoken && facts.best.sky && !bestStood && !facts.best.muted && !facts.best.beyond
      ? [`${skyPhrase(facts.best.sky)} at the best place`] : []);
}

/**
 * The clauses about the pool's sky, the clocked topics, the warnings and the friendly clear line.
 *
 * <p>The sky row is an `aria-hidden` picture of a served word, so the sentence says it
 * (sky-symbols-plan.md, SK2): the common sky with its share, spelt with "places" (the visible row
 * drops the noun). A clocked topic (lunar-eclipse-plan.md §2.6) states its own instant here too —
 * the chip's divider is `aria-hidden`, so "Lunar eclipse at 05:13" is this sentence's only route to
 * a screen reader, built from the SAME `chipClock` read the visible chip renders from. Met Office
 * warnings sit after the forecast's own claims and before the pick words: what is happening, named
 * in full (the visible marker prints only the top level and a count). The clear line's words are
 * lower-case and without the full stop, after the forecast's own clauses and the warnings (the
 * visible line is unchanged).
 *
 * @param {object} card the thumbnail descriptor
 * @param {object} view the card's view model so far
 * @returns {Array<string>} the clauses
 */
function forecastClauses(card, view) {
  const { facts } = view;
  return []
    .concat(card.away || !facts.sky ? [] : [`${skyPhrase(facts.sky.sky)} at ${facts.sky.share}`])
    .concat(card.away ? [] : facts.topics.map(({ badge }) => `${badge.label} at ${chipClock(badge)}`))
    .concat(view.cardWarningNames)
    .concat(card.away || !facts.clearLine ? [] : [clearLineSpoken(card.sunrise)]);
}

/**
 * The clauses said last: the pick kind (or, with none, the early-promise qualifier) and Ask's rank, after the forecast's own claims, so it reads
 * as what it is: Ask's pick, not the forecast's. The rank circle that draws it is aria-hidden.
 *
 * @param {object} card the thumbnail descriptor
 * @param {?number} askRank Ask PhotoCast's rank for this card, or null
 * @param {boolean} bestWeek whether the name already says "Best this week" (so "best bet" is not said twice)
 * @returns {Array<string>} the clauses
 */
function pickClauses(card, askRank, bestWeek) {
  return []
    .concat(card.pickKind === 'best' && !bestWeek ? ['best bet'] : [])
    .concat(card.pickKind === 'also' ? ['also good'] : [])
    .concat(!card.pickKind && card.earlyPromise ? ['early promise, too few places rated to be sure yet'] : [])
    .concat(askRank !== null ? [`Ask pick ${askRank}`] : []);
}

/**
 * The card's class list: the base class, the week's-best ring (amber or grey), the solo marker and the pick kind.
 *
 * @param {object} card the thumbnail descriptor
 * @param {boolean} solo whether this card's day holds only one window
 * @param {boolean} bestWeek whether this is the week's best window
 * @param {boolean} ringed whether it is also Worth it, so the ring is amber rather than grey
 * @returns {string} the space-separated classes
 */
function cardClassName(card, solo, bestWeek, ringed) {
  return [
    'wf-hc',
    ringed ? 'wf-hc-bestweek' : null,
    bestWeek && !ringed ? 'wf-hc-bestquiet' : null,
    solo ? 'solo' : null,
    card.pickKind === 'best' ? 'best' : null,
    card.pickKind === 'also' ? 'also' : null,
  ].filter(Boolean).join(' ');
}

/**
 * Everything a card cell reads off one card, with no React in it.
 *
 * <p>Built once per card so the hidden sentence and the visible words cannot be assembled from
 * different values. The comma-separated form is what a screen reader pauses on. "not scored" lands
 * straight after the verdict because that is what it qualifies — "Poor" is a reading of the
 * weather, and this says nothing rated it. When it fires, the best-reach clause is suppressed: a
 * window with no rating anywhere has no rated spot in its pool either, so the two would be one fact
 * said twice.
 *
 * <p>{@code ctx} holds the per-render values the strip owns and no refs or setters:
 * <ul>
 *   <li>{@code unscored} — the Set of window keys the payload says carry no rating;</li>
 *   <li>{@code highlightKeys} — Ask's picks, window key to rank (null when none);</li>
 *   <li>{@code derived} — the per-window facts (best, sky, clear line, clocked topics);</li>
 *   <li>{@code stoodInFrame(key)} — a window's stood places inside the thumbnail's frame;</li>
 *   <li>{@code shaped}, {@code groundSets}, {@code unratedSets} — the Lite body's own ground;</li>
 *   <li>{@code cardWarnings} — window key to its Met Office warnings;</li>
 *   <li>{@code isStarred(locationId)} — whether the reader has bookmarked that place.</li>
 * </ul>
 *
 * @param {object} card the thumbnail descriptor
 * @param {object} ctx the per-render values above
 * @param {boolean} solo whether this card's day holds only one window
 * @returns {object} the view model the card's JSX reads
 */
export function heatCardView(card, ctx, solo) {
  const notScored = ctx.unscored.has(card.key);
  // Ask's pick lands here — only on a card that is a control: an away cell is a read-out and a
  // highlight on it would promise a window nobody forecast.
  const askRank = card.away ? null : (ctx.highlightKeys?.get(card.key) ?? null);
  // Whether ratings stand behind the verdict word: no mean behind a word is itself the disclosure that none do,
  // so neither the face nor the sentence says how strong it is.
  const rated = !card.away && card.verdictMean != null;
  // The week's best window, as This week's bar names it (`weekBestOf`, served). A Worth it one wears the amber ring,
  // any other a grey one: a week's best Maybe is still a Maybe, and amber means worth going.
  const bestWeek = !card.away && ctx.bestWindow != null
    && ctx.bestWindow.date === card.date && ctx.bestWindow.eventType === card.targetType;
  const ringed = bestWeek && card.verdict === 'WORTH_IT';
  const warningsHere = card.away ? [] : (ctx.cardWarnings.get(card.key) ?? []);
  const part = {
    bestWeek,
    ringed,
    notScored,
    askRank,
    facts: ctx.derived.get(card.key),
    poolTotal: (card.pool || []).length,
    strength: strengthOf(card, rated),
    shaped: ctx.shaped,
    warningsHere,
    cardWarningNames: warningsHere.map(warningName).filter(Boolean),
    ...blankedView(card, rated),
    ...stoodView(card, ctx),
  };
  const view = { ...part, ...bestView(card, ctx, part) };
  return {
    ...view,
    accessibleName: [
      ...(bestWeek ? ['Best this week'] : []),
      ...leadClauses(card, view),
      ...notScoredClauses(card, view),
      ...bestClauses(view),
      ...forecastClauses(card, view),
      ...pickClauses(card, askRank, bestWeek),
    ].join(', '),
    nameId: `wf-heat-name-${card.key.replace(/:/g, '-')}`,
    className: cardClassName(card, solo, bestWeek, ringed),
  };
}
