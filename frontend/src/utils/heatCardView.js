import { BLANKED_REASON_WORDS, formatRegionMean } from './windowFirstCards.js';
import { chipClock } from './windowFirstTopics.js';
import { stoodPhrase } from './mapStandDown.js';
import { clearLineSpoken, skyPhrase } from './skyCondition.js';
import { warningName } from './warnings.js';

/**
 * The tint table behind {@link verdictTint}. Exported so a test can assert that EVERY word in
 * {@code VERDICT_LABEL} has an entry here — the explicit-arm rule (unrated-verdict-plan.md U2): a
 * verdict with no entry reads as "no tint" by lookup miss, which is how a new value would silently
 * become AWAITING.
 *
 * <p>{@code UNRATED} and {@code AWAITING} are both {@code null} — deliberately two entries, not one
 * shared fall-through: "the weather did not rule it out, but no trustworthy rating has called it"
 * must not wear green (that is the defect U2 removes) or amber (a Maybe is a rating's call), and a
 * future divergence between the two neutral states is then one edit here.
 *
 * @see verdictTint
 */
export const VERDICT_TINT = {
  WORTH_IT: 'vg',
  MAYBE: 'vm',
  STAND_DOWN: 'vp',
  UNRATED: null,
  AWAITING: null,
};

/**
 * The tint class for a served verdict, or null for the two states that take none.
 *
 * <p>⚠️ <b>A lookup on the served enum, never a threshold.</b> The design derives its own class
 * from an average ({@code ≥3.7} → {@code vg}, {@code ≥2.8} → {@code vm}); plan §3 rule 1 and A1
 * reject that outright, because the window's verdict is already the top region's band and a client
 * threshold would be a second, quieter answer to a question the backend owns. This function must
 * stay a map — a comparison operator appearing in it is the defect.
 *
 * <p>AWAITING, UNRATED and an away window take no tint. None is a judgement about the sky: AWAITING
 * means the window has neither a rating nor a triage signal, UNRATED that the weather passed it but
 * no trustworthy rating has called it (unrated-verdict-plan.md U2), and away that nothing was
 * forecast at all; a coloured card would read as one of the three grades.
 *
 * @param {?string} verdict the served {@code DisplayVerdict}
 * @returns {?string} `vg`, `vm`, `vp`, or null
 */
export function verdictTint(verdict) {
  return VERDICT_TINT[verdict] ?? null;
}

/**
 * The reason note a window nothing was scored in prints in the region mean's own slot (H4,
 * unscored-reason-card-plan.md), and the words the accessible name says for it.
 *
 * <p>The mean is null there, never both; an away card prints no note. The reason is a served enum
 * looked up in one table.
 *
 * <p>WCAG 2.5.3: the visible word must sit inside the accessible name. "unsettled" and "fog" already
 * sit inside their served labels; "too far out" and "run failed" do not, so they are echoed after
 * the label.
 *
 * @param {object} card the thumbnail descriptor
 * @param {?string} regionMean the formatted region mean, or null
 * @returns {{blankedWords: ?object, blankedNote: boolean, blankedSpoken: ?string}} the note
 */
function blankedView(card, regionMean) {
  const blankedWords = card.away || regionMean ? null : (BLANKED_REASON_WORDS[card.blankedReason] ?? null);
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
      ? 'some places stood down by the weather — none rated yet'
      : 'stood down by the weather — no place rated');
  return { stoodHere, stoodUnrated, notScoredWords };
}

/**
 * The Best row's own flags: whether it says "stood down" instead of a place, whether the pick is
 * bookmarked, and whether its clause joins the spoken sentence.
 *
 * <p>The VISIBLE Best row says what the sentence above says (big-seas F4; Map parity:
 * "Stood down by the weather — no place rated for this event"). "none rated yet" / "not scored yet"
 * read as a fault or "too far ahead" over a hatch that means the weather ruled the places out. Read
 * off the values just computed, never a second predicate; a non-empty pool only — an empty pool
 * keeps "nothing in reach". The shaped body gets the same words: its stood places are limited to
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
  const stoodWords = notScored && stoodHere.length > 0 && poolTotal > 0;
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
    .concat(view.regionMean ? [`${view.regionMean} star average`] : [])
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
 * The clauses said last: the pick kind and Ask's rank, after the forecast's own claims, so it reads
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
    .concat(askRank !== null ? [`Ask pick ${askRank}`] : []);
}

/**
 * The card's class list: the base class, the best-window ring, the verdict tint, the solo marker and the pick kind.
 *
 * @param {object} card the thumbnail descriptor
 * @param {?string} tint the verdict tint class, or null
 * @param {boolean} solo whether this card's day holds only one window
 * @param {boolean} bestWeek whether this is the week's best window (the ring and its line)
 * @returns {string} the space-separated classes
 */
function cardClassName(card, tint, solo, bestWeek) {
  return [
    'wf-hc',
    bestWeek ? 'wf-hc-bestweek' : null,
    tint,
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
  const tint = card.away ? null : verdictTint(card.verdict);
  // The region mean behind the verdict word (plan-card-verdict-honesty-plan.md H1). Null — a
  // triage-fallback verdict, an unrated window, an away cell — is SILENCE in both the face and the
  // sentence: no mean standing behind a word is itself the disclosure that no rating does.
  const regionMean = card.away ? null : formatRegionMean(card.verdictMean);
  // The week's best window, as This week's bar names it (`weekBestOf`, served): the one card that wears the ring.
  const bestWeek = !card.away && ctx.bestWindow != null
    && ctx.bestWindow.date === card.date && ctx.bestWindow.eventType === card.targetType;
  const warningsHere = card.away ? [] : (ctx.cardWarnings.get(card.key) ?? []);
  const part = {
    bestWeek,
    notScored,
    askRank,
    facts: ctx.derived.get(card.key),
    tint,
    poolTotal: (card.pool || []).length,
    regionMean,
    shaped: ctx.shaped,
    warningsHere,
    cardWarningNames: warningsHere.map(warningName).filter(Boolean),
    ...blankedView(card, regionMean),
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
    className: cardClassName(card, tint, solo, bestWeek),
  };
}
