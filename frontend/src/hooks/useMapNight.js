import { useMemo, useState } from 'react';
import { useAuroraStatus } from './useAuroraStatus.js';
import { useAuroraViewline } from './useAuroraViewline.js';
import {
  useNightAnswers, useNightPreviewRuns, useNightScores, ALERT_WORTHY_LEVELS,
} from './useNightAnswers.js';
import { mergeAuroraRows, rankedAstroPreview } from '../utils/nightCard.js';
import { isLiteAlertShown } from '../utils/auroraLiteAlert.js';
import { resolveRunningNight } from '../utils/mapDates.js';
import { auroraTabOffered } from '../utils/auroraTab.js';
import { viewlineDrawable } from '../utils/viewlineDrawable.js';

/**
 * The map view's aurora and night state (`docs/engineering/mapview-split-plan.md` M8). Three hooks because MapView
 * reads them at three places, and the place decides when their effects run: {@link useMapNight} (the alert, the
 * viewline and the night answers), {@link useMapNightPreview} (the window list's preview nights and the rows drawn
 * for the night on screen) and {@link useMapLiveNight} (the live night's rows). Each result named `night` is the {@link useMapNight} object, passed whole.
 */

/** The alert state, which night is live, and the viewline with its Lite upsell. */
function useMapAurora({ role, eventType, nightDate, served }) {
  const { status: auroraStatus, liteAlert, loading: auroraStatusLoading } = useAuroraStatus();
  // The night aurora results are keyed to — from the backend, which owns the dusk/dawn rule.
  // Falls back to the local calendar date when status is absent (LITE, failed fetch, or a backend
  // older than the field), which is the behaviour this replaced — and once a status the provider is
  // still holding has passed its night's end (`currentNightEndsAt`). So at that end the live
  // state below moves onto tonight's night, with whatever that held status says, as it does when a
  // fresh status lands at dawn.
  const auroraNight = resolveRunningNight(served, auroraStatus);
  // The aurora kind chip follows the alert level, for the alert's own night only. A LITE reader has no
  // `status`, only `liteAlert` (same `currentNightDate`/`currentNightEndsAt` fields).
  const auroraAlertSource = auroraStatus ?? liteAlert;
  const auroraAlertNight = resolveRunningNight(served, auroraAlertSource);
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
    auroraStatus, auroraStatusLoading, auroraNight, auroraAlertNight, auroraAlertLevel, liveAuroraOnScreen,
    viewlineEligible,
    setViewlineUpsellDismissed, showViewlineUpsell, viewline, viewlineShown,
  };
}

/**
 * The alert, the viewline and every night answer.
 *
 * @param {{role: string, eventType: string, nightDate: ?string, served: ?object, revision: string}} args
 */
export function useMapNight({
  role, eventType, nightDate, served, revision,
}) {
  const aurora = useMapAurora({ role, eventType, nightDate, served });
  const { auroraStatus } = aurora;
  // The night answers (live aurora scores, the stored-aurora and astro answers and retry records, the Lite reader's
  // served nights): `hooks/useNightAnswers.js`. The preview maps and the rows derived from them come from
  // `useMapNightPreview`, which MapView calls where the dates they ask about are computed.
  const answers = useNightAnswers({ eventType, nightDate, auroraStatus, revision });
  return { ...aurora, ...answers };
}

/**
 * The served nights' rows, what the window list previews and what the readers draw for the night on screen.
 *
 * @param {{night: object, eventType: string, nightDate: ?string, astroPreviewDates: string[],
 *   auroraPreviewDates: string[]}} args
 */
export function useMapNightPreview({
  night, eventType, nightDate, astroPreviewDates, auroraPreviewDates, servedNights = null,
}) {
  const { storedAuroraAnswer, astroAnswer } = night;
  // The window control's multi-night preview (date → that night's served rows), and the rows each night
  // reader draws from it and from its own answer: `hooks/useNightAnswers.js`.
  const { astroConditionsByDate: astroPreview, auroraResultsByDate } = useNightPreviewRuns({
    astroPreviewDates, auroraPreviewDates,
  });
  const astroConditionsByDate = useMemo(
    () => rankedAstroPreview(astroPreview, servedNights), [astroPreview, servedNights],
  );
  const onScreen = servedNights?.find((n) => n.date === nightDate) ?? null;
  const { storedAuroraResults, astroScores } = useNightScores({
    eventType, nightDate, storedAuroraAnswer, astroAnswer, astroConditionsByDate, auroraResultsByDate, night: onScreen,
  });
  return {
    astroConditionsByDate, auroraResultsByDate, storedAuroraResults, astroScores,
  };
}

/**
 * The aurora rows each night reader draws: the preview's stored runs, and for the night in progress under a real
 * alert each place's stored rating, else its live one (a place the stored run missed still counts).
 *
 * @param {{night: object, role: string, auroraResultsByDate: Map<string, object[]>}} args
 * @returns {{realAlert: boolean, auroraNightRows: Map<string, object[]>}}
 */
export function useMapLiveNight({ night, role, auroraResultsByDate }) {
  const { auroraStatus, auroraNight, auroraScores, storedAuroraAnswer } = night;
  const realAlert = auroraTabOffered(auroraStatus, role);
  const auroraNightRows = useMemo(() => {
    if (!realAlert) return auroraResultsByDate;
    // One merge per place, stored first then live, as the field and the labels read them. The stored rows are the
    // preview's, else the selected night's own answer.
    const preview = auroraResultsByDate.get(auroraNight) ?? [];
    const answered = storedAuroraAnswer?.night === auroraNight ? Object.values(storedAuroraAnswer.byName) : [];
    const stored = preview.length > 0 ? preview : answered;
    const byName = (rows) => Object.fromEntries(rows.map((row) => [row.locationName, row]));
    const live = byName(Object.values(auroraScores).map((score) => ({
      locationName: score?.location?.name, stars: score?.stars, nightStart: null,
    })));
    const merged = Object.values(mergeAuroraRows(byName(stored), live, true));
    const unchanged = merged.length === preview.length && merged.every((row) => preview.includes(row));
    return merged.length === 0 || unchanged ? auroraResultsByDate : new Map([...auroraResultsByDate, [auroraNight, merged]]);
  }, [realAlert, auroraNight, auroraScores, storedAuroraAnswer, auroraResultsByDate]);
  return { realAlert, auroraNightRows };
}
