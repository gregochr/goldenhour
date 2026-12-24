/**
 * The Map's dates and pastness: the UK civil date, which solar rows exist, whether the window on screen has gone, and
 * the nights the previews ask about. Called above the plan door's effects, which read them.
 */
import { useMemo } from 'react';
import { isEventTimePast } from '../utils/briefingDisplay.js';
import { isNightOver, ukDateStr } from '../utils/mapDates.js';
import { isPastSolarWindow, nightPreviewDates, solarHorizonDates, solarRowPredicate } from '../utils/mapEvents.js';

/** The dates, as one object. */
export function useMapDates({
  heat, forecastDates, pastSolarWindows, eventType, date, nightDate, auroraNight, astroAvailableDates,
  auroraAvailableDates,
}) {
  /**
   * This render's UK civil today — <b>one</b> clock reading, shared by the three things on this tab
   * that compare a date against "now": the horizon bound, the rating gate's predicate, and the EV
   * list itself.
   *
   * <p>A plain per-render const, deliberately: it must track the wall clock, and it is what makes
   * the two memos below bust exactly when the date rolls and not otherwise. Three independent
   * {@code ukDateStr()} calls could not disagree WITHIN a render — but two of them sat behind memos
   * keyed on other things, so across UK midnight they could and did disagree with the third.
   */
  const mapTodayStr = ukDateStr();

  /**
   * The multi-date astro/aurora fetch, for the window control's dropdown — map-tab-v2-plan.md
   * §3 P6. `utils/mapEvents.js` states each night's best achievable score ("choosing a window is
   * then an informed act rather than a guess", README), which needs every available night's
   * results, not just the one currently on screen.
   *
   * <p>⚠️ <b>Bounded to the solar horizon, never the raw available-dates list (PR #731 review).</b>
   * `getAstroAvailableDates`/`getAuroraForecastAvailableDates` answer with EVERY distinct date
   * ever persisted — a writer replaces a rerun date's row rather than pruning it — so on a
   * long-lived database an unbounded `Promise.all` over that list fanned a single Map-tab mount
   * out to hundreds of concurrent requests. `solarHorizonDates` is the SAME domain
   * `buildMapEvents` derives its D-13 filler rows from (briefing dates + forecast dates, UK-civil
   * today-forward), so intersecting against it caps the fan-out at the horizon's own size
   * (naturally ≤ about a week) with no new backend endpoint needed this phase. The two past-dated
   * nights D-14 still offers are added on top (see the bounded memos below), which is at most one
   * more fetch per kind. A night beyond the horizon that is not over still gets a real EV row —
   * this bound has no effect on `buildMapEvents` itself, whose own clip is D-14's
   * (`utils/mapEvents.js`) — and, once actually SELECTED, still gets its own dedicated fetch
   * regardless of range through the `nightDate`-keyed single-night effects (`useNightAnswers`); only the PREVIEW
   * fetch is capped, so such a row reads "—" in the list.
   */
  const horizonDates = useMemo(() => solarHorizonDates({
    solarWindows: heat?.windows || [], forecastDates, todayStr: mapTodayStr,
  }), [heat, forecastDates, mapTodayStr]);
  /**
   * "Does the EV list have a row for this window" — the one predicate every per-window rating read
   * below is gated on (`utils/mapEvents.js`'s `solarRowPredicate`, which is the SAME rule
   * {@code buildMapEvents} applies when it decides whether to emit the row at all, rather than a
   * second copy of it here).
   *
   * <p>Memoised rather than rebuilt per render — unlike {@code MapView}'s {@code mapEvents}, whose cost is one
   * pass over a few tens of rows, this is asked once per location on each of five separate passes
   * ({@code hasStandDown}, {@code hasUnrated}, {@code visibleLocations}, {@code scopedRatedCount},
   * {@code labelSpots}), and a new identity every render would additionally re-run all five of
   * those memos.
   *
   * <p>⚠️ <b>{@code mapTodayStr} is a dependency, and leaving it out is a real defect rather than
   * a tidiness point</b> (adversarial review). {@code buildMapEvents} reads the clock fresh on
   * every render, so across UK midnight a memo keyed only on {@code [heat, forecastDates]} would
   * hold YESTERDAY's "today" while the EV list had already moved on — the pill would say "No
   * forecast" for the window on screen while this predicate went on permitting its ratings, which
   * is precisely the bug the gate exists to close, reopened for as long as it took the next
   * briefing poll to land. Being a string, it busts the memo only when the date actually rolls.
   */
  const solarRowExists = useMemo(() => solarRowPredicate({
    solarWindows: heat?.windows || [], forecastDates, pastSolarWindows, todayStr: mapTodayStr,
  }), [heat, forecastDates, pastSolarWindows, mapTodayStr]);
  /**
   * Whether the window on screen is a PAST row (outcome-rating-plan.md §2 #2) — the one fact the
   * rating accessors ({@code useMapRatings}) need before {@code MapView} builds {@code mapEvents}, answered by the SAME function {@code buildMapEvents} calls per
   * row so the two cannot differ. A plain per-render boolean, not a memo: the answer turns on the
   * app clock (a window goes past when its earliest event time plus the afterglow elapses), and a
   * memo keyed on data would hold the old answer until something else moved. Being a primitive it
   * keeps {@code getRatingForLocation}'s identity stable between renders.
   */
  const activeWindowPast = (eventType === 'SUNRISE' || eventType === 'SUNSET')
    && isPastSolarWindow({
      // `!w.past`: only a window the briefing SERVED counts (see `buildMapEvents`).
      servedWindow: (heat?.windows || []).some(
        (w) => !w.past && w.date === date && w.targetType === eventType,
      ),
      pastWindow: pastSolarWindows.find((w) => w.date === date && w.targetType === eventType) ?? null,
      inForecastDomain: forecastDates.includes(date),
      date,
      todayStr: mapTodayStr,
      isEventTimePast,
    });
  /**
   * The horizon above starts at today, so it cannot hold the two past-dated nights D-14 still
   * offers as rows — the night in progress, and the night on screen once it has ended.
   * `mapEvents.nightPreviewDates` adds them, by the list's own rule; its doc says why the rows need
   * it.
   *
   * <p>⚠️ The on-screen night enters as a DERIVED key — its date only while it is over, else null —
   * never as raw `nightDate`. The preview effects ({@code useNightPreviewRuns}) re-fetch their whole set whenever these memos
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
   * effects (`useNightPreviewRuns`) AND by `MapView`'s `pendingNightRowIds`, so "which nights is the preview responsible for" is
   * answered once.
   */
  const astroPreviewDates = boundedAstroAvailableDates;
  const auroraPreviewDates = boundedAuroraAvailableDates;

  return {
    mapTodayStr, solarRowExists, activeWindowPast, astroPreviewDates, auroraPreviewDates,
  };
}
