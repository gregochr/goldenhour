import {
  createContext, useCallback, useContext, useEffect, useMemo, useRef, useState,
} from 'react';
import PropTypes from 'prop-types';
import GuidePanel from '../components/guide/GuidePanel.jsx';
import useAskSurface from '../hooks/useAskSurface.js';
import {
  GUIDE_LABEL, GUIDE_PAGES, MODAL_DIALOG_SELECTOR, SCREEN_GUIDE, guideUrl,
} from '../utils/guide.js';

/** What a close last did, for the shell: it restores the Ask dock and decides whether to focus it. */
const NEVER_CLOSED = Object.freeze({ seq: 0, restoreFocus: true, doorInDock: false });

/**
 * With no provider (a rewind-free test, a storybook-style mount) every door is a no-op, so a component
 * that renders a `?` never has to be wrapped just to render.
 */
const NO_GUIDE = Object.freeze({
  open: false,
  presentation: null,
  page: null,
  hash: '',
  nonce: 0,
  focusKey: 0,
  note: null,
  tracked: null,
  guideModal: false,
  lastClose: NEVER_CLOSED,
  openGuide: () => {},
  closeGuide: () => {},
  trackGuide: () => {},
});

const GuideContext = createContext(NO_GUIDE);

/** Every dialog; {@link openGuide} keeps the modal ones and the stacked (inert) ones. */
const LAYER_SELECTOR = '[role="dialog"]';

/** The control that has focus at the press, or null when nothing but the page does. */
function pressedControl() {
  const active = document.activeElement;
  return active && active !== document.body && active !== document.documentElement ? active : null;
}

/** The dialogs that count as layers under the guide: the modal ones and the stacked (inert) ones, never its own. */
function standingLayers() {
  return Array.from(document.querySelectorAll(LAYER_SELECTOR))
    .filter((node) => node.getAttribute('aria-label') !== GUIDE_LABEL)
    .filter((node) => node.matches(MODAL_DIALOG_SELECTOR) || node.closest('[inert]'));
}

/** Where a new guide is drawn: docked, a dialog over one layer, or the sheet of a narrow screen. */
function presentationFor(surface, activeScreen, layers) {
  if (surface !== 'desktop' && surface !== 'wide') return 'sheet';
  return layers === 0 && activeScreen !== 'operations' ? 'docked' : 'dialog';
}

/**
 * The guide's state and its three doors (open, close, track). {@code guideRef} is written with the state, so a door or
 * an effect that runs before the next render reads what was just committed.
 */
function useGuideDoors(surfaceRef, screenRef) {
  const [guide, setGuide] = useState(null);
  const [tracked, setTracked] = useState(null);
  const [lastClose, setLastClose] = useState(NEVER_CLOSED);

  const guideRef = useRef(null);
  const trackedRef = useRef(null);
  const nonceRef = useRef(0);

  const commit = useCallback((next, nextTracked = null) => {
    guideRef.current = next;
    trackedRef.current = nextTracked;
    setGuide(next);
    setTracked(nextTracked);
  }, []);

  const trackGuide = useCallback((report) => {
    trackedRef.current = report;
    setTracked(report);
  }, []);

  const closeGuide = useCallback(({ restoreFocus = true } = {}) => {
    const current = guideRef.current;
    if (!current) return;
    // The docked column is no dialog, so nothing restores focus for it: move it BEFORE the state
    // changes (the node that holds it is about to go), to the door if the door can still take it. A
    // door that lived in the Ask dock is gone with the dock; the shell then focuses the restored
    // dock's field instead. The dialog and the sheet restore through `useDialogFocus`.
    if (restoreFocus && current.presentation === 'docked') {
      const node = current.returnFocus();
      if (node?.isConnected) node.focus({ preventScroll: true });
    }
    commit(null);
    setLastClose((prev) => ({
      seq: prev.seq + 1, restoreFocus, doorInDock: current.doorInDock,
    }));
  }, [commit]);

  const openGuide = useCallback((page, hash = '', { returnFocus, note } = {}) => {
    if (!Object.hasOwn(GUIDE_PAGES, page)) return;
    const hashId = typeof hash === 'string' ? hash.replace(/^#/, '') : '';
    const current = guideRef.current;
    // Already a dialog or sheet: it is the only layer the reader can reach, so a second press just
    // takes the same panel to the new place.
    if (current && current.presentation !== 'docked') {
      nonceRef.current += 1;
      commit({
        ...current, page, hash: hashId, nonce: nonceRef.current, focusKey: nonceRef.current, note: note ?? null,
      }, null);
      return;
    }
    const press = pressedControl();
    const layers = standingLayers().length;
    if (layers >= 2) {
      // Already two deep, whichever door was pressed: never a third layer, and never take the reader's own
      // layers down for the guide. The full page, in a tab.
      window.open(guideUrl(page, hashId), '_blank', 'noopener,noreferrer');
      return;
    }
    const presentation = presentationFor(surfaceRef.current, screenRef.current, layers);
    nonceRef.current += 1;
    commit({
      presentation,
      page,
      hash: hashId,
      nonce: nonceRef.current,
      // Only an openGuide moves focus to the ✕; the tab-follow below reloads the frame without it.
      focusKey: nonceRef.current,
      // A short line the opening door wants shown under the title (This week's `?` passes the forecast's age). Every
      // open sets it, so a later open from another door never inherits it.
      note: note ?? null,
      returnFocus: returnFocus ?? (() => press),
      doorInDock: Boolean(press?.closest?.('[data-ask-surface]')),
    });
  }, [surfaceRef, screenRef, commit]);

  return {
    guide, tracked, lastClose, guideRef, trackedRef, nonceRef, commit, trackGuide, closeGuide, openGuide,
  };
}

/** What a resize or a screen change does to a guide that is already up. */
function useGuideFollow({ surface, activeScreen, guideRef, trackedRef, nonceRef, commit, closeGuide }) {
  // Rotating or resizing across 1024px: the docked column and the dialog need the wide bands and the
  // sheet needs the narrow ones, so a guide left over from the other side is ended rather than redrawn.
  useEffect(() => {
    const current = guideRef.current;
    if (!current) return;
    const wide = surface === 'desktop' || surface === 'wide';
    if ((current.presentation === 'sheet') === wide) closeGuide({ restoreFocus: false });
  }, [surface, guideRef, closeGuide]);

  // A screen change (the shell reports it after commit, never during render).
  const previousScreen = useRef(activeScreen);
  useEffect(() => {
    const before = previousScreen.current;
    previousScreen.current = activeScreen;
    if (before === activeScreen) return;
    const current = guideRef.current;
    if (!current) return;
    if (current.presentation !== 'docked') {
      closeGuide({ restoreFocus: false });
      return;
    }
    if (activeScreen === 'operations' || !SCREEN_GUIDE[activeScreen]) {
      closeGuide({ restoreFocus: false });
      return;
    }
    const showing = trackedRef.current?.page ?? current.page;
    if (SCREEN_GUIDE[before] && showing === SCREEN_GUIDE[before]) {
      nonceRef.current += 1;
      commit({ ...current, page: SCREEN_GUIDE[activeScreen], hash: '', nonce: nonceRef.current });
    }
  }, [activeScreen, guideRef, trackedRef, nonceRef, closeGuide, commit]);
}

/**
 * The in-app guide's state and its three presentations (docs/engineering/user-guide-plan.md, G2).
 *
 * <p>{@code useGuide()} returns {@code { open, presentation, page, hash, guideModal, openGuide(page,
 * hash?, { returnFocus?, note? }), closeGuide() }}. The presentation is chosen at PRESS time from the state
 * of the page:
 *
 * <ol>
 *   <li>{@code 'docked'} — desktop and wide ({@code useAskSurface()} is {@code 'desktop'} or
 *       {@code 'wide'}) with no {@code aria-modal} layer in the document. The SHELL draws it, in the Ask
 *       dock's slot, because it needs the docked row; this provider only holds the state.
 *   <li>{@code 'dialog'} — desktop and wide with one modal layer up (Settings, a sheet): a
 *       right-hand panel over a scrim, drawn here.
 *   <li>{@code 'sheet'} — phone and tablet: a tall {@code BottomSheet}, drawn here.
 * </ol>
 *
 * <p><b>The two-deep rule.</b> A layer is a {@code [role=dialog]} that is modal ({@code aria-modal="true"})
 * or STACKED (inert, or inside an inert ancestor: the shell's lower layers give up {@code aria-modal} but are
 * still layers). An upsell popover is a non-modal, non-inert dialog and is not counted. Fewer than two: open
 * over them. Two or more: the reader's layers are left alone (never closed for the guide) and the full guide page
 * opens in a new tab, at the section, so a third layer is never stacked.
 *
 * <p><b>The stacked protocol.</b> {@code guideModal} is true for presentations 2 and 3. Every layer that
 * can sit under the guide reads it and, while it is true, passes {@code stacked} to its {@code Modal}
 * (inert, no {@code aria-modal}) and withholds its own Escape, as {@code UserSettingsModal} does for its
 * sub-region sheet. Presentation 1 is not a dialog, so it asks nothing of anyone.
 *
 * <p><b>Screens.</b> Presentations 2 and 3 close when the active screen changes (an effect keyed on the screen,
 * never during render). Presentation 1 follows the reader: if the page it is
 * showing is the old screen's {@code SCREEN_GUIDE} page it loads the new screen's, otherwise it stays; Operations
 * has no guide page and closes it.
 *
 * @param {object} props
 * @param {React.ReactNode} props.children
 * @param {function(): void} [props.closeShellDialogs] unused since G3 review 1 (the two-deep rule no longer closes
 *        the shell's dialogs); App still passes it
 * @param {string} props.activeScreen the screen in force
 */
export function GuideProvider({ children, activeScreen }) {
  const surface = useAskSurface();
  const surfaceRef = useRef(surface);
  const screenRef = useRef(activeScreen);
  // Written before the follow effects below run, and read by the doors at press time.
  useEffect(() => {
    surfaceRef.current = surface;
    screenRef.current = activeScreen;
  });

  const {
    guide, tracked, lastClose, guideRef, trackedRef, nonceRef, commit, trackGuide, closeGuide, openGuide,
  } = useGuideDoors(surfaceRef, screenRef);
  useGuideFollow({ surface, activeScreen, guideRef, trackedRef, nonceRef, commit, closeGuide });

  const open = guide !== null;
  const guideModal = open && guide.presentation !== 'docked';
  const value = useMemo(() => ({
    open,
    presentation: guide?.presentation ?? null,
    page: guide?.page ?? null,
    hash: guide?.hash ?? '',
    nonce: guide?.nonce ?? 0,
    focusKey: guide?.focusKey ?? 0,
    note: guide?.note ?? null,
    tracked,
    guideModal,
    lastClose,
    openGuide,
    closeGuide,
    trackGuide,
  }), [open, guide, tracked, guideModal, lastClose, openGuide, closeGuide, trackGuide]);

  return (
    <GuideContext.Provider value={value}>
      {children}
      {guideModal && (
        <GuidePanel
          presentation={guide.presentation}
          page={guide.page}
          hash={guide.hash}
          nonce={guide.nonce}
          focusKey={guide.focusKey}
          note={guide.note}
          tracked={tracked}
          onTrack={trackGuide}
          onClose={() => closeGuide()}
          returnFocus={guide.returnFocus}
        />
      )}
    </GuideContext.Provider>
  );
}

GuideProvider.propTypes = {
  children: PropTypes.node,
  closeShellDialogs: PropTypes.func,
  activeScreen: PropTypes.string,
};

/**
 * The guide's state and doors. With no {@link GuideProvider} above, every function is a no-op.
 *
 * @returns {object} see {@link GuideProvider}
 */
export function useGuide() {
  return useContext(GuideContext);
}
