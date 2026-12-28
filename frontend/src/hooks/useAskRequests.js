import {
  useCallback, useEffect, useRef, useState,
} from 'react';

/**
 * What the reader can ask of the conversation — a typed question and "Try again" — with the window chip
 * they have taken out of the next one, and the clear that follows a reader who stops being PRO or ADMIN.
 *
 * @param {object} deps
 * @param {boolean} deps.isPro PRO_USER or ADMIN
 * @param {object} deps.conv the conversation (`utils/askConversation.js`)
 * @param {function(string, object): Promise<string>} deps.send {@code useAskSend}'s (which answers {@code 'duplicate'},
 *   sending nothing, for the question already out)
 * @param {function(): void} deps.clear what a lost role does: the conversation and the unsent words both go
 * @returns {{removedWindow: ?string, askTyped: function, retry: function(): Promise<void>,
 *   removeContextWindow: function(string): void, restoreContextWindow: function(): void}}
 */
export default function useAskRequests({
  isPro, conv, send, clear,
}) {
  const [removedWindow, setRemovedWindow] = useState(null);

  const askTyped = useCallback(async (question, {
    windowId, regionIds = [], view, viewLabel, windowLabel, offeredFrom,
  } = {}) => {
    const text = typeof question === 'string' ? question.trim() : '';
    if (text === '' || !isPro) return 'ignored';
    // A window whose chip the reader removed is left out; any other window is sent. A follow-up names its window in
    // its own words, so the removed chip does not apply to it.
    const sentWindow = windowId && (offeredFrom || windowId !== removedWindow) ? windowId : null;
    return send(text, {
      view,
      viewLabel: viewLabel ?? null,
      regionIds,
      windowId: sentWindow,
      windowLabel: sentWindow ? (windowLabel ?? null) : null,
      // A follow-up button's own picks (ask-follow-ups-plan.md). Kept with the question for the next follow-ups
      // and for "Try again"; never part of a request body or of the thread.
      ...(offeredFrom ? { offeredFrom } : null),
    });
  }, [isPro, removedWindow, send]);

  // Defensive (docs/engineering/ask-upsell-plan.md §3.3): nothing else clears the in-memory conversation
  // when the reader stops being PRO or ADMIN, and a locked reader with a settled answer would reach a
  // minimised line and map picks over a stale answer. The client role is fixed for the session today, so
  // this cannot fire yet; it keeps a future in-session role refresh from reaching that state.
  const wasProRef = useRef(isPro);
  useEffect(() => {
    if (wasProRef.current && !isPro) clear();
    wasProRef.current = isPro;
  }, [isPro, clear]);

  const { phase: storedPhase, question: convQuestion, asked: convAsked } = conv;
  const retry = useCallback(async () => {
    if (!isPro || storedPhase !== 'error') return;
    // The question exactly as it was asked: its own context, not the surface's of the moment.
    await send(convQuestion, convAsked);
  }, [isPro, storedPhase, convQuestion, convAsked, send]);

  const removeContextWindow = useCallback((windowId) => setRemovedWindow(windowId ?? null), []);
  const restoreContextWindow = useCallback(() => setRemovedWindow(null), []);

  return {
    removedWindow, askTyped, retry, removeContextWindow, restoreContextWindow,
  };
}
