import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useMapScreen } from '../../context/MapScreenContext.jsx';
import { useOlderDayFailure } from '../../context/OlderDayFailureContext.jsx';
import { foreignModalOverPaneOf } from '../../utils/mapForeignModal.js';
import {
  fitKeyOf, fitSignature, flashPhaseOf, keyAction, menuFitMode, menuOpenTarget, menuScrollTarget,
  overflows, stepTarget,
} from './windowControlModel.js';

/** How long the control stays highlighted after a day-dot jump (ms); the fade is the CSS transition. */
export const FLASH_MS = 700;

/** The fade-out after the highlight (matches the CSS transition); `data-flash` reads `fading` meanwhile. */
export const FADE_MS = 500;

/**
 * The control's flash phase. A day-dot jump from the collapsed Hot topics row bumps `flashKey`: the control lights
 * up for 700ms (collapse-and-topic-pips-plan.md §2). Zero (and any bare render) never flashes. Seeded from the
 * prop: a mount with a flash already spent (a remount) does not flash again.
 */
export function useFlashPhase(flashKey) {
  const [flashDoneKey, setFlashDoneKey] = useState(() => flashKey);
  const [fadeDoneKey, setFadeDoneKey] = useState(() => flashKey);
  useEffect(() => {
    if (!flashKey) return undefined;
    const flashTimer = setTimeout(() => setFlashDoneKey(flashKey), FLASH_MS);
    const fadeTimer = setTimeout(() => setFadeDoneKey(flashKey), FLASH_MS + FADE_MS);
    return () => { clearTimeout(flashTimer); clearTimeout(fadeTimer); };
  }, [flashKey]);
  return flashPhaseOf(flashKey, flashDoneKey, fadeDoneKey);
}

/**
 * Drops a failed older-day load when the reader moves to another window or the map view closes (it stays mounted).
 * Opening and closing the menu does not. A load that fails after the reader has moved off the window it started
 * from, or after the view closed while it ran, is dropped too. A layout effect, so a dropped one is never painted
 * or read out.
 */
export function useClearOlderDayFailure(activeId, loading) {
  const offer = useOlderDayFailure();
  const clear = offer?.clear;
  const failed = offer?.date;
  const viewOpen = useMapScreen()?.open ?? true;
  const seen = useRef(activeId);
  const running = useRef(null);
  useLayoutEffect(() => {
    const moved = seen.current !== activeId;
    seen.current = activeId;
    if (loading) {
      running.current ??= { from: activeId, closed: false };
      running.current.closed ||= !viewOpen;
      return;
    }
    const load = running.current;
    running.current = null;
    const late = load != null && (load.closed || load.from !== activeId);
    if (failed && (moved || !viewOpen || late)) clear?.();
  }, [activeId, loading, viewOpen, failed, clear]);
}

/**
 * The dropdown's open state, optionally controlled (map-tab-v2-plan.md §3 P7's menu exclusivity): passing
 * `open` puts it in CONTROLLED mode, where every internal open/close is reported upward instead of applied.
 *
 * <p>`useCallback`, closing over the CURRENT `open` (controlled or not) so a functional update
 * (`setOpen(v => !v)`, the pill's own toggle) always flips the value actually on screen rather
 * than a possibly-stale internal `openState` the controlled caller has since overridden.
 * Recreated whenever `open` changes, which is exactly when the outside-click effect in `WindowControl` needs
 * to re-subscribe anyway — listing it as a dependency costs nothing extra.
 */
export function useOpenState(openProp, onOpenChange) {
  const isControlled = openProp !== undefined;
  const [openState, setOpenState] = useState(false);
  const open = isControlled ? openProp : openState;
  const setOpen = useCallback((next) => {
    const value = typeof next === 'function' ? next(open) : next;
    if (!isControlled) setOpenState(value);
    onOpenChange?.(value);
  }, [open, isControlled, onOpenChange]);
  return { open, setOpen };
}

/**
 * Sets `data-fit` on the open menu (`split` or `short`, see {@link menuFitMode}) from the room `useFitToFrame` gave it
 * (its computed `max-height`) and the head's height, and returns the mode. The stylesheet reads the attribute: it is a
 * MEASUREMENT write, like `--wf-fit-room` itself.
 */
function fitMenu(menu) {
  const head = menu.querySelector('.wf-win-menu-head');
  const mode = menuFitMode({
    maxHeight: Number.parseFloat(globalThis.getComputedStyle(menu).maxHeight),
    headHeight: head ? head.offsetHeight : 0,
  });
  menu.dataset.fit = mode;
  return mode;
}

/** An element's top in `scroller`'s content coordinates. */
function topWithin(scroller, el) {
  return el.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop;
}

/**
 * Opens the split body on `row`'s day ({@link menuOpenTarget}). A row's parent is its day group, whose first child is
 * the day heading (`.wf-win-day` or `.wf-win-sub`).
 */
function openOnRowDay(scroller, row) {
  const group = row.parentElement;
  scroller.scrollTop = menuOpenTarget({
    headingTop: topWithin(scroller, group.firstElementChild),
    rowBottom: topWithin(scroller, row) + row.offsetHeight,
    clientHeight: scroller.clientHeight,
    firstGroup: group.previousElementSibling == null,
  });
}

/** Scrolls `scroller` only as far as `row` needs to be in view, with the pad; leaves it alone when it already is. */
function scrollRowIntoView(scroller, row) {
  const top = topWithin(scroller, row);
  const target = menuScrollTarget({
    top, bottom: top + row.offsetHeight, scrollTop: scroller.scrollTop, clientHeight: scroller.clientHeight,
  });
  if (target != null) scroller.scrollTop = target;
}

/**
 * ⚠️ The menu opens ON the window on screen (outcome-rating-plan.md §2 #2, O3b; owner 2027-01-02).
 * The EARLIER group sits ABOVE the future days, so with a few past days and the Load row the window
 * the reader is on — usually a future one — would open below the fold of a 420px menu, or as its
 * last row with past days filling the rest.
 *
 * <p>⚠️ **The menu is a head over a body, and only the BODY scrolls** (`WindowMenu`): the pull-down block (the window's
 * light and "Tide this window") is a non-scrolling head, and everything else is `.wf-win-menu-body`. Scrolling the whole
 * box, as this once did, took the head off the top whenever the active row was far down. This scrolls the BODY, after
 * `useFitToFrame`'s own layout effect has set the room it fits in, and puts the active row's day heading at its top
 * ({@link menuOpenTarget}): the next windows read below, the past days are one scroll up, nothing is removed or
 * reordered. It never scrolls an ancestor, which `scrollIntoView` can drag the page by, and it does not scroll again
 * while open except on a fit flip.
 *
 * <p>Where the room is too short for the head plus about three rows ({@link menuFitMode}: `data-fit="short"`) the body
 * does not scroll and the OUTER box scrolls the whole thing, so this scrolls that box instead, only as far as the row
 * needs ({@link menuScrollTarget}): never a scroller inside a scroller. The fit is re-read when the menu's or the head's size changes (a resize, the frame moving, a topic line arriving), and a flip while open brings the active row back into view on
 * the new scroller. On a phone (`split` false) none of the split or fit runs and the box scrolls only as far as the row
 * needs.
 * jsdom has no layout (every size is 0 and the room is unreadable), where this is a no-op.
 */
export function useMenuScroll(menuRef, open, { split = true } = {}) {
  useLayoutEffect(() => {
    if (!open) return undefined;
    const menu = menuRef.current;
    if (!menu) return undefined;
    const scrollerOf = (mode) => (mode === 'split' ? menu.querySelector('.wf-win-menu-body') : menu);
    const toRow = (mode) => {
      const row = menu.querySelector('[role="option"][aria-selected="true"]');
      const scroller = scrollerOf(mode);
      if (!row || !scroller) return;
      if (mode === 'split') openOnRowDay(scroller, row);
      else scrollRowIntoView(scroller, row);
    };
    // ⚠️ Phone: one scroll box, no fit, no `data-fit`, no observer: exactly the control as it was.
    if (!split) {
      toRow('short');
      return undefined;
    }
    let mode = fitMenu(menu);
    toRow(mode);
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(() => {
      const next = fitMenu(menu);
      if (next === mode) return;
      // A flip while open: the scroller that stops scrolling must not keep an offset (a split box is `overflow: hidden`,
      // so a stale offset on it could never be undone by the reader), and the new one brings the active row back.
      scrollerOf(mode).scrollTop = 0;
      mode = next;
      toRow(mode);
    });
    observer.observe(menu);
    // The head's own height decides the mode too: a topic toggled or a tide line arriving grows it while the box,
    // capped at its max-height, does not change size.
    const head = menu.querySelector('.wf-win-menu-head');
    if (head) observer.observe(head);
    return () => observer.disconnect();
  }, [open, menuRef, split]);
}

/** Keeps the control's width in state: a ResizeObserver, when the browser has one (jsdom has none). */
function useControlWidth(rootRef, noEvents) {
  const [controlWidth, setControlWidth] = useState(null);
  useLayoutEffect(() => {
    const el = rootRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver((entries) => {
      const width = entries?.[0]?.contentRect?.width;
      if (Number.isFinite(width)) setControlWidth(Math.round(width));
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [noEvents, rootRef]);
  return controlWidth;
}

/** Whether the webfonts have loaded. */
function useFontsReady() {
  const [fontsReady, setFontsReady] = useState(
    () => !globalThis.document?.fonts || document.fonts.status === 'loaded',
  );
  // A webfont arriving after first paint changes every glyph width: one more try, once.
  useLayoutEffect(() => {
    if (fontsReady) return undefined;
    let live = true;
    void document.fonts.ready.then(() => { if (live) setFontsReady(true); });
    return () => { live = false; };
  }, [fontsReady]);
  return fontsReady;
}

/** The first step of the "is better" line's every-commit layout effect: the focus rescue. */
function rescueWithdrawnLineFocus(betterRef, betterHadFocus, pillRef) {
  // ⚠️ The PARENT withdrew a line that held focus (a refresh, thin counts arriving, the clock rebuilding
  // the list): the element is gone and focus fell to <body>, where the pane's keys never fire. Same
  // rescue as `useRowFocusRescue`: only when focus is truly nowhere.
  if (betterRef.current == null && betterHadFocus.current) {
    betterHadFocus.current = false;
    const at = document.activeElement;
    if (!at || at === document.body) pillRef.current?.focus();
  }
}

/** True when, with the line drawn, the pill or its verdict cell overflows. */
function lineMakesPillOverflow(pillRef) {
  const pill = pillRef.current;
  const cell = pill?.querySelector('.wf-win-verdict');
  return overflows(pill) || overflows(cell);
}

/**
 * ⚠️ **The "is better" line shows only if it fits** (map-landing-nocard-plan.md D1, owner 2026-10-25).
 * The control is a constant 504px, so the line is paid for by the pill (432px down to about 245px), and
 * measured in Chromium the verdict word clips on a first window that carries a pick and on a weekday
 * label, at every viewport width; and the frame is not the viewport (`<main>`'s `not-phone:px-4`, the 1080px
 * cap, the Ask dock), so no media query could name the width. The fit is therefore asked of the layout.
 *
 * <p>A ResizeObserver keeps the control's width in state. The key joins window, sentence, width, fonts
 * and a signature of what the pill SHOWS (tier, region wording, pick, thin count, loading), because at a
 * fixed 504px the same window and width can still carry different content (a scope flip, a refresh, a
 * late webfont). A layout effect runs on EVERY commit while the line is a candidate (so the verdict is
 * reached before paint) and withholds it when, with it drawn, the pill or the verdict cell overflows.
 * The cell, not the word: the word is its own box and never overflows itself, it overflows the squeezed
 * cell. The region line is allowed to ellipsise and is not tested.
 *
 * <p>⚠️ The verdict is stored AS A KEY and state is set only when the line is drawn AND overflows, so it
 * cannot oscillate: withholding the line leaves the key unchanged and the effect inert (the control's
 * width is fixed by its own rule, never by the line). A new width, window or content makes a new key and
 * the line is tried again. No observer (jsdom) means no width; the effect still measures, reading zeros.
 *
 * @returns {{showBetter: boolean, betterHadFocus: {current: boolean}}} whether the line is drawn, and the
 *   record of whether it held focus when it left the DOM (set by the line's own focus/blur)
 */
export function useBetterFit({
  rootRef, pillRef, betterRef, noEvents, active, activeVerdict, betterNext, thinCounts, loading, scopeIsArea,
}) {
  const [misfitKey, setMisfitKey] = useState(null);
  const controlWidth = useControlWidth(rootRef, noEvents);
  const fontsReady = useFontsReady();
  const fitSig = fitSignature({ activeVerdict, scopeIsArea, active, thinCounts, loading });
  const fitKey = fitKeyOf({ betterNext, active, controlWidth, fontsReady, fitSig });
  const showBetter = Boolean(betterNext) && misfitKey !== fitKey;
  /** Set by the line's own focus/blur: did it hold focus when it left the DOM? */
  const betterHadFocus = useRef(false);
  // On every commit, by design (see above); it sets state only for a drawn line that overflows.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    rescueWithdrawnLineFocus(betterRef, betterHadFocus, pillRef);
    if (!showBetter || !lineMakesPillOverflow(pillRef)) return;
    // Withheld with focus on the line: it is about to unmount, so the pill takes focus first.
    if (betterRef.current && document.activeElement === betterRef.current) {
      betterHadFocus.current = false;
      pillRef.current?.focus();
    }
    setMisfitKey(fitKey);
  });
  return { showBetter, betterHadFocus };
}

/**
 * The control's own actions: select a row, fetch an older day, press the "is better" line, step, and the
 * scoped key handler; `step` is also offered to a caller (`registerStep`) that wants the arrow keys elsewhere,
 * so every guard (loading, either end, the older-day fetch, closing the menu) is this control's and never
 * re-derived.
 */
export function useWindowActions({
  events, activeIndex, onSelect, setOpen, open, rootRef, menuRef, pillRef, betterRef, betterNext,
  loadable, loading, prevLoads, atStart, atEnd, onLoadOlderDay, registerStep,
}) {
  function toPill() {
    pillRef.current?.focus({ preventScroll: true });
  }

  /** Closing the menu unmounts whatever in it holds focus, which drops focus to <body>: the pill takes it first. */
  function closeMenu() {
    if (menuRef.current?.contains(document.activeElement)) toPill();
    setOpen(false);
  }

  function selectRow(row) {
    // Any press in the control, not only one that left focus in the menu. Never from outside it.
    if (rootRef.current?.contains(document.activeElement)) toPill();
    setOpen(false);
    onSelect(row);
  }

  /**
   * Fetches the next older day, from any of its three routes — `‹`, `←` and the Load row.
   *
   * <p>⚠️ Focus goes to the pill HERE, before the state change, and not in an effect. `‹` is about to
   * be disabled (a focused control that becomes disabled drops focus to {@code <body>}, where this
   * control's keyboard handler never fires) and the Load row unmounts with the menu; and
   * `useRowFocusRescue` records only `[data-ev-id]` rows and clears on pointerdown, so it will NOT
   * rescue the Load row — the same reason the drilldown row does this.
   */
  function loadOlder() {
    if (!loadable || loading) return;
    setOpen(false);
    pillRef.current?.focus();
    onLoadOlderDay();
  }

  /**
   * Presses the "is better" line: the second solar window, exactly as if it had been chosen from the
   * menu (so `selectEvRow` resets the filters on a sunset to sunrise change, on purpose).
   *
   * <p>⚠️ Focus goes to the pill HERE, before the state change. The line unmounts itself the moment the
   * window moves off the first one, and a focused control that unmounts drops focus to
   * {@code <body>}, where this control's keyboard handler and the pane's Escape never fire (the defect
   * map-tab.md records five times). Same order as {@link loadOlder}.
   */
  function pressBetter() {
    if (!betterNext || loading) return;
    setOpen(false);
    pillRef.current?.focus();
    onSelect(betterNext.row);
  }

  function step(delta) {
    if (loading) return;
    if (delta < 0 && prevLoads) {
      loadOlder();
      return;
    }
    const next = stepTarget(activeIndex, delta, events.length);
    if (next == null) return;
    // Landing on an end disables that stepper; a focused button that turns disabled drops focus to <body>, where the
    // arrow keys are never heard. The pill takes it first; its name catches up as the window changes.
    const ends = next === events.length - 1 ? 'wf-win-next' : next === 0 && !loadable && 'wf-win-prev';
    if (ends && document.activeElement?.dataset.testid === ends) toPill();
    closeMenu();
    onSelect(events[next]);
  }

  // The control's own step, offered to a caller that wants the arrow keys elsewhere (the map view's header), so every
  // guard above (loading, either end, the older-day fetch, closing the menu) is this control's and never re-derived.
  useEffect(() => {
    registerStep?.(step);
    return () => { registerStep?.(null); };
  });

  function onKeyDown(e) {
    // Enter held on a stepper, a menu row or the Load row moves focus to the pill; its repeats must not press the pill.
    if (e.key === 'Enter' && e.repeat && e.target === pillRef.current) {
      e.preventDefault();
      return;
    }
    // ⚠️ Stand down entirely while a dialog from OUTSIDE the map pane is over it — the same
    // predicate `MapView`'s pane handler and the drilldown's two panels read. Without it this
    // operates the map BEHIND an open sheet: `map-landing-plan.md`
    // §4 #37 recorded that for the two panels, and an accessibility lens then found this control
    // is on the very route that reaches them — a keyboard reader gets here by Tabbing out of the
    // non-trapping sheet onto the pill, so the drilldown cannot be opened behind a sheet without
    // opening THIS first.
    if (foreignModalOverPaneOf(rootRef.current)) return;
    // ⚠️ The second route that moves the window off the first while the line holds focus (the press is
    // the first): the line is about to unmount, so focus moves to the pill before `step` changes state.
    const onBetter = betterRef.current != null && e.target === betterRef.current;
    // ⚠️ The Lite aurora door lives inside the menu, so its keys bubble here. Left/Right there would step
    // the window, close the menu and unmount the door with focus inside it; the door owns its own keys.
    // The guide door in the menu's footer is the same: it owns its keys (and is no reason to step the window).
    const action = keyAction(e.key, e.target, open);
    if (action === 'prev') {
      e.preventDefault();
      if (onBetter && !atStart) pillRef.current?.focus();
      step(-1);
    } else if (action === 'next') {
      e.preventDefault();
      if (onBetter && !atEnd) pillRef.current?.focus();
      step(1);
    } else if (action === 'close') {
      e.preventDefault();
      closeMenu();
    }
  }

  return { selectRow, loadOlder, pressBetter, step, onKeyDown };
}

/**
 * Closing the phone's pull-down with focus inside it (Escape, a press on one of its rows) unmounts the focused
 * element and drops focus to {@code <body>}, where the pane's Escape rule cannot hear. Focus returns to the toggle in
 * that case only; a close by pressing some other control leaves focus where that press put it.
 *
 * @param {boolean} open whether the pull-down is open
 * @param {{current: ?HTMLElement}} toggleRef the pull-down's toggle button
 */
export function usePulldownFocus(open, toggleRef) {
  const wasOpen = useRef(false);
  useLayoutEffect(() => {
    if (wasOpen.current && !open) {
      const active = document.activeElement;
      if (!active || active === document.body) toggleRef.current?.focus({ preventScroll: true });
    }
    wasOpen.current = open;
  }, [open, toggleRef]);
}

/**
 * The empty-day line for the status region. Once a failed load has been said over it, the same line is not said
 * again when the failure goes: a region repeats whatever it is handed back. Where `‹` is disabled it is that
 * button's description, so it stays. Nothing to reset: the empty day is the oldest one fetched and fetched days
 * are only added to, so a line that has gone does not come back for the same day.
 */
export function useUnsaidLine(noStoredLine, failedLine, atStart) {
  const [superseded, setSuperseded] = useState(null);
  if (failedLine && noStoredLine && superseded !== noStoredLine) setSuperseded(noStoredLine);
  return noStoredLine === superseded && !atStart ? null : noStoredLine;
}
