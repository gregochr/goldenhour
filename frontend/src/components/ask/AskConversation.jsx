import { useEffect, useRef } from 'react';
import PropTypes from 'prop-types';
import { useAsk } from '../../context/AskContext.jsx';
import { useWindowFirstBriefing } from '../../context/WindowFirstBriefingContext.jsx';
import useAskReady from '../../hooks/useAskReady.js';
import useAskRequestContext from '../../hooks/useAskRequestContext.js';
import AskContextChips from './AskContextChips.jsx';
import AskAnswer from './AskAnswer.jsx';
import AskCantAnswer from './AskCantAnswer.jsx';
import AskEmptyState from './AskEmptyState.jsx';
import AskErrorState from './AskErrorState.jsx';
import AskPlanThis from './AskPlanThis.jsx';
import AskQuestionButtons from './AskQuestionButtons.jsx';
import AskThreadHistory from './AskThreadHistory.jsx';
import AskThreadReset from './AskThreadReset.jsx';
import { objectRefShape, planActionsShape } from './askShapes.js';
import { scrollToTopOfScroller } from '../../utils/askScroll.js';
import {
  KIND, questionsForView, readyBusyLine, TYPED_BUSY_LINE,
} from '../../utils/askModel.js';

/** One shared empty list, so a Ready answer opened over the whole catalogue records the same array every time. */
const NO_REGIONS = [];

/**
 * Parks focus on the conversation's root when the plan view went without a press — a briefing rebuilt without
 * that pick's slot reads as the answer again — and took the control that held focus with it, which would leave
 * the reader on {@code <body>} (and the surface's Escape rule, which runs only while focus is inside it, dead).
 */
function parkOrphanedFocus(rootRef, was, phase) {
  if (was === 'plan' && phase === 'answer'
    && (!document.activeElement || document.activeElement === document.body)) {
    rootRef.current?.focus({ preventScroll: true });
  }
}

/** Focuses the "Plan this ›" of the card at {@code rank}, or its select button when it has none. */
function focusPickCard(rootRef, rank) {
  const li = rootRef.current?.querySelector(`[data-ask-pick="${rank}"]`);
  // Not `preventScroll`: the answer has just regrown from a short view and its scroller sits near the
  // top, so a later card's button is likely below the fold — focus the reader cannot see fails 2.4.7.
  (li?.querySelector('[data-ask-plan-this]') ?? li?.querySelector('[data-ask-pick-select]'))?.focus();
}

/**
 * Moves focus into and out of the plan view, and returns the two presses that do it. {@code handoffRef} holds
 * where focus goes once the phase the press asked for has rendered ({@code {to: 'plan'}} or
 * {@code {to: 'card', rank}}): set only by the two presses, consumed once.
 */
function useConversationFocus(ask, rootRef, planRef) {
  const { phase, planPick } = ask;
  const handoffRef = useRef(null);
  const previousPhaseRef = useRef(phase);
  useEffect(() => {
    const was = previousPhaseRef.current;
    previousPhaseRef.current = phase;
    const intent = handoffRef.current;
    if (!intent) {
      parkOrphanedFocus(rootRef, was, phase);
      return;
    }
    if (intent.to === 'plan' && phase === 'plan') {
      handoffRef.current = null;
      planRef.current?.focus({ preventScroll: true });
    } else if (intent.to === 'card' && phase === 'answer') {
      handoffRef.current = null;
      focusPickCard(rootRef, intent.rank);
    }
  }, [phase, planPick, rootRef, planRef]);
  const openPlan = (rank) => {
    handoffRef.current = { to: 'plan' };
    ask.openPlan(rank);
  };
  const backToAnswer = () => {
    handoffRef.current = { to: 'card', rank: ask.planPick };
    ask.backToAnswer();
  };
  return { openPlan, backToAnswer };
}

/**
 * A follow-up's question is put at the top of the scroller, when it goes out and again when its answer lands (only
 * then is there enough under it to scroll), so the answer is in view rather than below the earlier exchanges.
 * Scroller only, never focus; the move is a jump, so there is no motion to reduce. A first question, an answer put
 * back ({@code restored}: a refusal, the plan view) and a redraw of the answer on screen do not move anything.
 */
function useFollowUpScroll(questionRef, ask) {
  const { phase, restored } = ask;
  const historyCount = ask.history.length;
  const answerId = ask.answer?.id;
  // The answer on screen when this surface opened is not news.
  const seenRef = useRef(answerId);
  useEffect(() => {
    if (phase === 'busy') {
      if (historyCount > 0) scrollToTopOfScroller(questionRef.current);
      return;
    }
    if ((phase !== 'answer' && phase !== 'cant') || answerId === seenRef.current) return;
    seenRef.current = answerId;
    if (historyCount > 0 && !restored) scrollToTopOfScroller(questionRef.current);
  }, [phase, historyCount, answerId, restored, questionRef]);
}

/** The busy line: said by a status region that is always mounted, and drawn beside its dots while busy. */
function AskBusyLine({ busy, text }) {
  return (
    <>
      <div role="status" className="sr-only" data-testid="ask-status">
        {busy ? text : ''}
      </div>
      {busy && (
        <div className="wf-ask-think" aria-hidden="true" data-testid="ask-busy">
          <i />
          {text}
        </div>
      )}
    </>
  );
}

AskBusyLine.propTypes = {
  busy: PropTypes.bool.isRequired,
  text: PropTypes.string.isRequired,
};

/**
 * The served Ready questions for this view, and how one is opened. Nothing is fetched until a briefing
 * exists: no briefing, no Ready answers (precompute skips it), and fetching before it lands would only be
 * refetched the moment it does.
 */
function useReadyOpener({
  ask, view, requestContext, briefing, keepFocus,
}) {
  const { scope, regionIds } = requestContext;
  const generatedAt = briefing?.generatedAt ?? null;
  const ready = useAskReady(scope, generatedAt, { enabled: generatedAt !== null && ask.availability !== 'locked' });
  const openReady = (question) => {
    keepFocus();
    const wholeCatalogue = scope === 'all';
    ask.openReady(question, {
      view,
      // A Ready answer over the WHOLE catalogue (the Map's "My area" across several regions is one: plan §6 Q8) must not
      // wear a narrower chip than its answer has: the map's own label is spoken as "all regions"; the screen's own
      // label already is (the shell's `ASK_VIEW`).
      viewLabel: wholeCatalogue && view === 'map' ? 'Map · all regions' : requestContext.viewLabel,
      regionIds: wholeCatalogue ? NO_REGIONS : regionIds,
    });
  };
  return { questions: ready.questions, offered: questionsForView(ready.questions, view), openReady };
}

/**
 * ⚠️ What the chips say. They say what the answer on screen was ASKED in, never what the surface says now: a tab
 * switch must not relabel it (an answer asked on Plan reading "Map · Everywhere" above it). With nothing asked
 * yet they say what the NEXT question will carry, and only then is the window chip removable — removing it from
 * a finished answer would change nothing the reader can see.
 */
function askedChips(ask, requestContext) {
  const asked = ask.phase === 'empty' ? null : ask.asked;
  const chipView = asked?.viewLabel || requestContext.viewLabel;
  if (asked) return { asked, chipView, chipWindow: asked.windowLabel };
  const windowLabel = requestContext.windowLabel ?? null;
  const removed = ask.removedWindow === requestContext.windowId;
  return { asked, chipView, chipWindow: removed ? null : windowLabel };
}

/** The reply in force: the answer (fresh or restored), the not-in-the-forecast reply, or the failure with its retry. */
function AskReply({
  ask, phase, pickActions = undefined, onPlan, questions, onOpenReady, onRetry,
}) {
  return (
    <>
      {(phase === 'answer' || phase === 'cant') && <AskThreadReset ask={ask} />}
      {phase === 'answer' && <AskAnswer ask={ask} pickActions={pickActions} onPlan={onPlan} />}
      {phase === 'cant' && <AskCantAnswer ask={ask} questions={questions} onOpen={onOpenReady} />}
      {phase === 'error' && <AskErrorState ask={ask} onRetry={onRetry} />}
    </>
  );
}

AskReply.propTypes = {
  ask: PropTypes.object.isRequired,
  phase: PropTypes.string.isRequired,
  pickActions: PropTypes.func,
  onPlan: PropTypes.func.isRequired,
  questions: PropTypes.array.isRequired,
  onOpenReady: PropTypes.func.isRequired,
  onRetry: PropTypes.func.isRequired,
};

/** What stands over the reply: the earlier exchanges, the chips and the reader's own question. */
function AskTurnHead({
  ask, chipView, chipWindow = null, followUp, onRemoveWindow = undefined, questionRef,
}) {
  return (
    <>
      {ask.history.length > 0 && <AskThreadHistory exchanges={ask.history} />}
      <AskContextChips
        viewLabel={chipView}
        windowLabel={chipWindow}
        followUp={followUp}
        onRemoveWindow={onRemoveWindow}
      />
      {ask.phase !== 'empty' && ask.question && (
        <div className="wf-ask-yq" data-testid="ask-question" ref={questionRef}>{ask.question}</div>
      )}
    </>
  );
}

AskTurnHead.propTypes = {
  ask: PropTypes.object.isRequired,
  chipView: PropTypes.string.isRequired,
  chipWindow: PropTypes.string,
  followUp: PropTypes.number.isRequired,
  onRemoveWindow: PropTypes.func,
  questionRef: objectRefShape.isRequired,
};

/**
 * Ask PhotoCast's conversation, every phase of it (design README, States 1–3, 5 and 7), rendered
 * from {@code context/AskContext.jsx}. It is a body, not a surface: the field, the sheet, the dock
 * and the peek row that frame it are F1b–F4's, and so is whether Ask is open at all.
 *
 * <h2>Live regions</h2>
 * <p>Three, each mounted before it has anything to say, because a live region inserted already
 * holding its text is announced inconsistently: an sr-only {@code role="status"} that carries the
 * busy line (the visible dot and line are {@code aria-hidden} beside it, so nothing is read twice);
 * one {@code aria-live="polite"} container for the answer, the not-in-the-forecast reply and the
 * failure state; and one for the refusal sentence, so "Slow down a moment." is heard without the
 * previous answer being read out again around it — which is also why an earlier answer that a
 * refusal PUTS BACK ({@code ask.restored}) is rendered outside the live region: re-inserting it
 * there would announce it all again. The empty state's suggestions are deliberately outside all
 * three, since a list that appears when the surface opens is not news; the "Try asking" list of a
 * not-in-the-forecast reply is part of that reply and so is inside. Every host unmounts the
 * conversation when its surface closes, so there is no hidden state of it to announce from (the rule
 * {@code MapCallout}'s night retry line records).
 *
 * <h2>Focus</h2>
 * <p>The three controls here that unmount when pressed (a suggestion, "Try again", a chip's ✕) first
 * move focus to the conversation's own root, a programmatic-only target. Without it the pressed
 * control takes focus to {@code <body>} with it and the surface's Escape rule, which runs only while
 * focus is inside the surface, goes quiet — the defect the Map tab's panels had five times.
 *
 * <h2>Plan this (F5)</h2>
 * <p>Every pick card carries "Plan this ›" on every surface — it is drawn HERE, beside whatever the
 * surface adds through {@code pickActions} (F1b's "Show on map ›"), because it is a move of the
 * conversation and not of the shell. In the {@code plan} phase the answer is replaced by that pick's
 * {@link AskPlanThis} view (the chips and the question bubble go with it, as in the design), outside the
 * answer's live region: the view takes focus when it opens, and its name is what is announced. The two
 * doors OUT of it — "Show on map" and the postcode nudge — are the surface's, handed in as
 * {@code planActions}: a dock, a sheet and the phone's peek each close or keep what they must around the
 * map view, and none of that is the conversation's to know.
 *
 * <p><b>Focus, both ways.</b> The pressed "Plan this ›" unmounts with the answer, so focus is moved to
 * the plan view; "‹ Back to the answer" unmounts with it, so focus is moved back to the "Plan this ›" on
 * the card that opened it (the card's own select button when it has none) — a layout-time hand-off keyed
 * on the phase, set only by those two presses, so a plan view that appears because a refusal restored it
 * never takes focus from the field.
 *
 * <h2>The thread (`docs/engineering/ask-thread-plan.md` §2.5)</h2>
 * <p>The answers STACK: {@link AskThreadHistory} draws each earlier exchange collapsed (the reader's
 * question and the answer's summary, static text) above the live turn, which keeps everything it has
 * always had — chips, bubble, busy line, answer, cards. With no earlier exchange nothing is drawn and
 * the DOM is what it was. The live regions are unchanged: ONE for the answer (the history is outside
 * it, so an answer that moves into the history when the next question is sent is not announced again),
 * and {@link AskThreadReset} sits inside it with the fresh answer it explains. When a follow-up goes
 * out, the conversation's scroller is moved to the new question (and only the scroller — the field
 * keeps focus), so the answer that lands is not below a fold of old text. The map follows the LIVE
 * answer alone, as before: this component never touches a pick that is not the live answer's.
 *
 * <h2>The request context is read here</h2>
 * <p>What the next question carries and what the chips say it is — the region in scope, the window on
 * the Map's pill, and the words for both — comes from {@code useAskRequestContext(view, viewLabel)},
 * called by this component, not forwarded to it by the dock, the sheet and the peek, which used to
 * copy the same five fields onto it. A host says only which tab it is on and its own fallback chip.
 *
 * <h2>Nothing here decides anything</h2>
 * <p>The suggestions are the served Ready questions offered on this view; the footer names the run
 * and the allowance the server stated; the cards are joined facts. "Add to Coming up" was removed by
 * owner decision (plan §1 #9) and is never rendered.
 *
 * @param {object} props
 * @param {'map'|'plan'} props.view the view the suggestions are offered for
 * @param {string} props.viewLabel the surface's own view chip text, e.g. "Plan · all regions" — used
 *        wherever the Map has published nothing to say instead
 * @param {function(object): React.ReactNode} [props.pickActions] controls for a pick card's own row,
 *        after the "Plan this ›" every card carries
 * @param {{showOnMap: ?function(object): void, setPostcode: ?function(): void}} [props.planActions]
 *        the surface's two doors out of the plan view; see {@link AskPlanThis}
 */
export default function AskConversation({
  view, viewLabel, pickActions = undefined, planActions = undefined,
}) {
  const ask = useAsk();
  const requestContext = useAskRequestContext(view, viewLabel);
  const { windowId } = requestContext;
  const { briefing } = useWindowFirstBriefing();
  const root = useRef(null);
  const planRef = useRef(null);
  const questionRef = useRef(null);
  const { openPlan, backToAnswer } = useConversationFocus(ask, root, planRef);
  useFollowUpScroll(questionRef, ask);
  // Moves focus somewhere that survives the press. Called first, before the state change that
  // unmounts the control.
  const keepFocus = () => root.current?.focus({ preventScroll: true });
  const { questions, offered, openReady } = useReadyOpener({
    ask, view, requestContext, briefing, keepFocus,
  });
  const { phase } = ask;
  const { asked, chipView, chipWindow } = askedChips(ask, requestContext);
  const busyText = ask.kind === KIND.READY ? readyBusyLine(ask.busyRunLabel) : TYPED_BUSY_LINE;
  const planCard = phase === 'plan' ? ask.pickCards.find((c) => c.rank === ask.planPick) : null;
  // Above the Ready questions while nothing is asked; under the reply after that, outside both of its containers.
  const buttons = <AskQuestionButtons view={view} viewLabel={viewLabel} keepFocus={keepFocus} />;
  const body = (
    <AskReply
      ask={ask}
      phase={phase}
      pickActions={pickActions}
      onPlan={openPlan}
      questions={questions}
      onOpenReady={openReady}
      onRetry={() => {
        keepFocus();
        void ask.retry();
      }}
    />
  );

  return (
    <div
      className="wf-ask-conv"
      data-testid="ask-conversation"
      data-phase={phase}
      ref={root}
      tabIndex={-1}
    >
      {planCard === null && (
        <AskTurnHead
          ask={ask}
          chipView={chipView}
          chipWindow={chipWindow}
          followUp={asked?.followUp ?? 0}
          onRemoveWindow={asked ? undefined : () => {
            keepFocus();
            ask.removeContextWindow(windowId);
          }}
          questionRef={questionRef}
        />
      )}
      <AskBusyLine busy={phase === 'busy'} text={busyText} />
      {phase === 'empty' && (
        <>
          {buttons}
          <AskEmptyState questions={offered} ask={ask} onOpen={openReady} />
        </>
      )}
      {planCard && (
        // Outside the live region on purpose: the whole view is not news, its name is (focus lands on it).
        <AskPlanThis ref={planRef} card={planCard} onBack={backToAnswer} actions={planActions} />
      )}
      <div aria-live="polite" data-testid="ask-live" className="wf-ask-live">
        {!ask.restored && body}
      </div>
      {ask.restored && <div className="wf-ask-live" data-testid="ask-restored">{body}</div>}
      {phase !== 'empty' && buttons}
      <div aria-live="polite" className="wf-ask-notice-region" data-testid="ask-notice-region">
        {ask.inputError && (
          <p className="wf-ask-notice" data-testid="ask-input-error">{ask.inputError}</p>
        )}
      </div>
    </div>
  );
}

AskConversation.propTypes = {
  view: PropTypes.oneOf(['map', 'plan']).isRequired,
  viewLabel: PropTypes.string.isRequired,
  pickActions: PropTypes.func,
  planActions: planActionsShape,
};
