import { useCallback, useMemo, useRef } from 'react';
import useAskNights from './useAskNights.js';
import { useWindowFirstBriefing } from '../context/WindowFirstBriefingContext.jsx';
import { ACTION, selectView } from '../utils/askConversation.js';
import { buildPickCards } from '../utils/askModel.js';

const EMPTY_CARDS = [];

/**
 * The live answer's picks: joined to the briefing the reader is looking at (and to the night payloads its
 * night picks name), and chosen, planned or left. Reads the briefing provider itself.
 *
 * @param {object} conv the conversation (`utils/askConversation.js`)
 * @param {function(object): void} dispatch the conversation reducer's
 * @returns {{pickCards: Array<object>, phase: string, planPick: ?number, selectedPick: ?number,
 *   selectPick: function, openPlan: function(number): void, backToAnswer: function(): void}}
 */
export default function useAskPicks(conv, dispatch) {
  const {
    briefing, reachById, isPro, todayStr, tomorrowStr,
  } = useWindowFirstBriefing();
  /** Numbers every choice of a pick, so the same pick chosen twice is two choices. */
  const selectionSeqRef = useRef(0);

  // The briefing's days, not the briefing: the join reads nothing else, and a poll that returns the
  // same days object must not rebuild the cards. `reachById` is the HOME map by contract.
  const days = briefing?.days;
  // The night payloads the live answer's night picks join to (`docs/engineering/ask-night-plan.md` §2.6):
  // fetched here, once per answer, for the DATES its picks name — and the aurora ones only for a reader
  // the API serves them to (a LITE client never asks). Held for that answer alone; nothing is stored.
  const nights = useAskNights(conv.answer, isPro, briefing?.generatedAt ?? null);
  const pickCards = useMemo(
    () => (conv.answer
      ? buildPickCards(conv.answer.picks, days, reachById, {
        astro: nights.astro, aurora: nights.aurora, canSeeAurora: isPro, todayStr, tomorrowStr,
      })
      : EMPTY_CARDS),
    [conv.answer, days, reachById, nights, isPro, todayStr, tomorrowStr],
  );

  const selectPick = useCallback((rank, options) => {
    if (rank === null) {
      dispatch({ type: ACTION.PICK_SELECTED, rank: null });
      return;
    }
    if (!pickCards.some((card) => card.rank === rank)) return;
    selectionSeqRef.current += 1;
    dispatch({
      type: ACTION.PICK_SELECTED, rank, nonce: selectionSeqRef.current, callout: options?.callout === true,
    });
  }, [pickCards, dispatch]);

  const openPlan = useCallback((rank) => {
    if (!pickCards.some((card) => card.rank === rank)) return;
    selectionSeqRef.current += 1;
    dispatch({ type: ACTION.PLAN_OPENED, rank, nonce: selectionSeqRef.current });
  }, [pickCards, dispatch]);

  const backToAnswer = useCallback(() => dispatch({ type: ACTION.PLAN_LEFT }), [dispatch]);

  // The selected rank and the plan view only mean something while their card does: a briefing that
  // moved on can drop the pick, and a plan for a spot nobody can see is the answer again, not a blank.
  const { phase, planPick, selectedPick } = selectView(conv, pickCards);

  return {
    pickCards, phase, planPick, selectedPick, selectPick, openPlan, backToAnswer,
  };
}
