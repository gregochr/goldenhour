import { NO_LOCKED_TOPIC_TYPES, TIDE_TOPIC_TYPES } from '../../utils/mapViewConstants.js';
import { useOutsideDismiss } from '../useOutsideDismiss.js';
import { useEffect, useRef } from 'react';

/** Prototype: lifted from MapView by the shape codemod. */
export function useTideUpsell({
  askRefsOut, dialogsOut, eventsOut, isMobile, mapPaneRef, menusOut, props, selectedLocationName,
  setSelectedLocationName, tideCuesOut,
}) {
  const { activeMapEvent } = eventsOut;
  const { openMapMenu, setOpenMapMenu } = menusOut;
  const { tideLocked } = props;
  const { tidePeekBtnRef, winPillRef } = dialogsOut;
  const { tidePeekShown } = tideCuesOut;
  const { tideUpsellOpenerRef, tideUpsellRootRef } = askRefsOut;
  // ── The tide upsell (docs/engineering/tide-pro-gate-plan.md §6, phase F2) ───────────────────────────────
  // A LITE reader's tide doors (the teaser row, the Spring and King chips, their four-day strip rows) open a
  // worded upsell. It is `openMapMenu === 'tideUpsell'`, so opening it closes whatever else was open (the
  // window, filters, legend and jump menus, the drilldown, Ask and the peek sections: intended). Desktop and
  // tablet draw a non-modal popover INLINE in the pane (never portalled, so it is no foreign modal); the
  // phone shows the same content inside the peek's Tide section instead.
  /** The topic types whose doors open the upsell: the tide topics for a LITE reader, none for anyone else. */
  const lockedTopicTypes = tideLocked ? TIDE_TOPIC_TYPES : NO_LOCKED_TOPIC_TYPES;
  const tideUpsellOpen = !isMobile && openMapMenu === 'tideUpsell';
  // The desktop/tablet Tide button's strip (Fell F5f, design D7): a value of the one `openMapMenu`, so opening it closes
  // whatever else was open and the Escape ladder (the generic rung below) closes it. No history entry.
  const tideStripOpen = !isMobile && openMapMenu === 'tide';
  /** The Tide button's toggle. */
  function toggleTideStrip() {
    setOpenMapMenu((cur) => (cur === 'tide' ? null : 'tide'));
  }
  /** Closes the Tide strip (the button's second press, its header chevron, or the button going away). */
  function closeTideStrip() {
    setOpenMapMenu((cur) => (cur === 'tide' ? null : cur));
  }

  // An outside press (the masthead, the tab bar): the hook ignores presses inside the map frame, where all
  // the chrome lives, so the map click and the hand pan/zoom have their own routes (below, in the JSX).
  useOutsideDismiss({
    open: tideUpsellOpen,
    rootRef: tideUpsellRootRef,
    onDismiss: closeTideUpsellQuietly,
  });

  // A popover value must not outlive the desktop layout: crossing to the phone (where the upsell is the peek
  // Tide section) would strand `'tideUpsell'` with nothing to show for it, and every other menu would then
  // be refused by the pane's Escape rung. A one-shot reconciliation that ends the condition that fired it.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (isMobile) setOpenMapMenu((cur) => (cur === 'tideUpsell' || cur === 'tide' ? null : cur));
  }, [isMobile]);

  /**
   * The teaser went away (a window change, no coast in view, or the strip unmounting): an open upsell goes
   * with it, since it is anchored to the row that is gone, and focus moves to the pane. Called only on the
   * transition, by `MapTideStrip`, so a chip can still open the upsell where the teaser never showed.
   */
  function closeTideUpsellForGoneTeaser() {
    if (openMapMenu !== 'tideUpsell') return;
    setOpenMapMenu(null);
    returnTideUpsellFocus(mapPaneRef.current);
  }

  /**
   * Moves focus to {@code target} (default: what opened the upsell; the pane when that is gone) ONLY when
   * focus would otherwise be stranded: inside the popover that is about to unmount, on the pane root or
   * {@code <body>}, or on a node that is gone. A reader who has moved on (the window stepper, the callout,
   * the map after a keyboard zoom) keeps their focus. The house idiom of the legend reconciliation above.
   */
  function returnTideUpsellFocus(target = tideUpsellOpenerRef.current) {
    const active = document.activeElement;
    const stranded = !active || active === document.body || active === mapPaneRef.current
      || !active.isConnected || Boolean(tideUpsellRootRef.current?.contains(active));
    if (!stranded) return;
    // A chip opener lives in the pull-down, which the upsell's own opening closed: the window pill (the menu's
    // trigger) is the nearest stable door then.
    (target?.isConnected ? target : (winPillRef.current ?? mapPaneRef.current))?.focus({ preventScroll: true });
  }

  /** Closes the upsell and returns focus to its opener when it would be stranded. */
  function closeTideUpsell() {
    setOpenMapMenu((cur) => (cur === 'tideUpsell' ? null : cur));
    returnTideUpsellFocus();
  }

  /** Closes the upsell and leaves focus where the reader put it (focus left the popover, or an outside press). */
  function closeTideUpsellQuietly() {
    setOpenMapMenu((cur) => (cur === 'tideUpsell' ? null : cur));
  }

  // The upsell closes when what it sits over changes: a place is selected (its callout, z-index 1350, would
  // cover the popover: a marker click, a handoff naming a place, an Ask pick), or the window changes (which
  // covers a chip-opened upsell, where no teaser is there to take it away). Focus is not moved: the place or
  // the window control has it. One-shot reconciliations that end the condition that fired them.
  const upsellWindowIdRef = useRef(activeMapEvent?.id ?? null);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (selectedLocationName != null) setOpenMapMenu((cur) => (cur === 'tideUpsell' ? null : cur));
  }, [selectedLocationName]);
  useEffect(() => {
    const id = activeMapEvent?.id ?? null;
    if (upsellWindowIdRef.current === id) return;
    upsellWindowIdRef.current = id;
    setOpenMapMenu((cur) => (cur === 'tideUpsell' ? null : cur));
  }, [activeMapEvent?.id]);

  /**
   * A tide door was pressed. {@code opener} is the element focus returns to (the teaser row, a chip, or the
   * four-day strip's root). On the phone there is no popover: the door opens the peek's Tide section
   * EXPLICITLY (never through the toggling {@code handlePeekPress}) and only when that section is on offer.
   * On desktop and tablet a second press on the same door closes the popover.
   */
  function openTideUpsell(opener = null) {
    if (isMobile) {
      if (!tidePeekShown) return;
      setSelectedLocationName(null);
      setOpenMapMenu('peek:tide');
      tidePeekBtnRef.current?.focus({ preventScroll: true });
      return;
    }
    if (openMapMenu === 'tideUpsell') {
      // Closed by a (possibly different) door: focus goes to THAT door, not the first opener.
      if (opener) tideUpsellOpenerRef.current = opener;
      closeTideUpsell();
      return;
    }
    // The callout (z-index 1350) would cover the popover: one layer at a time, as on the phone.
    setSelectedLocationName(null);
    tideUpsellOpenerRef.current = opener;
    setOpenMapMenu('tideUpsell');
  }

  return {
    closeTideStrip, closeTideUpsell, closeTideUpsellForGoneTeaser, closeTideUpsellQuietly, lockedTopicTypes,
    openTideUpsell, returnTideUpsellFocus, tideStripOpen, tideUpsellOpen, toggleTideStrip,
  };
}