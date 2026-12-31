import { useCallback, useRef, useState } from 'react';
import { getNights } from '../api/nightsApi.js';
import { useVisiblePoll } from './useVisiblePoll.js';
import { useAuroraStatus } from './useAuroraStatus.js';

/** The poll while the page is visible (night-nav-plan.md "Client model (B0)"). */
export const NIGHTS_POLL_MS = 5 * 60 * 1000;

/** The value before anything has been asked, and what a component rendered with no provider reads. */
export const NIGHTS_LOADING = Object.freeze({
  status: 'loading', data: null, stamp: '', retry: () => {},
});

/**
 * The one fetch of the served nights, shared by This week and the map (night-nav-plan.md "Client model (B0)").
 *
 * <p>It asks on mount, whenever {@code originId}, the briefing or the aurora alert's signature changes, on a
 * return to the tab or a window focus, and every five minutes while the page is visible. An unchanged reply keeps
 * the held object, so nothing redraws. A failed request keeps what was last answered; only a failure with nothing
 * held reads as {@code 'failed'}.
 *
 * <p>{@code stamp} is the briefing's own build stamp. With a night's entry it makes that night's revision
 * ({@code mapSequences.nightRevision}), so a page left open through a scoring run asks for the night's ratings again.
 *
 * @param {object} args
 * @param {?number} [args.originId] the away region, or null at home
 * @param {?object} [args.briefing] the served briefing; a new identity asks again
 * @param {string} [args.alertKey] changes when the aurora alert does
 * @returns {{status: 'loading'|'ready'|'failed', data: ?object, stamp: string, retry: function}}
 */
export function useNights({ originId = null, briefing = null, alertKey = '' } = {}) {
  const [state, setState] = useState({ data: null, failed: false });
  const [asked, setAsked] = useState(0);
  const runRef = useRef(0);
  const stamp = briefing?.generatedAt ?? '';
  const load = useCallback(() => {
    runRef.current += 1;
    const run = runRef.current;
    getNights(originId)
      .then((data) => {
        if (run !== runRef.current) return;
        const text = JSON.stringify(data);
        setState((prev) => (prev.text === text && !prev.failed ? prev : { data, text, failed: false }));
      })
      .catch(() => {
        if (run !== runRef.current) return;
        setState((prev) => (prev.failed ? prev : { ...prev, failed: true }));
      });
    // `briefing`, `alertKey` and `asked` are not read here: a change of any of them is what asks again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [originId, briefing, alertKey, asked]);
  useVisiblePoll(load, NIGHTS_POLL_MS);
  const retry = useCallback(() => setAsked((n) => n + 1), []);
  let status = 'loading';
  if (state.data) status = 'ready';
  else if (state.failed) status = 'failed';
  return { status, data: state.data, stamp, retry };
}

/**
 * {@link useNights} for the provider: a new alert level, or the night in progress moving, asks again, since the night
 * block is what a live alert changes.
 *
 * @param {?{id: number}} origin the away region, or null at home
 * @param {?object} briefing
 */
export function useBriefingNights(origin, briefing) {
  const { status } = useAuroraStatus();
  return useNights({
    originId: origin?.id ?? null,
    briefing,
    alertKey: `${status?.level ?? ''}|${status?.active === true}|${status?.currentNightDate ?? ''}`,
  });
}
