import { useAuth } from '../context/AuthContext.jsx';
import { isProRole } from '../utils/roles.js';

/**
 * What this reader may see. {@code role} is read here and goes no further in the window-first subtree (plan §5c):
 * what anything below receives is a decision already made — a threshold for the lens, a boolean for a gate.
 *
 * @returns {{username: ?string, briefingCacheKey: string, isPro: boolean, driveLocked: boolean,
 *           tideLocked: boolean, scoresLocked: boolean, picksLocked: boolean}}
 */
export default function useReaderAccess() {
  const { role, username } = useAuth();
  const briefingCacheKey = `briefing:${role || 'anon'}`;
  const isPro = isProRole(role);
  // Drive times from home are Pro (docs/engineering/pro-features-gate-plan.md §9).
  const driveLocked = !isPro;
  // The Map's tide curve and per-location tide match are Pro (docs/engineering/tide-pro-gate-plan.md §3).
  const tideLocked = !isPro;
  // Red Sky / Golden Hour scores and the per-location written why are Pro (docs/engineering/
  // pro-features-gate-plan.md §3, §5).
  const scoresLocked = !isPro;
  // Best bets (`window.pick`) are Pro (plan §3, §7).
  const picksLocked = !isPro;
  return {
    username, briefingCacheKey, isPro, driveLocked, tideLocked, scoresLocked, picksLocked,
  };
}
