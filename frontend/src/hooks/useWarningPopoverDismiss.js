import { useEffect, useRef } from 'react';
import { useOutsideDismiss, isInsideMapFrame } from './useOutsideDismiss.js';
import { foreignModalOverPaneOf } from '../utils/mapForeignModal.js';

/**
 * Whether a press inside the Leaflet container landed on a control or a mark (a place label, a marker) rather than bare
 * ground. The zoom, home and credit controls are left alone, as panning is; bare ground is Leaflet's own click, which the
 * ground-click controller answers (so one tap never both closes and deselects).
 */
function closesFromLeaflet(target) {
  return !target.closest('.leaflet-control-container')
    && Boolean(target.closest('button, [role="button"], .leaflet-marker-icon, .leaflet-interactive'));
}

/**
 * The warning popover's "tap anywhere else": the map's own chrome and its labels through a capture-phase click, and the
 * page outside the frame through the shared outside-press rule (Ask, the guide and foreign modals stay exempt).
 * Never a document `mousedown` on the map: it would commit before Leaflet's click, and one tap would also deselect.
 *
 * @param {object} args
 * @param {boolean} args.open a popover is open
 * @param {{current: ?Element}} args.rootRef the chips' group, which holds the chips and the popover
 * @param {?Function} args.onClose closes the popover
 */
export function useWarningPopoverDismiss({ open, rootRef, onClose }) {
  const closeRef = useRef(onClose);
  useEffect(() => { closeRef.current = onClose; }, [onClose]);
  useOutsideDismiss({ open, rootRef, onDismiss: () => closeRef.current?.() });
  useEffect(() => {
    if (!open) return undefined;
    function onDocClick(event) {
      const target = event.target;
      if (!(target instanceof Element) || !isInsideMapFrame(target)) return;
      if (rootRef.current?.contains(target)) return;
      if (target.closest('.leaflet-container') && !closesFromLeaflet(target)) return;
      if (foreignModalOverPaneOf(rootRef.current)) return;
      closeRef.current?.();
    }
    document.addEventListener('click', onDocClick, true);
    return () => document.removeEventListener('click', onDocClick, true);
  }, [open, rootRef]);
}
