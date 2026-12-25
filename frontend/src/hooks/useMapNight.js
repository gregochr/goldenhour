import { useMemo, useState } from 'react';
import { useAuroraStatus } from './useAuroraStatus.js';
import { useAuroraViewline } from './useAuroraViewline.js';
import {
  useNightAnswers, useNightPreviewRuns, useNightScores, ALERT_WORTHY_LEVELS,
} from './useNightAnswers.js';
import { isLiteAlertShown } from '../utils/auroraLiteAlert.js';
import { isNightOver, resolveAuroraNight } from '../utils/mapDates.js';
import { auroraTabOffered } from '../utils/auroraTab.js';
import { nightPreviewDates } from '../utils/mapEvents.js';
import { viewlineDrawable } from '../utils/viewlineDrawable.js';

/**
 * The map view's aurora and night state (`docs/engineering/mapview-split-plan.md` M8). Four hooks because MapView
 * reads them at four places, and the place decides when their effects run: {@link useMapNight} (the alert, the
 * viewline and the night answers), {@link useMapNightPreview} (the window list's preview nights and the rows drawn
 * for the night on screen), {@link useMapLiveNight} (the live night's row) and {@link useMapNightOnScreen} (what the
 * event list is told about the night). Each result named `night` is the {@link useMapNight} object, passed whole.
 */

/** The alert state, which night is live, and the viewline with its Lite upsell. */
function useMapAurora({ role, eventType, nightDate }) {
  const { status: auroraStatus, liteAlert } = useAuroraStatus();
  // The night aurora results are keyed to — from the backend, which owns the dusk/dawn rule.
  // Falls back to the local calendar date when status is absent (LITE, failed fetch, or a backend
  // older than the field), which is the behaviour this replaced — and once a status the provider is
  // still holding has passed its night's end (`currentNightEndsAt`). So at that end the live
  // state below moves onto tonight's night, with whatever that held status says, as it does when a
  // fresh status lands at dawn.
  const auroraNight = resolveAuroraNight(auroraStatus);
  // The aurora kind chip follows the alert level, for the alert's own night only. A LITE reader has no
  // `status`, only `liteAlert` (same `currentNightDate`/`currentNightEndsAt` fields).
  const auroraAlertSource = auroraStatus ?? liteAlert;
  const auroraAlertNight = resolveAuroraNight(auroraAlertSource);
  const auroraAlertLevel = auroraAlertSource?.level ?? null;
  /**
   * Whether the LIVE aurora state answers for the night on screen — the night in progress, and no
   * other.
   *
   * <p>Two aurora sources feed this tab and they are not the same kind of thing.
   * {@code storedAuroraResults} is fetched per {@code nightDate} from `GET /api/aurora/forecast/
   * results`, so it always describes the night being looked at. {@code auroraScores} is fetched by
   * `getAuroraLocations()` — <b>no date parameter at all</b> — gated only on the live alert level:
   * it is the NOAA-triggered state for the night in progress. Read unconditionally, it answered for
   * whichever night was on screen: browse to a future night with no stored run, and the chips carried TONIGHT's
   * live stars and narrative as though they were that night's. The same class of defect as #803's
   * stale-window ratings — a rating answering for a window it does not belong to — through a source
   * with no date to check.
   *
   * <p>{@code nightDate}, not {@code date}, for the reason the viewline gate below records: they
   * only diverge when the window control has kept a night row local, and in exactly that case a
   * raw {@code date} compare would withhold the live state on the night the reader just picked.
   *
   * <p>⚠️ <b>The viewline reads THIS predicate too, and that is the point of naming it.</b> The
   * viewline is the same live NOAA state and was already gated on exactly this comparison; two
   * spellings of one rule is how the scores and the viewline would come to disagree about which
   * night is "live".
   *
   * <p>⚠️ <b>On any other night a reader shows that night's STORED result, never nothing.</b> The
   * first cut withheld the aurora score on a non-live night, and the (since retired) overlay popup
   * read a null score as "Not suitable for aurora photography" — a false negative for a night with
   * a stored 4★ (Codex, #814). Every reader takes the same answer: live on tonight, that night's
   * own stored result otherwise.
   *
   * <p>⚠️ <b>Tonight is untouched at every reader.</b> Where the night on screen IS the night in
   * progress, each reader keeps the precedence it had — the rating accessor stored-first.
   * (A retired marker layer once read live-only; which source is authoritative while both exist is a separate
   * question.) This change only stops the live
   * cache answering for a night it was never about.
   */
  const liveAuroraOnScreen = nightDate === auroraNight;
  const viewlineEnabled = role !== 'LITE_USER' && auroraStatus != null
    && ALERT_WORTHY_LEVELS.has(auroraStatus.level);
  // Whether the viewline overlay is ELIGIBLE to mount: role, alert level, event and night. It says nothing
  // about whether a line exists (the fetch may be pending, failed or answer inactive).
  const viewlineEligible = viewlineEnabled && eventType === 'AURORA' && liveAuroraOnScreen;
  const [viewlineUpsellDismissed, setViewlineUpsellDismissed] = useState(false);
  // A LITE reader has no `/status`, so the chip reads the role-free `liteAlert` through the one shared gate
  // (active, MODERATE/STRONG, night still current, not all-overcast unless STRONG), as the Lite banner does.
  const showViewlineUpsell = role === 'LITE_USER' && !viewlineUpsellDismissed && isLiteAlertShown(liteAlert);
  // Always live, forecast as the fallback, never both: the hook asks both viewline endpoints and
  // offers one line. It needs only whether to poll — the forecast endpoint reads NOAA's live forecast
  // per request, so the alert's trigger and Kp are no longer its input.
  const { viewline } = useAuroraViewline(viewlineEnabled);
  // What the legend may say about the line: the viewline overlay is eligible AND its own test says
  // it will draw (`viewlineDrawable`, shared with the overlay so the two cannot drift).
  const viewlineShown = viewlineEligible && viewlineDrawable(viewline);
  return {
    auroraStatus, auroraNight, auroraAlertNight, auroraAlertLevel, liveAuroraOnScreen,
    viewlineEligible,
    setViewlineUpsellDismissed, showViewlineUpsell, viewline, viewlineShown,
  };
}

/**
 * The alert, the viewline and every night answer.
 *
 * @param {{role: string, eventType: string, nightDate: ?string}} args
 */
export function useMapNight({ role, eventType, nightDate }) {
  const aurora = useMapAurora({ role, eventType, nightDate });
  const { auroraStatus } = aurora;
  // The night answers (live aurora scores, the stored-aurora and astro answers and retry records, the
  // available-dates lists, the Lite reader's served nights): `hooks/useNightAnswers.js`. The preview
  // maps and the rows derived from them come from `useMapNightPreview`, which MapView calls where the
  // dates they ask about are computed.
  const answers = useNightAnswers({ role, eventType, nightDate, auroraStatus });
  const { auroraAvailableDates, auroraDatesLoaded } = answers;
  // Whether aurora mode can stand on the night on screen (ADMIN/PRO only). While the alert is active it can. Once
  // it is not, it can only where that night has a stored result — the list names every night that held a real
  // (non-simulated) stored result when this map asked, and is asked for once, when this map mounts (again only if
  // the role changes), so it never learns of a night stored after it answered. ⚠️ A stored run on some OTHER night
  // does not hold the mode: that night's row is not this one, and the map said "No forecast". While the status or
  // the list has not answered, a row may be on its way, so the mode holds; a failed list request answers as none.
  // A null status is no answer: it is what the first load holds, and what one 401 or 403 poll sets.
  const auroraAvailable = role !== 'LITE_USER'
    && (auroraStatus == null || auroraStatus.active === true || !auroraDatesLoaded
      || auroraAvailableDates.includes(nightDate));
  return { ...aurora, ...answers, auroraAvailable };
}

/**
 * The nights the window list previews, their served rows, and what the readers draw for the night on screen.
 *
 * @param {{night: object, eventType: string, nightDate: ?string, mapTodayStr: string, horizonDates: string[]}} args
 */
export function useMapNightPreview({
  night, eventType, nightDate, mapTodayStr, horizonDates,
}) {
  const {
    auroraNight, astroAvailableDates, auroraAvailableDates, storedAuroraAnswer, astroAnswer,
  } = night;
  /**
   * The Map's horizon starts at today, so it cannot hold the two past-dated nights D-14 still
   * offers as rows — the night in progress, and the night on screen once it has ended.
   * `mapEvents.nightPreviewDates` adds them, by the list's own rule; its doc says why the rows need
   * it.
   *
   * <p>⚠️ The on-screen night enters as a DERIVED key — its date only while it is over, else null —
   * never as raw `nightDate`. The preview effects (in `useNightAnswers.js`) re-fetch their whole set whenever these memos
   * return a new array, so a `nightDate` dependency would re-fan-out on every step between two nights
   * that are not over. This one changes only when the ended night on screen does.
   */
  const endedNightOnScreen = isNightOver(nightDate, { todayStr: mapTodayStr, nightDate: auroraNight })
    ? nightDate : null;
  const endedAstroNight = eventType === 'ASTRO' ? endedNightOnScreen : null;
  const endedAuroraNight = eventType === 'AURORA' ? endedNightOnScreen : null;
  const boundedAstroAvailableDates = useMemo(() => nightPreviewDates('ASTRO', astroAvailableDates, {
    horizonDates, todayStr: mapTodayStr, currentNightDate: auroraNight, endedNightOnScreen: endedAstroNight,
  }), [astroAvailableDates, horizonDates, mapTodayStr, auroraNight, endedAstroNight]);
  const boundedAuroraAvailableDates = useMemo(() => nightPreviewDates('AURORA', auroraAvailableDates, {
    horizonDates, todayStr: mapTodayStr, currentNightDate: auroraNight, endedNightOnScreen: endedAuroraNight,
  }), [auroraAvailableDates, horizonDates, mapTodayStr, auroraNight, endedAuroraNight]);
  /**
   * The nights the preview actually asks about - the bounded list. ONE value, read by the preview
   * effects AND by MapView's `pendingNightRowIds`, so "which nights is the preview responsible for" is
   * answered once.
   */
  const astroPreviewDates = boundedAstroAvailableDates;
  const auroraPreviewDates = boundedAuroraAvailableDates;

  // The window control's multi-night preview (date → that night's served rows), and the rows each night
  // reader draws from it and from its own answer: `hooks/useNightAnswers.js`.
  const { astroConditionsByDate, auroraResultsByDate } = useNightPreviewRuns({
    astroPreviewDates, auroraPreviewDates,
  });
  const { storedAuroraResults, astroScores } = useNightScores({
    eventType, nightDate, storedAuroraAnswer, astroAnswer, astroConditionsByDate, auroraResultsByDate,
  });
  return {
    astroPreviewDates, auroraPreviewDates, astroConditionsByDate, auroraResultsByDate, storedAuroraResults,
    astroScores,
  };
}

/**
 * The stored nights' rows plus the live night's, and whether the live night is offered at all.
 *
 * @param {{night: object, role: string, auroraResultsByDate: Map<string, object[]>}} args
 */
export function useMapLiveNight({ night, role, auroraResultsByDate }) {
  const {
    auroraStatus, auroraDatesLoaded, auroraAvailableDates, auroraNight, auroraScores, storedAuroraAnswer,
  } = night;
  // ⚠️ The LIVE night's row (overlay convergence C3). The window control's night rows come from STORED
  // results only (D-14), so a real alert whose scoring run has not stored anything yet had a live field
  // and no row to select it by — and on a map with no sunrise or sunset forecast, no row at all. A real
  // MODERATE/STRONG alert (`auroraTabOffered`: PRO/ADMIN only, never a simulation, never past its night's
  // end) therefore adds the night in progress when no stored result names it, its rows the live
  // `auroraScores`, so `bestOfNight` states the same best the field paints. It waits for the stored-dates
  // list to have ANSWERED (`auroraDatesLoaded`): that list starts empty, and offering the live row before
  // it lands would flash a row for a night that then turns out to have a stored one. A night with stored
  // results is left exactly as it was (the stored row wins and nothing here touches it), and with no live
  // alert the inputs below are the original arrays, so a solar window's row is built from the same values
  // it always was. ⚠️ A live night that later gains a stored run is not converted mid-session: the dates
  // list is read once per role (accepted limit).
  const realAlert = auroraTabOffered(auroraStatus, role);
  const liveNightOffered = realAlert && auroraDatesLoaded && !auroraAvailableDates.includes(auroraNight);
  const liveNightRows = useMemo(() => (liveNightOffered
    ? Object.values(auroraScores).map((score) => ({
      locationName: score?.location?.name, stars: score?.stars, nightStart: null,
    }))
    : null), [liveNightOffered, auroraScores]);
  // A night that HAS a stored run but sits outside the preview (a map with no solar dates has an empty
  // horizon, so the preview asks about nothing) takes its row from the answer the selected-night fetch
  // already holds, once that has landed, so its one row states the best the field paints rather than "—".
  // Only on a real alert, only for the night in progress, only when the preview has not answered it.
  const storedNightRows = useMemo(() => (realAlert
    && auroraAvailableDates.includes(auroraNight) && !auroraResultsByDate.has(auroraNight)
    && storedAuroraAnswer?.night === auroraNight
    ? Object.values(storedAuroraAnswer.byName) : null),
  [realAlert, auroraAvailableDates, auroraNight, auroraResultsByDate, storedAuroraAnswer]);
  // The map the window control, the Regions jump list and the callout's every-window strip all read:
  // the stored nights, plus the live (or the selected-night-answer) one. Otherwise the state's own Map.
  // Memoised, so the callout and `buildNightRegionBest` are not handed a new identity each render.
  const auroraNightRows = useMemo(() => {
    const extra = liveNightRows ?? storedNightRows;
    return extra ? new Map([...auroraResultsByDate, [auroraNight, extra]]) : auroraResultsByDate;
  }, [liveNightRows, storedNightRows, auroraResultsByDate, auroraNight]);
  return { realAlert, liveNightOffered, auroraNightRows };
}

/**
 * The night on the map and the aurora nights the event list draws rows for.
 *
 * @param {{night: object, isAstroMode: boolean, isAuroraMode: boolean, eventType: string, nightDate: ?string,
 *   liveNightOffered: boolean}} args
 */
export function useMapNightOnScreen({
  night, isAstroMode, isAuroraMode, eventType, nightDate, liveNightOffered,
}) {
  const { auroraAvailableDates, auroraNight } = night;
  const nightOnScreen = useMemo(
    () => ((isAstroMode || isAuroraMode) ? { eventType, date: nightDate } : null),
    [isAstroMode, isAuroraMode, eventType, nightDate],
  );
  const eventAuroraDates = useMemo(
    () => (liveNightOffered ? [...auroraAvailableDates, auroraNight] : auroraAvailableDates),
    [liveNightOffered, auroraAvailableDates, auroraNight],
  );
  return { nightOnScreen, eventAuroraDates };
}
