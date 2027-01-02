import { useCallback, useEffect, useRef, useState } from 'react';
import { getDailyBriefing } from '../api/briefingApi.js';
import { getAllEvaluationScores } from '../api/briefingEvaluationApi.js';
import { fetchTravelDayRanges } from '../api/travelDayApi.js';
import { useVisiblePoll } from './useVisiblePoll.js';
import { cacheGeneration, readSwrCache, writeSwrCache } from '../utils/swrCache.js';

/** The payload regenerates every ~8–10h; polling faster only adds revalidations. */
const POLL_INTERVAL_MS = 10 * 60 * 1000;

/** How stale a cached briefing may be and still paint instantly on mount. */
const BRIEFING_CACHE_MAX_AGE_MS = 12 * 60 * 60 * 1000;

/**
 * The shared empty list. It matters for {@code locations}, which is a default PARAMETER of the provider and so is
 * re-evaluated on every render — a literal {@code []} there would hand the heat join a new
 * identity on every health SSE tick and rebuild the whole catalogue. {@code scoreRows} shares it
 * for consistency rather than necessity: a {@code useState} initialiser is evaluated once and
 * its identity is stable either way.
 */
export const EMPTY_ARRAY = [];

/**
 * The window-first subtree's briefing, ratings and travel days: the SWR hydrate, the visible-page poll, the
 * refetch on a sub-region save and the request numbering. {@code WindowFirstBriefingProvider}'s class comment
 * says why it fetches this way; the order of its effects is the order of its requests.
 *
 * @param {string} briefingCacheKey the role-scoped SWR key; a change of it fetches at once
 * @param {number} subRegionsVersion moved after a successful sub-region save
 * @returns {{rawBriefing: ?object, loading: boolean, travelRanges: Array, rawScoreRows: Array,
 *           scoresLoaded: boolean}} unstripped; the role-dependent strips are `useServedBriefing`'s
 *           and `useServedScores`'
 */
export default function useBriefingFeeds(briefingCacheKey, subRegionsVersion) {
  // Lazy initialiser, not a call in the render body. React evaluates a plain `useState(x)` argument
  // on EVERY render and throws it away from the second one on — and this argument is a synchronous
  // localStorage read plus a JSON.parse of a payload `swrCache` documents at ~1.3 MB. The provider
  // re-renders often (a health SSE event every 30s, every poll, every focus, every map handoff),
  // so that is tens of milliseconds of main thread, repeatedly, for a value that is discarded.
  // Both other SWR consumers already use the lazy form.
  // (An admin's rewind is `swrCache`'s own concern: it answers null and refuses writes while one
  // is set, so neither this read nor the write below needs to know.)
  const [rawBriefing, setBriefing] = useState(
    () => readSwrCache(briefingCacheKey, BRIEFING_CACHE_MAX_AGE_MS),
  );
  const [loading, setLoading] = useState(rawBriefing === null);
  // Whether the first request has answered or failed: a cached briefing paints at once, so `loading` cannot say.
  const [briefingSettled, setBriefingSettled] = useState(false);
  const [travelRanges, setTravelRanges] = useState([]);
  // The same response, kept unreduced. The score-index comment in {@code useServedScores} says why both shapes exist.
  //
  // ⚠️ PUBLISHED on the context value since P8, and the note this replaces is why. It used to read
  // "deliberately NOT on the context value: nothing outside this file needs a row yet. P5's
  // leave-by and P8's four-day sheet do — their 'why' prose is `LocationEvaluationView.summary` —
  // and they should export THIS rather than read the name-keyed score index (since removed), which drops every
  // row missing a region or location name, i.e. a different population from the one the heat join
  // saw." P8's first cut read that index anyway and an adversarial review caught it: the sheet
  // timed its rows id-first (`buildSlotIndex`) and rated them name-only, so a location renamed
  // since the last evaluation run got a correct departure time under "Not scored yet", while the
  // heat field behind the dialog — id-first — still painted its rating.
  const [rawScoreRows, setRawScoreRows] = useState(EMPTY_ARRAY);

  /**
   * Whether the ratings response has actually been received.
   *
   * <p>Not derivable from {@code scoreRows}: an empty array is the state BEFORE the fetch returns
   * and also the state after one that returned nothing, and the heat strip's unscored mark has to
   * tell those apart. Without it, the strip renders its whole week as unrated for as long as the
   * locations prop lands ahead of this fetch — six hatched plates on every mount, flipping to the
   * real field a moment later. Set on success only: a failed or in-flight fetch is not evidence
   * that nothing was rated, and the mark is a claim about the forecast rather than about us.
   * (Re-set on every briefing-beat refresh; true→true is a no-op.)
   */
  const [scoresLoaded, setScoresLoaded] = useState(false);
  // Answered or failed: what a judgement made once (the plan's opening) waits for, so it is not made before the times.
  const [scoresSettled, setScoresSettled] = useState(false);

  // The two polled fetches' request numbering ({@code WindowFirstBriefingProvider}'s comment): per fetch, how many requests have
  // been made, and the number of the newest one whose answer has been applied.
  //
  // Two pairs, not one: the briefing and the ratings go out together on every refresh and land in
  // either order, so one shared count would drop a briefing because the ratings asked for
  // alongside it happened to land first. Refs, so the numbering belongs to the provider rather
  // than to one run of the effect — StrictMode runs it twice on mount, and the second run makes
  // its own requests while the first run's are still out.
  //
  // Deliberately not `useComingUpFeed`'s shape, where only the most recently MADE request may
  // write: under that rule an older answer landing while a newer request is out is dropped even if
  // the newer one then fails. Here only an APPLIED answer moves the mark, so a failed request
  // blocks nothing — and neither does a null briefing or an empty ratings response, since neither
  // is applied either.
  //
  // Nor an effect-cleanup `cancelled` flag: every poll and focus request is made inside ONE run of
  // the fetch effect, and no cleanup runs between them, so a flag cannot tell an older poll from a
  // newer one. A flag fits the other shape — one request per run of its effect, where a changed
  // dependency changes the question and the older answer is simply superseded — which is the shape
  // of the reach fetch in {@code useHomeReach}, keyed on the home and drive-time counters.
  const briefingRequestedRef = useRef(0);
  const briefingAppliedRef = useRef(0);
  const scoresRequestedRef = useRef(0);
  const scoresAppliedRef = useRef(0);

  /**
   * The batch ratings, refreshed on the SAME beat as the briefing.
   *
   * <p>⚠️ <b>This used to be a mount-only {@code useEffect(..., [])}, and that froze the heat
   * field for the life of the tab.</b> The briefing polls every ten minutes and again on focus, so
   * verdicts, {@code bestRating} and the hot topics all kept moving while the
   * rows the FIELD is drawn from stayed at whatever was true when the tab was opened. Leave the
   * Plan tab open overnight and the overnight batch writes T+2/T+3 ratings that this session never
   * sees: the cards speak for rated spots and the thumbnails stay blank, for hours, with a hard
   * reload as the only cure.
   *
   * <p>Observed in production on 2026-08-20 and confirmed by elimination — the endpoint returned
   * 163 rated rows for the Saturday sunrise the strip was drawing empty, the window keys matched,
   * and replaying the join against the live payloads produced 151 points. Nothing was wrong with
   * the data or the join; the session was simply holding yesterday's copy of it. A hard reload
   * fixed it instantly, which is the tell.
   *
   * <p>Refreshed through the same {@code refresh} as the briefing rather than through a poll of
   * its own, so the two payloads a single screen joins can never be more than one cycle apart.
   * Both are ETag-revalidated, so an unchanged cycle costs a 304 and no body.
   *
   * <p>An empty or failed response leaves the previous rows in place — same rule as
   * {@code fetchBriefing}'s catch: a dropped request is not evidence that the ratings went away,
   * and blanking the field on one would be a worse lie than a slightly stale one.
   *
   * <p>Applied in the order they were asked for (the provider's comment), on a numbering of its own. An
   * empty response is not applied to the rows, so it moves no mark either: an older answer with
   * rows, landing after it, is still the freshest set of rows there is.
   */
  const fetchScores = useCallback(() => {
    scoresRequestedRef.current += 1;
    const request = scoresRequestedRef.current;
    getAllEvaluationScores()
      .then((views) => {
        // Before the early returns: a response carrying no rows is still an ANSWER, and it is the
        // one case where every window genuinely is unscored.
        setScoresLoaded(true);
        setScoresSettled(true);
        if (!views || views.length === 0) return;
        if (request < scoresAppliedRef.current) return; // newer rows are already on screen
        scoresAppliedRef.current = request;
        // Raw rows only: the role-dependent strip happens in `useServedScores`' `scoreRows` memo, never
        // here (this callback has empty deps, so a `scoresLocked` read would be a stale closure).
        // The identical array when the reply was unchanged (`getAllEvaluationScores` memoises the parse).
        setRawScoreRows(views);
      })
      .catch(() => { setScoresSettled(true); });
  }, []);

  const fetchBriefing = useCallback(async () => {
    const gen = cacheGeneration(); // BEFORE the await — see the logout race in {@code WindowFirstBriefingProvider}'s comment
    briefingRequestedRef.current += 1;
    const request = briefingRequestedRef.current;
    try {
      const data = await getDailyBriefing();
      if (data) {
        // Older than the briefing already applied: dropped WHOLE, the cache write with it — or the
        // stale briefing would outlive this page as the next cold start's first paint.
        if (request < briefingAppliedRef.current) return;
        briefingAppliedRef.current = request;
        // An unchanged reply is the identical object (`getDailyBriefing` memoises the parse), so the
        // state is left alone and nothing downstream re-renders; the mark above and the cache write
        // below still happen, so a current cache's timestamp keeps moving.
        setBriefing(data);
        writeSwrCache(briefingCacheKey, data, gen);
      }
    } catch {
      // Transient — keep whatever is already on screen
    } finally {
      setLoading(false);
      setBriefingSettled(true);
    }
  }, [briefingCacheKey]);

  // Started together, not one after the other: the ratings do not depend on the briefing's answer,
  // and the request-number guards (briefingRequestedRef / scoresRequestedRef, each applied by its
  // own numbering) make either arrival order safe. Awaiting one first put the briefing's server
  // time in front of the ratings' whole round trip.
  //
  // Polled only while the page is visible, and refetched on return or focus only after the minimum gap
  // (`useVisiblePoll`, P3a). A change of `fetchBriefing` (the role-keyed cache key) fetches at once.
  const refresh = useCallback(() => { fetchBriefing(); fetchScores(); }, [fetchBriefing, fetchScores]);
  useVisiblePoll(refresh, POLL_INTERVAL_MS);

  // A save of the reader's sub-regions refetches the briefing and ratings at once rather than waiting for
  // the next poll. Not on mount: the effect above already made those requests.
  const subRegionsVersionRef = useRef(subRegionsVersion);
  useEffect(() => {
    if (subRegionsVersionRef.current === subRegionsVersion) return;
    subRegionsVersionRef.current = subRegionsVersion;
    fetchBriefing();
    fetchScores();
  }, [subRegionsVersion, fetchBriefing, fetchScores]);

  useEffect(() => {
    fetchTravelDayRanges().then(setTravelRanges).catch(() => {});
  }, []);

  return {
    rawBriefing, loading, travelRanges, rawScoreRows, scoresLoaded, scoresSettled, briefingSettled,
  };
}
