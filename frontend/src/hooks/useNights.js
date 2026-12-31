import { useCallback, useMemo, useRef, useState } from 'react';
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
 * <p>It asks once {@code enabled} (the provider waits for the first briefing to settle), and again whenever
 * {@code originId}, the reader's home or drive times, the briefing or the aurora alert's signature changes, on a
 * return to the tab or a window focus, and every five minutes while the page is visible. An unchanged reply keeps
 * the held object, so nothing redraws. A failed request keeps what was last answered; only a failure with nothing
 * held, or after a change of origin, home or drive times, reads as {@code 'failed'}.
 *
 * <p>After such a change the held nights stay on screen until the new answer lands, but without their
 * {@code best}, {@code verdict} and {@code byTier}, which were another journey's.
 *
 * <p>{@code stamp} is the briefing's own build stamp, plus a count of the answers that changed a night's scores.
 * With a night's entry it makes that night's revision ({@code mapSequences.nightRevision}), so a page left open
 * through a scoring run asks for the night's ratings again.
 *
 * @param {object} args
 * @param {?number} [args.originId] the away region, or null at home
 * @param {?object} [args.briefing] the served briefing; a new identity asks again
 * @param {string} [args.alertKey] changes when the aurora alert does
 * @param {boolean} [args.enabled] false holds the first request back
 * @param {number} [args.homeSettingsVersion]
 * @param {number} [args.driveTimesVersion]
 * @returns {{status: 'loading'|'ready'|'failed', data: ?object, stamp: string, retry: function}}
 */
export function useNights({
  originId = null, briefing = null, alertKey = '', enabled = true, homeSettingsVersion, driveTimesVersion,
} = {}) {
  const [state, setState] = useState({ data: null });
  const [asked, setAsked] = useState(0);
  const runRef = useRef(0);
  const inputs = `${originId ?? 'home'}|${homeSettingsVersion ?? ''}|${driveTimesVersion ?? ''}`;
  const load = useCallback(() => {
    runRef.current += 1;
    const run = runRef.current;
    getNights(originId)
      .then((data) => {
        if (run !== runRef.current) return;
        setState((prev) => answered(prev, inputs, data));
      })
      .catch(() => {
        if (run !== runRef.current) return;
        setState((prev) => (prev.failedFor === inputs ? prev : { ...prev, failedFor: inputs }));
      });
    // `briefing`, `alertKey` and `asked` are not read here: a change of any of them is what asks again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [originId, inputs, briefing, alertKey, asked]);
  useVisiblePoll(load, NIGHTS_POLL_MS, { enabled });
  const retry = useCallback(() => setAsked((n) => n + 1), []);
  const stale = state.data != null && state.inputs !== inputs;
  const data = useMemo(() => (stale ? withoutPersonal(state.data) : state.data), [stale, state.data]);
  const status = statusOf(data, stale, state.failedFor === inputs);
  const stamp = stampOf(briefing, state.runs);
  // One object until something in it moves: it is a dependency of the provider's context value.
  return useMemo(() => ({ status, data, stamp, retry }), [status, data, stamp, retry]);
}

/** A failed request reads as failed only with nothing held, or nothing held for this journey. */
function statusOf(data, stale, failed) {
  if (failed && (stale || data == null)) return 'failed';
  return data ? 'ready' : 'loading';
}

function stampOf(briefing, runs) {
  const built = briefing?.generatedAt ?? '';
  return runs ? `${built}#${runs}` : built;
}

/** The held state after a reply: the same object where nothing changed. */
function answered(prev, inputs, data) {
  const text = JSON.stringify(data);
  if (prev.text === text && prev.inputs === inputs && prev.failedFor !== inputs) return prev;
  const scores = JSON.stringify((data.nights ?? []).map((n) => [n.date, scoreFacts(n.darkSky), scoreFacts(n.aurora)]));
  // Counted only against the same origin, home and drive times: another journey's figures are not a new run.
  const moved = prev.inputs === inputs && prev.scores !== scores;
  return {
    inputs, data, text, scores, runs: (prev.runs ?? 0) + (moved ? 1 : 0), failedFor: null,
  };
}

function scoreFacts(block) {
  return block ? [block.scored, block.best?.rating ?? null] : null;
}

/** The nights with every figure that depends on whose journey it is taken out. */
function withoutPersonal(data) {
  const strip = (block) => (block ? { ...block, best: null, verdict: null, byTier: {} } : block);
  return { ...data, nights: data.nights.map((n) => ({ ...n, darkSky: strip(n.darkSky), aurora: strip(n.aurora) })) };
}

/**
 * {@link useNights} for the provider. A new alert level, or the night in progress moving, asks again, since the night
 * block is what a live alert changes; the first status to arrive is the baseline, not a change.
 *
 * @param {?{id: number}} origin the away region, or null at home
 * @param {?object} briefing
 * @param {object} inputs {@code enabled}, {@code homeSettingsVersion} and {@code driveTimesVersion}
 */
export function useBriefingNights(origin, briefing, inputs = {}) {
  const { status } = useAuroraStatus();
  const signature = status ? `${status.level ?? ''}|${status.active === true}|${status.currentNightDate ?? ''}` : null;
  const [baseline, setBaseline] = useState(null);
  if (baseline === null && signature !== null) setBaseline(signature);
  const alertKey = baseline === null || signature === baseline ? '' : (signature ?? '');
  return useNights({
    originId: origin?.id ?? null, briefing, alertKey, ...inputs,
  });
}
