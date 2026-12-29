/**
 * The pane the selected-place ring paints into.
 *
 * <p>640: above Leaflet's marker pane (600) and the heat field and tiles beneath it, below the label layer's pane
 * (650, `mapLabelHooks`' `LABEL_PANE_Z`), so the ring is painted under every place label and never over a name.
 */
export const RING_PANE = 'wf-selring';
export const RING_PANE_Z = 640;

/**
 * The ring's pane, made once or found. A map that cannot make panes (a stub) has none.
 *
 * @param {?object} map the Leaflet map
 * @returns {?HTMLElement} the pane, or null
 */
export function ringPaneFor(map) {
  if (!map?.createPane) return null;
  const el = map.getPane?.(RING_PANE) || map.createPane(RING_PANE);
  if (el?.style) {
    el.style.zIndex = String(RING_PANE_Z);
    el.style.pointerEvents = 'none';
  }
  return el || null;
}
