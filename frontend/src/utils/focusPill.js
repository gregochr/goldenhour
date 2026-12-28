import { MAP_PANE_SELECTOR } from './mapForeignModal.js';

/**
 * Puts focus on the window pill, or on the map pane where the pill is not drawn (the compact shape hides the picker row
 * while a place is open; a focus() on a hidden control is silently refused and focus would fall to the page).
 *
 * @param {?HTMLElement} pill the window control's pill
 */
export function focusPill(pill) {
  if (!pill) return;
  pill.focus({ preventScroll: true });
  if (document.activeElement !== pill) {
    pill.closest?.('[data-map-screen]')?.querySelector(MAP_PANE_SELECTOR)?.focus({ preventScroll: true });
  }
}
