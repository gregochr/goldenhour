import { useEffect, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { useMap } from 'react-leaflet';
import { panelFitPadding } from '../../../utils/mapCallout.js';
import {
  containerIsUnsized, fitAndAnnounce, holdUntilResize, panelPx, VIEW_TAKEN_EVENT,
} from './cameraGeometry.js';
import useViewTaken from './useViewTaken.js';

/** Baseline marker: the map was constructed inside a hidden (0x0) pane, so its opening fit is not trusted. */
const OPENED_UNSIZED = Symbol('opened-unsized');
/** Baseline marker: a jump was already standing at the first run (a door carried it), so the map did not open on it. */
const OPENED_ELSEWHERE = Symbol('opened-elsewhere');

/**
 * Whether the map's opening fit can be trusted as the baseline: it was measured at a real size, or the map cannot
 * say (a size-less test map).
 *
 * @param {object} map the Leaflet map
 * @returns {boolean}
 */
function openedSized(map) {
  const opened = map?.getSize?.();
  return !opened || opened.x > 0 || opened.y > 0;
}

/**
 * A door dropped a jump and frames for itself: the box that follows is taken as applied, once, hidden or not. A map
 * still waiting for its opening fit (built at 0x0) keeps waiting.
 *
 * @param {object} frame the mark last seen and the one handed in, the two applied refs, and this render's key and ask
 */
function adoptKeptView({ keptMark, keepViewMark, applied, appliedAsk, key, asked }) {
  if (keptMark.current === keepViewMark) return;
  keptMark.current = keepViewMark;
  if (applied.current === OPENED_UNSIZED) return;
  applied.current = key;
  appliedAsk.current = asked;
}

/**
 * One programmatic, non-animated fit: stamp the move, re-measure, then fit with the panel-aware padding.
 *
 * @param {object} map the Leaflet map
 * @param {number[][]} target the box to fit
 * @param {number[]} padding the padding, px
 * @param {boolean} placePanelOpen whether the docked place panel is open
 * @param {{onProgrammaticMove: ?Function, onTakeView: ?Function}} stamps {@code onProgrammaticMove} stamps the move
 *        as the camera's own; {@code onTakeView} is set for the reader's own region or area pick: the fit is then announced to nobody,
 *        and the selected place is not panned back to
 */
function jumpTo(map, target, padding, placePanelOpen, { onProgrammaticMove, onTakeView = null }) {
  onProgrammaticMove?.();
  map.invalidateSize?.({ animate: false });
  const fit = () => map.fitBounds(target, { ...panelFitPadding(padding, panelPx(map, placePanelOpen)), animate: false });
  if (!onTakeView) {
    fitAndAnnounce(map, fit);
    return;
  }
  onTakeView();
  map.fire?.(VIEW_TAKEN_EVENT);
  fit();
}

/**
 * Fits the map to a bounds box, once per nonce, WITHOUT animating.
 *
 * <p>⚠️ `{animate: false}` is the bundle's own trap and it is not a preference. A heavy field
 * paint in the same frame as an animated `fitBounds` forces layout mid-transition and strands
 * Leaflet at the old view — so the toolbar's labels would change while the map never moved. A jump
 * is honest; a silent no-op is not.
 *
 * <p>Separate from `FitBoundsController` rather than a flag on it: that one answers a Plan-tab
 * handoff, animates deliberately, and caps the zoom at 12 so a one-location region does not slam to
 * street level. This one answers a framing control, where an animation is the defect and a cap
 * would stop "My area" actually showing your area.
 *
 * <p>`padding` defaults to the area/whole-catalogue segment's own `[28, 28]` — unchanged from
 * before this prop existed. The Regions jump list (map-tab-v2-plan.md §3 P11) passes `[40, 40]`
 * instead, matching the design bundle's own `jumpTo` (`docs/design/map-tab-v2/map-tab-v2.js`), which
 * pads a region's own, generally tighter box more generously than the wider area/catalogue box needs.
 */
export default function HeatBoundsController({
  bounds, nonce, padding = [28, 28], onProgrammaticMove = undefined, active = true, fallbackBounds = null,
  placePanelOpen = false, onTakeView = null, ownMoveUntil = undefined, readerMark = '',
  doorNonce = null, tappedMark = 0, jumpStanding = false, keepViewMark = 0,
}) {
  const map = useMap();
  const takenRef = useViewTaken(map, ownMoveUntil);
  // The reader changed what the framing is (their origin, home, drive times or sub-region picks): the bounds that
  // follow are theirs to see, whatever took the view before. Declared before the fit, for the same commit. Only a
  // CHANGE clears, here and for a door: StrictMode runs the mount effects twice, and the second pass would forget a
  // frame made between the two.
  const lastMark = useRef(readerMark);
  useEffect(() => {
    if (lastMark.current === readerMark) return;
    lastMark.current = readerMark;
    takenRef.current = false;
  }, [readerMark, takenRef]);
  // A new door, not a withdrawn one: a handoff cleared behind the reader leaves what they are looking at taken.
  const lastDoor = useRef(doorNonce);
  useEffect(() => {
    if (lastDoor.current === doorNonce) return;
    lastDoor.current = doorNonce;
    if (doorNonce != null) takenRef.current = false;
  }, [doorNonce, takenRef]);
  // A place the reader tapped, which stays theirs once closed: the panel may have panned to it.
  useEffect(() => { if (tappedMark > 0) takenRef.current = true; }, [tappedMark, takenRef]);
  /** The framing asked for, apart from its box: a press bumps the nonce, a region jump brings its own padding. */
  const asked = `${nonce}|${padding}`;
  const appliedAsk = useRef(asked);
  /**
   * The framing already applied, as a value rather than a "have I run yet" boolean.
   *
   * <p>Two things follow, and both were review findings. A `useRef(false)` armed flag is NOT
   * StrictMode-safe — dev double-invokes the effect and the ref survives, so the second run fires
   * the very camera move the guard exists to skip. And keying on the nonce alone made the opening
   * framing depend on a race: `heat.areaBounds` is null until the briefing and the reach matrix have
   * both landed, so a reader who opened the Map tab first got the whole-of-Britain box for the rest
   * of the session, with the only correction hidden behind a segment that is itself absent without a
   * home. Comparing the applied VALUE fixes both: the first run records what `MapContainer` already
   * opened on, and any later change — the area arriving, or a segment press bumping the nonce —
   * re-frames exactly once.
   */
  const applied = useRef(null);
  const key = `${nonce}|${JSON.stringify(bounds)}`;
  const keptMark = useRef(keepViewMark);
  /**
   * Bumped by Leaflet's own `resize` while a fit is held at 0x0, so the effect re-runs without relying on the
   * pane's ResizeObserver flipping `active` (a browser may skip that initial 0x0 observation).
   */
  const [sizeTick, setSizeTick] = useState(0);
  useEffect(() => {
    if (applied.current === null) {
      // MapContainer fitted its opening bounds at construction against whatever box Leaflet measured then.
      // Built inside a hidden panel that box was 0x0 and the fit clamped to maxZoom: never adopt it as the
      // baseline, so the current key replays once the pane is shown.
      // Nor when a jump already stands: a door applies before this controller mounts, while `MapContainer` opened
      // on the area (or catalogue) box. Adopting the jump's key there would leave the region never framed.
      if (openedSized(map) && !jumpStanding) {
        applied.current = key;
        return undefined;
      }
      applied.current = openedSized(map) ? OPENED_ELSEWHERE : OPENED_UNSIZED;
    }
    adoptKeptView({ keptMark, keepViewMark, applied, appliedAsk, key, asked });
    if (applied.current === key) return undefined;
    // Hidden pane: Leaflet holds a cached 0x0 size, so a fit now would clamp to the map's maxZoom. Leave
    // `applied` alone so the change replays once `active` turns true.
    if (!active) return undefined;
    // `panelShown` starts true and only falls on the pane's first ResizeObserver tick, so read the box too.
    // Never make a view move (fit, fly, zoom) on a 0x0 container: Leaflet computes NaN and clamps or throws.
    // Hold, and wake on Leaflet's `resize`, which `invalidateSize` fires once the box really changes.
    if (containerIsUnsized(map)) return holdUntilResize(map, setSizeTick);
    // A box that changed with nothing asked for it is data landing (drive times, a poll): adopted without moving once
    // the view has been taken.
    const pressed = appliedAsk.current !== asked;
    appliedAsk.current = asked;
    if (!pressed && takenRef.current) {
      applied.current = key;
      return undefined;
    }
    const wasUnsized = applied.current === OPENED_UNSIZED;
    applied.current = key;
    if (typeof map?.fitBounds !== 'function') return undefined;
    if (!bounds) {
      // No heat field, but the map was built unsized and sits at maxZoom: refit to the catalogue box
      // MapContainer itself was given.
      if (wasUnsized && fallbackBounds) {
        jumpTo(map, fallbackBounds, [60, 60], placePanelOpen, { onProgrammaticMove });
      }
      return undefined;
    }
    // A programmatic move: the tide upsell's map-move close must not read its zoom as a hand's.
    // Re-measure first (see `FitBoundsController`); the optional call keeps size-less test maps working.
    jumpTo(map, bounds, padding, placePanelOpen, { onProgrammaticMove, onTakeView });
    // A framing of its own leaves nothing taken from it (`jumpTo` announces the reader's reframe as a taken view).
    takenRef.current = false;
    return undefined;
    // Keyed on the composed value, not on the bounds ARRAY identity, which is rebuilt on every poll.
    // `padding` is deliberately NOT a dependency either: it always changes in lockstep with `bounds`
    // (both are derived from the SAME `jumpFitOverride` presence one level up), so the closure read
    // here is never stale at the moment `key` actually changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, active, sizeTick, keepViewMark]);
  return null;
}

HeatBoundsController.propTypes = {
  bounds: PropTypes.arrayOf(PropTypes.arrayOf(PropTypes.number)),
  nonce: PropTypes.number,
  padding: PropTypes.arrayOf(PropTypes.number),
  onProgrammaticMove: PropTypes.func,
  onTakeView: PropTypes.func,
  ownMoveUntil: PropTypes.arrayOf(PropTypes.shape({ current: PropTypes.number })),
  readerMark: PropTypes.string,
  doorNonce: PropTypes.number,
  tappedMark: PropTypes.number,
  jumpStanding: PropTypes.bool,
  keepViewMark: PropTypes.number,
  placePanelOpen: PropTypes.bool,
  active: PropTypes.bool,
  fallbackBounds: PropTypes.arrayOf(PropTypes.arrayOf(PropTypes.number)),
};
