import { useCallback, useMemo, useState } from 'react';
import {
  ANY_TIER_ID,
  readStoredTierId,
  tierById,
  writeStoredTierId,
} from '../utils/reachLens.js';

/**
 * The Plan tab's reach lens: which tier is active, and the facts the bar renders beside it.
 *
 * <p>The default is Any every day. A chosen tier is held with the day it was made on, and the active tier is
 * derived from that stamp: once it is no longer today it stops matching, so there is no timer and nothing is
 * written back on expiry.
 *
 * <p>A LITE reader is pinned to Any: a tier they cannot widen would withhold forecast content. They have made no
 * choice, so {@code overridden} is always false for them.
 *
 * @param {string}  todayStr ISO `YYYY-MM-DD` in Europe/London, the stamp a stored choice is checked against
 * @param {boolean} [locked] true when the control is inert for this user (LITE)
 * @returns {{tier: object, tierId: string, defaultTier: object, defaultTierId: string,
 *           overridden: boolean, locked: boolean,
 *           selectTier: function, resetToDefault: function}}
 */
export default function useReachLens(todayStr, locked = false) {
  // Lazily, and once: a synchronous localStorage read plus a JSON.parse on every render of a
  // provider that re-renders on each poll, focus and health event is the trap the briefing cache
  // hydrate already documents. The day it was made on rides with it so the derivation below can
  // expire it without an effect.
  const [choice, setChoice] = useState(() => {
    const stored = readStoredTierId(todayStr);
    return stored ? { id: stored, day: todayStr } : null;
  });

  const chosenId = choice && choice.day === todayStr ? choice.id : null;
  const activeId = locked ? ANY_TIER_ID : (chosenId || ANY_TIER_ID);

  const selectTier = useCallback((tierId) => {
    if (locked || !tierById(tierId)) return;
    setChoice({ id: tierId, day: todayStr });
    writeStoredTierId(tierId, todayStr);
  }, [locked, todayStr]);

  const resetToDefault = useCallback(() => {
    selectTier(ANY_TIER_ID);
  }, [selectTier]);

  return useMemo(() => ({
    tier: tierById(activeId),
    tierId: activeId,
    defaultTier: tierById(ANY_TIER_ID),
    defaultTierId: ANY_TIER_ID,
    overridden: activeId !== ANY_TIER_ID,
    locked,
    selectTier,
    resetToDefault,
  }), [activeId, locked, selectTier, resetToDefault]);
}
