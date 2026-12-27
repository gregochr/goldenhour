import { useMemo } from 'react';
import { picksFactsOf, planSafetyOf } from '../utils/shellDerivations.js';
import { outlierKeysOf } from '../utils/mapDoor.js';
import { scopeRegions } from '../utils/planOrigin.js';
import { buildTopicIndex } from '../utils/windowFirstTopics.js';

/**
 * The shell's six page-level memos, in the order they sat in `WindowFirstShell` (`shell-app-split-plan.md` W3). Memos
 * only: the computations and deps arrays are the shell's own, and the hook is called at the earliest of their old slots,
 * so every input is initialised above it and no memo moves past a reader.
 *
 * @param {object} inputs what the memos read
 * @param {?Array} inputs.allowedLocationIds the reader's sub-region picks, or null
 * @param {Array} inputs.heatSpots the served places
 * @param {?object} inputs.briefing the served briefing
 * @param {object} inputs.reachById the home reach map
 * @param {*} inputs.origin the reader's origin
 * @param {Array} inputs.windowCards the plan's window cards
 * @returns {{picksFacts: *, outlierKeys: *, topicIndex: *, planScopeNames: *, planWindowKeys: Set, safety: *}} the memos
 */
export default function useShellDerivations({
  allowedLocationIds, heatSpots, briefing, reachById, origin, windowCards,
}) {
  // What the strip's key and note need on a body shaped by the reader's sub-region picks (S5b-1): the places the picks
  // cover (the served list) and the roster. Null for every other reader. Memoised so the strip's props are stable.
  const picksFacts = useMemo(
    () => picksFactsOf(allowedLocationIds, heatSpots.length),
    [allowedLocationIds, heatSpots.length],
  );
  /**
   * The map's address facts and load-time answers, memoised once: the served briefing's neighbour-outlier marks, for
   * `resolveDoor` (App is outside the provider and the scores endpoint carries no flag). Rides every trigger to `App`,
   * which moves it into the resolution context; `doorFromTrigger` never copies it into the door.
   */
  const outlierKeys = useMemo(() => outlierKeysOf({ days: briefing?.days }), [briefing?.days]);
  /**
   * The served topics, indexed once for the whole page.
   *
   * <p>The matrix builds its own for its cards; this one feeds the banner's window topics, and both call
   * {@code buildTopicIndex} on the same field. That is the plan's A8 rule in force — one join, one
   * scope filter, in {@code windowFirstTopics.js} — and it is why the consumers take an index rather than a list of
   * pre-joined rows: the rows are per window.
   */
  const topicIndex = useMemo(() => buildTopicIndex(briefing?.hotTopics), [briefing?.hotTopics]);
  /**
   * The region names the page is planning over — the planning area at home, the origin's own region
   * away. It is the SCOPE, never the reach lens: the sheet's "outside your plan" badge reports that
   * a place is not in the plan the reader framed, and a spot three hours out is still somewhere
   * they could go.
   *
   * <p>⚠️ Built from {@code reachById}, the HOME map, not {@code effectiveReachById}. The planning
   * area is a statement about home — the provider publishes both side by side for exactly this
   * reason — and the away arm ignores the map entirely.
   *
   * <p>No longer gated on a sheet being open, because it has a second reader: the deleted window popup's topic
   * scope filter (A8 rule 2) is the same question about the same scope, and the matrix already
   * makes this exact call on every render for the cards' own filter. One memo over three stable
   * inputs is cheaper than two calls and — the reason that matters — makes it impossible for the
   * cards and the deleted window popup they open to be filtered against two different scopes.
   */
  const planScopeNames = useMemo(
    () => scopeRegions(heatSpots, reachById, origin),
    [heatSpots, reachById, origin],
  );
  /**
   * The keys of the windows Plan renders a card for — the only windows a Coming up lane can open
   * (Plan shows six; passed and travel-day windows are dropped), so the lanes' tap target is chosen
   * from this set and falls back to plain {@code goToPlan} when none of a segment's windows is in it.
   */
  const planWindowKeys = useMemo(
    () => new Set(windowCards.map((card) => card.key)),
    [windowCards],
  );
  /**
   * The safety warning a topic on this plan carries, and the window it is about.
   *
   * <p>⚠️ <b>Page-level because the surface that used to guarantee it is gone.</b>
   * {@code BriefingWindow.Badge.safetyNote} carries the "do not look at the sun without a filter"
   * class of warning, and the window card's own comment named that card as "the ONE surface
   * guaranteed to be on screen whenever a topic is" — the Hot Topics door is shut on a fresh
   * session, and the promoted strip that once carried a second copy is gone (M5, D-1). Deleting the
   * card list would have put the warning behind a click, which is not somewhere a hazard notice may
   * live. So it is stated once, above the matrix, naming its window; the deleted window popup's topic row states it
   * again for a reader who has opened that window, exactly as the door already does.
   *
   * <p>One line rather than one per badge: a warning is about the hazard, not about the chip, and
   * the card's own rule was already "whichever badge carries one".
   */
  const safety = useMemo(
    () => planSafetyOf(windowCards, topicIndex, planScopeNames),
    [windowCards, topicIndex, planScopeNames],
  );
  return {
    picksFacts, outlierKeys, topicIndex, planScopeNames, planWindowKeys, safety,
  };
}
