/** Where the window list stands on screen (mapview-split-plan.md, step M10): pure selects over the built rows. */
import { findEvIndex, EVENT_KIND } from './mapEvents.js';
import { landingRows, betterNextWindow } from './mapLanding.js';
import { tooltipEventLabel } from './mapScopedTime.js';
import { formatEventTimeUk } from './conversions.js';

/**
 * The night rows whose served rows the window control's preview has NOT answered — still in
 * flight, or failed with nothing earlier to keep — by EV row id, for the callout's every-window
 * strip: its cell for one of these reads "…", never the "—" that says this location is not rated
 * that night.
 *
 * <p>⚠️ <b>Only nights the preview actually asks about</b> — {@code astroPreviewDates}/
 * {@code auroraPreviewDates}, the same two lists its effects fetch, so the two cannot drift. A
 * night outside them is never fetched by the preview, so it is never pending — marking it would
 * leave "…" beside it for good. Its cell reads "—" unless it is the window on screen;
 * `MapCallout`'s strip note says why.
 *
 * <p>A plain {@code const}, built fresh every render for the reason {@code mapEvents} above is:
 * that list is itself new on every render. ⚠️ Hoisted alongside {@code mapEvents} above (§3 M5
 * task 1) to sit BEFORE the {@code if (!date || locations.length === 0)} early return a few
 * hundred lines down — harmless to compute unconditionally, since it is not a hook.
 *
 * @returns {Set<string>} their EV row ids
 */
export function buildPendingNightRowIds({
  mapEvents, astroPreviewDates, astroConditionsByDate, auroraPreviewDates, auroraResultsByDate,
}) {
  return new Set(mapEvents
    .filter((row) => (row.kind === EVENT_KIND.ASTRO
      ? astroPreviewDates.includes(row.date) && !astroConditionsByDate.has(row.date)
      : row.kind === EVENT_KIND.AURORA
        && auroraPreviewDates.includes(row.date) && !auroraResultsByDate.has(row.date)))
    .map((row) => row.id));
}

/**
 * @returns {object} {@code nextTwo}, {@code activeEvIndex}, {@code betterNext}, {@code mapEventLabel},
 *   {@code activeMapEvent} and {@code activeMapEventId}
 */
export function buildWindowPosition({
  mapEvents, evVerdicts, thinCounts, eventType, nightDate, isMobile, selectedLoc, locations, slotIndex, scoreIndex,
}) {
  /**
   * Your next two solar windows (map-landing-plan.md §3 L4's row selection, kept after the card was
   * removed by map-landing-nocard-plan.md P1) — one call into the pure {@code utils/mapLanding.landingRows}.
   * Read by the phone peek sheet's Windows heading ({@code landingHeader(nextTwo)}) and by the window
   * pill's "is better" line ({@code betterNext} below).
   *
   * <p>Built fresh every render, like {@code mapEvents} and {@code evVerdicts} above and for the
   * identical reason: {@code mapEvents} is a new array on every render, so a memo listing it could
   * never hit.
   */
  const nextTwo = landingRows({ events: mapEvents, verdicts: evVerdicts });

  /** Which EV row is "now showing" — derived from `eventType`/`nightDate`, never a second store. */
  const activeEvIndex = findEvIndex(mapEvents, eventType, nightDate);

  /**
   * The window pill's "<day> <event> is better" line (map-landing-nocard-plan.md §2, P2). Withheld on a
   * phone by not being computed (D3): the pill has no room there and the stepper ticks carry the tier.
   */
  const betterNext = isMobile ? null : betterNextWindow({
    rows: nextTwo, activeIndex: activeEvIndex, thinCounts,
  });

  /**
   * The active EV row's label+time, for {@code MapLabels}' hover tooltip "event" line
   * (`docs/design/map-tab-v2/README.md` "Interactions & behaviour": "Tooltip: name, event, N★
   * verdict, region · drive · Bortle"). Read straight off the row the window control itself shows
   * as current, so the tooltip can never name a different window than the pill does.
   */
  const mapEventLabel = (() => {
    const row = mapEvents[activeEvIndex];
    if (!row) return '';
    return tooltipEventLabel({
      row, selected: selectedLoc, locations, slotIndex, scoreIndex, formatTimeUk: formatEventTimeUk,
    });
  })();

  /** The row `MapCallout`'s verdict block and "every window" strip treat as "now showing" — the
   * SAME row the pill/tooltip above already read off `activeEvIndex`, never a second lookup. */
  const activeMapEvent = mapEvents[activeEvIndex] ?? null;
  const activeMapEventId = activeMapEvent?.id ?? null;
  return {
    nextTwo, activeEvIndex, betterNext, mapEventLabel, activeMapEvent, activeMapEventId,
  };
}
