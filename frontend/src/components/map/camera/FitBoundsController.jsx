import { useEffect, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import L from 'leaflet';
import { useMap } from 'react-leaflet';
import { panelFitPadding } from '../../../utils/mapCallout.js';
import useChromeRefit from './useChromeRefit.js';
import {
  chromeFootOf, containerIsUnsized, fitAndAnnounce, holdUntilResize, panelPx, topUnderChrome, VIEW_FRAMED_EVENT,
  VIEW_TAKEN_EVENT,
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
 * A door's fit options, and the top inset it took from the chrome (null when it takes none). A door that frames two points
 * (home and its best place) brings its own insets and a lower zoom cap, so two close points do not crop in and neither
 * sits under the callout, the header or the phone's peek sheet.
 */
function fitOptionsFor(map, target, rightInset) {
  // ⚠️ The map's first frame is not animated: Leaflet's animated fit is a CSS zoom whose end handler writes this
  // view back, and a `flyTo` (the Ask camera) starting in the same commit does not cancel it.
  const animate = !target.instant;
  if (!target.paddingTopLeft) {
    return { options: { ...panelFitPadding([60, 60], rightInset), maxZoom: 12, animate }, under: null };
  }
  const options = {
    paddingTopLeft: target.paddingTopLeft,
    paddingBottomRight: [target.paddingBottomRight[0] + rightInset, target.paddingBottomRight[1]],
    maxZoom: target.maxZoom,
    animate,
  };
  if (!target.clearChrome) return { options, under: null };
  const under = topUnder(map, options);
  return { options: { ...options, paddingTopLeft: [options.paddingTopLeft[0], under] }, under };
}

/** The top inset for these options with the chrome as it stands. */
function topUnder(map, options) {
  return topUnderChrome({
    top: options.paddingTopLeft[1],
    bottom: options.paddingBottomRight[1],
    chromeFoot: chromeFootOf(map),
    frameHeight: map.getSize().y,
  });
}

/** The second fit: only if the inset it would use has moved. Jumps, and says so as it goes. */
function refitter(map, points, options, onProgrammaticMove) {
  const used = options.paddingTopLeft[1];
  return () => {
    // Against the inset the first fit used: a chrome that shrank since leaves the places clear as they are.
    const top = topUnder(map, options);
    if (top <= used) return false;
    onProgrammaticMove?.();
    const next = { ...options, paddingTopLeft: [options.paddingTopLeft[0], top], animate: false };
    fitAndAnnounce(map, () => map.fitBounds(L.latLngBounds(points), next));
    return true;
  };
}

/**
 * Fits the map to a region's locations when handed off from a Plan-tab bet card.
 * The {@code key} (a monotonic nonce) lets the same region re-fit on repeat taps. {@code target.instant} marks the
 * door that was waiting when the map first mounted: it jumps. {@code target.opensPlace} marks a door about to open a
 * place: the fit leaves the panel's room though it is not up yet, if it would dock ({@code panelWouldDock}).
 * {@code target.keep} moves nothing and only says the view is framed. {@code target.clearChrome} (a phone's show-all door)
 * puts the top inset under the chrome as it stands, and once more if that changes soon after ({@code useChromeRefit}).
 */
export default function FitBoundsController({
  target, active = true, onProgrammaticMove = undefined, placePanelOpen = false, onTakeView = undefined,
  panelWouldDock = false, chromeNonce = 0, placeSelected = false,
}) {
  const map = useMap();
  const appliedKey = useRef(null);
  // Bumped by Leaflet's own `resize` while a fit is held at 0x0 (see `HeatBoundsController`'s `sizeTick`).
  const [sizeTick, setSizeTick] = useState(0);
  const armRefit = useChromeRefit({ nonce: chromeNonce, active, selected: placeSelected });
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
    const rightInset = panelPx(map, placePanelOpen || (target.opensPlace && panelWouldDock));
    const { options, under } = fitOptionsFor(map, target, rightInset);
    const fit = () => map.fitBounds(L.latLngBounds(target.points), options);
    frame(map, fit, target.readerPick ? onTakeView : null);
    if (under) armRefit(refitter(map, target.points, options, onProgrammaticMove));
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
    clearChrome: PropTypes.bool,
  }),
  active: PropTypes.bool,
  onProgrammaticMove: PropTypes.func,
  onTakeView: PropTypes.func,
  panelWouldDock: PropTypes.bool,
  chromeNonce: PropTypes.number,
  placeSelected: PropTypes.bool,
};
