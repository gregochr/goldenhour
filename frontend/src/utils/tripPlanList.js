/**
 * The reader's plan list as the screen holds it (plan-a-shoot-plan.md §3): pure.
 */

/** The key a plan's update is held under. */
export const planKey = (date, type) => `${date}|${type}`;

/** The plan for one window, or null. */
export function planFor(plans, date, type) {
  return plans.find((plan) => plan.date === date && plan.type === type) ?? null;
}

/**
 * The list after one optimistic change. Adding to a window with no plan makes one; removing the last place deletes it.
 *
 * @param {object[]} plans the served list
 * @param {string} date
 * @param {string} type
 * @param {number} locationId
 * @param {boolean} on true to add
 * @returns {object[]} a new list
 */
export function applyPlanPlace(plans, date, type, locationId, on) {
  const held = planFor(plans, date, type);
  if (!held) {
    return on ? [...plans, {
      date, type, locationIds: [locationId], openedAt: null, outcomeDoneAt: null,
    }] : plans;
  }
  const others = held.locationIds.filter((id) => id !== locationId);
  const locationIds = on ? [...others, locationId] : others;
  return locationIds.length === 0
    ? plans.filter((plan) => plan !== held)
    : plans.map((plan) => (plan === held ? { ...held, locationIds } : plan));
}

/** The served list, or an empty one for a body without it. */
export function plansOf(body) {
  return Array.isArray(body?.plans) ? body.plans : [];
}
