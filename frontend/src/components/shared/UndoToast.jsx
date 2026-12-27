import React, { useLayoutEffect, useRef } from 'react';
import { createPortal, flushSync } from 'react-dom';
import PropTypes from 'prop-types';
import { useIsMobile } from '../../hooks/useIsMobile.js';
import { focusMain, resolveReturnTo } from '../../utils/focusReturn.js';
import CloseButton from '../shared/CloseButton.jsx';

/** The open place card a phone's toast must not cover, unless a dialog is over it. */
const placeCard = () => (document.querySelector('[aria-modal="true"]') ? null
  : [...document.querySelectorAll('[data-testid="map-callout"]')].find((card) => !card.closest('[hidden], [inert]')) ?? null);

/**
 * On a phone, lifts the toast above the open place card, whose foot holds the buttons the reader is using (and, after a
 * failed save, the one to try again). Kept on screen when the card is nearly the whole height.
 *
 * @param {{current: ?HTMLElement}} boxRef the toast
 * @param {?number} toastId the toast showing, null off a phone or with none
 */
function useAbovePlaceCard(boxRef, toastId) {
  useLayoutEffect(() => {
    const box = boxRef.current;
    const card = toastId == null ? null : placeCard();
    if (!card) return undefined;
    const place = () => {
      const { top, height } = card.getBoundingClientRect();
      if (height === 0) box.style.removeProperty('--wf-toast-bottom');
      else {
        const lift = Math.min(window.innerHeight - top + 8, window.innerHeight - box.offsetHeight - 8);
        box.style.setProperty('--wf-toast-bottom', `${Math.round(lift)}px`);
      }
    };
    place();
    const watch = typeof ResizeObserver === 'function' ? new ResizeObserver(place) : null;
    watch?.observe(card);
    return () => {
      watch?.disconnect();
      box.style.removeProperty('--wf-toast-bottom');
    };
  }, [boxRef, toastId]);
}

/**
 * A one-line toast with an Undo action (find-and-favourites-plan.md F4): "Bookmarked Steel Rigg." and a
 * button that takes it back. The app's only toast with an action, so it carries the accessibility rules a timed
 * action needs:
 * <ul>
 *   <li>the text is in an always-mounted {@code role="status"} region, and the buttons are OUTSIDE it, so a screen
 *       reader announces the sentence and never "Undo, button" as part of a changing live region;</li>
 *   <li>it never goes in under ten seconds, and the timer holds while the pointer or focus is on it
 *       ({@code useUndoToast}, WCAG 2.2.1);</li>
 *   <li>it is portalled to {@code <body>} above every dialog, so a sheet cannot hide the one control that undoes
 *       what the reader just did; and it takes no Escape (Escape belongs to the layer under it);</li>
 *   <li>pressing Undo or the close button hands focus back to what the reader had pressed, when it is still there. The
 *       target may be a function ({@code utils/focusReturn.js}), resolved at that moment, for a control that moves.</li>
 * </ul>
 *
 * <p><b>Width on a phone.</b> It is centred with {@code left: 50%}, so an auto width shrinks to fit the RIGHT HALF of
 * the screen only and a short sentence wraps. {@code w-max} sizes it to its sentence instead, still capped at the
 * viewport less 2rem; the buttons never shrink, so a long name wraps in the sentence. Desktop and tablet are unchanged.
 *
 * <p><b>Height on a phone.</b> With a place card open it sits above the card; otherwise on the line just above the Ask bar ({@code .wf-ask-bar}: 10px + the safe area
 * + 48px, then an 8px gap), so it no longer covers the bar, and it has more room over a browser's bottom toolbar.
 * Why a real iPhone's Safari toolbar covered it at the old height has not been established.
 *
 * @param {object} props
 * @param {?{id: number, message: string, onUndo: ?function, returnTo: ?(Element|function)}} props.toast what to show, or null
 * @param {function(): void} props.onDismiss closes it
 * @param {function(): void} props.onPause the pointer or focus is on it
 * @param {function(): void} props.onResume the pointer and focus have left it
 */
export default function UndoToast({ toast, onDismiss, onPause, onResume }) {
  const isMobile = useIsMobile();
  const boxRef = useRef(null);
  useAbovePlaceCard(boxRef, isMobile ? toast?.id ?? null : null);
  // Hover and focus are tracked separately: the timer runs again only when BOTH are out of the toast.
  const inside = useRef({ hover: false, focus: false });
  const sync = (part, value) => {
    inside.current[part] = value;
    if (inside.current.hover || inside.current.focus) onPause();
    else onResume();
  };
  const onBlur = (event) => {
    // Focus moving between the toast's own buttons is not leaving it.
    if (!event.currentTarget.contains(event.relatedTarget)) sync('focus', false);
  };
  const closeAndReturn = (action) => {
    const target = toast?.returnTo;
    // Flushed, so the target is resolved on the settled page: the undone change may have moved the control the reader
    // pressed (a watched card changing lists), and a lazy target finds it where it is now, never where it was.
    flushSync(() => {
      action?.();
      onDismiss();
    });
    // The buttons unmount with the toast, which would drop focus to <body>: back to what the reader pressed, else the
    // page's <main>.
    const back = resolveReturnTo(target);
    if (back) back.focus({ preventScroll: true });
    else focusMain();
  };

  return createPortal(
    // The wrapper only listens, so the pause is the same for a mouse and a keyboard reader.
    <div
      ref={boxRef}
      className={`fixed left-1/2 z-[10001] flex max-w-[calc(100vw-2rem)] -translate-x-1/2 items-center gap-3 rounded-lg border border-line bg-chip px-4 py-2 text-sm text-ink shadow-lg ${
        isMobile ? 'w-max bottom-[var(--wf-toast-bottom,calc(10px+var(--safe-b)+48px+8px))]' : 'bottom-6'
      } ${toast ? '' : 'pointer-events-none opacity-0'}`}
      data-testid={toast ? 'undo-toast' : 'undo-toast-idle'}
      onMouseEnter={() => sync('hover', true)}
      onMouseLeave={() => sync('hover', false)}
      onFocus={() => sync('focus', true)}
      onBlur={onBlur}
    >
      <p role="status" className="m-0" data-testid="undo-toast-status">{toast?.message ?? ''}</p>
      {toast?.onUndo && (
        <button
          type="button"
          className="shrink-0 whitespace-nowrap rounded-md border border-edge bg-transparent px-3 py-1 text-xs text-ink hover:bg-surface focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus font-semibold"
          data-testid="undo-toast-undo"
          onClick={() => closeAndReturn(toast.onUndo)}
        >
          Undo
        </button>
      )}
      {toast && (
        <CloseButton size="s" label="Dismiss notice" testId="undo-toast-dismiss" onClick={() => closeAndReturn(null)} />
      )}
    </div>,
    document.body,
  );
}

UndoToast.propTypes = {
  toast: PropTypes.shape({
    id: PropTypes.number.isRequired,
    message: PropTypes.string.isRequired,
    onUndo: PropTypes.func,
    returnTo: PropTypes.oneOfType([PropTypes.object, PropTypes.func]),
  }),
  onDismiss: PropTypes.func.isRequired,
  onPause: PropTypes.func.isRequired,
  onResume: PropTypes.func.isRequired,
};
