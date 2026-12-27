import PropTypes from 'prop-types';
import { useMapEvents } from 'react-leaflet';

/**
 * The peek sheet's map-touch collapse (map-mobile-sheet-plan.md §3 M2 task 7, README rule 4 — "Any
 * map interaction closes the sheet"). A `useMapEvents` child, deliberately NOT
 * `useOutsideDismiss` (§1 #11): that hook skips any press inside the map frame ON PURPOSE (the
 * drilldown panels' own persistence rule), which is the exact opposite of what the peek sheet
 * needs — it is chrome, not a panel, and the whole point of collapsing on a map touch is that the
 * touch WAS inside the frame.
 *
 * <p>Listens to Leaflet's own {@code mousedown}/{@code touchstart}/{@code dragstart}/
 * {@code zoomstart} rather than a DOM listener on the pane, so a press that starts on the MAP
 * itself (panning, a pinch-zoom) collapses the sheet while a press inside the sheet's own DOM
 * subtree — outside the Leaflet container entirely — never reaches these handlers at all.
 *
 * <p>⚠️ This listener alone is not sufficient (a Codex finding on the plan's M0): a chip or pin
 * press calls {@code L.DomEvent.disableClickPropagation} and invokes {@code selectMapLocation}
 * directly, so it never reaches Leaflet's own {@code mousedown}. The SECOND half of rule 4 is the
 * {@code selectedLocationName} effect above this component, which collapses the sheet whenever a
 * selection is installed, whatever installed it.
 *
 * <p><b>With Ask's section expanded this is "minimise", and it is the same write</b> (F4, plan §2.7's
 * table): the section closes ({@code openMapMenu → null}) and the conversation, not this listener,
 * decides whether the reader is left with the four buttons (nothing settled) or the minimised line (an answer).
 * The one exemption {@code open} carries is an answer still being fetched — the table is silent on it
 * and the mock leaves it open: collapsing then would hide the only sign the question is out.
 */
export default function SheetDismissOnMapTouch({ open, onCollapse, ownMoveUntil }) {
  // ⚠️ A `zoomstart` is not always a hand. Leaflet fires one for ANY zoom, programmatic included, and
  // Ask's camera flies to a new answer's picks and to a chosen pick's card — which, ungated, minimised
  // the very answer that had just landed (and the card the reader had just chosen) the instant the
  // camera moved. The camera stamps the end of each of its own moves into `ownMoveUntil`; a zoom
  // inside that window is its, and says nothing about the reader. A press, a touch and a drag are
  // only ever a hand, so those are never gated (the camera's own `dragstart` reasoning).
  const ownZoom = () => Date.now() < ownMoveUntil.current;
  useMapEvents({
    mousedown: () => { if (open) onCollapse(); },
    touchstart: () => { if (open) onCollapse(); },
    dragstart: () => { if (open) onCollapse(); },
    zoomstart: () => { if (open && !ownZoom()) onCollapse(); },
  });
  return null;
}

SheetDismissOnMapTouch.propTypes = {
  open: PropTypes.bool.isRequired,
  onCollapse: PropTypes.func.isRequired,
  ownMoveUntil: PropTypes.shape({ current: PropTypes.number }).isRequired,
};
