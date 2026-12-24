import { findEvIndex } from '../../utils/mapEvents.js';
import { useEffect } from 'react';

/** Prototype: lifted from MapView by the shape codemod. */
export function useNightDoor({ doorStateOut, eventsOut, props, rowWritersOut }) {
  const { appliedPlanNightNonce } = doorStateOut;
  const { followWindowRow } = rowWritersOut;
  const { mapEvents } = eventsOut;
  const { planHandoff } = props;
  /**
   * Whether the EV list holds the night row a door named - by (date, kind), the `askRowFound` rule.
   * A plain value read at render so the night-follow effect below can WAIT for the row and run the
   * moment it arrives.
   */
  const planNightType = planHandoff?.night ? planHandoff.night.kind.toUpperCase() : null;
  const planNightRowFound = planNightType != null
    && findEvIndex(mapEvents, planNightType, planHandoff.night.date) >= 0;

  /**
   * A door that names a NIGHT (`planHandoff.night`, overlay convergence C1): select its row, the way
   * the `askWindow` effect does. ⚠️ Not spent until the row exists - the astro and aurora rows come
   * from fetches of their own, so on a Map that has only just mounted (a door is exactly that) the
   * row is not there when the handoff fires; marking the nonce applied first consumed the door with
   * nothing to apply it to. Re-runs on `planNightRowFound`, the moment the row appears. A night the
   * list never carries stays pending until the next handoff supersedes it (the nonce moves) or the
   * reader chooses a window of their own ({@code selectEvRow} spends it), so a late-arriving row can
   * never yank a reader away from the window they picked. The date reaches `App` already flagged as
   * a night by `openMapTabFromPlan`, and {@code followWindowRow} says so again with the ROW's kind.
   */
  useEffect(() => {
    // A map-sourced handoff may name a night too: the aurora banner pressed on the Map tab itself (C4).
    if (!planHandoff?.night) return;
    if (appliedPlanNightNonce.current === planHandoff.nonce || !planNightRowFound) return;
    appliedPlanNightNonce.current = planHandoff.nonce;
    (async () => {
      followWindowRow(mapEvents[findEvIndex(mapEvents, planNightType, planHandoff.night.date)]);
    })();
    // The nonce IS the trigger and the row's arrival the other; the rest are read when it fires.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [planHandoff?.nonce, planNightRowFound]);
}