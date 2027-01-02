import { useState, useRef, useEffect, useCallback } from 'react';

/**
 * The expanded panel's width in pixels at normal text — the `w-72` on the panel's own element — used only where the
 * panel cannot be measured. It is measured first: `w-72` is in rem (and capped to the screen), so enlarged text moves it.
 */
const PANEL_WIDTH_PX = 288;
/** Minimum gap the panel keeps from either viewport edge. */
const PANEL_VIEWPORT_MARGIN_PX = 8;

/**
 * The health panel's open state, position and dismissal, shared by the pill and the phone's dot.
 *
 * <p>Uncontrolled unless {@code open} is passed. While open, the panel is placed from the trigger and replaced on
 * scroll and resize, and an outside press or Escape closes it.
 *
 * @param {object}    props
 * @param {boolean}  [props.open]          controlled open state
 * @param {Function} [props.onOpenChange]  told of every change of the open state
 * @returns {{open: boolean, setOpen: Function, panelPos: {top: number, right: number},
 *   pillRef: {current: ?HTMLElement}, panelRef: {current: ?HTMLElement}}} the state and the two refs to attach
 */
export function useHealthPopover({ open: openProp, onOpenChange }) {
  // Uncontrolled by default. The phone masthead controls it (compact-chrome plan R1): its trigger is
  // an 8px dot, and the ⋯ menu's status line opens the same panel, so the open state lives above both.
  const [innerOpen, setInnerOpen] = useState(false);
  const controlled = openProp !== undefined;
  const open = controlled ? openProp : innerOpen;
  const setOpen = useCallback((next) => {
    const value = typeof next === 'function' ? next(open) : next;
    if (!controlled) setInnerOpen(value);
    onOpenChange?.(value);
  }, [open, controlled, onOpenChange]);
  const [panelPos, setPanelPos] = useState({ top: 0, right: 0 });
  const pillRef = useRef(null);
  const panelRef = useRef(null);

  const computePosition = useCallback(() => {
    if (!pillRef.current) return;
    const rect = pillRef.current.getBoundingClientRect();
    /**
     * The panel is right-anchored to the pill, then pulled back so its LEFT edge stays on screen.
     *
     * <p>Two clamps that pull in opposite directions, and the second is not decorative. The first
     * keeps a pill near the right edge from pushing the panel off that side. The second exists
     * because the panel is anchored to the pill's right edge, not the viewport's — so how far off
     * the left it hangs is a function of how much sits to the RIGHT of the pill, which the panel
     * cannot see. In the masthead the cog and Sign out follow the pill, so at 390px the anchor put
     * the panel at left −45 and every label in it was clipped — measured on the running app, where
     * the whole left column read "nd started", "ase", "Tides".
     *
     * <p>The width is measured (this runs from an effect, so the panel is in the DOM), falling back to
     * {@code PANEL_WIDTH_PX}.
     */
    const width = panelRef.current?.offsetWidth || PANEL_WIDTH_PX;
    const maxRight = Math.max(
      PANEL_VIEWPORT_MARGIN_PX,
      window.innerWidth - width - PANEL_VIEWPORT_MARGIN_PX,
    );
    // Capped, and made to scroll, only where it would run off the foot of the screen (enlarged text): a panel that fits
    // is left alone, as a scroller clips its rounded corners differently.
    const room = window.innerHeight - rect.bottom - 6 - PANEL_VIEWPORT_MARGIN_PX;
    const tall = (panelRef.current?.scrollHeight ?? 0) > room;
    setPanelPos({
      scroll: tall ? { maxHeight: room, overflowY: 'auto' } : null,
      top: rect.bottom + 6,
      right: Math.min(Math.max(PANEL_VIEWPORT_MARGIN_PX, window.innerWidth - rect.right), maxRight),
    });
  }, []);

  useEffect(() => {
    if (!open) return;
    computePosition();

    function handleClickOutside(e) {
      if (
        pillRef.current && !pillRef.current.contains(e.target)
        && panelRef.current && !panelRef.current.contains(e.target)
      ) {
        setOpen(false);
      }
    }
    function handleScroll() { computePosition(); }
    function handleKeyDown(e) {
      if (e.key === 'Escape') setOpen(false);
    }

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('touchstart', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('scroll', handleScroll, true);
    window.addEventListener('resize', computePosition);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('touchstart', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('scroll', handleScroll, true);
      window.removeEventListener('resize', computePosition);
    };
  }, [open, computePosition, setOpen]);

  return { open, setOpen, panelPos, pillRef, panelRef };
}
