import {
  useCallback, useEffect, useRef, useState,
} from 'react';
import { ask as postAsk, markReadyOpened } from '../api/askApi.js';
import { ACTION, errorFor, normaliseAnswer, threadForWire } from '../utils/askConversation.js';
import { ukDateStr } from '../utils/mapDates.js';
import { getRewindTo } from '../utils/rewind.js';

/** How long a Ready answer's busy line is held (design State 2: 400 ms). Nothing is fetched for it. */
export const READY_OPEN_MS = 400;

/**
 * The refusals that mean "no typed question today", remembered for the UK day they came on: the
 * allowance is used up, or the never-refunded engine ceiling is reached. {@code GET
 * /api/user/settings/ask} reports the first (as {@code left: 0}) but NOT the second. A third
 * refusal, {@code TYPED_UNAVAILABLE}, is deliberately not remembered: it is transient (a briefing
 * rebuild, an accounting latch) and the settings read reports it live.
 */
const DAY_LONG_CODES = new Set(['ALLOWANCE_EXHAUSTED', 'DAILY_LIMIT']);

/** Every refusal shown as a sentence with the conversation put back, with its fallback sentence. */
const REFUSAL_SENTENCE = {
  INVALID: 'The question could not be used.',
  RATE_LIMITED: 'Slow down a moment.',
  ALLOWANCE_EXHAUSTED: 'You’ve used today’s questions. Ready questions are still available.',
  DAILY_LIMIT: 'That’s the most questions we can take from you today. Ready questions are still available.',
  TYPED_UNAVAILABLE: 'Typed questions are unavailable right now. Ready questions are still available.',
  NOT_ENTITLED: 'Ask PhotoCast is part of Pro.',
};

/** The two refusals that cannot have moved the allowance, so need no re-read. */
const NOTHING_MOVED = new Set(['INVALID', 'RATE_LIMITED']);

/**
 * Tells the server a Ready answer was opened, for the owner's press counts. Not awaited and a failure is
 * dropped, so it never changes what the reader sees; never under an admin's Rewind, which writes nothing.
 */
function countOpen(id) {
  if (typeof id !== 'string' || getRewindTo() != null) return;
  markReadyOpened(id).catch(() => {});
}

/**
 * The context a question is stored with: the one it was asked in, saying how many exchanges came before
 * it ({@code followUp}, absent for a first question so its {@code asked} is unchanged).
 */
function askedWith(askedIn, followUps) {
  const asked = { ...askedIn };
  delete asked.followUp;
  if (followUps > 0) asked.followUp = followUps;
  return asked;
}

/**
 * The POST body. The session so far rides with the question; a first question carries no {@code thread}
 * field at all, so its body is what it was before the thread existed.
 */
function wireBody(text, asked, thread) {
  const body = { question: text, regionIds: asked.regionIds, view: asked.view };
  if (asked.windowId) body.windowId = asked.windowId;
  if (thread.length > 0) body.thread = threadForWire(thread);
  return body;
}

/** A 200 body for the newest question: the answer lands, or the body was not one. */
function settleAnswer(data, {
  answerSeqRef, dispatch, refetchAllowance, applyServed,
}) {
  const answer = normaliseAnswer(data, { id: answerSeqRef.current + 1 });
  if (!answer) {
    dispatch({ type: ACTION.FAILED, error: errorFor({ status: 200, code: null, error: null }) });
    refetchAllowance();
    return 'failed';
  }
  answerSeqRef.current += 1;
  // The server ended the thread (the forecast moved): the new answer is the first of a fresh one.
  if (data.threadReset === true) {
    dispatch({ type: ACTION.THREAD_RESET, reason: data.threadResetReason });
  }
  dispatch({ type: ACTION.ANSWERED, answer });
  if (answer.allowanceLeft !== null && answer.allowanceLimit !== null) {
    applyServed({ left: answer.allowanceLeft, limit: answer.allowanceLimit });
  } else {
    refetchAllowance();
  }
  return 'answered';
}

/** A failure for the newest question: Ask switched off, a refusal, or an error. */
function settleFailure(err, {
  dispatch, refetchAllowance, setServerOff, setBlocked,
}) {
  const code = err?.code ?? null;
  if (err?.status === 404 && code === null) {
    // Ask is switched off on the server: every surface hides, the conversation is put back.
    setServerOff(true);
    dispatch({ type: ACTION.REFUSED, inputError: null });
    return 'refused';
  }
  if (code !== null && Object.hasOwn(REFUSAL_SENTENCE, code)) {
    if (DAY_LONG_CODES.has(code)) setBlocked({ date: ukDateStr() });
    if (!NOTHING_MOVED.has(code)) refetchAllowance();
    dispatch({ type: ACTION.REFUSED, inputError: err.error ?? REFUSAL_SENTENCE[code] });
    return 'refused';
  }
  dispatch({ type: ACTION.FAILED, error: errorFor(err) });
  refetchAllowance();
  return 'failed';
}

/**
 * The three things that put a question on screen or take it off — {@code send} (the one async seam),
 * {@code openReady} (a tap on a Ready question) and {@code clear} — with the sequence number, the answer
 * numbers and the Ready timer they share. It also holds what the server has refused.
 *
 * <p>{@code send} sends a question with the context it is ASKED in. That context is stored on the
 * conversation — the chips above the answer say what was sent, whatever tab the reader is on later — and
 * "Try again" sends it again unchanged, which is why this is separate from {@code askTyped}: a retry
 * must not read the surface's context of the moment, nor the chip the reader has since removed.
 *
 * <p>What each outcome does to the allowance, which is the server's:
 * <ul>
 *   <li>an answer carrying {@code allowanceLeft} and {@code allowanceLimit} applies them and reads
 *       nothing;</li>
 *   <li>everything else re-reads it — an answer without the figures, a body that is not an answer,
 *       a lost connection (the request may have been used), a failed engine, the refusals that can
 *       have moved it, and a response that arrives after a newer ask or a clear (a charged question
 *       was still used, and its own figure is not applied: a newer answer may already have moved it
 *       on). An error body carries no allowance, which is why none of these can apply one;</li>
 *   <li>{@code INVALID}, {@code RATE_LIMITED} and a 404 (Ask switched off) read nothing.</li>
 * </ul>
 *
 * @param {object} deps
 * @param {function(object): void} deps.dispatch the conversation reducer's
 * @param {Array<object>} deps.thread the session's exchanges, carried by the next question
 * @param {boolean} deps.isPro PRO_USER or ADMIN
 * @param {function(): void} deps.refetchAllowance re-reads the allowance
 * @param {function({left: number, limit: number}): void} deps.applyServed takes a POST answer's figures
 * @returns {{send: function, openReady: function, clear: function(): void, serverOff: boolean,
 *   blocked: ?{date: string}}} {@code send(text, askedIn)} resolves
 *   {@code 'answered'|'refused'|'failed'|'superseded'}, or {@code 'duplicate'} (nothing sent) for the
 *   question already out
 */
export default function useAskSend({
  dispatch, thread, isPro, refetchAllowance, applyServed,
}) {
  const [blocked, setBlocked] = useState(null);
  const [serverOff, setServerOff] = useState(false);
  /** Bumped by every ask, Ready tap and clear; a response that finds it moved is stale. */
  const sequenceRef = useRef(0);
  /** Numbers the answers that land; see {@code AskContextValue.answer.id}. */
  const answerSeqRef = useRef(0);
  const openTimerRef = useRef(null);
  /** The newest question still out: its sequence number and its body. */
  const outRef = useRef(null);
  // A Ready answer still opening must not land on an unmounted provider; a response still out needs
  // no such guard — React ignores an update to a tree that is gone.
  useEffect(() => () => clearTimeout(openTimerRef.current), []);

  const send = useCallback(async (text, askedIn) => {
    const asked = askedWith(askedIn, thread.length);
    const body = wireBody(text, asked, thread);
    // Two presses before the busy state is drawn: the same question would be sent, and paid for, twice. A
    // different question still overtakes the one out, and a clear or a Ready tap lets the same one go again.
    const wire = JSON.stringify(body);
    const out = outRef.current;
    if (out && out.sequence === sequenceRef.current && out.wire === wire) return 'duplicate';
    sequenceRef.current += 1;
    const mine = sequenceRef.current;
    outRef.current = { sequence: mine, wire };
    clearTimeout(openTimerRef.current);
    dispatch({ type: ACTION.ASK_SENT, question: text, asked });

    try {
      const data = await postAsk(body);
      if (mine !== sequenceRef.current) {
        refetchAllowance();
        return 'superseded';
      }
      return settleAnswer(data, {
        answerSeqRef, dispatch, refetchAllowance, applyServed,
      });
    } catch (err) {
      if (mine !== sequenceRef.current) {
        refetchAllowance();
        return 'superseded';
      }
      return settleFailure(err, {
        dispatch, refetchAllowance, setServerOff, setBlocked,
      });
    } finally {
      if (outRef.current?.sequence === mine) outRef.current = null;
    }
  }, [applyServed, refetchAllowance, thread, dispatch]);

  const openReady = useCallback((readyQuestion, context = {}) => {
    if (!isPro) return;
    const answer = normaliseAnswer(readyQuestion?.answer, {
      id: answerSeqRef.current + 1,
      ready: true,
      runLabel: readyQuestion?.runLabel,
      generatedAt: readyQuestion?.generatedAt,
      // A Ready night answer names the night forecast it was written from, on the question or on its answer.
      nightVersion: readyQuestion?.nightVersion ?? readyQuestion?.answer?.nightVersion,
    });
    if (!answer) return;
    // A Ready answer was built once, for a scope, from no window: nothing is "sent", so the context
    // it names is the scope's alone — a window chip over it would claim the answer is about that
    // window.
    const asked = {
      view: context.view ?? null,
      viewLabel: context.viewLabel ?? null,
      regionIds: context.regionIds ?? [],
      windowId: null,
      windowLabel: null,
    };
    answerSeqRef.current += 1;
    // Bumping the sequence strands a typed question still out; clearing the timer strands a Ready
    // answer still opening. Both are needed — they guard different requests.
    sequenceRef.current += 1;
    clearTimeout(openTimerRef.current);
    const question = typeof readyQuestion.text === 'string' ? readyQuestion.text : '';
    dispatch({
      type: ACTION.READY_OPENED, question, asked, runLabel: answer.runLabel,
    });
    openTimerRef.current = setTimeout(() => {
      dispatch({ type: ACTION.ANSWERED, answer });
      countOpen(readyQuestion.id);
    }, READY_OPEN_MS);
  }, [isPro, dispatch]);

  const clear = useCallback(() => {
    sequenceRef.current += 1;
    clearTimeout(openTimerRef.current);
    dispatch({ type: ACTION.CLEARED });
  }, [dispatch]);

  return {
    send, openReady, clear, serverOff, blocked,
  };
}
