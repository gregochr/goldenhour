import {
  useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore,
} from 'react';
import PropTypes from 'prop-types';
import AskClearAnswer from './AskClearAnswer.jsx';
import AskConversation from './AskConversation.jsx';
import AskInputRow from './AskInputRow.jsx';
import { planActionsShape, refShape } from './askShapes.js';
import useStickyViewportFill from '../../hooks/useStickyViewportFill.js';
import GuideLink from '../guide/GuideLink.jsx';
import { useAskPlaceSlot, createCoverStore } from '../../context/AskPlaceSlotContext.jsx';

import { ASK_DOCK_ID } from './askIds.js';
import CloseButton from '../shared/CloseButton.jsx';

/**
 * Keeps focus from falling to {@code <body>} when the dock stops being something focus can be in.
 *
 * <p>Two routes, both of which put focus on {@code <body>} with no event anyone could answer: the dock
 * becoming {@code inert} while it holds focus (a health poll reads DOWN while the reader is typing; a
 * dialog is opened programmatically), and the dock being released while it holds focus (the window
 * crosses 1024px, as at 200% zoom or an iPad rotating; Ask is switched off). Either way the reader's
 * next Escape and Tab start from the top of the page and the answer they were reading has gone from the
 * accessibility tree.
 *
 * <p>A LAYOUT effect, so it runs in the commit that sets {@code inert} — before the browser's own focus
 * fix-up — and its cleanup runs while the dock's node is still in the document on unmount. The reader
 * is handed to {@code fallbackFocus()}: the tab in force, which is on screen on every route here and
 * never the field (the field is disabled in the first case and about to be replaced in the second). It
 * does nothing when focus is elsewhere, so a ✕ or Escape close, which moves focus FIRST, is untouched.
 *
 * @param {{current: ?HTMLElement}} ref the dock
 * @param {boolean} inert whether the dock is inert in this commit
 * @param {function(): ?HTMLElement} fallbackFocus where focus goes
 */
function useKeepFocusAlive(ref, inert, fallbackFocus) {
  const fallbackRef = useRef(fallbackFocus);
  useLayoutEffect(() => { fallbackRef.current = fallbackFocus; }, [fallbackFocus]);
  const rescue = () => {
    const node = ref.current;
    if (node && node.contains(document.activeElement)) {
      fallbackRef.current()?.focus({ preventScroll: true });
    }
  };
  useLayoutEffect(() => {
    if (inert) rescue();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `rescue` closes over refs only
  }, [inert]);
  useLayoutEffect(() => rescue, []); // eslint-disable-line react-hooks/exhaustive-deps
}

/**
 * Escape closes the dock only while focus is inside it.
 *
 * <p>A native listener on the dock's own node, not a React prop: a keydown reaches it only when the
 * focused element is inside the dock, which is exactly the rule, and stopping it here stops it for
 * every {@code document}-level Escape rule too (React's own listener is further up, at the root).
 * {@code onClose} is held in a ref so a fresh one each render does not re-subscribe.
 *
 * @param {{current: ?HTMLElement}} ref the dock
 * @param {function(): void} onClose closes the dock and returns focus
 */
function useDockEscape(ref, onClose) {
  const onCloseRef = useRef(onClose);
  useEffect(() => { onCloseRef.current = onClose; }, [onClose]);
  useEffect(() => {
    const node = ref.current;
    if (!node) return undefined;
    const onKeyDown = (event) => {
      if (event.key !== 'Escape' || event.isComposing) return;
      // The stacked place panel answers its own Escape (Back to Ask); a press inside it is not the dock's.
      if (event.target instanceof Element && event.target.closest('[data-place-slot]')) return;
      event.stopPropagation();
      onCloseRef.current();
    };
    node.addEventListener('keydown', onKeyDown);
    return () => node.removeEventListener('keydown', onKeyDown);
  }, [ref]);
}

/**
 * Ask PhotoCast's docked column — the answer surface from 1024px up (plan §2.6; design README, "Where
 * Ask lives": a 380px column docked right, main content narrows). The shell mounts it as a SIBLING of
 * the whole shell column (masthead, tab row and panel), so the masthead and the panel narrow together
 * and O-17's "the two columns never drift apart" holds.
 *
 * <p><b>It is not a dialog.</b> An {@code <aside>} — a {@code complementary} landmark by its own
 * implicit role, named "Ask PhotoCast" — with no {@code aria-modal}, no focus
 * handling beyond what is below: the page beside it stays live, which is the point of a dock, and
 * the Map's Escape ladders and outside-press rules read "is a modal over me" off {@code aria-modal}
 * dialogs — a dock that claimed to be one would make every map panel stand down for it
 * ({@code utils/mapForeignModal.js}). What it does instead is the shell's: it is {@code inert} while a
 * shell dialog, search or settings is open (never the page; its scrim covers it, so it is not dimmed
 * as well), and it closes when the reader leaves Ask's tabs. It is deliberately NOT inert under a dead
 * backend: it must stay closable.
 *
 * <p><b>Escape closes it only while focus is inside it.</b> The handler is on the dock, so a press
 * with focus anywhere else never reaches it and every other Escape rule behaves exactly as before; a
 * press inside it closes the dock, returns focus to the field (the shell's {@code onClose}) and stops
 * propagating, so the same key does not also close a layer the reader never meant. An IME's
 * composing Escape is left alone.
 *
 * <p><b>Closing keeps the conversation</b> (✕ and Escape only close); "New conversation" ends it. The
 * dock unmounts when closed, so its input row's text resets with each opening — the sheet's rule.
 *
 * <p><b>The Map's place panel stacks over it</b> (map-place-panel-plan.md K5). The dock's stage holds the body (the
 * conversation, its scroll and the input row) and, over it and below the header, an empty slot
 * ({@code [data-place-slot]}) whose node is published through {@code AskPlaceSlotContext}. While a panel covers the body
 * it is {@code inert} and {@code aria-hidden} but stays mounted, so typed text and scroll are kept; the header and its
 * ✕ stay live. Escape from inside the slot is the panel's (Back to Ask), never the dock's.
 *
 * <p>{@code data-ask-surface} is what {@code useOutsideDismiss} reads: a press in here dismisses no
 * map panel, so choosing a pick card does not close the drilldown it is being compared with.
 *
 * @param {object} props
 * @param {'desktop'|'wide'} props.band 360px from 1024px, 380px from 1180px
 * @param {boolean} props.sticky Plan and Coming up (the document scrolls: stick to the viewport); false
 *        on the Map, where the dock is the frame's own height
 * @param {boolean} props.inert a shell dialog, search or settings is open
 * @param {'map'|'plan'} props.view the screen the suggestions are offered for and the view the
 *        question is sent with
 * @param {string} props.viewLabel the view chip's text, e.g. "Plan · all regions"
 * @param {string} props.contextLabel what the header says the dock is beside, e.g. "on Plan"
 * @param {{current: ?HTMLElement}} props.inputRef the question field, so the shell can focus it
 * @param {function(): void} props.onClose the ✕ and Escape call this (closes and returns focus)
 * @param {function(): ?HTMLElement} props.fallbackFocus where focus goes if the dock stops being focusable
 *        while it holds it (the tab in force)
 * @param {function(object): React.ReactNode} [props.pickActions] controls for each pick card's row
 * @param {boolean} [props.focusOnMount] false when the dock returns after the docked guide closed with focus
 *        already back on the guide's door; the question field is then left alone. Default true.
 * @param {boolean} [props.held] the dock replaces a stand-in that already opened the column: no width-in
 * @param {{showOnMap: ?function(object): void, setPostcode: ?function(): void}} [props.planActions]
 *        the doors out of "Plan this" (F5). The dock is not modal, so {@code showOnMap} leaves it open
 *        behind the map view it opens (which holds focus while it is up)
 */
export default function AskDock({
  band, sticky, inert, view, viewLabel, contextLabel, inputRef, onClose, fallbackFocus,
  pickActions = undefined, planActions = undefined, focusOnMount = true, held = false,
}) {
  const dockRef = useRef(null);
  useStickyViewportFill(dockRef, sticky);
  useKeepFocusAlive(dockRef, inert, fallbackFocus);
  // Opening focuses the question field — the mock's own behaviour, and the whole of what `/` means
  // when the dock is closed. Run once per mounting; the field is a read-only sentence when typed
  // questions are off, and still the right place for focus (it names the reason).
  // Suppressed (`focusOnMount={false}`) when the dock is coming back after the docked guide closed and
  // focus is already on the guide's door: the dock reappearing is not the reader asking to type.
  const placeSlot = useAskPlaceSlot();
  // A place panel already open (the dock opened over it) stacks over this dock at once: the reader asked for the
  // place, not for the field, so the field is not focused under it.
  const placeOpenRef = placeSlot?.placeOpenRef ?? null;
  useEffect(() => {
    if (focusOnMount && !placeOpenRef?.current) inputRef.current?.focus({ preventScroll: true });
    // Once per mounting, whatever `focusOnMount` does afterwards.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inputRef]);

  useDockEscape(dockRef, onClose);

  // Whether a place panel stands over the dock's body (the Map's K5): the body stays mounted, so the conversation, its
  // scroll and the typed text are kept by construction, and is inert and hidden from assistive technology meanwhile.
  const [fallbackCover] = useState(createCoverStore);
  const cover = placeSlot?.cover ?? fallbackCover;
  const covered = useSyncExternalStore(cover.subscribe, cover.get);

  return (
    <aside
      ref={dockRef}
      id={ASK_DOCK_ID}
      aria-label="Ask PhotoCast"
      data-ask-surface=""
      data-testid="ask-dock"
      data-band={band}
      data-sticky={sticky ? '' : undefined}
      data-held={held ? '' : undefined}
      inert={inert || undefined}
      className="wf-ask-dock"
    >
      <div className="wf-ask-dock-inner">
        <header className="wf-ask-dock-head">
          <span className="wf-ask-dock-t" aria-hidden="true">Ask</span>
          <span className="wf-ask-dock-ctx" data-testid="ask-dock-context">
            {contextLabel}
          </span>
          <GuideLink page="ask-photocast" label="Guide for Ask PhotoCast" testId="ask-dock-guide" />
          <CloseButton label="Close Ask" testId="ask-dock-close" onClick={onClose} />
        </header>
        <div className="wf-ask-dock-stage">
          <div
            className="wf-ask-dock-body"
            data-testid="ask-dock-body"
            inert={covered || undefined}
            aria-hidden={covered || undefined}
          >
            <div className="wf-ask-dock-scroll" data-testid="ask-dock-scroller" tabIndex={-1}>
              <AskConversation
                view={view}
                viewLabel={viewLabel}
                pickActions={pickActions}
                planActions={planActions}
              />
              <AskClearAnswer inputRef={inputRef} />
            </div>
            <AskInputRow inputRef={inputRef} view={view} viewLabel={viewLabel} />
          </div>
          {/* The Map's place panel stacks here (a layer over the body, starting below the header so Ask's own ✕ stays
              live). Empty unless a panel is stacked; the shell's context hands the node to the Map. */}
          <div
            className="wf-ask-dock-slot"
            data-place-slot=""
            data-testid="ask-dock-place-slot"
            ref={placeSlot?.publishNode}
          />
        </div>
      </div>
    </aside>
  );
}

AskDock.propTypes = {
  band: PropTypes.oneOf(['desktop', 'wide']).isRequired,
  sticky: PropTypes.bool.isRequired,
  inert: PropTypes.bool.isRequired,
  view: PropTypes.oneOf(['map', 'plan']).isRequired,
  viewLabel: PropTypes.string.isRequired,
  contextLabel: PropTypes.string.isRequired,
  inputRef: refShape.isRequired,
  onClose: PropTypes.func.isRequired,
  fallbackFocus: PropTypes.func.isRequired,
  pickActions: PropTypes.func,
  planActions: planActionsShape,
  focusOnMount: PropTypes.bool,
  held: PropTypes.bool,
};
