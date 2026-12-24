import { useRef, useState } from 'react';

/** Prototype: lifted from MapView by the shape codemod. */
export function usePlanDoorState({ props }) {
  const { planHandoff } = props;
  /**
   * The last PLAN-sourced door, held apart from the latest handoff (overlay convergence C4, scope
   * call S1). A map-sourced handoff - the aurora banner pressed ON this tab - is "a window change and nothing more": it must not unmount the breadcrumb or end the
   * lens the last door applied while the floor, reach tier, scope and origin that door named stay in
   * force. So the breadcrumb, its clauses and the lens's lifetime follow THIS, and a new plan door
   * replaces it. Set during render (the nonce is the trigger) so the strip mounts in the commit the
   * door arrives in, as it did when it read `planHandoff` directly.
   */
  const [planDoor, setPlanDoor] = useState(null);
  if (planHandoff?.source === 'plan' && planHandoff.nonce !== planDoor?.nonce) {
    setPlanDoor(planHandoff);
  } else if (planHandoff == null && planDoor != null) {
    setPlanDoor(null);
  }
  /**
   * The door's subject / dark-sky lens, as the bookkeeping that undoes it exactly: `active` (a door
   * switched either on), `before` (the READER's subject filters and dark-sky toggle at the moment the
   * door applied it) and `doorTypes` / `doorDark` (what the door itself switched on). Undoing is
   * (before UNION whatever the reader added since) minus the door's own - never a blanket reset, so
   * a filter the reader set themselves comes back as they left it. A ref: bookkeeping for the door
   * effect and two handlers, not something a render reads.
   */
  const appliedDoorLens = useRef({
    active: false, before: { types: new Set(), dark: false }, doorTypes: new Set(), doorDark: false,
  });
  /** The last `planHandoff` night this map followed - see the night-follow effect below. */
  const appliedPlanNightNonce = useRef(null);
  /**
   * The last `planHandoff` nonce whose topic door (`planHandoff.topicType`) is SPENT: applied, cancelled by a
   * reader's window or topic choice, or found not to match the window the map landed on. See the topic-door
   * effect. {@link spendTopicDoor} is the one writer besides that effect.
   */
  const appliedTopicNonce = useRef(null);
  /** Spends the standing topic door, if any: the reader has acted, so the door must not fire later. */
  function spendTopicDoor() {
    if (planHandoff) appliedTopicNonce.current = planHandoff.nonce;
  }

  return { appliedDoorLens, appliedPlanNightNonce, appliedTopicNonce, planDoor, spendTopicDoor };
}