import { useMemo } from 'react';
import { useTodaysLightState } from './useTodaysLight.js';

/**
 * The base's light: the away origin's (asked for here, only while away), else home's (asked for once by {@code App}
 * and handed in). Chosen HERE, once, so cards, map and masthead share one answer and home's time never prints under
 * an away origin whose light is loading or has failed (ux-findings-plan.md F1).
 *
 * @param {?object} origin the away origin, or null for home
 * @param {?object} homeLight home's light
 * @param {boolean} homeLightPending whether home's light is still outstanding
 * @returns {{baseLight: {light: ?object, pending: boolean}, awayLight: ?object}}
 */
export default function useBaseLight(origin, homeLight, homeLightPending) {
  const away = useTodaysLightState(0, origin?.id ?? null, { enabled: Boolean(origin) });
  const baseValue = origin ? away.light : homeLight;
  const basePending = origin ? away.pending : homeLightPending;
  const baseLight = useMemo(() => ({ light: baseValue, pending: basePending }), [baseValue, basePending]);
  return { baseLight, awayLight: away.light };
}
