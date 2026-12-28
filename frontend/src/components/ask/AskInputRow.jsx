import {
  useEffect, useId, useLayoutEffect, useRef, useState,
} from 'react';
import PropTypes from 'prop-types';
import { useAsk } from '../../context/AskContext.jsx';
import useAskRequestContext from '../../hooks/useAskRequestContext.js';
import { refShape } from './askShapes.js';
import { ASK_PROMPT, READY_ONLY_PLACEHOLDER } from '../../utils/askModel.js';
import { cancelAskTypeahead, takeAskTypeahead } from '../../utils/askTypeahead.js';

/** The server's own length limit (`POST /api/ask` answers 400 `INVALID` beyond it). */
const MAX_QUESTION_LENGTH = 200;

/**
 * The field's text, kept in the Ask context's `draft` while no field is mounted, and seeded once per mounting with the
 * keys typed while the lazy surface was opening
 * ({@code utils/askTypeahead.js}), with the caret put after them. Taken in an effect, not in the
 * {@code useState} initialiser: StrictMode runs an initialiser twice and the second call would find the buffer
 * already taken. A surface that mounts without focusing (the quiet dock) never started a buffer, so this
 * finds nothing and cancels nothing of anyone else's. Typed questions off: the keys are dropped.
 */
function useTypeaheadSeed(inputRef, readyOnly, draft) {
  const [text, setText] = useState(() => draft?.read() ?? '');
  // A kept draft is put back with the caret after it, as typed-ahead keys are.
  const seeded = useRef(Boolean(draft?.read()));
  useEffect(() => {
    draft?.write(text);
  }, [draft, text]);
  useEffect(() => {
    if (readyOnly) {
      cancelAskTypeahead();
      return;
    }
    const typed = takeAskTypeahead();
    if (typed !== '') {
      seeded.current = true;
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setText((current) => current + typed);
    }
    // Once per mounting: a later change of `readyOnly` is not a surface opening.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // The caret goes after the seeded text, so the reader carries on where they were.
  useLayoutEffect(() => {
    if (!seeded.current) return;
    seeded.current = false;
    const node = inputRef.current;
    node?.setSelectionRange?.(node.value.length, node.value.length);
  }, [text, inputRef]);
  return [text, setText];
}

/**
 * What the next question carries, against what the answer on screen was asked in: the window it would
 * send (null when there is none, or the reader removed it) and whether the "Next question" row is drawn.
 */
function nextQuestion(ask, requestContext) {
  const { asked } = ask;
  const nextWindowId = requestContext.windowLabel && ask.removedWindow !== requestContext.windowId
    ? requestContext.windowId
    : null;
  const showNext = ask.phase !== 'empty' && asked != null && (
    nextWindowId !== null
    || (asked.windowId ?? null) !== nextWindowId
    || (asked.viewLabel || null) !== (requestContext.viewLabel || null)
  );
  return { showNext, nextWindowId };
}

/** The "Next question" row: the view the next question is sent with, and the window the reader can remove. */
function NextQuestionRow({ viewText = undefined, windowLabel = null, onRemoveWindow }) {
  return (
    <div
      className="wf-ask-ctx wf-ask-next"
      role="group"
      aria-label="Next question"
      data-testid="ask-next-context"
    >
      <span className="wf-ask-k" aria-hidden="true">Next question</span>
      <span className="wf-ask-cx" data-testid="ask-next-view">{viewText}</span>
      {windowLabel !== null && (
        <span className="wf-ask-cx" data-testid="ask-next-window">
          {windowLabel}
          <button
            type="button"
            className="wf-ask-cx-x"
            data-testid="ask-next-window-remove"
            aria-label={`Remove ${windowLabel} from the next question`}
            onClick={onRemoveWindow}
          >
            <span aria-hidden="true">✕</span>
          </button>
        </span>
      )}
    </div>
  );
}

NextQuestionRow.propTypes = {
  viewText: PropTypes.string,
  windowLabel: PropTypes.string,
  onRemoveWindow: PropTypes.func.isRequired,
};

/**
 * The question field and its ↑ button — the sheet's input row (`Ask Everywhere.html`'s `.inrow`),
 * and the row F2's dock and F4's peek row repeat, which is why it is a component of its own.
 *
 * <p>Mounted only while its surface is open; the words not yet sent are kept in the context and come back with it.
 *
 * <p><b>Submits on Enter and on ↑, and never while an answer is being fetched</b>: a different question
 * would supersede the first and drop a charged answer, so this is the guard. (The provider refuses only the
 * same question sent twice before the busy state is drawn, answering {@code 'duplicate'}.) The field is cleared on submit and the text PUT BACK when the question was refused or
 * ignored, so a typo costs the reader nothing to correct; an answer, a failure (which has its own
 * "Try again") and a superseded question leave it empty.
 *
 * <p><b>"Disabled" is {@code readOnly} + {@code aria-disabled}, deliberately not {@code disabled}.</b>
 * {@code typedDisabled} can flip while the reader is typing (a refusal that means "none today"), and
 * a {@code disabled} control that held focus drops it to {@code <body>} — the defect this app has
 * fixed five times on the Map — after which the surface's own keys go quiet for a keyboard reader. A
 * read-only field keeps focus, takes no text, raises no keyboard on iOS and is announced as dimmed.
 * The reason ("Ready questions only today") is the placeholder AND a hidden sentence the field
 * {@code aria-describedby}, because a placeholder is not reliably announced on a read-only field.
 *
 * <p><b>16px text</b>: iOS Safari zooms the page on focusing a field set smaller (the stylesheet pins
 * it). The accessible name is the placeholder's words, so a voice-control user who says what they
 * see finds it.
 *
 * <p>The refusal sentence is NOT rendered here — {@code AskConversation} renders {@code inputError}
 * itself, in its own live region, and a second copy would be read out twice.
 *
 * <p><b>The context a question is sent with is the surface's, resolved at the moment of asking</b>
 * ({@code useAskRequestContext}): on the Map tab the region in scope and the window the pill shows
 * (the chip the reader can remove), elsewhere "all regions". The provider stores it on the answer.
 *
 * <p><b>A "Next question" row above the field whenever the answer on screen was asked in another
 * context, or the Map has a window the reader could remove.</b> The chips over an answer say what was
 * SENT and cannot be edited; the NEXT question is sent with the surface's context of the moment — and
 * choosing a pick moves the Map's window, so after one the next question would carry a window nothing on
 * screen named. The row says it, and its ✕ takes the window out of that question. It moves focus to the
 * field first (the ✕ unmounts with the chip, and focus on a node that goes falls to {@code <body>}).
 * With nothing asked yet the live chips are the conversation's own, at its top, and this row is not drawn.
 *
 * @param {object} props
 * @param {React.Ref} props.inputRef the input's node, so the surface can move focus to it
 * @param {'map'|'plan'} props.view the view the question is sent with
 * @param {string} [props.viewLabel] the surface's own chip text, for the views the Map says nothing about
 */
export default function AskInputRow({ inputRef, view, viewLabel = undefined }) {
  const ask = useAsk();
  const requestContext = useAskRequestContext(view, viewLabel);
  const reasonId = useId();
  const busy = ask.phase === 'busy';
  const readyOnly = ask.typedDisabled;
  const [text, setText] = useTypeaheadSeed(inputRef, readyOnly, ask.draft);
  const empty = text.trim() === '';
  const { showNext, nextWindowId } = nextQuestion(ask, requestContext);
  const removeNextWindow = () => {
    // The ✕ goes with the chip it sits on: focus moves to the field before it does.
    inputRef.current?.focus({ preventScroll: true });
    ask.removeContextWindow(requestContext.windowId);
  };

  const submit = async (event) => {
    event.preventDefault();
    if (readyOnly || busy) return;
    const question = text.trim();
    if (question === '') return;
    setText('');
    const outcome = await ask.askTyped(question, {
      regionIds: requestContext.regionIds,
      windowId: requestContext.windowId,
      windowLabel: requestContext.windowLabel,
      view,
      viewLabel: requestContext.viewLabel,
    });
    if (outcome === 'refused' || outcome === 'ignored') {
      // Only if the reader has not started typing something else meanwhile.
      setText((current) => (current === '' ? question : current));
    }
  };

  return (
    <>
      {showNext && (
        <NextQuestionRow
          viewText={requestContext.viewLabel ?? viewLabel}
          windowLabel={nextWindowId === null ? null : requestContext.windowLabel}
          onRemoveWindow={removeNextWindow}
        />
      )}
      <form className="wf-ask-in" data-testid="ask-input-row" onSubmit={submit}>
        <input
          ref={inputRef}
          type="text"
          className="wf-ask-in-field"
          data-testid="ask-input"
          aria-label={ASK_PROMPT.replace('…', '')}
          aria-describedby={readyOnly ? reasonId : undefined}
          placeholder={readyOnly ? READY_ONLY_PLACEHOLDER : ASK_PROMPT}
          value={readyOnly ? '' : text}
          readOnly={readyOnly}
          aria-disabled={readyOnly || undefined}
          maxLength={MAX_QUESTION_LENGTH}
          autoComplete="off"
          enterKeyHint="send"
          onChange={(event) => { if (!readyOnly) setText(event.target.value); }}
        />
        {readyOnly && <span id={reasonId} className="sr-only">{READY_ONLY_PLACEHOLDER}</span>}
        <button
          type="submit"
          className="wf-ask-in-go"
          data-testid="ask-send"
          aria-label="Send question"
          aria-disabled={readyOnly || busy || empty || undefined}
        >
          <span aria-hidden="true">↑</span>
        </button>
      </form>
    </>
  );
}

AskInputRow.propTypes = {
  inputRef: refShape.isRequired,
  view: PropTypes.oneOf(['map', 'plan']).isRequired,
  viewLabel: PropTypes.string,
};
