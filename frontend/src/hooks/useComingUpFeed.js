import { useCallback, useEffect, useRef, useState } from 'react';
import { getAlmanac } from '../api/almanacApi.js';
import { ukDateStr } from '../utils/mapDates.js';

/** How long after a failed silent refetch the next one is tried (ms). */
export const SILENT_RETRY_MS = 30 * 1000;

/**
 * The "Coming up" feed's fetch: eager (plan D13, P5), once per day, and held across tab switches.
 *
 * <h2>Eager now, and a recorded reversal (plan D13, P5)</h2>
 *
 * <p>This used to argue the opposite: "nothing above the tab bar reads the almanac, so fetching it
 * eagerly would make every reader of the Plan tab — which is every reader, since Plan is the
 * default tab — pay a request for a pane they may never open." The tab badge (plan D3/D4) breaks
 * that premise: it needs to know about arrivals whether or not the reader ever opens the pane, so
 * the request fires at load for every reader. "Eager" is not "immediate": {@code useFurtherAheadFeed}
 * holds {@code enabled} false until the first warnings read has answered or failed (never longer than
 * {@code WARNINGS_FIRST_READ_CAP_MS}), so a live warning does not make the feed be fetched twice.
 * The cost this used to refuse is now spent on purpose — a
 * count of dated arrivals is a decision-changing signal ("something new and rare is coming") where
 * a row count of what is already there was not (see {@code WindowFirstComingUp}'s own "still no
 * count on the tab" section, which draws exactly that line). The payload is a few KB and
 * ETag-revalidated, so the steady-state cost of paying it on every session is one small 304.
 *
 * <h2>Why it is not in {@code WindowFirstBriefingContext}</h2>
 *
 * <p>Eager is not the same question as "does this belong beside the briefing fetch". It does not,
 * for the reason below — unchanged by the badge, because the badge changed WHEN this fires, not
 * WHERE it is called from.
 *
 * <p>It is also a genuinely different contract, not another view of the briefing snapshot.
 * {@code docs/engineering/plan-panel-data-contracts.md} allows a panel its own endpoint when it
 * answers "a different question about differently owned data", and the second half of that test is
 * the one to be careful with: the almanac is <em>not</em> differently owned — like the briefing it
 * is shared, system-owned data with no notion of a caller. What separates them is that it is a
 * different <b>snapshot</b>: a 90-day horizon against the briefing's four dates, rebuilt daily
 * against the briefing's ~8-hourly cycle. The consistency argument that binds the Plan panes
 * together — two panels disagreeing about one location's rating — has nothing to bind here, because
 * this feed carries no locations and no ratings. So the usual reason to share a payload does not
 * apply, and the usual reason not to (personal data at rest in the browser's HTTP cache) does not
 * apply either: {@code /api/almanac} is already on {@code HttpCachingConfig}'s revalidation
 * whitelist precisely because it carries nothing per-user.
 *
 * <h2>Eager, and latched</h2>
 *
 * <p>{@code enabled} is kept as a parameter — the hook itself stays generic, the same shape
 * {@code useAuroraViewline} uses for a fetch gated on its surface being on screen. Its caller turns
 * it on once, for the warnings read above, and not on any tab's selected state.
 * The latch is what makes an eager fetch cheap rather than merely
 * early: without it, a feed fetched once per mount would still be fine (this hook mounts once, with
 * the shell), but the latch is also what makes returning to a closed-then-reopened tab free, and
 * what {@code ManageView}'s remount-every-time behaviour would have cost here had this hook lived
 * inside the pane instead of the shell.
 *
 * <p><b>The latch key is the date, not a boolean.</b> A plain "have I fetched" flag would leave a
 * session open past midnight showing yesterday's feed with a row still reading "Today". Keying it
 * on {@code todayStr} means the date roll invalidates it and nothing else does.
 *
 * <p>{@code AlmanacService} builds the feed on the same calendar this latch keys on —
 * {@code Europe/London}, via {@code ForecastHorizon.today} — so there is no cross-calendar
 * disagreement to reconcile. London is still the right key regardless of which calendar the
 * backend happens to build on: it is the day the rows are described against, and the lead word is
 * the thing a reader checks.
 *
 * <p>The hook is called from the shell rather than from the pane, so switching tabs does not
 * unmount it. That removes the in-flight-unmount case entirely rather than defending against it,
 * and it is why there is no cancellation flag here.
 *
 * <p><b>One more refetch, for a meteor shower listed past its date.</b> The server drops a row dated yesterday when the
 * shower's best hours end (meteor-morning-after-plan.md), which changes neither the latch nor the warnings. So when the
 * tab becomes visible while a held meteor row is dated before today (the app's clock), the feed is asked for again,
 * silently. One request per return to the tab: if the server still serves the row, nothing loops. A page left visible
 * all night may keep the row until the next fetch.
 *
 * <p>No SWR cache. The endpoint is ETag-revalidated and the payload is kilobytes, so a repeat load
 * is already a 304 the browser answers below the XHR layer — a second copy in localStorage would
 * buy a pre-network paint on a surface that was not on screen a moment ago, at the cost of a third
 * namespace against iOS Safari's ~5 MB ceiling that {@code swrCache.js} already rations.
 *
 * @param {boolean} enabled  whether the fetch may run — false only while the caller waits for the first
 *                           warnings read
 * @param {string}  todayStr the reader's today, `YYYY-MM-DD`; the latch key
 * @param {string}  [warningsKey] {@code warningsKey(useWarnings())}: when it changes the feed is refetched silently
 *                           (no loading state, as for a new day once a feed has been shown), because the server
 *                           merges the Met Office warning entries per
 *                           request and the licence bounds how long a new or withdrawn warning may take to show
 * @returns {{status: string, events: ?object, retry: function}} `status` is
 *          `idle` before the fetch has fired, then `loading`, then `ready` or `error`; `events` is
 *          the wrapped {@code ComingUpResponse} once it has arrived
 */
export default function useComingUpFeed(enabled, todayStr, warningsKey = '') {
  const [status, setStatus] = useState('idle');
  const [events, setEvents] = useState(null);
  const fetchedForRef = useRef(null);
  /** The warning-set key the last fetch was made under; a change refetches silently (see the class doc's last note). */
  const warningsKeyRef = useRef(warningsKey);
  /** Whether a fetch has ever succeeded, so a silent refetch that fails never blanks a feed that was never shown. */
  const everReadyRef = useRef(false);
  /** Monotonic id of the in-flight request, so a late response cannot overwrite a newer one. */
  const runIdRef = useRef(0);
  const [attempt, setAttempt] = useState(0);
  /** Set when a silent refetch failed: the next effect run refetches even though the warning key did not change. */
  const silentRetryDueRef = useRef(false);
  /** Consecutive silent failures before any fetch has succeeded (one is tolerated: a superseded first fetch). */
  const silentFailuresRef = useRef(0);
  const silentRetryTimerRef = useRef(null);

  useEffect(() => () => clearTimeout(silentRetryTimerRef.current), []);

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState !== 'visible') return;
      const today = ukDateStr();
      if (!events?.entries?.some((entry) => entry.type === 'meteor' && entry.startDate < today)) return;
      // Forces the next effect run to fetch with the list kept on screen, as a silent retry does.
      silentRetryDueRef.current = true;
      setAttempt((n) => n + 1);
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [events]);

  /** Clears the latch and re-runs the effect. The error state's only affordance. */
  const retry = useCallback(() => {
    fetchedForRef.current = null;
    setAttempt((n) => n + 1);
  }, []);

  useEffect(() => {
    if (!enabled) return;
    const dayChanged = fetchedForRef.current !== todayStr;
    // A change of the polled warning set refetches the feed WITHOUT the loading state: the warning entries are
    // merged per request on the server, so a new, raised or withdrawn warning is only in the feed after a refetch,
    // and the licence bounds how long that may take. An unchanged feed answers 304.
    const warningsChanged = warningsKeyRef.current !== warningsKey;
    warningsKeyRef.current = warningsKey;
    const silentRetry = silentRetryDueRef.current;
    silentRetryDueRef.current = false;
    if (!dayChanged && !warningsChanged && !silentRetry) return;
    clearTimeout(silentRetryTimerRef.current);
    // A day that rolled over under a feed already shown keeps it on screen; `retry` clears the latch, so it is not one.
    const keepsList = everReadyRef.current && fetchedForRef.current !== null;
    fetchedForRef.current = todayStr;
    // Which request this is. Two can only ever overlap one way — the date rolls past midnight while
    // the tab is open and the latch reopens on a request that has not come back — and responses
    // carry no ordering guarantee, so the older one could land last and overwrite the newer feed
    // with yesterday's. Comparing the counter on the way out makes the last WRITE the last request
    // rather than the last response.
    //
    // A monotonic counter, NOT `attempt`: `attempt` only moves on a retry, so on a date roll both
    // requests would carry the same id and neither would ever look stale — a guard that cannot
    // fire in the one case it exists for.
    runIdRef.current += 1;
    const runId = runIdRef.current;
    const isStale = () => runIdRef.current !== runId;
    // The inline async IIFE is this codebase's answer to `react-hooks/set-state-in-effect`: the
    // state changes happen inside the async body rather than in the effect's own synchronous run.
    void (async () => {
      // A new day keeps the old list, and the reader's place in it, until the new one arrives.
      if (dayChanged && !keepsList) setStatus('loading');
      try {
        const data = await getAlmanac();
        if (isStale()) return;
        everReadyRef.current = true;
        silentFailuresRef.current = 0;
        // The wrapped ComingUpResponse, always — the endpoint has no 204; its body is role-shaped (a Lite copy
        // has no event-water facts and marks `lightRowsWithheld`) but always the same wrapper. A
        // non-object would mean something upstream changed shape, and rendering an empty feed is
        // better than crashing the pane. `typeof [] === 'object'` in JS, so the array check is
        // its own clause — without it a reverted/mixed-version backend still serving the old bare
        // array would pass straight through as `events` instead of degrading.
        setEvents(data && typeof data === 'object' && !Array.isArray(data)
          ? data : { entries: [] });
        setStatus('ready');
      } catch {
        if (isStale()) return;
        // The latch stays SET on failure so a re-render does not retry in a loop. A first load that fails shows the
        // error, and `retry`, a button the reader presses, is the way back. A feed already on screen stays there (the
        // polled warnings still reconcile it) and is asked for again after a short backoff.
        if (dayChanged && !keepsList) {
          setStatus('error');
          return;
        }
        // A failed silent refetch must not strand the warning set: the key it was made for will not change again,
        // and a new warning can only reach the feed through a refetch, so retry after a short backoff. Before any
        // success a single failure is tolerated (the first fetch may only have been superseded by this one); the
        // second shows the error.
        silentFailuresRef.current += 1;
        if (!everReadyRef.current && silentFailuresRef.current >= 2) setStatus('error');
        silentRetryDueRef.current = true;
        silentRetryTimerRef.current = setTimeout(() => setAttempt((n) => n + 1), SILENT_RETRY_MS);
      }
    })();
  }, [enabled, todayStr, attempt, warningsKey]);

  return { status, events, retry };
}
