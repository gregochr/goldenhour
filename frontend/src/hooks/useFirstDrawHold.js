import { useEffect, useState } from 'react';
import { useWarnings } from '../context/WarningsContext.jsx';
import { useFavourites } from '../context/FavouritesContext.jsx';
import { useTripPlans } from '../context/TripPlanContext.jsx';
import { useAuroraStatus } from './useAuroraStatus.js';

/** The longest This week waits, once the briefing is ready, for the answers that change its layout. */
export const FIRST_DRAW_CAP_MS = 400;

/**
 * Whether to hold back the FIRST drawing of This week's cards. The warnings, the reader's settings and favourites, their
 * trip plans and the aurora status each add height above or among the cards, so cards drawn before them jump down
 * under the reader's pointer. Held until all have answered or failed, and never longer than {@link FIRST_DRAW_CAP_MS} after the
 * briefing is ready. Released once and for good: a later poll, or a failure that is retried, never brings the
 * loading state back over cards already shown. Outside the providers nothing is pending, so nothing is held.
 *
 * @param {boolean} briefingReady whether there are cards to draw
 * @param {boolean} settingsPending whether the reader's settings have neither answered nor failed
 * @returns {boolean} true while the cards are to stay undrawn
 */
export default function useFirstDrawHold(briefingReady, settingsPending) {
  const warnings = useWarnings();
  const favourites = useFavourites();
  const trips = useTripPlans();
  const aurora = useAuroraStatus();
  const pending = settingsPending || warnings.pending || favourites.status === 'loading'
    || trips.status === 'loading' || aurora.loading;
  const [released, setReleased] = useState(false);
  if (!released && briefingReady && !pending) setReleased(true);
  const held = briefingReady && !released && pending;

  useEffect(() => {
    if (!held) return undefined;
    const timer = setTimeout(() => setReleased(true), FIRST_DRAW_CAP_MS);
    return () => clearTimeout(timer);
  }, [held]);

  return held;
}
