import { EVENT_KIND } from '../../utils/mapEvents.js';
import { useMemo } from 'react';
import { isCoastalTidalLocation } from '../../utils/mapCallout.js';
import { coastalInView } from '../../utils/mapTideFit.js';
import { tideVisible } from '../../utils/mapPeek.js';

/** Prototype: lifted from MapView by the shape codemod. */
export function useTideCues({ bounds_Out, eventsOut, isMobile, props, ratingsOut }) {
  const { activeMapEvent, evVerdicts } = eventsOut;
  const { mapTideMode, tideLocked } = props;
  const { scopedVisibleLocations } = ratingsOut;
  const { tideBoundsRef, tideBoundsVersion } = bounds_Out;
  /**
   * The phone tide-visibility rule's own three inputs (map-mobile-sheet-plan.md §3 M5 task 1) —
   * computed from the UNDECORATED spot list, never from `labelSpots` below: `labelSpots` is what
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
    () => scopedVisibleLocations.map((loc) => ({ lat: loc.lat, lng: loc.lon, coastal: isCoastalTidalLocation(loc) })),
    [scopedVisibleLocations],
  );
  // The latest report, read at render. A ref read is safe here because a changed answer always arrives with
  // a `tideBoundsVersion` bump (see `handleTideBounds`); `tideBoundsSeen` is the null-then-first-report gate.
  const tideBoundsSeen = tideBoundsVersion > 0;
  const tideViewBounds = tideBoundsSeen ? tideBoundsRef.current : null;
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

  return { activeWindowTier, tideBoundsSeen, tideCuesOn, tideGatePool, tidePeekShown, tideViewBounds };
}