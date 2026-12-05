import PropTypes from 'prop-types';
import { useMapEvents } from 'react-leaflet';

/**
 * Closes the tide upsell popover on a HAND pan or zoom (tide-pro-gate-plan.md §6.1): the
 * {@link SheetDismissOnMapTouch} pattern, minus the press listeners (a plain click has its own route,
 * {@code MapBackgroundClickController}). A {@code dragstart} is only ever a hand; a {@code zoomstart}
 * is a hand only outside the stamped windows of the programmatic moves ({@code ownMoveUntil}: Ask's
 * camera, and {@code MapView}'s own fly-to / fit-bounds), so a window change or Ask's camera never
 * closes it.
 */
export default function TideUpsellDismissOnMapMove({ open, onClose, ownMoveUntil }) {
  const ownMove = () => ownMoveUntil.some((clock) => Date.now() < clock.current);
  useMapEvents({
    dragstart: () => { if (open) onClose(); },
    zoomstart: () => { if (open && !ownMove()) onClose(); },
  });
  return null;
}

TideUpsellDismissOnMapMove.propTypes = {
  open: PropTypes.bool.isRequired,
  onClose: PropTypes.func.isRequired,
  ownMoveUntil: PropTypes.arrayOf(PropTypes.shape({ current: PropTypes.number })).isRequired,
};
