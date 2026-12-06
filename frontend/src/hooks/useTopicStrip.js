import { useId, useRef, useState } from 'react';
import { barTarget, labelTarget } from '../utils/mapTopics.js';
import {
  TOPIC_STRIP_OPEN_SHEET_KEY, movedMessage, readOpenPreference, resolveOpen, writeOpenPreference,
} from '../components/map/mapTopicStripModel.js';
import { useScrollIntoViewOnOpen, useStripHeightReport } from './useTopicStripEffects.js';

/**
 * The strip's open state and its toggle. The sheet keeps a stored preference (and scrolls its grid into view when
 * the reader opens it); the panel's open state is the owner's (or, bare, a local flag); a held panel is drawn
 * closed but its header stays pressable.
 *
 * @param {object} p the strip's props, defaults applied
 * @param {{current: boolean}} scrollOnOpenRef set when the reader opens the sheet, so its grid scrolls into view
 * @returns {{inSheet: boolean, isHeld: boolean, open: boolean, toggleOpen: Function}}
 */
export function useStripOpenState(p, scrollOnOpenRef) {
  const inSheet = p.variant === 'sheet';
  // The sheet's own stored preference; the panel's open state is the owner's (or, bare, this local flag).
  const [pref, setPref] = useState(() => (inSheet ? readOpenPreference(TOPIC_STRIP_OPEN_SHEET_KEY) : null));
  const [localOpen, setLocalOpen] = useState(false);
  const controlled = !inSheet && p.open !== undefined;
  const { isHeld, open } = resolveOpen({
    inSheet, pref, openByDefault: p.openByDefault, controlled, openProp: p.open, localOpen, held: p.held,
  });

  /** Records the reader's open or close: the sheet's stored preference, or the panel's owner (or local flag). */
  function setStored(next) {
    if (inSheet) {
      setPref(next);
      writeOpenPreference(TOPIC_STRIP_OPEN_SHEET_KEY, next);
    } else if (controlled) {
      p.onOpenChange?.(next);
    } else {
      setLocalOpen(next);
    }
  }

  function toggleOpen() {
    if (isHeld) {
      // The owner opens it by re-rendering with `held` false; nothing opens locally.
      setStored(true);
      p.onOpenHeld?.();
      return;
    }
    const next = !open;
    setStored(next);
    scrollOnOpenRef.current = inSheet && next;
    if (!next && !inSheet) p.onCloseYielded?.();
  }

  return {
    inSheet, isHeld, open, toggleOpen,
  };
}

/**
 * The strip's presses: a label, a bar, a High-water tick and a collapsed-row day. A press that MOVES the window
 * parks focus on the strip root BEFORE it changes it (the press can unmount the very button pressed); a press in
 * place leaves focus where it is. A locked row never moves the window or picks: it parks focus and calls
 * {@code onToggleType(type, stripRoot)}.
 *
 * @param {object} p the strip's props, defaults applied
 * @param {?HTMLElement} node the strip root
 * @returns {{label: Function, bar: Function, tick: Function, day: Function}}
 */
export function useStripPresses(p, node) {
  const { grid } = p;
  const parkFocus = () => node?.focus({ preventScroll: true });
  const onCurrent = (type) => p.currentTypes.includes(type);

  /** A locked row is a popover door: the window does not move and nothing is picked. */
  function pressLocked(topicRow) {
    parkFocus();
    p.onToggleType(topicRow.type, node);
  }

  function label(topicRow) {
    if (p.lockedTopicTypes.includes(topicRow.type)) {
      pressLocked(topicRow);
      return;
    }
    const target = labelTarget(grid, topicRow, onCurrent(topicRow.type));
    if (!target) return;
    if (target.toggle) {
      // The label stays mounted and keeps focus where it is.
      p.onToggleType(topicRow.type);
      return;
    }
    parkFocus();
    p.onPick(topicRow.type, grid.columns[target.column].row, movedMessage(grid, topicRow, target.column));
  }

  function bar(topicRow, theBar) {
    if (p.lockedTopicTypes.includes(topicRow.type)) {
      pressLocked(topicRow);
      return;
    }
    const target = barTarget(grid, theBar, onCurrent(topicRow.type));
    if (!target) return;
    if (target.stay) {
      // Selecting where the reader already is: nothing unmounts, focus stays on the bar.
      p.onPick(topicRow.type, null, null);
      return;
    }
    parkFocus();
    p.onPick(topicRow.type, grid.columns[target.column].row, movedMessage(grid, topicRow, target.column));
  }

  function tick(theTick) {
    if (theTick.current) return;
    parkFocus();
    p.onSelectHw?.(theTick.row, `Window moved to ${theTick.dow} high water ${theTick.time}`);
  }

  function day(d) {
    if (d.current || !d.target) return;
    // The window moves: park focus on the strip root first (the focus rule above), as a bar press does.
    parkFocus();
    p.onJumpToDay?.(d.target.row, `Window moved to ${d.target.word}`);
  }

  return {
    label, bar, tick, day,
  };
}

/**
 * Everything the strip's view needs besides its root node and header ref: ids, open state, effects and presses.
 *
 * @param {object} p the strip's props, defaults applied
 * @param {?HTMLElement} node the strip root
 * @returns {object} the strip's state, see the fields below
 */
export default function useTopicStrip(p, node) {
  const gridId = useId();
  const heldId = useId();
  const scrollOnOpenRef = useRef(false);
  const {
    inSheet, isHeld, open, toggleOpen,
  } = useStripOpenState(p, scrollOnOpenRef);
  useStripHeightReport(node, p.onHeightChange, inSheet);
  useScrollIntoViewOnOpen(scrollOnOpenRef, open, node);
  const presses = useStripPresses(p, node);
  return {
    gridId,
    heldId,
    inSheet,
    isHeld,
    open,
    toggleOpen,
    presses,
    describedBy: isHeld && p.heldReason ? heldId : undefined,
  };
}
