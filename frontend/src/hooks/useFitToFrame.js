import { useLayoutEffect } from 'react';
import { MAP_PANE_SELECTOR, MAP_SCREEN_SELECTOR } from '../utils/mapForeignModal.js';

/** The gap kept between a panel's far edge and the frame's — the chrome's own 8px inset. */
export const FRAME_GAP_PX = 8;

/**
 * The custom property the stylesheet's `max-height` reads: `var(--wf-fit-room, 420px)` on the content-bounded
 * panels (Filters, legend) and `min(420px, var(--wf-fit-room, 420px))` on the list menus.
 */
export const FIT_ROOM_PROPERTY = '--wf-fit-room';

/** The map pane's attributes that change the room inside it (`--wf-place-w` hangs off `data-place-panel`). */
export const PANE_ATTRIBUTES = ['style', 'data-place-panel', 'data-topic-column', 'data-credit'];

/** The 36px window control, the top-left group's height while its own height is unpublished. */
const TL_FALLBACK_PX = 36;
/** Air kept between a `clearTopChrome` panel and the top-left chrome group. */
const TL_CLEARANCE_PX = 16;

/**
 * The positioned frame a panel's chrome hangs in. The toolbar (Fell F5f) is itself `position: relative` inside the
 * absolutely positioned top-left group, so its `offsetParent` is that group, whose bottom edge is the toolbar's: the
 * room would measure as nothing. Climb past the group to the frame it hangs in.
 *
 * @param {HTMLElement} chrome the anchor's parent
 * @param {HTMLElement} pane the map pane, the fallback where there is no layout (jsdom)
 * @returns {HTMLElement} the frame to measure against
 */
function frameOf(chrome, pane) {
  let frame = chrome.offsetParent ?? pane;
  while (frame && frame !== pane && frame.matches?.('[data-testid="wf-map-chrome-tl"]')) {
    frame = frame.offsetParent ?? pane;
  }
  return frame;
}

/**
 * The map pane an anchor is measured against, and whether the anchor sits inside it.
 *
 * <p>⚠️ The map VIEW's header sits OUTSIDE `.wf-map-tab` (the window control is portalled into it), so a control there
 * finds its pane through the view's own root, as `foreignModalOverPaneOf` does. Without this the window menu was never
 * fitted on the map view and ran 420px past a short frame.
 *
 * @param {?HTMLElement} anchor the control's root
 * @returns {{pane: ?Element, inPane: boolean}} the pane (null when there is none) and whether the anchor is inside it
 */
function paneOf(anchor) {
  const inside = anchor?.closest(MAP_PANE_SELECTOR) ?? null;
  const pane = inside ?? anchor?.closest(MAP_SCREEN_SELECTOR)?.querySelector(MAP_PANE_SELECTOR) ?? null;
  return { pane, inPane: inside != null };
}

/** The room a panel has between its anchored edge and the frame's edge it grows toward, less the gap. */
function roomFor({
  panel, pane, frame, direction, clearTopChrome,
}) {
  const frameRect = frame.getBoundingClientRect();
  const panelRect = panel.getBoundingClientRect();
  const tl = Number.parseFloat(frame.style?.getPropertyValue?.('--wf-chrome-tl-h')) || TL_FALLBACK_PX;
  const ceiling = Math.max(frameRect.top, 0) + (clearTopChrome ? tl + TL_CLEARANCE_PX : 0);
  // The Met Office credit bar stands at the map's foot while a warning shows (`--wf-credit-h`, on the pane).
  const credit = Number.parseFloat(pane.style?.getPropertyValue?.('--wf-credit-h')) || 0;
  return direction === 'up'
    ? panelRect.bottom - ceiling - FRAME_GAP_PX
    : Math.min(frameRect.bottom, window.innerHeight) - panelRect.top - FRAME_GAP_PX - credit;
}

/** Takes back what a self-placing panel wrote, so it is measured where the stylesheet puts it. */
function clearPlacement(panel) {
  panel.style.marginTop = '';
  panel.style.maxHeight = '';
}

/**
 * Runs {@code fit} again on a window resize and whenever the frame or the anchor's own box changes size. A panel that
 * places itself is also re-measured when its containing block grows (a chip row gaining a line) and when the pane's
 * published figures change (the credit's height, the docked panel), none of which resizes the frame.
 *
 * @returns {function(): void} stops all of it
 */
function remeasureOnChange({
  panel, pane, frame, chrome, fit, withTopChrome, selfPlacing,
}) {
  window.addEventListener('resize', fit);
  const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(fit);
  observer?.observe(frame);
  observer?.observe(chrome);
  const topChrome = withTopChrome ? frame.querySelector?.('[data-testid="wf-map-chrome-tl"]') : null;
  if (topChrome) observer?.observe(topChrome);
  let attributes = null;
  if (selfPlacing) {
    if (panel.offsetParent) observer?.observe(panel.offsetParent);
    attributes = new MutationObserver(fit);
    attributes.observe(pane, { attributes: true, attributeFilter: PANE_ATTRIBUTES });
  }
  return () => {
    window.removeEventListener('resize', fit);
    observer?.disconnect();
    attributes?.disconnect();
  };
}

/**
 * Caps a Map tab panel to the room its map frame has for it (less the credit bar's, `--wf-credit-h`, for a 'down' panel) (owner report, 2026-10-08: the Filters
 * popover ran past the bottom of a short frame, the frame clipped it, and its last rows could not
 * be reached). Measures, in a layout effect while the panel is open, the distance from the panel's
 * anchored edge to the frame edge it grows toward, less {@link FRAME_GAP_PX}, and writes it as
 * {@link FIT_ROOM_PROPERTY} on the panel. The stylesheet reads it beside `overflow-y: auto`, so
 * every row stays reachable by scrolling, by wheel and by Tab.
 *
 * <p>A MEASUREMENT write (the same escape hatch `MapTideStrip`'s `--tsh` uses): the room depends on
 * laid-out geometry no class can know. Re-measured on a window resize and whenever the frame or
 * the anchor's own box changes size.
 *
 * <p>Precondition: a 'down' panel is anchored by its top edge and an 'up' panel by its bottom edge
 * (`top: calc(100% + 6px)` / `bottom: calc(100% + 6px)`), so its height never moves the edge measured.
 *
 * <p>No floor: a panel given more than the room would be clipped again, which is the bug itself.
 * Nothing is written outside a map pane or with no panel mounted, leaving the stylesheet's 420px fallback.
 *
 * @param {{current: HTMLElement|null}} panelRef the panel element (mounted only while open)
 * @param {{current: HTMLElement|null}} anchorRef the control's root; its parent is the map chrome
 *   corner, whose offset parent is the positioned frame
 * @param {object} options
 * @param {'down'|'up'} [options.direction] 'down' for a panel hanging below its chip (room = panel
 *   top to frame bottom, bounded by the viewport); 'up' for one standing above it (room = frame top,
 *   bounded by the viewport, to panel bottom)
 * @param {boolean} options.open whether the panel is showing
 * @param {boolean} [options.disabled] true where the panel is something else (a phone sheet)
 * @param {function(HTMLElement): void} [options.onFit] for a panel that places itself further: called after each measure.
 *   The hook then also re-measures when the panel's containing block, the top-left chrome or the map pane's own
 *   attributes change, and clears the panel's inline {@code max-height} and {@code margin-top} before each measure.
 *   Must be a stable function.
 * @param {boolean} [options.clearTopChrome] for an 'up' panel: stop the room at the top-left chrome
 *   group's bottom edge plus 16px ({@code --wf-chrome-tl-h}, 36 while unpublished) rather than at the
 *   frame's top, so a tall bottom-left stack (the four-day strip) cannot let the panel grow over the
 *   window pill and the topic chips
 */
export function useFitToFrame(
  panelRef,
  anchorRef,
  {
    direction = 'down', open, disabled = false, clearTopChrome = false, onFit = undefined,
  },
) {
  useLayoutEffect(() => {
    if (!open || disabled) return undefined;
    const panel = panelRef.current;
    const anchor = anchorRef.current;
    const chrome = anchor?.parentElement;
    const { pane, inPane } = paneOf(anchor);
    if (!panel || !chrome || !pane) return undefined;
    // `offsetParent` is the positioned frame the chrome hangs in; the pane is the fallback where
    // there is none to read (jsdom, which has no layout). From the map view's header the frame IS the pane: the
    // header's chrome is no positioned frame to measure.
    const frame = inPane ? frameOf(chrome, pane) : pane;
    const fit = () => {
      if (onFit) clearPlacement(panel);
      const room = roomFor({
        panel, pane, frame, direction, clearTopChrome,
      });
      panel.style.setProperty(FIT_ROOM_PROPERTY, `${Math.max(Math.floor(room), 0)}px`);
      onFit?.(panel);
    };
    fit();
    return remeasureOnChange({
      panel, pane, frame, chrome, fit, withTopChrome: clearTopChrome || onFit != null, selfPlacing: onFit != null,
    });
  }, [panelRef, anchorRef, direction, open, disabled, clearTopChrome, onFit]);
}
