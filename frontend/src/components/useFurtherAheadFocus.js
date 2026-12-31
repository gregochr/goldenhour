import {
  useCallback, useEffect, useLayoutEffect, useRef, useState,
} from 'react';
import { nextRowAfterUnlisted } from './furtherAheadModel.js';

/** How long a Stop watching keeps its owed focus while the removal settles. */
const FOCUS_INTENT_MS = 1500;

/** The first element carrying {@code attribute} with exactly {@code value}. */
function findByAttribute(attribute, value) {
  return [...document.querySelectorAll(`[${attribute}]`)]
    .find((node) => node.getAttribute(attribute) === value);
}

/**
 * The Watch control changed this entry's dates, which can take the row holding focus off the page (unwatching a row
 * the chip filter only showed because it was watched): only if focus has actually fallen to <body> does it go to the
 * heading.
 */
function settleWatchedEntryFocus(focusIntent, headingRef) {
  const intent = focusIntent.current;
  if (!document.querySelector(`[data-entry-id="${intent.watchedEntryId}"]`)) {
    focusIntent.current = null;
    if (!document.activeElement || document.activeElement === document.body) headingRef.current?.focus();
  }
}

/** Where focus goes once the stopped row is gone: the next row's control, else the section heading. */
function settleStoppedFocus(focusIntent, headingRef) {
  const intent = focusIntent.current;
  // Only once the removed row is really gone, so the press is never answered a render early.
  if (!findByAttribute('data-watch-key', intent.stoppedKey)) {
    focusIntent.current = null;
    let target = null;
    if (intent.next?.kind === 'unlisted') {
      target = findByAttribute('data-watch-key', intent.next.id)?.querySelector('[data-testid="watching-unlisted-stop"]');
    } else if (intent.next?.kind === 'entry') {
      target = findByAttribute('data-entry-id', intent.next.id)?.querySelector('[data-testid="coming-up-row"]');
    }
    (target ?? headingRef.current)?.focus();
  }
}

/** A focused chip that is no longer drawn hands focus to All (never to <body>). */
function settleChipFocus(focusedChip, allChipRef, visibleChips) {
  const chip = focusedChip.current;
  if (chip && chip !== 'all' && !visibleChips.some((each) => each.id === chip)) {
    focusedChip.current = null;
    if (!document.activeElement || document.activeElement === document.body) allChipRef.current?.focus();
  }
}

/**
 * The heading is the section's focus target, and what the NEW badge's bootstrap watches for (D6): every time it
 * reaches the viewport the shell is told, and the shell's own guard decides whether that is the one write. A browser
 * that cannot observe never tells it (the bootstrap is a write, so it does not fail open).
 */
function useHeadingObserver(headingRef, onHeadingSeen) {
  const [headingNode, setHeadingNodeState] = useState(null);
  const setHeadingNode = useCallback((node) => {
    headingRef.current = node;
    setHeadingNodeState(node);
  }, [headingRef]);
  useEffect(() => {
    if (!headingNode || !onHeadingSeen || typeof IntersectionObserver === 'undefined') return undefined;
    const observer = new IntersectionObserver((observed) => {
      if (observed.some((item) => item.isIntersecting)) onHeadingSeen();
    });
    observer.observe(headingNode);
    return () => observer.disconnect();
  }, [headingNode, onHeadingSeen]);
  return setHeadingNode;
}

/** The owed focus (after a Stop watching or a Watch change) and the chip that hands focus to All when it vanishes. */
function useOwedFocus(headingRef, visibleChips) {
  /** Where focus is owed once a Stop watching has removed the row the reader pressed. */
  const focusIntent = useRef(null);
  /** The chip the reader last focused, so a chip that then disappears can hand focus to All. */
  const focusedChip = useRef(null);
  const allChipRef = useRef(null);
  /** Records where focus is owed, for a few effect passes at most and FOCUS_INTENT_MS at most. */
  const oweFocus = (intent) => {
    focusIntent.current = intent;
    setTimeout(() => { if (focusIntent.current === intent) focusIntent.current = null; }, FOCUS_INTENT_MS);
  };
  useLayoutEffect(() => {
    const intent = focusIntent.current;
    if (intent?.watchedEntryId) settleWatchedEntryFocus(focusIntent, headingRef);
    else if (intent) settleStoppedFocus(focusIntent, headingRef);
    settleChipFocus(focusedChip, allChipRef, visibleChips);
  });
  const onChipFocus = (chipId) => { focusedChip.current = chipId; };
  const onChipBlur = (chipId) => { if (focusedChip.current === chipId) focusedChip.current = null; };
  return {
    allChipRef, oweFocus, onChipFocus, onChipBlur,
  };
}

/**
 * Puts focus somewhere real after a retry settles.
 *
 * <p>Pressing the button unmounts it — the whole error paragraph is replaced by the rows, or by
 * a freshly mounted copy of itself — and focus on a removed element falls to {@code <body>},
 * which drops a keyboard reader at the top of the document with no idea whether anything
 * happened. On success focus goes to the section's heading (its focus target); on a second failure it goes
 * back to the new button, which is where they were.
 */
function useRetryFocus(headingRef, status, onRetry) {
  const retryRef = useRef(null);
  const retriedRef = useRef(false);
  /** Marks the press, so the effect below knows the focus move is owed to a reader action. */
  const handleRetry = () => {
    retriedRef.current = true;
    onRetry();
  };
  useEffect(() => {
    if (!retriedRef.current || status === 'loading') return;
    retriedRef.current = false;
    (retryRef.current || headingRef.current)?.focus();
  }, [headingRef, status]);
  return { retryRef, handleRetry };
}

/**
 * Honours the "Further ahead ↓" jump: the shell asks for focus on this section's heading once its dialogs have closed.
 * Answered once per request ({@code seq}), so a re-render never answers it twice.
 */
function useFocusRequest(focusRequest, onFocusHandled) {
  /** The last focus request this pane answered, so a re-run of the effect below never answers it twice. */
  const handledFocusSeq = useRef(null);
  useEffect(() => {
    if (!focusRequest) return;
    if (handledFocusSeq.current === focusRequest.seq) return;
    handledFocusSeq.current = focusRequest.seq;
    onFocusHandled?.();
  }, [focusRequest, onFocusHandled]);
}

/**
 * Every focus move the Further ahead section owes: the heading observer, the focus owed after a Stop watching or a Watch
 * change, a retry, and the shell's focus request.
 *
 * @param {object} args
 * @param {Array<{id: string}>} args.visibleChips the chips drawn
 * @param {Array<{kind: string, id: string}>} args.rowOrder the rows as drawn
 * @param {object} args.favourites the favourites context value
 * @param {string} args.status the fetch status
 * @param {function} args.onRetry re-runs the fetch
 * @param {?function} args.onHeadingSeen called when the heading reaches the viewport
 * @param {?{seq: number}} args.focusRequest the shell's request for focus on the heading
 * @param {?function} args.onFocusHandled called once per request
 * @returns {object} the heading's ref callback, the chip hooks, the retry handler and the owed-focus recorder
 */
export default function useFurtherAheadFocus({
  visibleChips, rowOrder, favourites, status, onRetry, onHeadingSeen, focusRequest, onFocusHandled,
}) {
  const headingRef = useRef(null);
  const setHeadingNode = useHeadingObserver(headingRef, onHeadingSeen);
  const {
    allChipRef, oweFocus, onChipFocus, onChipBlur,
  } = useOwedFocus(headingRef, visibleChips);
  const { retryRef, handleRetry } = useRetryFocus(headingRef, status, onRetry);
  useFocusRequest(focusRequest, onFocusHandled);
  /** Stop watching an unlisted row: the next row takes focus, else the section heading. */
  const stopUnlisted = (row) => {
    oweFocus({ stoppedKey: row.key, next: nextRowAfterUnlisted(rowOrder, row.key) });
    void favourites.setStar('date', row.key, row.name, false);
  };
  return {
    setHeadingNode, allChipRef, onChipFocus, onChipBlur, retryRef, handleRetry, stopUnlisted, oweFocus,
  };
}
