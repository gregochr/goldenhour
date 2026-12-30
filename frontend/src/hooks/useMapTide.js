/**
 * The Map's tide gate and what hangs off the map's own viewport: {@link useMapTideBounds} (what Leaflet reports),
 * {@link useMapTideCues} (whether a tide cue is drawn), {@link useTidePulse} (the phone button's one-shot) and
 * {@link useTideHandOff} (the places handed back to the bounds handler). Four calls in MapView, in that order, because
 * the upsell reads the cues and its effects precede the pulse's, and the hand-off reads the labelled spots.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { EVENT_KIND } from '../utils/mapEvents.js';
import { coastalInView, tideViewSignature } from '../utils/mapTideFit.js';
import { tideVisible } from '../utils/mapPeek.js';
import { isCoastalTidalLocation } from '../utils/mapCallout.js';
import { oneLightWord } from '../utils/locationTypes.js';

/** The viewport's refs, its changed-answer counter and the one handler the bounds tracker is handed. */
export function useMapTideBounds() {
  /**
   * The TAB's own viewport, as the raw Leaflet `LatLngBounds` object, not a plain
   * `[south, west, north, east]` array. `mapTideFit.stripModel` needs a real {@code pad}/{@code contains} pair (tide-window-plan.md
   * §1 #8: "no `bounds.pad()` existed anywhere in this codebase before this increment"), which
   * Leaflet's own object already supplies — converting to and back from a plain array would only
   * lose that.
   *
   * <p>⚠️ <b>Held in a ref; only its DERIVED answers are state</b> (performance-review-2026-10 P4d, F19).
   * {@code BoundsTracker} reports on every {@code moveend}/{@code zoomend}, and a plain state here
   * re-rendered all of {@code MapView} on each one. Three readers need the viewport: the tide strip, the
   * phone tide-cue gate ({@code hasCoastalInViewForCues}) and the peek pulse's seed. Each needs only what
   * {@code tideViewSignature} captures (whether the gate pool has a coastal place in view, and which strip
   * places are), so {@code handleTideBounds} stores the raw bounds in the ref and bumps
   * {@code tideBoundsVersion} only when that signature differs from the one the last render drew. The
   * first report always bumps (the signature ref starts null), which is the seed the pulse needs. A render
   * for any other reason reads the latest ref, so nothing is ever stale: an unchanged signature means the
   * same answers. The ref pair is refreshed by {@link useTideHandOff}.
   */
  const tideBoundsRef = useRef(null);
  const tideRenderedSigRef = useRef(null);
  const tidePoolsRef = useRef(null);
  const [tideBoundsVersion, setTideBoundsVersion] = useState(0);
  const handleTideBounds = useCallback((b) => {
    tideBoundsRef.current = b;
    const pools = tidePoolsRef.current;
    const drawn = tideRenderedSigRef.current;
    if (pools != null && drawn != null && drawn === tideViewSignature(b, pools.gatePool, pools.stripPool)) return;
    setTideBoundsVersion((v) => v + 1);
  }, []);

  return {
    tideBoundsRef, tideRenderedSigRef, tidePoolsRef, tideBoundsVersion, handleTideBounds,
  };
}

/** Whether a tide cue is drawn, and whether the phone's Tide button is on offer. */
export function useMapTideCues({
  activeMapEvent, scopedVisibleLocations, tideViewBounds, evVerdicts, isMobile, mapTideMode, tideLocked,
}) {
  /**
   * The phone tide-visibility rule's own three inputs (map-mobile-sheet-plan.md §3 M5 task 1) —
   * computed from the UNDECORATED spot list, never from `labelSpots` (`useMapSpots`): `labelSpots` is what
   * `tideCuesOn` DECIDES (it carries `tideTier` only when this is true), so reading it here would
   * be a cycle (a Codex finding on the plan's M0). `scopedVisibleLocations` already carries
   * `lat`/`lon` and everything `isCoastalTidalLocation` needs, before any tide decoration exists.
   *
   * <p>`hasCoastalInView` is a BOOLEAN (`.length > 0`), never the filtered array itself —
   * `mapTideFit.coastalInView` returns the array, and an empty array is truthy, so passing it
   * straight into the gate would keep the tide on after a pan inland.
   *
   * <p>Desktop/tablet never read this at all: `tideCuesOn` short-circuits on `!isMobile` before
   * `tideVisible` is even called, so a Poor window's `data-tide` is untouched there whatever the
   * saved mode is (plan §5 D-6, README Verify 6's invariance).
   */
  const tideAvailableForCues = activeMapEvent?.kind === EVENT_KIND.SOLAR && activeMapEvent?.tide != null;
  const tideGatePool = useMemo(
    () => scopedVisibleLocations.map((loc) => ({
      lat: loc.lat,
      lng: loc.lon,
      coastal: isCoastalTidalLocation(loc),
      oneLight: oneLightWord(loc, activeMapEvent?.eventType),
    })),
    [scopedVisibleLocations, activeMapEvent?.eventType],
  );
  const hasCoastalInViewForCues = coastalInView(tideGatePool, tideViewBounds).length > 0;
  const activeWindowTier = evVerdicts.get(activeMapEvent?.id)?.tier ?? null;
  /**
   * The one gate every phone tide cue reads (map-mobile-sheet-plan.md §1 #6, §3 M5 task 2) — a
   * single boolean, never a flag threaded to `MapLabels` or the tooltips. Desktop and
   * tablet are unconditionally `true` here: the mode/rule are phone-only by construction, so
   * `tierOf(tide)` below runs exactly as it always has on every other viewport.
   */
  const tideCuesOn = !isMobile || tideVisible({
    mode: mapTideMode,
    tideAvailable: tideAvailableForCues,
    hasCoastalInView: hasCoastalInViewForCues,
    tier: activeWindowTier,
  });

  /**
   * Whether the phone's Tide peek button (and so its section) is on offer — ONE derived value feeding
   * BOTH the peek's `tideVisible` prop and `tideCloseGateRef`, so the force-close effect can never
   * shut a section the button is still offering (tide-pro-gate-plan.md §5.3). For a locked (LITE)
   * reader the Auto/Always/Off mode and the window tier are not consulted: the teaser section is
   * offered whenever a served tide and a coastal spot are in view; PRO is `tideCuesOn` unchanged.
   */
  const tidePeekShown = tideLocked
    ? (tideAvailableForCues && hasCoastalInViewForCues)
    : tideCuesOn;

  return { tideGatePool, activeWindowTier, tideCuesOn, tidePeekShown };
}

/** The Tide peek button's one-shot pulse. */
export function useTidePulse({ tidePeekShown, tideBoundsSeen }) {
  /**
   * The Tide peek button's one-shot pulse (map-mobile-sheet-plan.md §3 M5 task 3) — plays once on a
   * false → true transition of `tidePeekShown` (`tideCuesOn` for PRO), ARMED ONLY after the first bounds-backed evaluation.
   *
   * <p>`tideViewBounds` is `null` until `BoundsTracker`'s own mount effect reports the real
   * viewport (to `handleTideBounds`, {@link useMapTideBounds}), so a coastal Worth-it window's FIRST
   * resolved visibility is itself a post-mount `false → true` — pulsing on it would fire on every
   * load of a tide-eligible window, not on a genuine change (a Codex finding on the plan's M0). The
   * ref is therefore seeded, never compared, on the first render whose `tideViewBounds` is not
   * null; only renders after that seed ever set the pulse.
   *
   * <p>A hook of its own, called after the upsell's: it takes {@code tidePeekShown} and the first-report gate as
   * VALUES, so it is not the after-the-early-return ref hand-off the Tide section's close gate is.
   */
  const tidePulseArmedRef = useRef({ armed: false, prevTideVisible: false });
  const [tidePulse, setTidePulse] = useState(false);
  useEffect(() => {
    if (!tideBoundsSeen) return; // no bounds report yet — nothing to arm or compare against
    const state = tidePulseArmedRef.current;
    if (!state.armed) {
      // The seed render: record where things stand, but this is the baseline, never a transition.
      state.armed = true;
      state.prevTideVisible = tidePeekShown;
      return;
    }
    if (!state.prevTideVisible && tidePeekShown) setTidePulse(true);
    state.prevTideVisible = tidePeekShown;
  }, [tidePeekShown, tideBoundsSeen]);
  /** Clears the pulse on the animation's own `animationend` (`MapPeekSheet`'s `onTidePulseEnd`) —
   * never a timer, which could race a second transition landing mid-animation. Under
   * `prefers-reduced-motion: reduce` the CSS drops the animation outright (this file's existing
   * convention), so the class simply sits inert until the next genuine transition overwrites it;
   * either way nothing ever double-pulses, since `setTidePulse(true)` above is idempotent. */
  const clearTidePulse = useCallback(() => setTidePulse(false), []);

  return { tidePulse, clearTidePulse };
}

/** Hands the pools on screen to the bounds handler, in the commit that drew them. */
export function useTideHandOff({
  tideGatePool, labelSpots, tideBoundsVersion, tideBoundsRef, tideRenderedSigRef, tidePoolsRef,
}) {
  // P4d: what `handleTideBounds` compares a new report against. Refreshed after every render that changed a
  // pool or took a bounds bump, so the stored signature is always the one the screen is showing (a pool
  // change with the viewport still must update it, or a later pan could be judged against a stale answer).
  // A LAYOUT effect, on purpose: `HeatBoundsController`'s synchronous refit fires `moveend` from a child's
  // PASSIVE effect in the same commit as a pool change (a scope switch), and layout effects all run before
  // any passive one, so the report is judged against this commit's pools, never the previous ones. The report
  // is heard at all only because `BoundsTracker`'s handlers keep one identity, so it stays subscribed.
  useLayoutEffect(() => {
    tidePoolsRef.current = { gatePool: tideGatePool, stripPool: labelSpots };
    tideRenderedSigRef.current = tideBoundsVersion > 0
      ? tideViewSignature(tideBoundsRef.current, tideGatePool, labelSpots) : null;
  }, [tideGatePool, labelSpots, tideBoundsVersion, tideBoundsRef, tideRenderedSigRef, tidePoolsRef]);
}
