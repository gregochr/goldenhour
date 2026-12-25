import { useEffect, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import L from 'leaflet';
import { useMap } from 'react-leaflet';
import { panelFitPadding } from '../../../utils/mapCallout.js';
import {
  containerIsUnsized, fitAndAnnounce, holdUntilResize, panelPx, VIEW_FRAMED_EVENT, VIEW_TAKEN_EVENT,
} from './cameraGeometry.js';

/**
 * Makes the fit and says the view is framed. The reader's own press ({@code onTakeView}) is never announced, so the open
 * place is not panned back to (as in {@code HeatBoundsController}).
 */
function frame(map, fit, onTakeView) {
  if (onTakeView) {
    onTakeView();
    map.fire?.(VIEW_TAKEN_EVENT);
    fit();
  } else fitAndAnnounce(map, fit);
  map.fire?.(VIEW_FRAMED_EVENT);
}

/** Nothing to move to: a door kept the places already on screen, which is its frame. Said once. */
function sayKept(map, key, appliedKey) {
  if (key === appliedKey.current) return undefined;
  appliedKey.current = key;
  map.fire?.(VIEW_FRAMED_EVENT);
  return undefined;
}

/**
 * Fits the map to a region's locations when handed off from a Plan-tab bet card.
 * The {@code key} (a monotonic nonce) lets the same region re-fit on repeat taps. {@code target.instant} marks the
 * door that was waiting when the map first mounted: it jumps. {@code target.opensPlace} marks a door about to open a
 * place: the fit leaves the panel's room though it is not up yet, if it would dock ({@code panelWouldDock}).
 * {@code target.keep} moves nothing and only says the view is framed.
 */
export default function FitBoundsController({
  target, active = true, onProgrammaticMove = undefined, placePanelOpen = false, onTakeView = undefined,
  panelWouldDock = false,
}) {
  const map = useMap();
  const appliedKey = useRef(null);
  // Bumped by Leaflet's own `resize` while a fit is held at 0x0 (see `HeatBoundsController`'s `sizeTick`).
  const [sizeTick, setSizeTick] = useState(0);
  useEffect(() => {
    if (target?.keep) return sayKept(map, target.key, appliedKey);
    // `active` is `panelShown`. A fit on a hidden pane reads Leaflet's cached 0x0 size, whose zoom is NaN,
    // then Infinity, then clamped to `maxZoom` (12): the door landed zoomed right in. So hold the target
    // until the pane shows, and re-measure right before fitting. `invalidateSize` may pan from the stale
    // size; harmless, the absolute fit that follows overrides it.
    if (!active || !target?.points?.length || target.key === appliedKey.current) return undefined;
    // `active` (`panelShown`) starts true and falls only on the pane's first ResizeObserver tick, so a pane
    // mounted behind `hidden` (the reader closed the view before the lazy chunk landed) is "active" at 0x0 for
    // a moment. Hold, leaving `appliedKey` alone, and wake on Leaflet's `resize` once the box is real.
    if (containerIsUnsized(map)) return holdUntilResize(map, setSizeTick);
    appliedKey.current = target.key;
    onProgrammaticMove?.();
    map.invalidateSize?.({ animate: false });
    // A door that frames two points (home and its best place) brings its own insets and a lower zoom cap, so two
    // close points do not crop in and neither sits under the callout, the header or the phone's peek sheet.
    const rightInset = panelPx(map, placePanelOpen || (target.opensPlace && panelWouldDock));
    // ⚠️ The map's first frame is not animated: Leaflet's animated fit is a CSS zoom whose end handler writes this
    // view back, and a `flyTo` (the Ask camera) starting in the same commit does not cancel it.
    const animate = !target.instant;
    const options = target.paddingTopLeft
      ? {
        paddingTopLeft: target.paddingTopLeft,
        paddingBottomRight: [target.paddingBottomRight[0] + rightInset, target.paddingBottomRight[1]],
        maxZoom: target.maxZoom,
        animate,
      }
      : { ...panelFitPadding([60, 60], rightInset), maxZoom: 12, animate };
    const fit = () => map.fitBounds(L.latLngBounds(target.points), options);
    frame(map, fit, target.readerPick ? onTakeView : null);
    return undefined;
    // Only re-fit when the handoff key changes (or the pane shows), not on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target?.key, active, sizeTick]);
  return null;
}

FitBoundsController.propTypes = {
  placePanelOpen: PropTypes.bool,
  target: PropTypes.shape({
    points: PropTypes.arrayOf(PropTypes.arrayOf(PropTypes.number)),
    key: PropTypes.string,
    maxZoom: PropTypes.number,
    paddingTopLeft: PropTypes.arrayOf(PropTypes.number),
    paddingBottomRight: PropTypes.arrayOf(PropTypes.number),
    instant: PropTypes.bool,
    opensPlace: PropTypes.bool,
    readerPick: PropTypes.bool,
    keep: PropTypes.bool,
  }),
  active: PropTypes.bool,
  onProgrammaticMove: PropTypes.func,
  onTakeView: PropTypes.func,
  panelWouldDock: PropTypes.bool,
};
