import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  getAuroraLocations, getAuroraForecastResults, getAuroraForecastAvailableDates, getAuroraNights,
} from '../api/auroraApi.js';
import { getAstroConditions, getAstroAvailableDates } from '../api/astroApi.js';
import { useVisiblePoll } from './useVisiblePoll.js';

/**
 * The map view's night-answer fetch layer: the live aurora scores, the stored-aurora and astro
 * answers for the night on screen (with their retry records), the available-dates lists, the Lite
 * reader's served nights and the window control's multi-night preview runs. Moved out of
 * `MapView.jsx` unchanged (code-quality-plan.md, Phase 2e).
 *
 * <p>Related, not shared: `useAskNights.js` is Ask's own night fetch, which does not retry, and
 * `useAuroraScores.js` is the live/stored chooser Ask reads. {@link askNightUntilAnswered} could
 * serve them, but they are Ask's own with their own tests, so reusing it is a later decision, not
 * this move's.
 */

/** The aurora alert levels that are worth a live scores request and a map alert. */
export const ALERT_WORTHY_LEVELS = new Set(['MODERATE', 'STRONG']);

/** The no-alert aurora scores, one shared object so clearing an already-empty map is a no-op state write. */
export const EMPTY_AURORA_SCORES = Object.freeze({});

/**
 * One night's served rows (astro conditions or stored aurora results), keyed by location name —
 * the shape both night readers draw from, built the same way from a night's own answer and from
 * the window control's preview of it.
 *
 * <p>⚠️ Throws on a non-array, deliberately. A request's `.then` hands its body straight here, so a
 * malformed body throws into that request's `.catch` and is handled as the failure it is — it
 * answers nothing (see `ratingKnown`), which is how the inline loop this replaced behaved. The
 * render-time caller, {@link nightScoresFor}, checks `Array.isArray` first, because a throw there
 * would take the whole map down. A row with no name is skipped rather than dereferenced, the same
 * tolerance `mapEvents.js` and `MapCallout.jsx` give these rows.
 */
export function byLocationName(rows) {
  const byName = {};
  rows.forEach((r) => { if (r?.locationName != null) byName[r.locationName] = r; });
  return byName;
}

/** One shared empty score set, so a night with nothing to draw keeps a stable identity. */
export const NO_NIGHT_ROWS = {};

/**
 * What a night reader draws for the night on screen: that night's own ANSWER once it has landed,
 * and until then the window control's PREVIEW rows for it — or nothing.
 *
 * <p>Derived at render rather than written into state on each night step, and that is the design,
 * not a shortcut. Resetting state on the step (the shape #814 and its astro twin took) left a
 * window of a frame in which the old night's rows answered for the new one, drew nothing at all for
 * the round trip, and could not take a preview that arrived after the step. Asked at render, the
 * rows are this night's by construction: an answer is used only when it names this night, and a
 * preview that lands later, or after the night's own request has failed, fills the night in on the
 * next render. The preview is the same endpoint asked about the same night, so it cannot answer for
 * the wrong one.
 *
 * @param {?string} night the night on screen when this reader's mode is active, else null
 * @param {?{night: string, byName: object}} answer the last answer that landed for this reader
 * @param {Map<string, Array>} preview the window control's preview, date → that night's rows
 */
export function nightScoresFor(night, answer, preview) {
  if (!night) return NO_NIGHT_ROWS;
  if (answer?.night === night) return answer.byName;
  const rows = preview.get(night);
  return Array.isArray(rows) ? byLocationName(rows) : NO_NIGHT_ROWS;
}

/**
 * When a night's own request is asked again after it fails: 2s, 10s and a minute after the first
 * three failures, for the blip that clears in seconds, and from then on every ten minutes — the same
 * interval as the briefing's poll (`WindowFirstBriefingContext`'s `POLL_INTERVAL_MS`, which fetches
 * the SOLAR scores again), though on this request's own timer, from its own failures — for as long
 * as that night stays selected in this pane, which includes while the pane is hidden behind another
 * tab (it is hidden, never unmounted). And sooner than any of these whenever the reader comes back
 * to the page — see {@link askNightUntilAnswered}.
 */
export const NIGHT_RETRY_DELAYS_MS = [2000, 10000, 60000];
export const NIGHT_RETRY_STEADY_MS = 10 * 60 * 1000;
/** How often a Lite reader's served aurora nights are re-read: the aurora status poll's cadence. */
export const AURORA_NIGHTS_POLL_MS = 5 * 60 * 1000;

/**
 * Asks for one night's own served rows, and asks again after each failure on the
 * {@link NIGHT_RETRY_DELAYS_MS} schedule until one answers. Returns the stop function a fetch
 * effect hands back as its cleanup.
 *
 * <p>Why re-ask at all: a failed request is not evidence that nothing was rated, so it leaves the
 * night unanswered (`ratingKnown`). With nothing re-asking, the callout's "Loading…" stood until the
 * reader moved — a claim that something was loading when nothing was.
 *
 * <p><b>And the tab says so once one has failed</b> — "Couldn’t load — trying again", from
 * {@code onRetrying} (`ratingRetrying`), rather than "Loading…". "Loading…" claims a load under way,
 * and between the ten-minute asks of a long outage nothing is in flight; "trying again" claims only
 * that the asking goes on — a retry waiting or in flight — which is true while the night is on
 * screen.
 *
 * <p><b>Back on the page, a waiting retry goes at once</b> — on the window's `focus`, or its
 * `visibilitychange` to visible — the way `createEventSource`'s `handleVisible` reconnects, and for
 * its reason: a background tab's timers are throttled, and the briefing the reader returns to is
 * refetched on focus, so a night still waiting out the ten-minute beat would lag everything around
 * it. Only a WAITING retry goes early: while a request is in flight `timer` is null, so a focus
 * never sends a second request beside the first.
 *
 * <p>⚠️ <b>The retry timer is armed after an await, and that is safe HERE for one reason: `stop`.</b>
 * The hazard `SchedulerView`'s timer fix (#818 — the same hole #809 closed in `ModelSelectionView`)
 * records is a timer armed after an await by code with no way to know its owner had gone. This one
 * checks `stopped` before arming — and JavaScript runs the two orders one at a time: if the effect's
 * cleanup ran first, the failure arms nothing; if the failure ran first, the timer is already in
 * `timer` when the cleanup clears it. Either way no retry outlives the night it was asking about,
 * and no answer lands for it: `onAnswer` is never called after `stop`, which is the same late-
 * response guard the effects carried as `cancelled` — and nor is `onRetrying`, so a night the
 * reader has left is heard from no more by its failure than by its answer. (A request already in
 * flight is not aborted — nothing here can abort one — only what it says is dropped.)
 *
 * @param {() => Promise<Array>} request sends one request for the night
 * @param {(results: Array) => void} onAnswer called with a successful response, never after `stop`
 * @param {{onRetrying?: ?Function}} [options] `onRetrying()` is called each time a failure arms a
 *        retry - so never after `stop`
 * @returns {() => void} stop
 */
export function askNightUntilAnswered(request, onAnswer, { onRetrying = null } = {}) {
  let stopped = false;
  let timer = null;
  let failures = 0;
  const ask = () => {
    timer = null;
    request()
      .then((results) => { if (!stopped) onAnswer(results); })
      .catch(() => {
        if (stopped) return;
        timer = setTimeout(ask, NIGHT_RETRY_DELAYS_MS[failures] ?? NIGHT_RETRY_STEADY_MS);
        failures += 1;
        onRetrying?.();
      });
  };
  const askNowIfWaiting = () => {
    if (timer === null || document.visibilityState !== 'visible') return;
    clearTimeout(timer);
    ask();
  };
  window.addEventListener('focus', askNowIfWaiting);
  document.addEventListener('visibilitychange', askNowIfWaiting);
  ask();
  return () => {
    stopped = true;
    clearTimeout(timer);
    timer = null;
    window.removeEventListener('focus', askNowIfWaiting);
    document.removeEventListener('visibilitychange', askNowIfWaiting);
  };
}

/**
 * The preview's next map from one run's results: a night that answered takes its new rows; a night
 * whose request FAILED keeps the rows it already had, and stays out of the map if it had none.
 *
 * <p>⚠️ Out, never `[]`. An empty list is this endpoint's answer "nothing is rated that night", and
 * a failed request is not evidence of that — the distinction `pendingNightRowIds` draws for the
 * callout's strip. And a failure keeps what it had rather than throwing it away, the rule
 * `WindowFirstBriefingContext`'s scores fetch already keeps ("a dropped request is not evidence that
 * the ratings went away"). That matters more than it looks: the preview re-runs on every briefing
 * beat and window focus, so most of its failures happen with good rows already on screen.
 *
 * @param {Map<string, Array>} prev the preview as it stood before this run
 * @param {Array<{d: string, rows?: Array, failed?: boolean}>} results one entry per night asked for
 */
export function mergePreviewRun(prev, results) {
  const next = new Map();
  for (const { d, rows, failed } of results) {
    if (!failed) next.set(d, rows);
    else if (prev.has(d)) next.set(d, prev.get(d));
  }
  return next;
}

/** One request for a night's stored aurora rows; module-level so its identity is stable. */
const requestStoredAurora = (night) => getAuroraForecastResults(night);
/** One request for a night's astro conditions; module-level so its identity is stable. */
const requestAstro = (night) => getAstroConditions(night);

/**
 * The live aurora scores, keyed by location name, while an alert worth drawing is active.
 *
 * @param {?object} auroraStatus the aurora status the provider serves, or null
 * @returns {object} location name to live score
 */
export function useLiveAuroraScores(auroraStatus) {
  const [auroraScores, setAuroraScores] = useState(EMPTY_AURORA_SCORES);
  // Fetch per-location aurora scores when an alert is active (MODERATE or STRONG).
  // Scores are keyed by location name for O(1) lookup in popup render.
  //
  // ⚠️ Only the LATEST status may write. `auroraStatus` is a fresh object whenever the provider
  // applies an answer — every successful 5-minute poll and window focus, bar one it drops for being
  // older than an answer already applied — so this effect re-runs and re-requests on each, and with
  // no cancellation every one of those requests could land whenever it liked:
  //   - AFTER THE ALERT ENDED. A poll saying the alert is over clears the scores below; a request
  //     the previous poll made, landing after that, wrote the ended alert's stars straight back into
  //     every live reader (the rating's live fallback),
  //     where they stood until the next poll or focus.
  //   - OUT OF ORDER. Two refreshes close together each make a request, and the older one landing
  //     last replaced the newer answer with its own.
  // Hence `cancelled`, which drops any response whose status has since been superseded. That the
  // provider now applies statuses in request order does not make it redundant: both cases above are
  // races between locations requests, which no order of statuses prevents.
  //
  // ⚠️ Deliberately NO clear before the request, and a failed refetch keeps the last answer. The
  // stored-results fetch below clears nothing either, since the night-aware loading fix, but it can
  // stop a stale answer the moment the night changes, because its answer names the night the reader
  // selected (`nightScoresFor`); this is the backend's live cache, and nothing on the status marks a
  // change in it. `detectedAt` moves on an
  // escalation while the backend still holds the pre-escalation list (it re-scores after the
  // NOTIFY), so a clear keyed on it would blank the map and redraw the same list; the night can roll
  // while the backend still holds last night's, so one keyed on the night gains nothing; and one on
  // every re-poll would blank every reader for a round trip each five minutes. Any clear also turns
  // a place kept on the map by tonight's stored result into a false "not suitable" (the false
  // negative #814 refused, in the retired overlay popup). The residual accepted: a device that missed the gap between two alerts, and whose
  // first refetch after it then fails, shows the earlier alert's answer until the next poll or focus.
  useEffect(() => {
    if (!auroraStatus || !ALERT_WORTHY_LEVELS.has(auroraStatus.level)) {
      void (async () => setAuroraScores(EMPTY_AURORA_SCORES))();
      return undefined;
    }
    let cancelled = false;
    getAuroraLocations({ maxBortle: 9, minStars: 1 })
      .then((scores) => {
        if (cancelled) return;
        const byName = {};
        scores.forEach((s) => { byName[s.location.name] = s; });
        setAuroraScores(byName);
      })
      .catch(() => {
        // Deliberately not a clear — see above — so there is nothing here for `cancelled` to guard.
      });
    return () => { cancelled = true; };
    // Keyed on the status object: an unchanged poll hands back the identical object (`jsonMemo`) and asks
    // nothing, while a reply that differs in any field (Kp, timestamps, level) is a new object and refetches.
  }, [auroraStatus]);
  return auroraScores;
}

/**
 * One night reader's answer and retry record: asks for the night's own rows while `active`, and
 * asks again after each failure ({@link askNightUntilAnswered}). The stored-aurora and astro
 * readers are this same effect with a different request.
 *
 * @param {{active: boolean, nightDate: ?string, request: function(string): Promise<Array>}} args
 *        `request` must be a stable (module-level) function
 * @returns {{answer: ?object, retry: ?object}} `answer` is `{night, byName}`, `retry` is `{night}`
 */
export function useNightAnswer({ active, nightDate, request }) {
  // The last ANSWER that landed, tagged with the night it answers for — `{night, byName}`, or null
  // before any has. Set by a successful response and by nothing else.
  const [answer, setAnswer] = useState(null);
  // The night whose request has FAILED on this visit and is being asked again — `{night}`, or null.
  // Set by a failure that arms a retry; taken back when the reader leaves the night (the effect's
  // cleanup). Tagged with its night for the answer's reason: a step renders the new night before the
  // old one's cleanup has run, and read untagged, the old night's failure would speak for the new
  // one in that frame.
  const [retry, setRetry] = useState(null);
  useEffect(() => {
    if (!active || !nightDate) return undefined;
    const stop = askNightUntilAnswered(
      () => request(nightDate),
      (results) => setAnswer({ night: nightDate, byName: byLocationName(results) }),
      {
        onRetrying: () => setRetry((prev) => (
          prev?.night === nightDate ? prev : { night: nightDate })),
      },
    );
    return () => {
      stop();
      setRetry(null);
    };
  }, [active, nightDate, request]);
  return { answer, retry };
}

/**
 * The stored-aurora and astro available-dates lists.
 *
 * @param {string} role the reader's role
 * @returns {{auroraAvailableDates: string[], auroraDatesLoaded: boolean, astroAvailableDates: string[]}}
 */
export function useAvailableNightDates(role) {
  const [auroraAvailableDates, setAuroraAvailableDates] = useState([]); // ISO date strings
  // Whether that list has been ASKED FOR AND ANSWERED (or failed) at least once. The list starts empty,
  // so "the night is not in it" is only a fact once this is true; the live night's row reads it so it is
  // never offered for a night that is about to turn out to have a stored run (C3).
  const [auroraDatesLoaded, setAuroraDatesLoaded] = useState(false);
  const [astroAvailableDates, setAstroAvailableDates] = useState([]); // ISO date strings
  // Fetch available dates for stored aurora forecast results (ADMIN/PRO only).
  // Determines whether the Aurora toggle should be shown when no live alert is active.
  useEffect(() => {
    if (role === 'LITE_USER') return;
    getAuroraForecastAvailableDates()
      .then((dates) => { setAuroraAvailableDates(dates); setAuroraDatesLoaded(true); })
      .catch(() => { setAuroraDatesLoaded(true); });
  }, [role]);

  // Fetch available dates for astro conditions (available to everyone).
  useEffect(() => {
    getAstroAvailableDates()
      .then(setAstroAvailableDates)
      .catch(() => {});
  }, []);
  return { auroraAvailableDates, auroraDatesLoaded, astroAvailableDates };
}

/**
 * The aurora nights a Lite reader is served, polled while the page is visible.
 *
 * @param {string} role the reader's role
 * @returns {{nights: string[], currentNightEndsAt: ?string}}
 */
export function useAuroraNightsServed(role) {
  // The nights a Pro reader would get an aurora row for, served to every role (docs/engineering/
  // aurora-pro-door-plan.md §2.2). Fetched for LITE ONLY — Pro and Admin have their own rows and never call
  // it — on mount, on a role change and every 5 minutes (the aurora status poll's cadence; the ETag makes an
  // unchanged answer a 304). It feeds the Pro door under the window list, never `buildMapEvents`.
  const [auroraNightsServed, setAuroraNightsServed] = useState({ nights: [], currentNightEndsAt: null });
  const isLiteReader = role === 'LITE_USER';
  // Which role the poll was last (re)started under: a request from a superseded run drops its answer. Declared
  // BEFORE the poll so its effect runs first.
  const nightsRunRef = useRef(0);
  useEffect(() => {
    nightsRunRef.current += 1;
    return () => { nightsRunRef.current += 1; };
  }, [isLiteReader]);
  const loadAuroraNights = useCallback(() => {
    const run = nightsRunRef.current;
    getAuroraNights()
      .then((answer) => {
        if (run !== nightsRunRef.current) return;
        // Same nights and same end: keep the held object, so an unchanged poll re-renders nothing.
        setAuroraNightsServed((prev) => (
          prev.currentNightEndsAt === answer.currentNightEndsAt
          && prev.nights.length === answer.nights.length
          && prev.nights.every((n, i) => n === answer.nights[i]) ? prev : answer));
      })
      .catch(() => {});
  }, []);
  // Polled while visible; a stale answer never draws because the door below is role-gated too.
  useVisiblePoll(loadAuroraNights, AURORA_NIGHTS_POLL_MS, { enabled: isLiteReader });
  return auroraNightsServed;
}

/**
 * One preview map (date to that night's served rows), re-run whenever its date list changes.
 *
 * @param {string[]} dates the nights the preview is responsible for
 * @param {function(string): Promise<Array>} request a stable per-night request
 * @returns {Map<string, Array>}
 */
function usePreviewRun(dates, request) {
  const [byDate, setByDate] = useState(new Map());
  useEffect(() => {
    if (dates.length === 0) {
      // Inline async wrapper satisfies react-hooks/set-state-in-effect while the setState still
      // applies synchronously this tick — the same idiom the aurora-availability effect uses.
      void (async () => setByDate(new Map()))();
      return undefined;
    }
    let cancelled = false;
    void Promise.all(dates.map((d) => (
      request(d).then((rows) => ({ d, rows })).catch(() => ({ d, failed: true }))
    ))).then((results) => {
      if (!cancelled) setByDate((prev) => mergePreviewRun(prev, results));
    });
    return () => { cancelled = true; };
  }, [dates, request]);
  return byDate;
}

/**
 * The window control's multi-night preview: the astro and stored-aurora rows of each bounded date
 * (`astroConditionsByDate`/`auroraResultsByDate`), the aurora one merged the same way as the astro.
 *
 * ⚠️ Each run is merged into what the preview already had (`mergePreviewRun`): a night whose
 * request FAILED keeps its earlier rows, and one that never answered stays out of the map rather
 * than being stored as `[]`. Every reader but `pendingNightRowIds` treats an absent night exactly
 * as it treated `[]`: `buildMapEvents` reads `get(date) || []`, the strip and `nightScoresFor` take
 * a non-array as nothing, and the Regions jump list finds no best either way.
 *
 *
 * @param {{astroPreviewDates: string[], auroraPreviewDates: string[]}} dates the nights to ask about
 * @returns {{astroConditionsByDate: Map<string, Array>, auroraResultsByDate: Map<string, Array>}}
 */
export function useNightPreviewRuns({ astroPreviewDates, auroraPreviewDates }) {
  const astroConditionsByDate = usePreviewRun(astroPreviewDates, requestAstro);
  const auroraResultsByDate = usePreviewRun(auroraPreviewDates, requestStoredAurora);
  return { astroConditionsByDate, auroraResultsByDate };
}

/**
 * Every night answer the map view fetches, composed: live aurora scores, the stored-aurora and
 * astro answers for `nightDate` (each with its retry record), the available-dates lists and the Lite
 * reader's served nights. The preview runs are {@link useNightPreviewRuns}, called where their
 * inputs are computed.
 *
 * @param {{role: string, eventType: string, nightDate: ?string, auroraStatus: ?object}} args
 * @returns {object} the answers, retry records, dates lists and served nights
 */
export function useNightAnswers({ role, eventType, nightDate, auroraStatus }) {
  const auroraScores = useLiveAuroraScores(auroraStatus);
  const { auroraAvailableDates, auroraDatesLoaded, astroAvailableDates } = useAvailableNightDates(role);
  const auroraNightsServed = useAuroraNightsServed(role);
  // Fetch stored aurora results when in Aurora mode and the selected NIGHT changes — `nightDate`,
  // not `date`: they diverge only when the window control's EV-ownership rule has kept a night
  // row local because its date is not in `forecastDates` (map-tab-v2-plan.md §3 P6).
  //
  // ⚠️ Keyed to the night it was asked for, in both directions (Codex, #814). These results answer
  // for ONE night, and since the live-state gate (`liveAuroraOnScreen`) the rating accessors
  // read them on every non-live night — so a result standing in for the wrong night
  // is the exact defect that gate exists to stop. Two ways it could:
  //   - A STALE WINDOW. Switch night A → B and, until B's request resolves, the results on hand are
  //     still A's. Hence the answer carries its night, and `storedAuroraResults` (derived below)
  //     uses it only for that night — B draws B's own preview rows meanwhile, or nothing.
  //   - A LATE RESPONSE. With no cancellation, A's request finishing after B's wrote A's stars in as
  //     B's answer, replacing B's own. Hence the stop `askNightUntilAnswered` hands back as this
  //     effect's cleanup, after which no response for that night is applied.
  // The same fetch-cancel shape this file's multi-date astro/aurora preview effects already use.
  //
  // ⚠️ A FAILURE writes nothing to the scores. A dropped request is not evidence that the ratings
  // went away — the rule `WindowFirstBriefingContext`'s scores fetch already keeps — so the night
  // goes on drawing its preview rows, or nothing, and stays unanswered (`ratingKnown`) while the
  // request is asked again (`NIGHT_RETRY_DELAYS_MS`), until it answers or the night changes. What
  // it does write is that it failed (`storedAuroraRetry`), so the callout can say so rather than
  // "Loading…" — and the cleanup takes that back, so the failure line belongs to the visit. It
  // used to be taken back only by the night's own next answer, which was false twice over (review
  // B2/C3): an answer that lands after the reader has left is dropped by the same guard as any late
  // response, so a night whose last request LOADED read "Couldn’t load" on the return; and one
  // record per kind meant another night's failure overwrote it anyway. Back on a night, the fresh
  // request reads "Loading…", which is true, until it fails in turn. Kept as the same `{night}`
  // while failures repeat, so a retry that fails again re-renders nothing.
  const { answer: storedAuroraAnswer, retry: storedAuroraRetry } = useNightAnswer({
    active: eventType === 'AURORA', nightDate, request: requestStoredAurora,
  });
  // Fetch astro condition scores when in Astro mode and the selected NIGHT changes — see the
  // stored-aurora fetch above for why this is `nightDate` rather than `date`.
  //
  // ⚠️ Keyed to the night it was asked for, in both directions — the stored-aurora fetch above's two
  // failure modes, which this effect shared line for line until it took the same fix. These scores
  // answer for ONE night, and every astro reader takes them as the night on screen's: the rating
  // accessor and everything drawn from it, the astro heat points. So:
  //   - A STALE WINDOW. Switch night A → B and, until B's request resolves, the scores on hand are
  //     still A's. Hence the answer carries its night, and `astroScores` (derived below) uses it
  //     only for that night — B draws B's own preview rows meanwhile, or nothing.
  //   - A LATE RESPONSE. With no cancellation, A's request finishing after B's wrote A's stars in as
  //     B's answer, replacing B's own. Hence the stop `askNightUntilAnswered` hands back as this
  //     effect's cleanup, after which no response for that night is applied.
  // A failure writes nothing to the scores, only that it failed — for this visit — and is asked
  const { answer: astroAnswer, retry: astroRetry } = useNightAnswer({
    active: eventType === 'ASTRO', nightDate, request: requestAstro,
  });
  return {
    auroraScores, storedAuroraAnswer, storedAuroraRetry, astroAnswer, astroRetry,
    auroraAvailableDates, auroraDatesLoaded, astroAvailableDates, auroraNightsServed,
  };
}

/**
 * The two night readers' rows for the night on screen, derived from the answers and the preview.
 *
 * @param {object} args the event type, night, both answers and both preview maps
 * @returns {{storedAuroraResults: object, astroScores: object}}
 */
export function useNightScores({
  eventType, nightDate, storedAuroraAnswer, astroAnswer, astroConditionsByDate, auroraResultsByDate,
}) {
  /**
   * What every stored-aurora and astro reader draws for the night on screen — the rating accessor
   * and everything drawn from it, the astro heat points — derived at render by
   * {@link nightScoresFor}: the night's own answer once it has landed, and until then the window
   * control's preview rows for that night, or nothing.
   *
   * <p><b>Why the preview at all.</b> Drawing nothing until the answer landed left the tab with
   * nothing rated for one request round trip on every night step: the pins, the labels, the counts,
   * the astro field, and a callout reading "Not scored yet" directly above a strip cell that was
   * already showing the night's star — because the strip and the window control's `N★ best` read
   * this same preview.
   *
   * <p>⚠️ <b>The preview is never a dependency of the fetch effects above, only of these memos.</b>
   * A preview landing re-renders the night; it never re-requests it. (This was a ref read inside
   * those effects in the first cut, and before that a {@code useEffectEvent}, which could not work
   * here under the react-dom of the time: 19.2.8 swapped an Effect Event's implementation in during
   * the commit only for a plain function-component fiber, and `React.memo(MapView)` renders as a
   * simple-memo fiber, so the event kept its mount-time closure and never saw a preview at all.
   * 19.3.0 swaps it for memo and forwardRef fibers too; the derived shape stands on its own merits.)
   *
   * <p>⚠️ <b>A preview row is not an answer.</b> {@code ratingKnown} reads the answer's night alone,
   * so a place the preview does not rate reads "Loading…" until the night's own response lands,
   * never "Not scored yet" on the preview's word.
   *
   */
  const storedAuroraResults = useMemo(
    () => nightScoresFor(eventType === 'AURORA' ? nightDate : null, storedAuroraAnswer, auroraResultsByDate),
    [eventType, nightDate, storedAuroraAnswer, auroraResultsByDate],
  );
  const astroScores = useMemo(
    () => nightScoresFor(eventType === 'ASTRO' ? nightDate : null, astroAnswer, astroConditionsByDate),
    [eventType, nightDate, astroAnswer, astroConditionsByDate],
  );
  return { storedAuroraResults, astroScores };
}
