import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { postTripPlanOpened, postTripPlanOutcomeDone } from '../api/tripPlanApi.js';
import { planFor, planKey } from '../utils/tripPlanList.js';

const EMPTY = Object.freeze({ opened: new Set(), done: new Set() });

/**
 * What this session has told the server about its plans: which pages have opened and which "How was it?" are finished
 * with (plan-a-shoot-plan.md §4). Held beside the served {@code openedAt}/{@code outcomeDoneAt} so that a post that
 * fails cannot make the page open again, or the question come back, before the app is reloaded.
 *
 * @param {boolean} on true for a reader who has plans; turning it off forgets the lot
 * @param {?object[]} plans the served list as the provider holds it
 */
export function usePlanMarks(on, plans) {
  const [marks, setMarks] = useState(EMPTY);
  const held = useRef(EMPTY);
  const change = useCallback((next) => {
    held.current = next;
    setMarks(next);
  }, []);

  useEffect(() => () => change(EMPTY), [on, change]);

  const add = useCallback((name, key) => {
    if (held.current[name].has(key)) return false;
    change({ ...held.current, [name]: new Set(held.current[name]).add(key) });
    return true;
  }, [change]);

  return useMemo(() => {
    const planAt = (date, type) => planFor(plans ?? [], date, type);
    const has = (name, field) => (date, type) => Boolean(planAt(date, type)?.[field])
      || marks[name].has(planKey(date, type));
    const postOpened = (date, type) => { postTripPlanOpened(date, type).catch(() => {}); };
    const finishOutcome = (date, type) => {
      if (planAt(date, type)?.outcomeDoneAt || !add('done', planKey(date, type))) return;
      postTripPlanOutcomeDone(date, type).catch(() => {});
    };
    return {
      hasOpened: has('opened', 'openedAt'),
      isOutcomeDone: has('done', 'outcomeDoneAt'),
      /** The page opened, by itself or from the strip after its time: said once, unless the server already knows. */
      markOpened: (date, type) => {
        if (planAt(date, type)?.openedAt || !add('opened', planKey(date, type))) return;
        postOpened(date, type);
      },
      /** An Undo is bringing back an opened plan: held at once, so nothing reopens it while that is on its way. */
      noteOpened: (date, type) => { add('opened', planKey(date, type)); },
      /** Said again for a plan an Undo has recreated. */
      postOpened,
      finishOutcome,
      /** The reader rated a place: the question is answered if their plan for that window held it. */
      noteRated: (locationId, date, type) => {
        if (planAt(date, type)?.locationIds.includes(locationId)) finishOutcome(date, type);
      },
    };
  }, [marks, plans, add]);
}
