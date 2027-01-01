import { KIND } from './askModel.js';
import { defaultAttribution, DEFAULT_MET_OFFICE_URL } from './warnings.js';

/**
 * Ask PhotoCast's conversation as a pure reducer (`docs/engineering/ask-photocast-plan.md` §2.6, "As
 * built (refactor, 2026-10-08)"). No React, no clock, no requests: {@code hooks/useAskSend.js}
 * owns the one async seam ({@code send}: the sequence number, {@code askApi}, the late-response
 * drop, the refusal bookkeeping) and, with {@code context/AskContext.jsx}'s other hooks, turns what
 * happens into the actions below.
 *
 * <h2>State</h2>
 * One object, {@link INITIAL_CONVERSATION}'s shape. {@code phase} is STORED once, and is one of
 * {@code empty | busy | answer | cant | error}. The "Plan this" view is not a phase of its own: it is
 * {@code phase: 'answer'} with {@code planPick} set, and {@link selectView} derives the exposed
 * {@code 'plan'} phase from that — only while the picked card still exists, so a briefing rebuilt
 * without that pick's slot reads as the answer again. (It used to be stored as a phase AND
 * re-derived at serve time: two homes for one fact.)
 *
 * <p>{@code settled} is non-null only in a {@code busy} conversation: it is the last conversation that
 * was not busy, which a refused question puts back. A busy conversation that follows another busy one
 * (a second ask, a Ready tap over a question still out) keeps the first's, so a refusal restores what
 * was on screen before ANY of them.
 *
 * <h2>The thread (`docs/engineering/ask-thread-plan.md` §2.5)</h2>
 * {@code thread} is every answered exchange of the session, oldest first, in the shape the next typed
 * question carries to the server ({@link exchangeOf}); {@code resetReason} is the one line's worth of
 * "the forecast moved, this is a fresh answer" ({@code THREAD_RESET}). ⚠️ The live answer is itself the
 * thread's last exchange (it is appended when it lands), so what is drawn above it is
 * {@link selectHistory}, not the list. ⚠️ Three actions rebuild the conversation from
 * {@link INITIAL_CONVERSATION} — {@code ASK_SENT}, {@code READY_OPENED}, {@code FAILED} — and must name
 * {@code thread} themselves, or the spread silently drops it (a failed follow-up would end the session).
 * {@code REFUSED} spreads the conversation it puts back instead ({@code conv.settled}, which
 * {@code settledOf} never leaves null), so that conversation's own thread already equals the busy one's by
 * construction; its explicit {@code thread: conv.thread} is belt and braces. A test pins each of the four.
 *
 * <h2>What is not here, on purpose</h2>
 * <ul>
 *   <li>Ids and nonces are minted by the provider and arrive in the action ({@code answer.id},
 *       {@code nonce}): they count across conversations (a clear does not reset them), which a
 *       reducer whose state resets on {@code CLEARED} cannot do.</li>
 *   <li>Whether a card exists for a rank is the provider's check (the cards are joined to the
 *       briefing, which is not conversation state); {@code PICK_SELECTED} and {@code PLAN_OPENED} are
 *       dispatched only for a rank with a card.</li>
 *   <li>"A late response is dropped" is {@code send}'s: a response that finds a newer ask, tap or clear
 *       dispatches nothing. As a second line the three actions that RESOLVE a busy conversation
 *       ({@code ANSWERED}, {@code FAILED}, {@code REFUSED}) leave a conversation that is not busy
 *       alone.</li>
 * </ul>
 */

/** The actions {@link reduce} understands. */
export const ACTION = Object.freeze({
  /** A typed question went out: {@code {question, asked}}. */
  ASK_SENT: 'ASK_SENT',
  /** A Ready question was tapped and its answer is being "opened": {@code {question, asked, runLabel}}. */
  READY_OPENED: 'READY_OPENED',
  /**
   * The busy conversation resolved into an answer (a typed response, or a Ready answer's busy line
   * ending): {@code {answer}}. The question and the context it was asked in are the busy
   * conversation's own.
   */
  ANSWERED: 'ANSWERED',
  /** The busy conversation failed without being refused: {@code {error}}. */
  FAILED: 'FAILED',
  /**
   * The busy conversation was refused (or Ask is off on the server): the earlier conversation is put
   * back, {@code restored}. {@code {inputError}} is the sentence to show; null keeps whatever the
   * earlier conversation carried.
   */
  REFUSED: 'REFUSED',
  /** "Clear" (or anything else that ends the conversation): the thread goes with it. */
  CLEARED: 'CLEARED',
  /**
   * The server answered a follow-up against a newer forecast and dropped the thread
   * ({@code threadReset}): {@code {reason}}. Dispatched BEFORE the {@code ANSWERED} it belongs to, so the
   * fresh answer is the thread's first exchange.
   */
  THREAD_RESET: 'THREAD_RESET',
  /** A pick was chosen, or (rank null) none: {@code {rank, nonce}}. */
  PICK_SELECTED: 'PICK_SELECTED',
  /** "Plan this ›" on a pick: {@code {rank, nonce}}. */
  PLAN_OPENED: 'PLAN_OPENED',
  /** "‹ Back to the answer". */
  PLAN_LEFT: 'PLAN_LEFT',
});

/**
 * How many exchanges a thread keeps; the oldest is dropped when one more would exceed it. The server
 * refuses a longer list (400), so this is the client half of the same bound
 * ({@code photocast.ask.thread.max-exchanges}, default 8).
 */
export const THREAD_MAX_EXCHANGES = 8;

/** The most code points the server takes of an earlier summary (it answers 400 over this). */
export const THREAD_SUMMARY_MAX_CODE_POINTS = 500;

/** The empty conversation: nothing asked. */
export const INITIAL_CONVERSATION = Object.freeze({
  phase: 'empty',
  kind: null,
  question: '',
  answer: null,
  asked: null,
  busyRunLabel: null,
  selectedPick: null,
  selectionNonce: 0,
  selectionCallout: false,
  planPick: null,
  error: null,
  inputError: null,
  restored: false,
  settled: null,
  thread: Object.freeze([]),
  askedQuestions: Object.freeze([]),
  resetReason: null,
});

/**
 * An answered exchange as the thread holds it.
 *
 * @param {string} question the question the reader asked (the Ready question's text, or the typed one)
 * @param {object} answer a normalised, answerable answer ({@link normaliseAnswer})
 * @returns {{question: string, summary: string, picks: Array<{locationId: number, windowId: string}>,
 *          events: Array<{type: string, date: ?string}>, generatedAt: ?string, nightVersion: ?string,
 *          ready: boolean, answerId: number}} {@code nightVersion} is the opaque night-forecast version
 *          the server stamped on an answer that named a night (`docs/engineering/ask-night-plan.md`
 *          §2.2), null for every other answer; it is echoed back exactly as {@code generatedAt} is
 */
export function exchangeOf(question, answer) {
  return {
    question,
    summary: answer.summary,
    picks: answer.picks
      .filter((p) => p && p.locationId != null && p.windowId != null)
      .map((p) => ({ locationId: p.locationId, windowId: p.windowId })),
    events: answer.events
      .filter((e) => e && typeof e.type === 'string')
      .map((e) => ({ type: e.type, date: e.date ?? null })),
    generatedAt: answer.generatedAt ?? null,
    nightVersion: answer.nightVersion ?? null,
    ready: answer.kind === KIND.READY,
    answerId: answer.id,
  };
}

/**
 * What the server refuses in an earlier answer's summary: control, format and combining characters and
 * emoji (`AskQuestionSanitiser.sanitiseThreadSummary` answers 400 INVALID, and the validator's own
 * {@code clean} does not strip them, so one the model wrote would fail the NEXT question). {@code ★},
 * {@code —}, {@code …}, quotes, letters, digits and punctuation are none of these.
 */
const REFUSED_IN_SUMMARY = /[\p{Extended_Pictographic}\p{Emoji_Presentation}\p{Regional_Indicator}\p{Cc}\p{Cf}\p{M}]/gu;

/**
 * The star a rating is written with, kept whatever the runtime's Unicode tables say. Engines disagree
 * on whether U+2605 is Extended_Pictographic (Node 22.22 with ICU 77 says yes; CI's Node evidently does
 * not), so the class above stripped the star from "4★" on one engine and kept it on another. The server refuses
 * neither (`AskQuestionSanitiser.refusedInProse` tests Extended_Pictographic only from U+1F000).
 */
const KEPT_IN_SUMMARY = new Set(['\u2605']);

/**
 * A summary as the wire takes it: NFC (as the server normalises, so a decomposed "é" is one letter and
 * not a letter plus a refused mark), whitespace collapsed, the refused characters removed, then held to
 * {@link THREAD_SUMMARY_MAX_CODE_POINTS} code points — counted AFTER the stripping, so the clip never
 * spends its budget on characters that are not sent. A plain summary comes out byte-identical.
 *
 * @param {string} summary
 * @returns {string}
 */
function wireSummary(summary) {
  const plain = summary.normalize('NFC').replace(/\s+/g, ' ').replace(REFUSED_IN_SUMMARY, (ch) => (KEPT_IN_SUMMARY.has(ch) ? ch : '')).replace(/ {2,}/g, ' ').trim();
  return Array.from(plain).slice(0, THREAD_SUMMARY_MAX_CODE_POINTS).join('');
}

/**
 * The thread as {@code POST /api/ask} takes it: the exchanges' wire fields only (never the client's own
 * {@code answerId}), at most {@link THREAD_MAX_EXCHANGES} of them (the newest), each summary cleaned of what the
 * server refuses and held to its code-point cap ({@link wireSummary}).
 *
 * @param {Array<object>} thread
 * @returns {Array<object>} empty when there is no thread
 */
export function threadForWire(thread) {
  return thread.slice(-THREAD_MAX_EXCHANGES).map((x) => ({
    question: x.question,
    summary: wireSummary(x.summary),
    picks: x.picks,
    events: x.events,
    generatedAt: x.generatedAt,
    // Only an exchange that named a night carries one, so a thread with none is byte for byte what it was.
    ...(typeof x.nightVersion === 'string' && x.nightVersion !== '' ? { nightVersion: x.nightVersion } : null),
    ready: x.ready,
  }));
}

/**
 * The exchanges drawn ABOVE the live turn: the thread without the answer that is on screen (which is
 * the thread's last exchange, and is drawn in full by the answer itself).
 *
 * @param {Array<object>} thread
 * @param {?{id: number}} answer the live answer, or null
 * @returns {Array<object>}
 */
export function selectHistory(thread, answer) {
  if (thread.length === 0) return thread;
  const last = thread[thread.length - 1];
  return answer && last.answerId === answer.id ? thread.slice(0, -1) : thread;
}

/** The conversation as a refused question puts it back: itself, with nothing to restore to. */
function settledOf(conv) {
  return conv.phase === 'busy' ? conv.settled : { ...conv, settled: null };
}

/** {@code ANSWERED}: the busy conversation with its answer. */
function answered(conv, answer) {
  if (conv.phase !== 'busy') return conv;
  return {
    ...INITIAL_CONVERSATION,
    phase: answer.kind === KIND.CANT ? 'cant' : 'answer',
    kind: answer.kind,
    question: conv.question,
    answer,
    asked: conv.asked,
    // An answerable answer is an exchange; a can't-answer is not (the thread is what the reader was
    // told, not what they typed — plan §4 #5).
    thread: answer.answerable
      ? [...conv.thread, exchangeOf(conv.question, answer)].slice(-THREAD_MAX_EXCHANGES)
      : conv.thread,
    // Every question that got a reply, a can't-answer included, so no button offers it again. Client only.
    askedQuestions: [...conv.askedQuestions, conv.question],
    resetReason: conv.resetReason,
  };
}

/** {@code THREAD_RESET}: the busy conversation's thread emptied, with why. */
function threadReset(conv, reason) {
  if (conv.phase !== 'busy') return conv;
  // The question went out as "follow-up · N so far"; its answer is the first of a new thread.
  const asked = conv.asked ? { ...conv.asked } : conv.asked;
  if (asked) delete asked.followUp;
  return {
    ...conv,
    thread: INITIAL_CONVERSATION.thread,
    // The fresh answer's own question is added when it lands.
    askedQuestions: INITIAL_CONVERSATION.askedQuestions,
    resetReason: reason ?? 'forecast updated',
    asked,
  };
}

/** {@code REFUSED}: the earlier conversation put back. */
function refused(conv, inputError) {
  if (conv.phase !== 'busy') return conv;
  const back = conv.settled ?? INITIAL_CONVERSATION;
  return {
    ...back,
    thread: conv.thread,
    askedQuestions: conv.askedQuestions,
    settled: null,
    restored: true,
    inputError: inputError ?? back.inputError,
  };
}

/** {@code PICK_SELECTED}: a pick chosen, or (rank null) none. */
function pickSelected(conv, action) {
  if (action.rank === null) return { ...conv, selectedPick: null };
  // Choosing a pick leaves the plan view for the answer: the pick list is where a choice is made
  // (a chip on the map is one too), and the reader who tapped another spot wants to see it in the
  // list, not a plan for the one they were on. The answer is put BACK, not delivered.
  // `callout` rides the choice, atomic with its nonce (docs/engineering/phone-pick-callout-plan.md §3
  // P1): a chip on the phone asks for the pick's callout, a card never does, so a later card choice
  // can never inherit an earlier chip's intent and a deferred choice keeps its own.
  return {
    ...conv,
    selectedPick: action.rank,
    selectionNonce: action.nonce,
    selectionCallout: action.callout === true,
    ...(conv.planPick !== null ? { planPick: null, restored: true } : null),
  };
}

/**
 * The next conversation.
 *
 * @param {object} conv the conversation (see {@link INITIAL_CONVERSATION})
 * @param {{type: string}} action one of {@link ACTION}
 * @returns {object} the next conversation; {@code conv} itself when the action changes nothing
 */
export function reduce(conv, action) {
  switch (action.type) {
    case ACTION.ASK_SENT:
      return {
        ...INITIAL_CONVERSATION,
        phase: 'busy',
        kind: KIND.OWN,
        question: action.question,
        asked: action.asked,
        settled: settledOf(conv),
        thread: conv.thread,
        askedQuestions: conv.askedQuestions,
      };
    case ACTION.READY_OPENED:
      return {
        ...INITIAL_CONVERSATION,
        phase: 'busy',
        kind: KIND.READY,
        question: action.question,
        asked: action.asked,
        busyRunLabel: action.runLabel,
        settled: settledOf(conv),
        thread: conv.thread,
        askedQuestions: conv.askedQuestions,
      };
    case ACTION.ANSWERED:
      return answered(conv, action.answer);
    case ACTION.THREAD_RESET:
      return threadReset(conv, action.reason);
    case ACTION.FAILED:
      if (conv.phase !== 'busy') return conv;
      return {
        ...INITIAL_CONVERSATION,
        phase: 'error',
        kind: KIND.OWN,
        question: conv.question,
        asked: conv.asked,
        error: action.error,
        thread: conv.thread,
        askedQuestions: conv.askedQuestions,
      };
    case ACTION.REFUSED:
      return refused(conv, action.inputError);
    case ACTION.CLEARED:
      return INITIAL_CONVERSATION;
    case ACTION.PICK_SELECTED:
      return pickSelected(conv, action);
    case ACTION.PLAN_OPENED:
      // The pick is chosen as well as planned: the map follows it and the Plan card is highlighted.
      if (!conv.answer || conv.phase !== 'answer') return conv;
      return {
        ...conv,
        planPick: action.rank,
        selectedPick: action.rank,
        selectionNonce: action.nonce,
        selectionCallout: false,
      };
    case ACTION.PLAN_LEFT:
      // The answer is put BACK, not delivered: it goes outside the live region (`restored`), or a
      // screen reader would read the whole of it again around the focus that lands on the card.
      if (conv.planPick === null) return conv;
      return { ...conv, planPick: null, restored: true };
    default:
      return conv;
  }
}

/**
 * What the conversation shows, given the cards its picks join to in the briefing the reader is
 * looking at: a selection or a plan only means something while its card does.
 *
 * @param {object} conv the conversation
 * @param {Array<{rank: number}>} pickCards the answer's picks joined to the briefing
 * @returns {{phase: string, planPick: ?number, selectedPick: ?number}} {@code phase} is the stored
 *          phase, or {@code 'plan'} while an answer's plan view has its card
 */
export function selectView(conv, pickCards) {
  const has = (rank) => pickCards.some((card) => card.rank === rank);
  const planLive = conv.phase === 'answer' && conv.planPick !== null && has(conv.planPick);
  return {
    phase: planLive ? 'plan' : conv.phase,
    planPick: planLive ? conv.planPick : null,
    selectedPick: has(conv.selectedPick) ? conv.selectedPick : null,
  };
}

/** A served string that is not empty, else null: the run label and the night version. */
function nonEmptyOrNull(value) {
  return typeof value === 'string' && value !== '' ? value : null;
}

/** A served list, or an empty one for anything that is not a list. */
function listOf(value) {
  return Array.isArray(value) ? value : [];
}

/** A served whole number, or null. */
function countOf(value) {
  return Number.isInteger(value) ? value : null;
}

/** A served phrase exactly as sent, or null when it is not a string or is blank. */
function phraseOrNull(value) {
  return typeof value === 'string' && value.trim() !== '' ? value : null;
}

/** The answer's kind: a Ready source is Ready, a typed body is Can't, Ready or the reader's own. */
function answerKind(body, ready) {
  if (ready) return KIND.READY;
  if (body.kind === KIND.CANT || body.answerable === false) return KIND.CANT;
  return body.kind === KIND.READY ? KIND.READY : KIND.OWN;
}

/**
 * The Met Office warnings a typed answer mentions, as the server attached them (weather-warnings-plan.md §14, W6),
 * or null for none. Read as the served warning shape the shared chip draws ({@code warningId}, {@code level},
 * {@code weatherTypes}, {@code updated}); a malformed item is dropped and an answer with none left carries none.
 * Nothing here is derived: the level, types, headline and times are the Met Office's words, and the attribution and
 * link the server's, with the configured defaults only for a body that lacks them.
 *
 * @param {*} body the answer body's {@code warnings}
 * @returns {?{stale: boolean, attribution: string, url: string, checkedAt: ?string, items: object[]}}
 */
export function normaliseWarnings(body) {
  if (body === null || typeof body !== 'object' || !Array.isArray(body.items)) return null;
  const items = body.items
    .filter((w) => w !== null && typeof w === 'object' && typeof w.id === 'string' && typeof w.level === 'string')
    .map((w) => ({
      warningId: w.id,
      warningVersion: w.version ?? null,
      level: w.level,
      weatherTypes: Array.isArray(w.weatherTypes) ? w.weatherTypes : [],
      validFrom: w.validFrom ?? null,
      validTo: w.validTo ?? null,
      headline: typeof w.headline === 'string' && w.headline.trim() !== '' ? w.headline : null,
      updated: w.updated === true,
      // The warning's own credit line and issue instants, where the server sends them (its year in the credit).
      attribution: typeof w.attribution === 'string' ? w.attribution : null,
      issuedAt: w.issuedAt ?? null,
    }));
  if (items.length === 0) return null;
  return {
    stale: body.stale === true,
    attribution: typeof body.attribution === 'string' && body.attribution !== ''
      ? body.attribution : defaultAttribution(),
    url: typeof body.url === 'string' && body.url !== '' ? body.url : DEFAULT_MET_OFFICE_URL,
    // When the server last read the Met Office feed for these facts: orders them against the polled list.
    checkedAt: typeof body.checkedAt === 'string' && body.checkedAt !== '' ? body.checkedAt : null,
    items,
  };
}

/**
 * A server answer as the conversation holds it, or null for a body that is not one.
 *
 * <p>One normaliser for the two sources, which differ in four things only, all carried by
 * {@code meta}: a Ready answer is always a Ready, answerable one (a typed body says which it is), has
 * nothing "missing", was free and carries no allowance, and takes its run label and {@code generatedAt}
 * from the Ready question it sits in rather than from its own body.
 *
 * @param {?object} body a typed response's 200 body, or a Ready question's {@code answer}
 * @param {object} meta
 * @param {number} meta.id the answer's number (see {@code AskContextValue.answer.id})
 * @param {boolean} [meta.ready] the body is a Ready list entry's answer
 * @param {?string} [meta.runLabel] with {@code ready}: the question's run label
 * @param {?string} [meta.generatedAt] with {@code ready}: the question's {@code generatedAt}
 * @param {?string} [meta.nightVersion] with {@code ready}: the night-forecast version the Ready answer was
 *        written from (a typed body carries its own)
 * @returns {?object}
 */
export function normaliseAnswer(body, meta) {
  if (body === null || typeof body !== 'object' || typeof body.summary !== 'string') return null;
  const { id, ready = false } = meta;
  const kind = answerKind(body, ready);
  return {
    id,
    answerable: kind !== KIND.CANT,
    kind,
    summary: body.summary,
    picks: listOf(body.picks),
    events: listOf(body.events),
    // Typed answers only: a Ready answer is shared with every reader and never mentions a warning.
    warnings: ready ? null : normaliseWarnings(body.warnings),
    missing: ready ? null : phraseOrNull(body.missing),
    try: listOf(body.try),
    runLabel: nonEmptyOrNull(ready ? meta.runLabel : body.runLabel),
    generatedAt: (ready ? meta.generatedAt : body.generatedAt) ?? null,
    // Set only on an answer that named a night; opaque, echoed on its exchange (`exchangeOf`).
    nightVersion: nonEmptyOrNull(ready ? meta.nightVersion : body.nightVersion),
    charged: !ready && body.charged === true,
    allowanceLeft: ready ? null : countOf(body.allowanceLeft),
    allowanceLimit: ready ? null : countOf(body.allowanceLimit),
  };
}

/**
 * What the reader is told for a failure that is not a refusal.
 *
 * @param {?{status: ?number, code: ?string, error: ?string}} err an {@code AskApiError}'s fields
 * @returns {{status: ?number, code: ?string, message: string}}
 */
export function errorFor(err) {
  const status = err?.status ?? null;
  const code = err?.code ?? null;
  if (status == null) {
    // No response: the request may or may not have reached the server, so "no question used" is not
    // ours to say — the allowance line, refetched, is the evidence.
    return { status, code, message: 'Couldn’t reach PhotoCast. Check your connection and try again.' };
  }
  if (code === 'ENGINE_FAILED') {
    return { status, code, message: err.error ?? 'Couldn’t answer just now. No question used.' };
  }
  return { status, code, message: err?.error ?? 'Couldn’t answer just now.' };
}
