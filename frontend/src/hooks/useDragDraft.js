import { useRef, useState } from 'react';
import { rangeForDay } from '../utils/travelDays.js';

/** The cell a pointer event is over, if it is inside {@code grid}: the one under the pointer, else the event target. */
function cellAt(event, grid) {
  const hit = document.elementFromPoint?.(event.clientX, event.clientY) ?? event.target;
  const cell = hit instanceof Element ? hit.closest('[data-date]') : null;
  return cell && grid.contains(cell) ? cell : null;
}

/** Keeps the pointer's events coming to the grid while it drags. */
function capturePointer(grid, pointerId) {
  try {
    grid.setPointerCapture?.(pointerId);
  } catch {
    // No capture (a synthetic event): the drag still follows the pointer over the grid.
  }
}

/** The draft logic shared by a touch tap and Enter: the first day starts it, the second ends it. */
function pickDay(iso, { draft, draftSaving, onDraftChange }) {
  if (draftSaving) return;
  if (draft && !draft.end) onDraftChange({ start: draft.start, end: iso });
  else onDraftChange({ start: iso, end: null });
}

/**
 * How the Travel days calendar's days are picked: a mouse or pen drag across free days, a touch tap or Enter on two
 * days, and a press on an away day, which opens its range. It holds the drag in progress and remembers what the
 * pointer last did, so the click that follows a drag changes nothing more.
 *
 * @param {object} args
 * @param {{current: HTMLElement|null}} args.gridRef the grid
 * @param {Array<object>} args.ranges every served range
 * @param {{start: string, end: string|null}|null} args.draft the committed draft
 * @param {boolean} args.draftSaving whether the bar's Add range is in flight (drafting is then ignored)
 * @param {(draft: {start: string, end: string|null}|null) => void} args.onDraftChange sets or clears the draft
 * @param {(range: object, iso: string) => void} args.onSelectRange called when an away day is pressed
 * @param {(iso: string) => void} args.onCursor puts the cursor on a clicked day
 * @returns {{drag: {start: string, current: string}|null, activate: (iso: string) => void,
 *   cancelDraft: () => boolean, handlers: object}} the drag, the keyboard's pick and cancel, and the grid's pointer
 *   handlers
 */
export default function useDragDraft({
  gridRef, ranges, draft, draftSaving, onDraftChange, onSelectRange, onCursor,
}) {
  const dragRef = useRef(null);
  const lastPointerRef = useRef(null);
  const dragJustEndedRef = useRef(false);
  const [drag, setDrag] = useState(null);

  function activate(iso) {
    const range = rangeForDay(ranges, iso);
    if (range) onSelectRange(range, iso);
    else pickDay(iso, { draft, draftSaving, onDraftChange });
  }

  function endDrag() {
    dragRef.current = null;
    setDrag(null);
  }

  /** Escape: drops the drag and the committed draft. False when there was neither. */
  function cancelDraft() {
    if (!draft && !dragRef.current) return false;
    endDrag();
    if (draft) onDraftChange(null);
    return true;
  }

  function onPointerDown(event) {
    lastPointerRef.current = event.pointerType ?? 'mouse';
    dragJustEndedRef.current = false;
    if (event.button > 0) return;
    const grid = gridRef.current;
    grid.focus({ preventScroll: true });
    if (event.pointerType === 'touch') return;
    const cell = cellAt(event, grid);
    if (!cell || cell.dataset.away === 'true' || draftSaving) return;
    dragRef.current = { start: cell.dataset.date, current: cell.dataset.date };
    setDrag(dragRef.current);
    capturePointer(grid, event.pointerId);
  }

  function onPointerMove(event) {
    if (!dragRef.current) return;
    const cell = cellAt(event, gridRef.current);
    if (!cell || cell.dataset.date === dragRef.current.current) return;
    dragRef.current = { ...dragRef.current, current: cell.dataset.date };
    setDrag(dragRef.current);
  }

  function onPointerUp(event) {
    const active = dragRef.current;
    if (!active) return;
    const cell = cellAt(event, gridRef.current);
    const end = cell ? cell.dataset.date : active.current;
    endDrag();
    dragJustEndedRef.current = true;
    const [start, last] = active.start <= end ? [active.start, end] : [end, active.start];
    onDraftChange({ start, end: last });
  }

  function onClick(event) {
    const cell = event.target instanceof Element ? event.target.closest('[data-date]') : null;
    if (!cell || !gridRef.current.contains(cell)) return;
    if (dragJustEndedRef.current) {
      dragJustEndedRef.current = false;
      return;
    }
    const iso = cell.dataset.date;
    const range = rangeForDay(ranges, iso);
    if (range) {
      onCursor(iso);
      onSelectRange(range, iso);
    } else if (lastPointerRef.current === 'touch') {
      onCursor(iso);
      pickDay(iso, { draft, draftSaving, onDraftChange });
    }
  }

  return {
    drag,
    activate,
    cancelDraft,
    handlers: {
      onPointerDown, onPointerMove, onPointerUp, onPointerCancel: endDrag, onLostPointerCapture: endDrag, onClick,
    },
  };
}
