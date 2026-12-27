import { useMemo } from 'react';
import { useTripPlans } from '../context/TripPlanContext.jsx';

/**
 * The names of the places planned for the window on screen, for the map's labels; null when there are none (a night, a
 * Lite reader, a rewound admin). A name, because a stood-down label has no id.
 *
 * @param {?Array<{id: number, name: string}>} locations the roster
 * @param {?{kind: string, date: string, eventType: string}} event the window on screen
 * @returns {?Set<string>}
 */
export default function usePlannedNames(locations, event) {
  const { plans } = useTripPlans();
  const solar = event?.kind === 'solar';
  const date = solar ? event.date : null;
  const type = solar ? event.eventType : null;
  return useMemo(() => {
    const ids = plans.find((plan) => plan.date === date && plan.type === type)?.locationIds;
    if (!ids) return null;
    return new Set((locations ?? []).filter((l) => ids.includes(l.id)).map((l) => l.name));
  }, [plans, locations, date, type]);
}
