import {
  createContext, useContext, useMemo, useReducer, useState, useCallback,
} from 'react';
import PropTypes from 'prop-types';
import useAskAllowance from '../hooks/useAskAllowance.js';
import useAskMapContext from '../hooks/useAskMapContext.js';
import useAskPicks from '../hooks/useAskPicks.js';
import useAskRequests from '../hooks/useAskRequests.js';
import useAskSend from '../hooks/useAskSend.js';
import { useWindowFirstBriefing } from './WindowFirstBriefingContext.jsx';
import { INITIAL_CONVERSATION, reduce, selectHistory } from '../utils/askConversation.js';
import askAvailability from '../utils/askAvailability.js';

/**
 * Ask PhotoCast's conversation (`docs/engineering/ask-photocast-plan.md` §2.6).
 *
 * <p><b>The conversation only.</b> Whether Ask is OPEN is shell state (`WindowFirstShell`'s own
 * {@code useState}, F1b): {@code closeShellLayers} runs during render and may call only the shell's own
 * setters. This provider holds one question and its answer — nothing about a surface. Mount it
 * inside `WindowFirstBriefingProvider` (it reads the briefing and the home reach map from it), above
 * every surface that shows Ask.
 *
 * <h2>Where the logic lives</h2>
 * The conversation is a pure reducer (`utils/askConversation.js`: {@code reduce}, the named actions,
 * {@code selectView}, {@code normaliseAnswer}) tested with plain objects. This file puts together the
 * value every surface reads, from:
 * <ul>
 *   <li>{@code hooks/useAskSend.js}: {@code send}, the one async seam (the sequence number, the request,
 *       and what each outcome does to the allowance), {@code openReady} with the timer a Ready answer
 *       opens on, and {@code clear};</li>
 *   <li>{@code hooks/useAskRequests.js}: {@code askTyped}, {@code retry}, the removed window chip and the
 *       clear a lost role brings;</li>
 *   <li>{@code hooks/useAskPicks.js}: the join of picks to the briefing, and choosing and planning one;</li>
 *   <li>{@code utils/askAvailability.js}: whether Ask is shown and typed questions are on;</li>
 *   <li>{@code hooks/useAskMapContext.js}: the Map pane's channel — unrelated to the conversation, on the
 *       same value.</li>
 * </ul>
 *
 * <h2>State</h2>
 * {@code phase}: {@code empty} (nothing asked) | {@code busy} | {@code answer} | {@code cant} (the
 * "Not in the forecast" reply) | {@code error} | {@code plan} ("Plan this" — one pick's own view, F5:
 * entered by {@code openPlan(rank)}, left by {@code backToAnswer()}, by choosing another pick, by any
 * new question and by {@code clear()}). {@code plan} is DERIVED, not stored: the stored phase is
 * {@code answer} with a plan pick set, and {@code selectView} reads it as {@code plan} while that
 * pick's card exists. {@code kind} is the wire's: {@code ready} | {@code own} | {@code cant}, and
 * while busy it is the kind being waited for (a Ready tap is {@code ready}, a typed question
 * {@code own}), which is what chooses the busy line. {@code pickCards} are the answer's picks joined
 * to the briefing (`utils/askModel.js`).
 *
 * <h2>Rules this file exists to keep</h2>
 * <ul>
 *   <li><b>A Ready tap asks nothing of Claude.</b> The answer is already in the list the surface fetched;
 *       {@code openReady} only holds the busy line for {@code READY_OPEN_MS}.</li>
 *   <li><b>The allowance is the server's.</b> It is read from {@code GET /api/user/settings/ask}
 *       and replaced by the figure a POST response carries; nothing counts it down here. An answer
 *       that carries its figures is not followed by a re-read; every outcome that carries none is
 *       (see {@code useAskSend}).</li>
 *   <li><b>A late response is dropped when it lands.</b> Every ask, Ready tap and {@code clear()}
 *       bumps one sequence number; a response that finds it moved on changes nothing but the
 *       allowance (refetched, since a charged question really was used).</li>
 *   <li><b>A refused question restores the conversation.</b> {@code INVALID}, {@code RATE_LIMITED}
 *       and the three "no typed questions" refusals put back what was on screen before the ask,
 *       with the server's sentence in {@code inputError}: nothing was used and no answer should be
 *       lost for a typo. What "Try again" re-asks is that conversation's own question and context, so
 *       a refused question cannot hijack the retry of an earlier failure.</li>
 *   <li><b>Nothing is stored.</b> No `swrCache`, no `localStorage`, no module state: a logout
 *       unmounts the tree, and the next reader starts empty.</li>
 *   <li><b>Drive is HOME.</b> {@code pickCards} read the provider's {@code reachById}, never
 *       {@code effectiveReachById}, which the Plan origin replaces (plan §1 #24).</li>
 *   <li><b>The plan view is a view of the answer, never a new one.</b> {@code openPlan} and
 *       {@code backToAnswer} leave {@code answer} (and so {@code answer.id}) untouched, so F3's camera,
 *       which fits once per answer, does not refit on either; a refused question puts a plan view back
 *       with the rest of the conversation. The exposed {@code phase} and {@code planPick} are
 *       <em>derived</em>: a plan whose card has gone (a briefing rebuilt without that pick's slot) reads
 *       as the answer again, the way {@code selectedPick} reads as null.</li>
 *   <li><b>A night pick's card joins the night payloads, fetched here for the dates the picks name</b>
 *       (`docs/engineering/ask-night-plan.md` §2.6, {@code hooks/useAskNights.js}): {@code GET
 *       /api/astro/conditions?date=} per distinct astro date and, for PRO/ADMIN only, {@code GET
 *       /api/aurora/forecast/results?date=} per distinct aurora date. The client never works out which
 *       night is "tonight" (the running night is yesterday before dawn, and only the PRO/ADMIN status
 *       says so), and a LITE client never calls the aurora endpoint. Held for the live answer alone, in
 *       component state: nothing in {@code swrCache}, {@code localStorage} or module scope.</li>
 *   <li><b>The cards are live, the prose is not.</b> {@code pickCards} are re-joined to the briefing
 *       the reader is looking at, so they always agree with the Plan tab; the summary is the answer's
 *       own words and the footer names the run it came from. An answer left open across a rebuild is
 *       therefore dated, not rewritten.</li>
 * </ul>
 */

export { READY_OPEN_MS } from '../hooks/useAskSend.js';

const EMPTY_CARDS = [];
const EMPTY_THREAD = [];

/**
 * @typedef {object} AskContextValue
 * @property {'empty'|'busy'|'answer'|'plan'|'cant'|'error'} phase
 * @property {?('ready'|'own'|'cant')} kind
 * @property {string} question the question on screen (the Ready question's text, or the typed one)
 * @property {?object} answer {@code {id, answerable, kind, summary, picks, events, missing, try,
 *           runLabel, generatedAt, nightVersion, charged, allowanceLeft, allowanceLimit}}. {@code id} is a
 *           monotonic number, new for every answer that LANDS and unchanged when a refusal puts an
 *           earlier answer back — what a camera fit should key on
 * @property {Array<object>} pickCards {@code answer.picks} joined to the briefing; see askModel
 * @property {?{view: ?string, viewLabel: ?string, windowLabel: ?string, windowId: ?string,
 *           regionIds: Array<number>, offeredFrom: (Array<object>|undefined)}} asked the context the question on screen was ASKED in — what
 *           was sent, not what the surface says now. A tab switch must not relabel an answer, and
 *           "Try again" re-sends it
 * @property {Array<object>} thread every answered exchange of the session, oldest first, the live answer
 *           included as its last (`utils/askConversation.js#exchangeOf`); what the next typed question
 *           carries to the server
 * @property {Array<object>} history {@code thread} without the answer on screen: the earlier exchanges,
 *           drawn collapsed above the live turn. Empty for a first question
 * @property {Array<string>} askedQuestions every question answered this session, can't-answers included, so no button
 *           offers it again; never sent. Emptied by {@code clear()}, started afresh by a thread reset
 * @property {?string} resetReason set while the answer on screen is the first of a thread the server
 *           ended because the forecast moved; cleared by the next question
 * @property {?number} selectedPick the selected card's rank, or null
 * @property {number} selectionNonce new on EVERY choice of a pick, the same pick again included (0
 *           until one is made): the map's window follow and camera key on it
 * @property {number} latestSelectionNonce the newest choice nonce still reachable, readable while a follow-up is in
 *           flight (the settled conversation's): the shell measures it against the map's doors
 * @property {number} latestAnswerId the newest answer that has landed (0 for none), readable the same way: the
 *           shell records it at each map door, so the camera leaves an answer older than the press unfitted
 * @property {boolean} selectionCallout whether that choice asked for the pick's callout (a phone chip
 *           did; a card, and {@code openPlan}, never do) — it rides the nonce, so a later choice can
 *           never inherit it
 * @property {?{regionIds: Array<number>, regionNames: Array<string>, windowId: ?string,
 *           windowLabel: ?string, viewLabel: string}} mapContext what the Map pane last published
 *           (`utils/askMapContext.js`), or null when no Map pane is mounted
 * @property {?number} planPick the rank whose "Plan this" view is on screen, or null — non-null only
 *           while {@code phase} is {@code plan} and that pick still has a card
 * @property {?string} removedWindow the id of the window whose chip was removed; a DIFFERENT
 *           window brings the chip back by itself
 * @property {?{status: ?number, code: ?string, message: string}} error set in phase {@code error}
 * @property {?string} inputError a refusal's sentence; {@code AskConversation} renders it
 * @property {boolean} restored the conversation on screen is an EARLIER one that was put back — by a
 *           refusal, or by a return from the plan view (F5: "Back to the answer", choosing another
 *           pick); {@code AskConversation} then renders it outside its live region, so a screen reader is
 *           not made to read the whole old answer again
 * @property {?string} busyRunLabel the run of the Ready answer being opened, while busy
 * @property {object} allowance {@code useAskAllowance}'s value
 * @property {boolean} typedDisabled typed questions are off: the field reads "Ready questions only
 *           today" and is disabled; Ready questions still work
 * @property {'pending'|'on'|'off'|'down'|'locked'} availability {@code pending}: the server has not yet
 *           said (show nothing — a flash on a flag-off server is the failure); {@code off}: Ask is
 *           off (settings say disabled, or a POST was 404 — hide every surface); {@code down}: the
 *           settings read failed and nothing is known (show Ask disabled); {@code locked}: Ask would be
 *           {@code on} (or {@code down}) but the reader is not PRO or ADMIN — every entry draws greyed with
 *           a "Pro" pill and nothing opens or is requested; {@code on}
 * @property {boolean} isPro PRO_USER or ADMIN
 * @property {function(string, {windowId?: string, regionIds?: Array<number>, view?: string,
 *           viewLabel?: string, windowLabel?: string}=):
 *           Promise<'ignored'|'duplicate'|'answered'|'refused'|'failed'|'superseded'>} askTyped resolves with what
 *           became of the question, so a field knows whether to keep the text it typed.
 *           {@code viewLabel}/{@code windowLabel} are only what the chips will say about it
 * @property {function(object, object=): void} openReady takes a question from the Ready list; the
 *           second argument is the context it is opened in (the chips' labels)
 * @property {function(?object): void} registerMapContext the Map pane's channel: it publishes the
 *           scope and window the Map is showing, and null when it goes
 * @property {function(?number, {callout: boolean}=): void} selectPick choosing a pick during {@code plan}
 *           returns the conversation to its answer (the pick list is where the choice was made). The
 *           optional {@code {callout: true}} (a phone chip) asks the Map to open the pick's callout
 *           when it follows the choice; omitted, it opens none
 * @property {function(number): void} openPlan shows one pick's "Plan this" view and selects the pick
 *           (the map follows it, as for any choice); a rank with no card is ignored
 * @property {function(): void} backToAnswer leaves the plan view for the answer, keeping the selection
 * @property {function(): void} clear
 * @property {function(): Promise<void>} retry re-asks the question the error state is showing
 * @property {function(string): void} removeContextWindow takes a window out of the request
 * @property {function(): void} restoreContextWindow
 */

const NOOP = () => {};

/**
 * The default value, for a tree with no {@link AskProvider}: Ask is <b>off</b>, so a shell rendered
 * without one (every shell test that predates Ask) draws no Ask surface and acts on no key.
 *
 * @type {React.Context<AskContextValue>}
 */
const AskContext = createContext({
  phase: 'empty',
  kind: null,
  question: '',
  answer: null,
  pickCards: EMPTY_CARDS,
  thread: EMPTY_THREAD,
  history: EMPTY_THREAD,
  askedQuestions: EMPTY_THREAD,
  resetReason: null,
  asked: null,
  selectedPick: null,
  selectionNonce: 0,
  latestSelectionNonce: 0,
  latestAnswerId: 0,
  selectionCallout: false,
  mapContext: null,
  planPick: null,
  removedWindow: null,
  error: null,
  inputError: null,
  restored: false,
  busyRunLabel: null,
  allowance: {
    status: 'loading', loaded: false, enabled: null, used: null, limit: null, left: null,
    typedAvailable: null, refetch: NOOP, applyServed: NOOP,
  },
  typedDisabled: true,
  availability: 'off',
  isPro: false,
  askTyped: async () => 'ignored',
  openReady: NOOP,
  selectPick: NOOP,
  registerMapContext: NOOP,
  openPlan: NOOP,
  backToAnswer: NOOP,
  clear: NOOP,
  retry: async () => {},
  removeContextWindow: NOOP,
  restoreContextWindow: NOOP,
});

/**
 * Provides the Ask conversation.
 *
 * @param {object} props
 * @param {React.ReactNode} props.children
 */
export function AskProvider({ children }) {
  const { isPro } = useWindowFirstBriefing();
  const allowance = useAskAllowance();
  const { refetch: refetchAllowance, applyServed } = allowance;
  const { mapContext, registerMapContext } = useAskMapContext();

  const [conv, dispatch] = useReducer(reduce, INITIAL_CONVERSATION);
  // The words typed and not yet sent, so closing the sheet or the dock (a phone unfolded) does not lose them. A plain box,
  // not state: typing must not re-render every consumer.
  const [draft] = useState(() => {
    let words = '';
    return { read: () => words, write: (next) => { words = next; } };
  });
  const { thread } = conv;

  // ⚠️ Call order is effect order: the Ready timer's clean-up, the role clear, then the night fetch.
  // `useAskAllowance` (above) stays first of all: one commit can trigger both an allowance re-read and a
  // night fetch, and the two GETs go out in that order.
  const {
    send, openReady, clear: clearConversation, serverOff, blocked,
  } = useAskSend({
    dispatch, thread, isPro, refetchAllowance, applyServed,
  });
  // A lost role takes the unsent words with the conversation: they must never be left for another account.
  // "New conversation" (`clear` below) leaves them where they are.
  const forgetAll = useCallback(() => {
    draft.write('');
    clearConversation();
  }, [draft, clearConversation]);
  const {
    removedWindow, askTyped, retry, removeContextWindow, restoreContextWindow,
  } = useAskRequests({
    isPro, conv, send, clear: forgetAll,
  });
  const {
    pickCards, phase, planPick, selectedPick, selectPick, openPlan, backToAnswer,
  } = useAskPicks(conv, dispatch);

  const history = useMemo(() => selectHistory(thread, conv.answer), [thread, conv.answer]);

  const { availability, typedDisabled } = askAvailability({
    serverOff, allowance, blocked, isPro,
  });

  const value = useMemo(() => ({
    phase,
    kind: conv.kind,
    question: conv.question,
    answer: conv.answer,
    pickCards,
    thread,
    history,
    askedQuestions: conv.askedQuestions,
    resetReason: conv.resetReason,
    asked: conv.asked,
    selectedPick,
    selectionNonce: conv.selectionNonce,
    latestSelectionNonce: conv.settled?.selectionNonce ?? conv.selectionNonce,
    latestAnswerId: (conv.settled ?? conv).answer?.id ?? 0,
    selectionCallout: conv.selectionCallout,
    mapContext,
    planPick,
    removedWindow,
    error: conv.error,
    inputError: conv.inputError,
    restored: conv.restored,
    busyRunLabel: conv.busyRunLabel,
    allowance,
    typedDisabled,
    availability,
    isPro,
    askTyped,
    openReady,
    selectPick,
    openPlan,
    backToAnswer,
    registerMapContext,
    clear: clearConversation,
    retry,
    removeContextWindow,
    restoreContextWindow,
    draft,
  }), [conv, phase, planPick, pickCards, thread, history, selectedPick, mapContext, removedWindow, allowance,
    typedDisabled, availability, isPro, askTyped, openReady, selectPick, openPlan, backToAnswer,
    registerMapContext, clearConversation, retry, removeContextWindow, restoreContextWindow, draft]);

  return <AskContext.Provider value={value}>{children}</AskContext.Provider>;
}

AskProvider.propTypes = {
  children: PropTypes.node,
};

/**
 * The Ask conversation.
 *
 * @returns {AskContextValue}
 */
export function useAsk() {
  return useContext(AskContext);
}
